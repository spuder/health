import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { useTempDataDir } from './helpers.js'

// Boots the real Express server against a temp DATA_DIR and drives the views
// REST endpoints the dashboard UI uses.
const dataDir = useTempDataDir()
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 3900 + Math.floor(Math.random() * 90)
const base = `http://127.0.0.1:${PORT}/api`
let proc

const req = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: r.status, body: await r.json() }
}

before(async () => {
  proc = spawn(process.execPath, ['server.js'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), ANTHROPIC_API_KEY: 'test-placeholder' },
  })
  for (let i = 0; i < 50; i++) {
    try { await fetch(`${base}/users`); return } catch { await new Promise(r => setTimeout(r, 100)) }
  }
  throw new Error('server did not start')
})

after(() => {
  proc?.kill()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('views REST lifecycle', async () => {
  assert.equal((await req('POST', '/users', { name: 'Dana' })).status, 200)
  await req('POST', '/dana/body', { date: '2026-02-01', weight: 150 })

  const metrics = await req('GET', '/dana/metrics')
  assert.ok(metrics.body.some(m => m.metric === 'weight'))
  const q = await req('GET', '/dana/metrics/query?metric=weight')
  assert.equal(q.body.series.weight[0].value, 150)
  assert.equal((await req('GET', '/dana/metrics/query?metric=weight&from=bad')).status, 400)

  const created = await req('POST', '/dana/views', { title: 'Weight trend', metrics: ['weight'] })
  assert.equal(created.status, 201)
  assert.equal((await req('POST', '/dana/views', { title: 'Weight trend', metrics: ['weight'] })).status, 409)
  assert.equal((await req('POST', '/dana/views', { title: '' })).status, 400)

  assert.equal((await req('GET', '/dana/views')).body.length, 1)
  assert.equal((await req('GET', '/dana/views/weight-trend')).body.id, created.body.id)
  assert.equal((await req('GET', '/dana/views/weight-trend/data')).body.series.weight.length, 1)
  assert.equal((await req('PATCH', '/dana/views/weight-trend', { starred: false })).body.starred, false)
  assert.equal((await req('GET', '/dana/views?starred=1')).body.length, 0)
  assert.equal((await req('DELETE', '/dana/views/weight-trend')).body.ok, true)
  assert.equal((await req('DELETE', '/dana/views/weight-trend')).status, 404)
  assert.equal((await req('GET', '/nobody/views')).status, 404)
})

test('metric write REST routes, and GET /blood still layers ranges', async () => {
  await req('POST', '/users', { name: 'Eve' })
  const w = await req('POST', '/eve/metrics', { date: '2026-03-01', values: { 'Vitamin D': 48, weight: 160 } })
  assert.equal(w.status, 200)
  assert.deepEqual(w.body.saved.map(s => s.metric), ['vitamin_d', 'weight'])
  assert.equal((await req('POST', '/eve/metrics', { date: '2026-03-01', values: { x: 'abc' } })).status, 400)
  assert.equal((await req('POST', '/eve/metrics', { values: { x: 1 } })).status, 400)

  const blood = (await req('GET', '/eve/blood')).body
  assert.equal(blood.markers.vitamin_d.optimal_low, 50)
  assert.equal(blood.entries[0].vitamin_d, 48)
  assert.equal(blood.entries[0].weight, undefined, 'body metrics stay out of Labs')
  assert.equal((await req('GET', '/eve/body')).body.entries[0].weight, 160)

  const rows = (await req('GET', '/eve/metrics/rows?metric=vitamin_d')).body
  assert.equal(rows.length, 1)
  assert.equal((await req('DELETE', `/eve/metrics/${rows[0].id}`)).body.deleted.metric, 'vitamin_d')
  assert.equal((await req('DELETE', `/eve/metrics/${rows[0].id}`)).status, 404)
})

test('protocol REST routes keep the shapes ProtocolsSection relies on', async () => {
  await req('POST', '/users', { name: 'Finn' })
  const p = await req('POST', '/finn/protocols', { month: '2026-05', name: 'Stack' })
  assert.equal(p.status, 200)
  assert.deepEqual(p.body.sub_protocols, [])
  assert.equal((await req('POST', '/finn/protocols', { month: '2026-05' })).status, 400)
  assert.equal((await req('POST', '/finn/protocols', { month: '2026-05', name: 'x', items: 'abc' })).status, 400)

  const sub = (await req('POST', `/finn/protocols/${p.body.id}/sub`, { name: 'Magnesium' })).body
  assert.equal(sub.protocol_id, p.body.id)
  assert.equal((await req('POST', '/finn/protocols/9999/sub', { name: 'x' })).status, 404)
  assert.equal((await req('PATCH', `/finn/sub-protocols/${sub.id}`, { name: 'Magnesium 400mg' })).body.name, 'Magnesium 400mg')
  assert.equal((await req('PATCH', `/finn/protocols/${p.body.id}`, { color: '#ff0000' })).body.color, '#ff0000')

  const copy = (await req('POST', `/finn/protocols/${p.body.id}/copy-to-next`)).body
  assert.equal(copy.ok, true)
  assert.equal(copy.nextMonth, '2026-06')

  const list = (await req('GET', '/finn/protocols')).body
  assert.deepEqual(list.map(x => [x.month, x.sub_protocols.map(s => s.name)]), [['2026-05', ['Magnesium 400mg']], ['2026-06', ['Magnesium 400mg']]])

  assert.deepEqual((await req('DELETE', `/finn/sub-protocols/${sub.id}`)).body, { ok: true })
  assert.deepEqual((await req('DELETE', `/finn/protocols/${p.body.id}`)).body, { ok: true })
  // Deletes stay idempotent, as they were before the refactor (double click / stale tab).
  assert.deepEqual((await req('DELETE', `/finn/protocols/${p.body.id}`)).body, { ok: true })
  assert.deepEqual((await req('DELETE', `/finn/sub-protocols/${sub.id}`)).body, { ok: true })
  assert.equal((await req('GET', '/finn/protocols')).body.length, 1)
})
