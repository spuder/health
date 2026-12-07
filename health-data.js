// Writes (and the reads that need row ids or reference ranges) over the EAV
// `metrics` table and the events table. Plain functions over a better-sqlite3
// handle, shared by the REST API and the MCP server. Generic time-series reads
// live in metrics-query.js.

import { ViewError } from './views.js'
import { SECTION_METRICS, markerRanges } from './markers.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Same normalization server.js applies to metric keys elsewhere ("Vitamin D" → vitamin_d),
// so a value logged here joins the existing series instead of starting a new one.
export function normalizeMetricKey(raw) {
  if (typeof raw !== 'string') return null
  const key = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
  return key || null
}

function requireDate(date, what = 'date') {
  if (typeof date !== 'string' || !DATE_RE.test(date)) throw new ViewError(`${what} (YYYY-MM-DD) is required`)
  return date
}

// Upsert any number of metrics for one date. Same (date, metric, source) overwrites,
// matching every other write path in server.js. Which dashboard section a key shows
// in is decided by the include lists in markers.js; anything else lands in Labs.
export function upsertMetrics(db, { date, values, source = 'manual', notes = null }) {
  requireDate(date)
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new ViewError('values must be an object of { metric: number }')
  }
  if (typeof source !== 'string' || !source.trim()) throw new ViewError('source must be a non-empty string')

  const rows = Object.entries(values).map(([raw, v]) => {
    const metric = normalizeMetricKey(raw)
    if (!metric) throw new ViewError(`invalid metric name '${raw}'`)
    const value = typeof v === 'string' && v.trim() !== '' ? Number(v) : v
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new ViewError(`value for '${raw}' must be a number`)
    return { metric, value }
  })
  if (!rows.length) throw new ViewError('values is empty')

  const upsert = db.prepare(`
    INSERT INTO metrics (date, metric, value, source, notes)
    VALUES (@date, @metric, @value, @source, @notes)
    ON CONFLICT(date, metric, source) DO UPDATE SET
      value = excluded.value,
      notes = excluded.notes
  `)
  db.transaction(() => {
    for (const r of rows) upsert.run({ ...r, date, source, notes })
  })()
  return { ok: true, date, source, saved: rows }
}

// Raw, un-pivoted rows with ids — the only way to get an id for deleteMetricRow,
// since queryMetrics and the section endpoints collapse sources per day.
// `limit` keeps the newest N rows; results are returned oldest-first.
export function getMetricRows(db, { metrics = [], from, to, source, limit = 500 } = {}) {
  const where = []
  const params = []
  const keys = metrics.map(normalizeMetricKey).filter(Boolean)
  if (keys.length) { where.push(`metric IN (${keys.map(() => '?').join(',')})`); params.push(...keys) }
  if (from) { where.push('date >= ?'); params.push(requireDate(from, 'from')) }
  if (to) { where.push('date <= ?'); params.push(requireDate(to, 'to')) }
  if (source) { where.push('source = ?'); params.push(source) }
  const n = Math.min(Math.max(Number(limit) || 500, 1), 10000)
  return db.prepare(`
    SELECT * FROM (
      SELECT id, date, metric, value, source, notes, lab_report_id, created_at
      FROM metrics ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY date DESC, id DESC LIMIT ?
    ) ORDER BY date ASC, id ASC
  `).all(...params, n)
}

export function deleteMetricRow(db, id) {
  const row = db.prepare('SELECT id, date, metric, value, source FROM metrics WHERE id = ?').get(id)
  if (!row) throw new ViewError(`metric row ${id} not found`, 404)
  db.prepare('DELETE FROM metrics WHERE id = ?').run(id)
  return row
}

// Lab markers (everything outside the body/sleep/exercise/HR sections) with their
// reference ranges, grouped by draw date. Rows keep their source and id because a
// draw can hold the same marker from two sources (e.g. manual + pdf_import).
export function getBloodwork(db, { markers = [], from, to } = {}) {
  const where = [`metric NOT IN (${SECTION_METRICS.map(() => '?').join(',')})`]
  const params = [...SECTION_METRICS]
  const keys = markers.map(normalizeMetricKey).filter(Boolean)
  if (keys.length) { where.push(`metric IN (${keys.map(() => '?').join(',')})`); params.push(...keys) }
  if (from) { where.push('date >= ?'); params.push(requireDate(from, 'from')) }
  if (to) { where.push('date <= ?'); params.push(requireDate(to, 'to')) }
  const rows = db.prepare(`
    SELECT id, date, metric, value, source, notes FROM metrics
    WHERE ${where.join(' AND ')} ORDER BY date ASC, metric ASC, id ASC
  `).all(...params)

  const ranges = markerRanges(db)
  const present = new Set(rows.map(r => r.metric))
  const draws = []
  for (const r of rows) {
    if (draws.at(-1)?.date !== r.date) draws.push({ date: r.date, results: [] })
    draws.at(-1).results.push(r)
  }
  return {
    ranges: Object.fromEntries(Object.entries(ranges).filter(([k]) => present.has(k))),
    draws,
  }
}

export function listEvents(db) {
  return db.prepare('SELECT * FROM events ORDER BY date ASC, id ASC').all()
}

export function addEvent(db, { date, type, label, notes = null }) {
  requireDate(date)
  if (typeof type !== 'string' || !type.trim()) throw new ViewError('type is required')
  if (typeof label !== 'string' || !label.trim()) throw new ViewError('label is required')
  const { lastInsertRowid } = db.prepare('INSERT INTO events (date, type, label, notes) VALUES (?, ?, ?, ?)')
    .run(date, type.trim(), label.trim(), notes)
  return db.prepare('SELECT * FROM events WHERE id = ?').get(lastInsertRowid)
}

export function deleteEvent(db, id) {
  const e = db.prepare('SELECT * FROM events WHERE id = ?').get(id)
  if (!e) throw new ViewError(`event ${id} not found`, 404)
  db.prepare('DELETE FROM events WHERE id = ?').run(id)
  return e
}
