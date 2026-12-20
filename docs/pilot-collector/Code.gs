/**
 * The Third Eye — Blind Pilot collector (Google Apps Script web app).
 * Receives sessions forwarded by the site's /api/pilot-submit function and appends them to this sheet.
 *
 * Setup: see docs/PILOT_COLLECTION.md. In short:
 *   1. Extensions > Apps Script, paste this file.
 *   2. Project Settings > Script properties: add PILOT_SHEET_SECRET (a long random string).
 *   3. Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone".
 *   4. Put the web app URL and the same secret into Vercel as PILOT_SHEET_WEBHOOK_URL / PILOT_SHEET_SECRET.
 *
 * Tabs created automatically:
 *   Trials   — one row per decision (the analysis table; same columns as the downloadable CSV)
 *   Sessions — one row per participant, including the optional briefing text
 */
var TRIAL_COLUMNS = [
  'submission_id', 'received_at_utc', 'participant_id', 'role', 'years_exp', 'order_group', 'assignment_method',
  'consent_given', 'benchmark_sha256', 'protocol_shuffle_seed', 'session_shuffle_seed',
  'trial_index', 'set_id', 'case_id', 'slot_type', 'condition', 'paired_comparison_eligible',
  'viirs_days_with_file', 'aqua_days_with_file', 'days_in_period', 'chosen_direction', 'approved_publish',
  'confidence_1_5', 'seconds_elapsed', 'aqua_reference_direction', 'is_unsupported_claim', 'is_reversal',
  'is_supported_withheld', 'fast_response_under_5s', 'prior_exposure',
];
var SESSION_COLUMNS = [
  'submission_id', 'received_at_utc', 'participant_id', 'role', 'years_exp', 'order_group', 'assignment_method',
  'consent_given', 'n_trials', 'benchmark_sha256', 'briefing_case_id', 'briefing_condition',
  'allow_anonymous_quote', 'briefing_text', 'briefing_evidence', 'prior_exposure',
];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var properties = PropertiesService.getScriptProperties();
    var expected = properties.getProperty('PILOT_SHEET_SECRET');
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!expected || body.secret !== expected) return reply_({ ok: false, error: 'unauthorized' });
    var s = body.session || {};
    if (s.consent_given !== true || s.prior_exposure !== 'no') {
      return reply_({ ok: false, error: 'blind pilot requires consent and no prior exposure' });
    }
    if (typeof body.submission_id !== 'string' || !/^[0-9a-f-]{16,64}$/i.test(body.submission_id) ||
        typeof body.received_at_utc !== 'string' || !body.received_at_utc ||
        !sameColumns_(body.columns, TRIAL_COLUMNS) || !Array.isArray(body.rows) ||
        body.rows.length !== 8 || s.n_trials !== 8 || !body.rows.every(function (row, index) {
          var fields = ['participant_id', 'role', 'years_exp', 'order_group', 'assignment_method',
            'consent_given', 'benchmark_sha256', 'protocol_shuffle_seed', 'session_shuffle_seed'];
          return Array.isArray(row) && row.length === TRIAL_COLUMNS.length &&
            row[0] === body.submission_id && row[1] === body.received_at_utc &&
            row[TRIAL_COLUMNS.indexOf('trial_index')] === index + 1 &&
            row[TRIAL_COLUMNS.length - 1] === s.prior_exposure &&
            fields.every(function (field) { return row[TRIAL_COLUMNS.indexOf(field)] === s[field]; });
        })) {
      return reply_({ ok: false, error: 'bad payload' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sessions = sheet_(ss, 'Sessions', SESSION_COLUMNS);
    var trials = sheet_(ss, 'Trials', TRIAL_COLUMNS);
    var storedSession = findRows_(sessions, body.submission_id, SESSION_COLUMNS.length);
    var storedTrials = findRows_(trials, body.submission_id, TRIAL_COLUMNS.length);
    var incomingTrials = body.rows.map(safeRow_);
    var receivedAt = body.received_at_utc;
    var b = body.briefing || {};
    var briefing = [b.case_id || '', b.condition || '', b.allow_anonymous_quote === true, b.text || '', b.evidence || ''];
    var pendingKey = 'pilot_pending_' + body.submission_id;
    // Persist only a fingerprint of the payload while the two sheet writes are pending.
    var fingerprint = Utilities.base64Encode(Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify([body.rows.map(function (row) { return [row[0]].concat(row.slice(2)); }), briefing]),
      Utilities.Charset.UTF_8
    ));
    var pending = properties.getProperty(pendingKey);
    if (pending && pending !== fingerprint) throw new Error('conflicting pending submission');

    // A retry can have a fresh receipt time. When the trial batch already exists,
    // reuse its original receipt time and require exact agreement on all other fields.
    if (storedTrials.length) {
      receivedAt = storedTrials[0][1];
      if (storedTrials.length !== incomingTrials.length || !storedTrials.every(function (row, i) {
        return String(row[1]) === String(receivedAt) && row.every(function (value, j) {
          return j === 1 || value === incomingTrials[i][j];
        });
      })) throw new Error('conflicting trial rows for submission');
    }

    var sessionRow = safeRow_([
      body.submission_id, receivedAt, s.participant_id, s.role, s.years_exp, s.order_group, s.assignment_method,
      s.consent_given, s.n_trials, s.benchmark_sha256,
    ].concat(briefing, [s.prior_exposure]));
    if (storedSession.length) {
      if (!storedTrials.length || storedSession.length !== 1 ||
          !storedSession[0].every(function (value, i) {
            return sameSessionCell_(value, sessionRow[i], i);
          })) throw new Error('conflicting session row for submission');
      if (pending) properties.deleteProperty(pendingKey);
      return reply_({ ok: true, duplicate: true });
    }
    if (storedTrials.length && !pending) throw new Error('orphaned trial rows require review');
    if (!pending) properties.setProperty(pendingKey, fingerprint);
    if (!storedTrials.length) {
      trials.getRange(trials.getLastRow() + 1, 1, incomingTrials.length, TRIAL_COLUMNS.length).setValues(incomingTrials);
      SpreadsheetApp.flush();
    }

    var sessionRowIndex = sessions.getLastRow() + 1;
    var textCols = [11, 14, 15]; // briefing_case_id, briefing_text, briefing_evidence (1-based)
    textCols.forEach(function (col) {
      var cell = sessions.getRange(sessionRowIndex, col, 1, 1);
      if (cell && typeof cell.setNumberFormat === 'function') cell.setNumberFormat('@');
    });
    sessions.appendRow(sessionRow);
    SpreadsheetApp.flush();
    properties.deleteProperty(pendingKey);
    return reply_({ ok: true });
  } catch (err) {
    return reply_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function sameSessionCell_(stored, incoming, index) {
  if (index === 1) return String(stored) === String(incoming);
  if (stored === incoming) return true;
  if (typeof incoming === 'string' && /^'[=+\-@]/.test(incoming) && stored === incoming.slice(1)) return true;
  // Google Sheets may coerce unformatted numeric-looking free-text cells (e.g., "0.3022") into numbers on read.
  if ((index === 13 || index === 14) && typeof incoming === 'string' && typeof stored === 'number' && Number.isFinite(stored)) {
    return incoming.trim() !== '' && Number(incoming) === stored;
  }
  return false;
}

function sameColumns_(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length &&
    expected.every(function (value, i) { return actual[i] === value; });
}

function sheet_(ss, name, header) {
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  var lastRow = sh.getLastRow();
  var width = sh.getLastColumn();
  var actual = lastRow ? sh.getRange(1, 1, 1, width).getValues()[0] : [];
  var legacy = lastRow && sameColumns_(actual, header.slice(0, -1));
  if (lastRow && !legacy && !sameColumns_(actual, header)) throw new Error('unexpected header in ' + name);

  var maxWidth = sh.getMaxColumns();
  if (maxWidth < header.length) sh.insertColumnsAfter(maxWidth, header.length - maxWidth);
  if (!lastRow) {
    sh.appendRow(header);
    sh.setFrozenRows(1);
  } else if (legacy) {
    sh.getRange(1, header.length).setValue('prior_exposure');
  }
  return sh;
}

function findRows_(sheet, id, width) {
  var n = sheet.getLastRow() - 1;
  if (!n) return [];
  var matches = [];
  sheet.getRange(2, 1, n, 1).getValues().forEach(function (cell, i) {
    if (cell[0] === id) matches.push(sheet.getRange(i + 2, 1, 1, width).getValues()[0]);
  });
  return matches;
}

function safeRow_(row) {
  return row.map(function (v) {
    if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
    return v === null || v === undefined ? '' : v;
  });
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
