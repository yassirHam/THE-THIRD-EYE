import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { CSV_COLUMNS, toRows } from '../server/pilotSubmission.mjs'

const code = readFileSync(new URL('../../docs/pilot-collector/Code.gs', import.meta.url), 'utf8')

function collector() {
  const sheets = new Map()
  const properties = new Map([['PILOT_SHEET_SECRET', 'local-test-secret']])
  let stopAppend = false
  function insertSheet(name) {
    const rows = []
    const sheet = {
      rows,
      getLastRow: () => rows.length,
      getLastColumn: () => Math.max(0, ...rows.map(r => r.length)),
      getMaxColumns: () => 32,
      setFrozenRows() {},
      appendRow(row) {
        if (name === 'Sessions' && rows.length && stopAppend) throw Error('simulated append failure')
        rows.push(Array.from(row))
      },
      getRange(start, column, count = 1, width = 1) {
        const write = values => values.forEach((row, i) => {
          const target = rows[start + i - 1] ??= []
          row.forEach((cell, j) => { target[column + j - 1] = cell })
        })
        return {
          getValues: () => Array.from({ length: count }, (_, i) =>
            Array.from({ length: width }, (_, j) => rows[start + i - 1]?.[column + j - 1] ?? '')),
          setValues: write,
          setValue: cell => write([[cell]]),
        }
      },
    }
    sheets.set(name, sheet)
    return sheet
  }
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => properties.get(k),
      setProperty: (k, v) => properties.set(k, v),
      deleteProperty: k => properties.delete(k),
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets.get(n), insertSheet }), flush() {} },
    ContentService: { createTextOutput: text => ({ setMimeType: () => text }), MimeType: { JSON: 'application/json' } },
    Utilities: {
      base64Encode: bytes => bytes.toString('base64'),
      computeDigest: (algorithm, text) => createHash(algorithm).update(text).digest(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
    },
  }
  runInNewContext(code, ctx)
  return {
    sheets,
    insertSheet,
    stopSessionAppend: value => { stopAppend = value },
    post: body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } })),
  }
}

function payload(receivedAt = '2026-12-20T12:00:00Z') {
  const sub = {
    submission_id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    session: {
      participant_id: 'P-7K2QXM', role: 'Other', years_exp: 4, order_group: 'group_a', assignment_method: 'random',
      consent_given: true, prior_exposure: 'no', benchmark_sha256: 'local-test', protocol_shuffle_seed: 5,
      session_shuffle_seed: 10,
    },
    records: Array.from({ length: 8 }, (_, i) => ({
      trial_index: i + 1, set_id: i < 4 ? 'set_1' : 'set_2', case_id: 'trial-' + (i + 1),
      slot_type: 'example', condition: 'the_third_eye', paired_comparison_eligible: true,
      viirs_days_with_file: 30, aqua_days_with_file: 30, days_in_period: 30,
      chosen_direction: 'insufficient_evidence', approved_publish: false, confidence: 4, seconds_elapsed: 12,
      aqua_reference_direction: 'increase', is_unsupported_claim: false, is_reversal: false,
      is_supported_withheld: true,
    })),
    briefing: { text: 'Two sentences.' },
  }
  return {
    secret: 'local-test-secret', submission_id: sub.submission_id, received_at_utc: receivedAt,
    columns: [...CSV_COLUMNS], rows: toRows(sub, receivedAt),
    session: { ...sub.session, n_trials: sub.records.length }, briefing: sub.briefing,
  }
}

test('checks exact current headers and migrates only the trailing screening column', () => {
  const app = collector()
  const sample = payload()
  assert.equal(app.post(sample).ok, true)
  const trials = app.sheets.get('Trials').rows
  const sessions = app.sheets.get('Sessions').rows
  assert.deepEqual(trials[0], CSV_COLUMNS)
  const legacy = collector()
  for (const [name, rows] of [['Trials', trials], ['Sessions', sessions]]) {
    legacy.insertSheet(name).rows.push(rows[0].slice(0, -1), rows[1].slice(0, -1))
    legacy.sheets.get(name).rows[1][0] = 'legacy'
  }
  assert.equal(legacy.post(sample).ok, true)
  assert.equal(legacy.sheets.get('Trials').rows[0].at(-1), 'prior_exposure')
  assert.equal(legacy.sheets.get('Sessions').rows[1].length, sessions[0].length - 1)
  for (const name of ['Trials', 'Sessions']) {
    const wrong = collector()
    const header = (name === 'Trials' ? trials : sessions)[0].slice()
    ;[header[0], header[1]] = [header[1], header[0]]
    wrong.insertSheet(name).rows.push(header)
    assert.match(wrong.post(sample).error, /unexpected header/)
    assert.equal(wrong.sheets.get(name).rows.length, 1)
  }
  ;[sample.columns[0], sample.columns[1]] = [sample.columns[1], sample.columns[0]]
  assert.equal(collector().post(sample).ok, false)
})

test('rejects unscreened sessions and trial rows before opening any sheet', () => {
  const app = collector()
  for (const field of ['consent_given', 'prior_exposure']) {
    const sample = payload()
    delete sample.session[field]
    assert.equal(app.post(sample).ok, false)
    const badTrial = payload()
    badTrial.rows[0][CSV_COLUMNS.indexOf(field)] = null
    assert.equal(app.post(badTrial).ok, false)
  }
  assert.equal(app.sheets.size, 0)
})

test('recovers an interrupted write without duplicating rows or accepting a changed briefing or trial', () => {
  const app = collector()
  const first = payload()
  app.stopSessionAppend(true)
  assert.match(app.post(first).error, /simulated append failure/)
  const trials = app.sheets.get('Trials').rows
  const sessions = app.sheets.get('Sessions').rows
  assert.equal(trials.length, 9)
  assert.equal(sessions.length, 1)
  app.stopSessionAppend(false)
  const retry = payload('2026-12-20T12:01:00Z')
  const conflicting = structuredClone(retry)
  conflicting.briefing.text = 'Different text.'
  assert.match(app.post(conflicting).error, /conflicting pending submission/)
  const differentTrials = structuredClone(retry)
  differentTrials.rows[0][CSV_COLUMNS.indexOf('confidence_1_5')] = 2
  assert.match(app.post(differentTrials).error, /conflicting pending submission/)
  assert.equal(sessions.length, 1)
  assert.equal(app.post(retry).ok, true)
  assert.equal(trials.length, 9)
  assert.equal(sessions.length, 2)
  assert.equal(sessions[1][1], first.received_at_utc)
  assert.equal(app.post(retry).duplicate, true)
  assert.match(app.post(conflicting).error, /conflicting session row/)
  assert.match(app.post(differentTrials).error, /conflicting trial rows/)
  assert.equal(trials.length, 9)
  assert.equal(sessions.length, 2)
})

test('tolerates Google Sheets numeric coercion on free-text briefing cells during retry', () => {
  const app = collector()
  const first = payload()
  first.briefing = { text: '0.3022', evidence: '202407' }
  assert.equal(app.post(first).ok, true)
  const sessions = app.sheets.get('Sessions').rows
  // Simulate Google Sheets returning numeric values for unquoted numeric-looking strings
  sessions[1][13] = 0.3022
  sessions[1][14] = 202407
  assert.equal(app.post(first).duplicate, true)
  const changed = structuredClone(first)
  changed.briefing.text = '0.3023'
  assert.match(app.post(changed).error, /conflicting session row/)
})
