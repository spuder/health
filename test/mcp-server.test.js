import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { useTempDataDir, seed } from './helpers.js'

// End to end: spawn the real stdio server, as an MCP client would.
const dataDir = useTempDataDir()
const { getDb, writeUsers } = await import('../db.js')
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

let client
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args })
  return { ...r, data: r.isError ? null : JSON.parse(r.content[0].text), text: r.content[0].text }
}

before(async () => {
  writeUsers([{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }])
  seed(getDb('alice'), [
    ['2026-03-01', 'running_pace', 9.5, 'apple_health'],
    ['2026-03-05', 'running_pace', 9.1, 'apple_health'],
    ['2026-03-05', 'weight', 170, 'manual'],
  ])
  client = new Client({ name: 'test', version: '0.0.0' })
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, 'mcp-server.js')],
    cwd: root,
    env: { ...process.env, DATA_DIR: dataDir, HEALTH_USER_ID: 'alice' },
    stderr: 'ignore',
  }))
})

after(async () => {
  await client?.close()
  fs.rmSync(dataDir, { recursive: true, force: true })
})

test('advertises the expected tools', async () => {
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(t => t.name).sort(), [
    'add_event', 'add_protocol_item', 'add_view', 'copy_protocol_to_next_month',
    'create_protocol', 'delete_event', 'delete_metric', 'delete_protocol',
    'delete_protocol_item', 'get_bloodwork', 'get_metric_rows', 'get_profile',
    'get_view_data', 'list_events', 'list_metrics', 'list_protocols', 'list_views',
    'log_bloodwork', 'log_body', 'log_metrics', 'query_metrics', 'remove_view',
    'update_protocol', 'update_protocol_item', 'update_view',
  ])
  const annotations = name => tools.find(t => t.name === name).annotations ?? {}
  for (const name of ['remove_view', 'delete_metric', 'delete_protocol', 'delete_protocol_item', 'delete_event']) {
    assert.equal(annotations(name).destructiveHint, true, `${name} is destructive`)
  }
  for (const name of ['list_protocols', 'get_bloodwork', 'get_metric_rows']) {
    assert.equal(annotations(name).readOnlyHint, true, `${name} is read-only`)
  }
})

test('bound to one profile: no tool accepts user_id, get_profile reports it', async () => {
  const { tools } = await client.listTools()
  for (const t of tools) assert.equal(t.inputSchema.properties?.user_id, undefined, `${t.name} takes no user_id`)
  const p = (await call('get_profile')).data
  assert.equal(p.id, 'alice')
  assert.equal(p.access, 'write')
})

test('stdio refuses to start without a profile when several exist', async () => {
  const { spawnSync } = await import('child_process')
  const r = spawnSync(process.execPath, [path.join(root, 'mcp-server.js')], {
    cwd: root, env: { ...process.env, DATA_DIR: dataDir, HEALTH_USER_ID: '' }, encoding: 'utf8', input: '',
  })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /set HEALTH_USER_ID to one of: alice, bob/)
})

test('list_metrics and query_metrics', async () => {
  const metrics = (await call('list_metrics', {})).data
  assert.deepEqual(metrics.map(m => m.metric), ['running_pace', 'weight'])
  const q = (await call('query_metrics', { metrics: ['running_pace'] })).data
  assert.deepEqual(q.series.running_pace.map(p => p.value), [9.5, 9.1])
  assert.equal(q.summary.running_pace.min, 9.1)
  const s = (await call('query_metrics', { metrics: ['running_pace'], summary_only: true })).data
  assert.equal(s.series, undefined)
  assert.equal(s.summary.running_pace.count, 2)
})

test('add, list, get data, update, remove a view', async () => {
  const added = (await call('add_view', { title: 'Outdoor run pace', metrics: ['running_pace'], range_days: 90 })).data
  assert.equal(added.slug, 'outdoor-run-pace')
  assert.equal(added.created_by, 'agent')

  const views = (await call('list_views', {})).data
  assert.deepEqual(views.map(v => v.slug), ['outdoor-run-pace'])

  const data = (await call('get_view_data', { view: 'outdoor-run-pace', days: 3650 })).data
  assert.equal(data.series.running_pace.length, 2)

  const hidden = (await call('update_view', { view: added.id, starred: false })).data
  assert.equal(hidden.starred, false)
  assert.deepEqual((await call('list_views', { starred_only: true })).data, [])

  const removed = await call('remove_view', { view: 'outdoor-run-pace' })
  assert.equal(removed.data.removed.slug, 'outdoor-run-pace')
  assert.match((await call('remove_view', { view: 'outdoor-run-pace' })).text, /not found/)
})

test('add_view rejects unknown metrics unless allowed, and duplicate slugs', async () => {
  const r = await call('add_view', { title: 'VO2', metrics: ['vo2_max'] })
  assert.equal(r.isError, true)
  assert.match(r.text, /no data for metric/)
  const ok = await call('add_view', { title: 'VO2', metrics: ['vo2_max'], allow_unknown_metrics: true })
  assert.equal(ok.isError, undefined)
  const dup = await call('add_view', { title: 'VO2', metrics: ['weight'] })
  assert.match(dup.text, /already exists/)
})
