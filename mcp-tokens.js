// Access tokens for the network MCP endpoint (mcp-http.js).
//
// A token is bound to exactly one profile and one access level ('read' or
// 'write'). That binding is the whole scoping model: an agent holding a token
// can only ever see that profile, because the MCP server it gets is built for
// that profile and its tools take no user_id.
//
// Stored in DATA_DIR/mcp-tokens.json next to users.json. Only a SHA-256 of each
// token is kept; the plaintext is returned once, at creation. Tokens carry 256
// bits of randomness, so an unsalted fast hash is fine (nothing to brute-force).

import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { DATA_DIR } from './db.js'
import { ViewError } from './views.js'

export const TOKEN_PREFIX = 'hmcp_'
export const ACCESS_LEVELS = ['read', 'write']

const TOKENS_FILE = () => path.join(DATA_DIR, 'mcp-tokens.json')
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex')

const HASH_RE = /^[0-9a-f]{64}$/

// Throws on an unreadable or malformed file. The management routes surface
// that as a 500; verifyToken (the public path) fails closed instead.
function readAll() {
  let raw
  try { raw = fs.readFileSync(TOKENS_FILE(), 'utf8') }
  catch (err) { if (err.code === 'ENOENT') return []; throw err }
  const parsed = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new Error(`${TOKENS_FILE()} is not a JSON array`)
  return parsed
}

// Write-then-rename so a crash mid-write can't leave a truncated file that
// locks every agent out (or, worse, parses as an empty list).
function writeAll(tokens) {
  const tmp = `${TOKENS_FILE()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(tokens, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, TOKENS_FILE())
}

// Never hand the hash to callers: it is the credential's verifier.
const publicView = ({ hash, ...rest }) => rest

export function listTokens(userId) {
  return readAll().filter(t => t.user_id === userId).map(publicView)
}

export function createToken(userId, { label, access = 'read' } = {}) {
  if (!ACCESS_LEVELS.includes(access)) throw new ViewError(`access must be one of: ${ACCESS_LEVELS.join(', ')}`)
  const cleanLabel = typeof label === 'string' ? label.trim().slice(0, 80) : ''
  if (!cleanLabel) throw new ViewError('label is required (e.g. "Grok")')

  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url')
  const record = {
    id: crypto.randomUUID(),
    user_id: userId,
    label: cleanLabel,
    access,
    hint: `${token.slice(0, TOKEN_PREFIX.length + 4)}…${token.slice(-4)}`,
    hash: sha256(token),
    created_at: new Date().toISOString(),
    last_used_at: null,
  }
  writeAll([...readAll(), record])
  return { token, ...publicView(record) }
}

export function revokeToken(userId, id) {
  const all = readAll()
  const t = all.find(x => x.id === id && x.user_id === userId)
  if (!t) throw new ViewError('token not found', 404)
  writeAll(all.filter(x => x !== t))
  return publicView(t)
}

// Called when a profile is deleted. Profile ids are slugs of the display name,
// so without this a re-created "Jane" would inherit the old Jane's tokens.
export function revokeAllTokensForUser(userId) {
  const all = readAll()
  const keep = all.filter(t => t.user_id !== userId)
  if (keep.length !== all.length) writeAll(keep)
  return all.length - keep.length
}

const LAST_USED_RESOLUTION_MS = 60_000

// Returns { id, user_id, access, label } for a valid token, else null.
// This runs on the public /mcp route before anything else, so it must never
// throw: a corrupt token file means "nobody is authorized", not a crash.
export function verifyToken(token) {
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) return null
  let all
  try { all = readAll() } catch (err) {
    console.error(`[mcp] token store unreadable, refusing all tokens: ${err.message}`)
    return null
  }
  // The lookup key is a SHA-256 of a 256-bit secret, so a plain comparison
  // leaks nothing useful through timing.
  const hash = sha256(token)
  const t = all.find(x => x && typeof x.hash === 'string' && HASH_RE.test(x.hash) && x.hash === hash)
  if (!t || typeof t.user_id !== 'string') return null
  // Record usage, but at most once a minute so a chatty agent doesn't rewrite the file per call.
  const now = Date.now()
  if (!t.last_used_at || now - Date.parse(t.last_used_at) > LAST_USED_RESOLUTION_MS) {
    t.last_used_at = new Date(now).toISOString()
    try { writeAll(all) } catch (err) { console.error(`[mcp] could not record token use: ${err.message}`) }
  }
  return { id: t.id, user_id: t.user_id, access: t.access === 'write' ? 'write' : 'read', label: t.label }
}
