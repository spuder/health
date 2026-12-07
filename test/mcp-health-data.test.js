import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { useTempDataDir } from './helpers.js'

// End to end over stdio: health-data writes (body, bloodwork, generic metrics),
// events and protocols, read back through the MCP tools *and* checked in the DB
// the dashboard reads from.
const dataDir = useTempDataDir()
const { getDb, writeUsers } = await import('../db.js')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

let client
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args })
  return { ...r, data: r.isError ? null : JSON.parse(r.content[0].text), text: r.content[0].text }
}

before(async () => {
  writeUsers([{ id: 'solo', name: 'Solo' }]) // single profile: user_id may be omitted
  getDb('solo')
  client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, 'mcp-server.js')],
    cwd: root,
    env: { ...process.env, DATA_DIR: dataDir, HEALTH_USER_ID: '' },
    stderr: 'ignore',
  }))
})

after(async () => {
  await client?.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('log_body writes weight and body comp; re-logging the same source overwrites', async () => {
  const r = await call('log_body', { date: '2026-12-01', weight: 182.4, body_fat: 18.2 })
  assert.deepEqual(r.data.saved, [{ metric: 'weight', value: 182.4 }, { metric: 'body_fat', value: 18.2 }])
  await call('log_body', { date: '2026-12-01', weight: 181.9 })
  await call('log_body', { date: '2026-12-01', weight: 183, source: 'withings' })

  const rows = (await call('get_metric_rows', { metrics: ['weight'] })).data
  assert.deepEqual(rows.map(r => [r.source, r.value]), [['manual', 181.9], ['withings', 183]])

  const q = (await call('query_metrics', { metrics: ['weight'], aggregate: 'avg' })).data
  assert.equal(q.series.weight[0].value, (181.9 + 183) / 2)

  assert.match((await call('log_body', { date: '2026-12-01' })).text, /at least one measurement/)
  assert.equal((await call('log_body', { date: '12/01/2026', weight: 180 })).isError, true)
})

test('log_bloodwork normalizes keys and get_bloodwork returns layered ranges', async () => {
  const w = await call('log_bloodwork', { date: '2026-11-20', markers: { testosterone: 650, 'Vitamin D': 48, ldl: 92 }, notes: 'Quest' })
  assert.deepEqual(w.data.saved.map(s => s.metric), ['testosterone', 'vitamin_d', 'ldl'])

  // A lab-imported range overrides range_low/high but never the optimal zone.
  getDb('solo').prepare(`INSERT INTO marker_configs (metric, range_low, range_high, source) VALUES ('testosterone', 264, 916, 'pdf_import')`).run()

  const b = (await call('get_bloodwork', { markers: ['testosterone', 'vitamin_d'] })).data
  assert.deepEqual(b.draws.map(d => d.date), ['2026-11-20'])
  assert.deepEqual(b.draws[0].results.map(r => [r.metric, r.value]).sort(), [['testosterone', 650], ['vitamin_d', 48]])
  assert.deepEqual(b.ranges.testosterone, { unit: 'ng/dL', range_low: 264, range_high: 916, optimal_low: 500, optimal_high: 900 })
  assert.equal(b.ranges.vitamin_d.unit, 'ng/mL')

  // Body metrics are a different section and never show up as bloodwork.
  const all = (await call('get_bloodwork')).data
  assert.ok(all.draws.flatMap(d => d.results).every(r => !['weight', 'body_fat'].includes(r.metric)))
})

test('log_metrics accepts any metric; delete_metric removes one row', async () => {
  const r = await call('log_metrics', { date: '2026-12-06', values: { sleep_hours: 7.5, resting_heart_rate: 52 } })
  assert.equal(r.data.saved.length, 2)
  assert.match((await call('log_metrics', { date: '2026-12-06', values: {} })).text, /empty/)

  const [row] = (await call('get_metric_rows', { metrics: ['sleep_hours'] })).data
  assert.equal(row.value, 7.5)
  assert.equal((await call('delete_metric', { id: row.id })).data.deleted.metric, 'sleep_hours')
  assert.deepEqual((await call('get_metric_rows', { metrics: ['sleep_hours'] })).data, [])
  assert.match((await call('delete_metric', { id: row.id })).text, /not found/)
})

test('events: add, list, delete', async () => {
  const e = (await call('add_event', { date: '2026-12-03', type: 'illness', label: 'Cold' })).data
  assert.deepEqual((await call('list_events')).data.map(x => x.label), ['Cold'])
  await call('delete_event', { id: e.id })
  assert.deepEqual((await call('list_events')).data, [])
})

test('protocols: full lifecycle', async () => {
  const p = (await call('create_protocol', { month: '2026-12', name: 'Supplements', items: ['Vitamin D 5000 IU', 'Creatine 5g'] })).data
  assert.deepEqual(p.sub_protocols.map(s => s.name), ['Vitamin D 5000 IU', 'Creatine 5g'])

  const [vitD, creatine] = p.sub_protocols
  assert.equal((await call('update_protocol_item', { id: creatine.id, name: 'Creatine 10g' })).data.name, 'Creatine 10g')
  await call('add_protocol_item', { protocol_id: p.id, name: 'Fish oil' })
  await call('delete_protocol_item', { id: vitD.id })
  assert.equal((await call('update_protocol', { id: p.id, name: 'Daily stack' })).data.name, 'Daily stack')

  const copied = (await call('copy_protocol_to_next_month', { id: p.id })).data
  assert.equal(copied.nextMonth, '2027-01')
  assert.deepEqual(copied.protocol.sub_protocols.map(s => s.name), ['Creatine 10g', 'Fish oil'])
  // Copying again merges into the existing protocol instead of duplicating it.
  await call('copy_protocol_to_next_month', { id: p.id })
  const jan = (await call('list_protocols', { month: '2027-01' })).data
  assert.equal(jan.length, 1)
  assert.equal(jan[0].sub_protocols.length, 2)

  await call('delete_protocol', { id: p.id })
  assert.deepEqual((await call('list_protocols', { month: '2026-12' })).data, [])
  const orphans = getDb('solo').prepare('SELECT COUNT(*) AS n FROM sub_protocols WHERE protocol_id = ?').get(p.id).n
  assert.equal(orphans, 0, 'deleting a protocol removes its items')

  assert.match((await call('add_protocol_item', { protocol_id: 9999, name: 'x' })).text, /not found/)
  assert.equal((await call('create_protocol', { month: '2026-13', name: 'Bad' })).isError, true)
})
