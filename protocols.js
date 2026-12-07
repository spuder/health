// Supplement/medication protocols, grouped by month, each with sub-protocol
// items. Plain functions over a better-sqlite3 handle, shared by the REST API
// (server.js) and the MCP server (mcp-server.js). Errors are ViewErrors so both
// callers map them to a status / tool error the same way.

import { ViewError } from './views.js'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function requireName(name, what = 'name') {
  if (typeof name !== 'string' || !name.trim()) throw new ViewError(`${what} is required`)
  return name.trim()
}

function getProtocolRow(db, id) {
  const p = db.prepare('SELECT * FROM protocols WHERE id = ?').get(id)
  if (!p) throw new ViewError(`protocol ${id} not found`, 404)
  return p
}

function getSubRow(db, id) {
  const s = db.prepare('SELECT * FROM sub_protocols WHERE id = ?').get(id)
  if (!s) throw new ViewError(`sub-protocol ${id} not found`, 404)
  return s
}

export function listProtocols(db, { month } = {}) {
  const protocols = month
    ? db.prepare('SELECT * FROM protocols WHERE month = ? ORDER BY sort_order ASC, id ASC').all(month)
    : db.prepare('SELECT * FROM protocols ORDER BY month ASC, sort_order ASC, id ASC').all()
  const subs = db.prepare('SELECT * FROM sub_protocols ORDER BY sort_order ASC, id ASC').all()
  const byProtocol = {}
  for (const s of subs) (byProtocol[s.protocol_id] ??= []).push(s)
  return protocols.map(p => ({ ...p, sub_protocols: byProtocol[p.id] ?? [] }))
}

export function createProtocol(db, { month, name, color = '#7c3aed', items = [] }) {
  if (!MONTH_RE.test(month ?? '')) throw new ViewError('month (YYYY-MM) is required')
  const cleanName = requireName(name)
  if (!Array.isArray(items)) throw new ViewError('items must be an array of names')
  const cleanItems = items.map(i => requireName(i, 'sub-protocol name'))
  return db.transaction(() => {
    const { lastInsertRowid } = db.prepare('INSERT INTO protocols (month, name, color) VALUES (?, ?, ?)')
      .run(month, cleanName, color)
    const insSub = db.prepare('INSERT INTO sub_protocols (protocol_id, name) VALUES (?, ?)')
    for (const item of cleanItems) insSub.run(lastInsertRowid, item)
    return listProtocols(db).find(p => p.id === Number(lastInsertRowid))
  })()
}

export function updateProtocol(db, id, { name, color } = {}) {
  const p = getProtocolRow(db, id)
  db.prepare('UPDATE protocols SET name = ?, color = ? WHERE id = ?')
    .run(name == null ? p.name : requireName(name), color ?? p.color, id)
  return getProtocolRow(db, id)
}

// Deletes the sub-protocols explicitly instead of relying on ON DELETE CASCADE:
// that only fires with PRAGMA foreign_keys on, which is per connection and not
// set by db.js, so the MCP process's connection would otherwise orphan them.
export function deleteProtocol(db, id) {
  const p = getProtocolRow(db, id)
  db.transaction(() => {
    db.prepare('DELETE FROM sub_protocols WHERE protocol_id = ?').run(id)
    db.prepare('DELETE FROM protocols WHERE id = ?').run(id)
  })()
  return p
}

export function addSubProtocol(db, protocolId, { name }) {
  getProtocolRow(db, protocolId)
  const { lastInsertRowid } = db.prepare('INSERT INTO sub_protocols (protocol_id, name) VALUES (?, ?)')
    .run(protocolId, requireName(name))
  return getSubRow(db, lastInsertRowid)
}

export function updateSubProtocol(db, id, { name } = {}) {
  const s = getSubRow(db, id)
  db.prepare('UPDATE sub_protocols SET name = ? WHERE id = ?').run(name == null ? s.name : requireName(name), id)
  return getSubRow(db, id)
}

export function deleteSubProtocol(db, id) {
  const s = getSubRow(db, id)
  db.prepare('DELETE FROM sub_protocols WHERE id = ?').run(id)
  return s
}

// Copy a protocol and its items into the following month. If that month already
// has a protocol with the same name (case-insensitive), only the missing items
// are added to it.
export function copyProtocolToNextMonth(db, id) {
  const src = getProtocolRow(db, id)
  const [y, m] = src.month.split('-').map(Number)
  const d = new Date(y, m)
  const nextMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

  const subs = db.prepare('SELECT * FROM sub_protocols WHERE protocol_id = ?').all(src.id)
  const insSub = db.prepare('INSERT INTO sub_protocols (protocol_id, name) VALUES (?, ?)')

  const targetId = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM protocols WHERE month = ? AND LOWER(name) = LOWER(?)').get(nextMonth, src.name)
    if (existing) {
      const have = new Set(db.prepare('SELECT name FROM sub_protocols WHERE protocol_id = ?').all(existing.id).map(s => s.name.toLowerCase()))
      for (const sub of subs) if (!have.has(sub.name.toLowerCase())) insSub.run(existing.id, sub.name)
      return existing.id
    }
    const { lastInsertRowid } = db.prepare('INSERT INTO protocols (month, name, color) VALUES (?, ?, ?)')
      .run(nextMonth, src.name, src.color)
    for (const sub of subs) insSub.run(lastInsertRowid, sub.name)
    return Number(lastInsertRowid)
  })()

  return { nextMonth, protocol: listProtocols(db).find(p => p.id === targetId) }
}
