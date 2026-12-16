/** Standalone daily count audit. No lookup of registered region models. */
export const CSV_HEADER = 'date,region,sensor,unit,D,O,P,footprint'
export const SOURCES = ['MYD14A1.061', 'VNP14A1.002'] as const
export const MAX_BYTES = 2_000_000
export const METHOD = 'TTE daily counts v1.0'
export const LIMITS = '2012-01-19 through 2026-11-02'
export const MODEL_NOTE = 'No model applied. A region name and cell count cannot verify the boundary, grid or calibration history. No correction, uncertainty interval or trend verdict is available.'
export const RATE_UNIT = 'detected fire cell-days per 1,000 usable land cell-days'
type Sensor = typeof SOURCES[number]
interface Daily { d: number; o: number; p: number }
export interface SensorMonth extends Daily {
  sensor: Sensor
  supplied: number
  missing: string[]
  partial: string[]
  noSupport: string[]
  rate: number | null
}
export interface MonthSummary {
  ym: string
  days: number
  totals: SensorMonth[]
  eligible: boolean
}
export interface Analysis {
  region: string
  footprint: number
  rows: number
  months: MonthSummary[]
  sha256: string
  example: boolean
}

export function sampleCsv(): string {
  const lines = [CSV_HEADER]
  for (let day = 1; day <= 59; day++) {
    const date = new Date(Date.UTC(2019, 0, day)).toISOString().slice(0, 10)
    SOURCES.forEach((sensor, index) => {
      if (day === 37 && index === 1) return
      const p = day === 42 && index === 0 ? 900 : 1000
      lines.push([date, 'Synthetic valley', sensor, 'cell-days', day % (7 + index) === 0 ? 2 : 0,
        680 + (day * 7 + index * 11) % 190, p, 1000].join(','))
    })
  }
  return lines.join('\r\n') + '\r\n'
}

// A record occupies one line. Quoted fields support commas and escaped quotes.
function fields(line: string, row: number) {
  if (line.length > 1024) throw Error(`Line ${row} exceeds 1,024 characters. Check delimiters and region length.`)
  const out: string[] = []
  let i = 0
  while (true) {
    let value = ''
    if (line[i] === '"') {
      i++
      while (true) {
        const end = line.indexOf('"', i)
        if (end < 0) throw Error(`Line ${row} has an unclosed quote. Keep each record on one line.`)
        value += line.slice(i, end)
        i = end + 1
        if (line[i] !== '"') break
        value += '"'
        i++
      }
      if (i < line.length && line[i] !== ',') throw Error(`Line ${row} needs a comma after the closing quote.`)
    } else {
      const end = line.indexOf(',', i)
      value = line.slice(i, end === -1 ? line.length : end)
      if (value.includes('"')) throw Error(`Line ${row} contains an unexpected quote. Quote the entire field.`)
      i += value.length
    }
    out.push(value.trim())
    if (i >= line.length || out.length > 8) break
    i++
  }
  if (out.length !== 8) throw Error(`Line ${row} needs 8 comma-separated fields. Use the template header.`)
  return out
}

function count(text: string, name: string, row: number) {
  if (!/^\d+$/.test(text) || Number(text) > 1_000_000_000) {
    throw Error(`Line ${row} needs a whole ${name} count from 0 through 1,000,000,000.`)
  }
  return Number(text)
}

export function parseDailyCsv(text: string): Omit<Analysis, 'sha256' | 'example'> {
  if (!text || text.length > MAX_BYTES) throw Error('Choose a nonempty CSV up to 2 MB.')
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/, 11003)
  if (lines.at(-1) === '') lines.pop()
  if (lines.length > 11001) throw Error('Use at most 11,000 daily sensor rows.')
  if (fields(lines[0] ?? '', 1).join(',') !== CSV_HEADER) throw Error('Line 1 must match the template header, including column order and case.')
  if (lines.length < 2) throw Error('Add daily observations below the header before analyzing.')
  const records = new Map<string, Daily>()
  let region = '', footprint = 0, first = '9999-12', last = ''
  for (let i = 1; i < lines.length; i++) {
    const n = i + 1
    const [date, area, sensor, unit, dText, oText, pText, fpText] = fields(lines[i], n)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '2012-01-19' || date > '2026-11-02'
      || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      throw Error(`Line ${n} needs a valid UTC date in YYYY-MM-DD format, ${LIMITS}.`)
    }
    if (!area || area.length > 100 || /[\p{Cc}\p{Cf}]/u.test(area) || (region && area !== region)) {
      throw Error(`Line ${n} needs the same region label on every row, 1–100 printable characters.`)
    }
    if (!SOURCES.some(s => s === sensor)) throw Error(`Line ${n} requires sensor ${SOURCES.join(' or ')}.`)
    if (unit !== 'cell-days') throw Error(`Line ${n} requires unit cell-days. Supply counts, never percentages or rates.`)
    const fp = count(fpText, 'footprint', n)
    if (!fp || (footprint && fp !== footprint)) throw Error(`Line ${n} needs the same positive footprint cell count as every other row.`)
    const d = count(dText, 'D', n), o = count(oText, 'O', n), p = count(pText, 'P', n)
    if (d > o || o > p || p > fp) throw Error(`Line ${n} must satisfy D ≤ O ≤ P ≤ footprint. Check detection, usable and processed counts.`)
    const key = date + sensor
    if (records.has(key)) throw Error(`Line ${n} duplicates ${sensor} on ${date}. Keep one row per sensor and day.`)
    records.set(key, { d, o, p })
    region = area
    footprint = fp
    const ym = date.slice(0, 7)
    if (ym < first) first = ym
    if (ym > last) last = ym
  }

  const months: MonthSummary[] = []
  const cursor = new Date(first + '-01T00:00:00Z')
  while (cursor.toISOString().slice(0, 7) <= last) {
    const ym = cursor.toISOString().slice(0, 7)
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    const days = new Date(cursor.getTime() - 86400000).getUTCDate()
    const totals = SOURCES.map(sensor => {
      const missing: string[] = [], partial: string[] = [], noSupport: string[] = []
      let d = 0, o = 0, p = 0
      for (let day = 1; day <= days; day++) {
        const dd = String(day).padStart(2, '0')
        const row = records.get(ym + '-' + dd + sensor)
        if (!row) { missing.push(dd); continue }
        if (row.p < footprint) partial.push(dd)
        if (row.o === 0) noSupport.push(dd)
        d += row.d
        o += row.o
        p += row.p
      }
      return { sensor, missing, partial, noSupport, supplied: days - missing.length,
        d, o, p, rate: o > 0 ? 1000 * d / o : null }
    })
    months.push({ ym, days, totals, eligible: totals.every(s => !s.missing.length && !s.partial.length && s.o > 0) })
  }
  return { region, footprint, rows: records.size, months }
}

export async function analyzeBytes(bytes: ArrayBuffer): Promise<Analysis> {
  if (bytes.byteLength > MAX_BYTES) throw Error('Choose a CSV up to 2 MB.')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw Error('Save the file as UTF-8 CSV before continuing.')
  }
  const result = parseDailyCsv(text)
  if (!globalThis.crypto?.subtle) throw Error('Open the Lab over HTTPS or localhost to calculate the dataset fingerprint.')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const sha256 = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
  return { ...result, sha256, example: text.replace(/\r\n/g, '\n').trim() === sampleCsv().replace(/\r\n/g, '\n').trim() }
}

export function gaps(row: SensorMonth) {
  const format = (label: string, days: string[]) => days.length ? `${label} ${days.join(', ')}` : ''
  return [format('Missing', row.missing), format('Partial footprint', row.partial), format('No usable cells', row.noSupport)]
    .filter(Boolean).join(' · ') || 'All days present with full processing'
}
