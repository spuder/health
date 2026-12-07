import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { useTempDataDir } from './helpers.js'

// The network MCP endpoint end to end: boots server.js, mints per-profile
// tokens through the REST API, and talks to POST /mcp with the SDK's HTTP
// client, the way Grok or any remote agent would.
const dataDir = useTempDataDir()
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4000 + Math.floor(Math.random() * 90)
const origin = `http://127.0.0.1:${PORT}`
let proc

const api = async (method, p, body) => {
  const r = await fetch(`${origin}/api${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

async function connect(token) {
  const client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args })
    return { ...r, data: r.isError ? null : JSON.parse(r.content[0].text), text: r.content[0].text }
  }
  return { client, call }
}

const rawMcp = (headers = {}) => fetch(`${origin}/mcp`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
})

before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ANTHROPIC_API_KEY: 'test-placeholder' },
  })
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${origin}/api/users`); break } catch { await new Promise(r => setTimeout(r, 100)) }
  }
  await api('POST', '/users', { name: 'Alice' })
  await api('POST', '/users', { name: 'Bob' })
  await api('POST', '/bob/metrics', { date: '2026-01-01', values: { weight: 200 } })
  await api('POST', '/bob/protocols', { month: '2026-01', name: 'Bob only' })
})

after(() => {
  proc?.kill()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('rejects missing and invalid tokens', async () => {
  assert.equal((await rawMcp()).status, 401)
  assert.equal((await rawMcp({ Authorization: 'Bearer hmcp_nope' })).status, 401)
  assert.match((await rawMcp()).headers.get('www-authenticate'), /^Bearer/)
  assert.equal((await fetch(`${origin}/mcp`)).status, 405)
})

test('token management never exposes the secret after creation', async () => {
  const t = await api('POST', '/alice/mcp-tokens', { label: 'Grok', access: 'write' })
  assert.equal(t.status, 201)
  assert.match(t.body.token, /^hmcp_/)
  const list = (await api('GET', '/alice/mcp-tokens')).body
  assert.equal(list.length, 1)
  assert.equal(list[0].token, undefined)
  assert.equal(list[0].hash, undefined)
  assert.equal((await api('POST', '/alice/mcp-tokens', { label: '' })).status, 400)
  assert.equal((await api('POST', '/alice/mcp-tokens', { label: 'x', access: 'admin' })).status, 400)
  // A token can only be revoked through its own profile.
  assert.equal((await api('DELETE', `/bob/mcp-tokens/${list[0].id}`)).status, 404)
  await api('DELETE', `/alice/mcp-tokens/${list[0].id}`)
})

test('a write token reads and writes only its own profile', async () => {
  const { token } = (await api('POST', '/alice/mcp-tokens', { label: 'Grok', access: 'write' })).body
  const { client, call } = await connect(token)
  try {
    assert.equal((await call('get_profile')).data.id, 'alice')

    // Bob's data is invisible: no tool takes a user_id, and alice's DB is empty.
    const { tools } = await client.listTools()
    assert.ok(tools.every(t => t.inputSchema.properties?.user_id === undefined))
    assert.deepEqual((await call('list_protocols')).data, [])
    assert.deepEqual((await call('list_metrics')).data, [])
    // Extra arguments are not a back door to another profile.
    assert.deepEqual((await call('list_protocols', { user_id: 'bob' })).data ?? [], [])

    const p = (await call('create_protocol', { month: '2026-12', name: 'Supplements', items: ['Creatine 5g'] })).data
    await call('log_body', { date: '2026-12-01', weight: 181 })
    await call('log_bloodwork', { date: '2026-12-02', markers: { ldl: 92 } })

    // Visible through the dashboard's REST API for alice, and only alice.
    assert.equal((await api('GET', '/alice/protocols')).body[0].sub_protocols[0].name, 'Creatine 5g')
    assert.equal((await api('GET', '/alice/body')).body.entries[0].weight, 181)
    assert.equal((await api('GET', '/alice/blood')).body.entries[0].ldl, 92)
    assert.deepEqual((await api('GET', '/bob/protocols')).body.map(x => x.name), ['Bob only'])
    assert.equal((await api('GET', '/bob/body')).body.entries[0].weight, 200)

    await call('delete_protocol', { id: p.id })
  } finally { await client.close() }

  const list = (await api('GET', '/alice/mcp-tokens')).body
  assert.ok(list.find(t => t.label === 'Grok').last_used_at, 'usage is recorded')
})

test('a read-only token gets no write tools', async () => {
  const { token } = (await api('POST', '/alice/mcp-tokens', { label: 'Planner', access: 'read' })).body
  const { client, call } = await connect(token)
  try {
    // Exact set: a write tool wrongly annotated readOnlyHint would show up here.
    const names = (await client.listTools()).tools.map(t => t.name).sort()
    assert.deepEqual(names, [
      'get_bloodwork', 'get_metric_rows', 'get_profile', 'get_view_data', 'list_events',
      'list_metrics', 'list_protocols', 'list_views', 'query_metrics',
    ])
    const r = await call('create_protocol', { month: '2026-12', name: 'Nope' })
    assert.equal(r.isError, true)
    assert.equal((await call('get_profile')).data.access, 'read')
  } finally { await client.close() }
})

test('revoking a token, or deleting its profile, cuts access immediately', async () => {
  const t = (await api('POST', '/alice/mcp-tokens', { label: 'Temp', access: 'read' })).body
  assert.equal((await rawMcp({ Authorization: `Bearer ${t.token}` })).status, 200)
  await api('DELETE', `/alice/mcp-tokens/${t.id}`)
  assert.equal((await rawMcp({ Authorization: `Bearer ${t.token}` })).status, 401)

  const b = (await api('POST', '/bob/mcp-tokens', { label: 'Bob agent', access: 'write' })).body
  assert.equal((await rawMcp({ Authorization: `Bearer ${b.token}` })).status, 200)
  await api('DELETE', '/users/bob')
  assert.equal((await rawMcp({ Authorization: `Bearer ${b.token}` })).status, 401)
  // Re-creating "Bob" (same slug) must not inherit the old token.
  await api('POST', '/users', { name: 'Bob' })
  assert.equal((await rawMcp({ Authorization: `Bearer ${b.token}` })).status, 401)
  assert.deepEqual((await api('GET', '/bob/mcp-tokens')).body, [])
})

test('a bare token in the Authorization header also works', async () => {
  const { token } = (await api('POST', '/alice/mcp-tokens', { label: 'Bare', access: 'read' })).body
  assert.equal((await rawMcp({ Authorization: token })).status, 200)
})

test('a corrupt or malformed token file fails closed instead of crashing the server', async () => {
  const file = path.join(dataDir, 'mcp-tokens.json')
  const { token } = (await api('POST', '/alice/mcp-tokens', { label: 'Survivor', access: 'read' })).body
  const backup = fs.readFileSync(file, 'utf8')
  try {
    for (const bad of ['{not json', '{"an":"object"}', JSON.stringify([{ id: 'x', user_id: 'alice', access: 'write', hash: 'abcd' }, null])]) {
      fs.writeFileSync(file, bad)
      assert.equal((await rawMcp({ Authorization: 'Bearer hmcp_anything' })).status, 401, `rejects with ${bad}`)
      assert.equal((await rawMcp({ Authorization: `Bearer ${token}` })).status, 401)
    }
    assert.equal((await fetch(`${origin}/api/users`)).status, 200, 'server is still up')
  } finally { fs.writeFileSync(file, backup) }
  assert.equal((await rawMcp({ Authorization: `Bearer ${token}` })).status, 200)
})

test('other sites cannot mint tokens through the browser; /mcp itself allows CORS', async () => {
  const evil = { Origin: 'https://evil.example', 'Content-Type': 'application/json' }
  const pre = await fetch(`${origin}/api/alice/mcp-tokens`, { method: 'OPTIONS', headers: { ...evil, 'Access-Control-Request-Method': 'POST' } })
  assert.equal(pre.headers.get('access-control-allow-origin'), null)
  const users = await fetch(`${origin}/api/users`, { headers: evil })
  assert.equal(users.headers.get('access-control-allow-origin'), null, '/api sends no CORS headers')
  const post = await fetch(`${origin}/api/alice/mcp-tokens`, { method: 'POST', headers: evil, body: JSON.stringify({ label: 'x', access: 'write' }) })
  assert.equal(post.status, 403)
  const same = await fetch(`${origin}/api/alice/mcp-tokens`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'same-origin', access: 'read' }) })
  assert.equal(same.status, 201)

  const mcpPre = await fetch(`${origin}/mcp`, { method: 'OPTIONS', headers: { ...evil, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } })
  assert.equal(mcpPre.headers.get('access-control-allow-origin'), '*')
})

test('/mcp checks the token before reading the body, and caps the body size', async () => {
  const big = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(2 * 1024 * 1024) } })
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
  assert.equal((await fetch(`${origin}/mcp`, { method: 'POST', headers, body: big })).status, 401)
  const { token } = (await api('POST', '/alice/mcp-tokens', { label: 'Big', access: 'read' })).body
  const r = await fetch(`${origin}/mcp`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body: big })
  assert.equal(r.status, 413)
  assert.equal((await r.json()).jsonrpc, '2.0')
  const bad = await fetch(`${origin}/mcp`, { method: 'POST', headers: { ...headers, Authorization: `Bearer ${token}` }, body: '{oops' })
  assert.equal(bad.status, 400)
})
