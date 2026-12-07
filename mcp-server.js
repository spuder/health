#!/usr/bin/env node
// MCP server (#12): lets an agent query and log one profile's health data
// (body, bloodwork, sleep, exercise, heart rate, events, protocols) and add or
// remove dashboard views, through the same views.js / metrics-query.js /
// health-data.js / protocols.js layer the REST API uses.
//
// Every server instance is bound to exactly ONE profile: no tool takes a
// user_id, so an agent cannot read or write another profile's data. Two
// transports build on createServer():
//   - HTTP  (mcp-http.js, mounted on server.js at /mcp): the profile and
//            access level come from the bearer token. This is the network path.
//   - stdio (this file run directly), for local use. The profile comes from
//            HEALTH_USER_ID, or the only profile if there is exactly one:
//              DATA_DIR=./data HEALTH_USER_ID=spencer node mcp-server.js

import dotenv from 'dotenv'
import { pathToFileURL } from 'url'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import { getDb, readUsers } from './db.js'
import { listViews, addView, updateView, removeView, ViewError, CHART_TYPES, AGGREGATES } from './views.js'
import { listMetrics, queryMetrics, getViewData, summarizeSeries } from './metrics-query.js'
import { upsertMetrics, getMetricRows, deleteMetricRow, getBloodwork, listEvents, addEvent, deleteEvent } from './health-data.js'
import { listProtocols, createProtocol, updateProtocol, deleteProtocol, addSubProtocol, updateSubProtocol, deleteSubProtocol, copyProtocolToNextMonth } from './protocols.js'


const ok = data => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] })
const fail = message => ({ content: [{ type: 'text', text: message }], isError: true })

// Wrap a handler so ViewErrors come back as tool errors the model can read and
// correct, instead of protocol errors.
const tool = fn => async args => {
  try { return ok(await fn(args)) }
  catch (err) { return fail(err instanceof ViewError ? err.message : `Error: ${err.message}`) }
}

const dateArg = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
const monthArg = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'expected YYYY-MM')
const viewRef = z.union([z.string(), z.number().int()]).describe('View id or slug')

// userId: the one profile this server can touch. readOnly: register only the
// tools annotated readOnlyHint, so a read-only token never even sees a write tool.
export function createServer({ userId, readOnly = false } = {}) {
  if (!userId) throw new Error('createServer requires a userId')
  const db = getDb(userId)
  const mcp = new McpServer({ name: 'health-dashboard', version: '1.0.0' })
  const server = {
    registerTool(name, config, handler) {
      if (readOnly && !config.annotations?.readOnlyHint) return
      mcp.registerTool(name, config, handler)
    },
  }

  server.registerTool('get_profile', {
    title: 'Get profile',
    description: 'The profile this connection is bound to (name, birth year, height) and whether it can write. Every other tool reads or writes only this profile.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, tool(() => {
    const u = readUsers().find(x => x.id === userId)
    if (!u) throw new ViewError(`profile '${userId}' no longer exists`, 404)
    const age = u.birth_year ? new Date().getFullYear() - u.birth_year : null
    return { id: u.id, name: u.name, birth_year: u.birth_year ?? null, approx_age: age, height_inches: u.height_inches ?? null, access: readOnly ? 'read' : 'write' }
  }))

  server.registerTool('list_metrics', {
    title: 'List metrics',
    description: 'List every metric key stored for a profile (e.g. weight, resting_heart_rate, sleep_hours, ldl) with data counts, date span, sources and latest value. Use this to discover metric keys before querying or creating a view.',
    inputSchema: { search: z.string().optional().describe('Substring filter on the metric key') },
    annotations: { readOnlyHint: true },
  }, tool(({ search }) => listMetrics(db, { search })))

  server.registerTool('query_metrics', {
    title: 'Query metrics',
    description: 'Daily time series for one or more metrics, with min/max/avg/first/last summaries. Dates are local calendar days (YYYY-MM-DD).',
    inputSchema: {
      metrics: z.array(z.string()).min(1).describe('Metric keys from list_metrics'),
      from: z.string().optional().describe('Start date YYYY-MM-DD (inclusive)'),
      to: z.string().optional().describe('End date YYYY-MM-DD (inclusive)'),
      days: z.number().int().positive().optional().describe('Shortcut: the last N days (ignored if from is set)'),
      source: z.string().optional().describe('Only rows from this source (e.g. apple_health, manual, pdf_import)'),
      aggregate: z.enum(AGGREGATES).optional().describe("How to combine several sources on one day. Default 'last'."),
      limit: z.number().int().positive().optional().describe('Keep only the most recent N points per metric'),
      summary_only: z.boolean().optional().describe('Return only summaries, not every point'),
    },
    annotations: { readOnlyHint: true },
  }, tool(({ metrics, summary_only, ...opts }) => {
    const result = queryMetrics(db, metrics, opts)
    result.summary = Object.fromEntries(Object.entries(result.series).map(([m, pts]) => [m, summarizeSeries(pts)]))
    if (summary_only) delete result.series
    return result
  }))

  server.registerTool('list_views', {
    title: 'List dashboard views',
    description: 'List the custom views on the dashboard. Starred views are shown; unstarred ones are kept but hidden.',
    inputSchema: { starred_only: z.boolean().optional() },
    annotations: { readOnlyHint: true },
  }, tool(({ starred_only }) => listViews(db, { starredOnly: !!starred_only })))

  server.registerTool('get_view_data', {
    title: 'Get view data',
    description: 'Fetch the data a view charts, using its saved metrics, aggregate and range.',
    inputSchema: { view: viewRef, days: z.number().int().positive().optional().describe('Override the saved range') },
    annotations: { readOnlyHint: true },
  }, tool(({ view, days }) => getViewData(db, view, { days })))

  server.registerTool('add_view', {
    title: 'Add dashboard view',
    description: 'Add a chart to the dashboard for one or more metrics (e.g. "Outdoor run pace" over running_pace). Check list_metrics for valid keys first.',
    inputSchema: {
      title: z.string().min(1),
      metrics: z.array(z.string()).min(1).describe('Metric keys to chart'),
      description: z.string().optional(),
      slug: z.string().optional().describe('Stable id; derived from the title if omitted'),
      chart: z.enum(CHART_TYPES).optional().describe("Default 'line'. 'number' shows the latest value."),
      aggregate: z.enum(AGGREGATES).optional(),
      range_days: z.number().int().positive().optional().describe('Default time window; omit for all time'),
      starred: z.boolean().optional().describe('Show on the dashboard (default true)'),
      position: z.number().int().optional(),
      allow_unknown_metrics: z.boolean().optional().describe('Allow metric keys with no data yet (default false)'),
    },
  }, tool(({ allow_unknown_metrics, ...spec }) => {
    if (!allow_unknown_metrics) {
      const known = new Set(listMetrics(db).map(m => m.metric))
      const unknown = spec.metrics.filter(m => !known.has(m))
      if (unknown.length) throw new ViewError(`no data for metric(s): ${unknown.join(', ')}. Check list_metrics, or pass allow_unknown_metrics: true.`)
    }
    return addView(db, { ...spec, created_by: 'agent' })
  }))

  server.registerTool('update_view', {
    title: 'Update dashboard view',
    description: 'Change a view: retitle it, change its metrics/chart/range, reorder it, or star/unstar it (unstar hides it without deleting).',
    inputSchema: {
      view: viewRef,
      title: z.string().min(1).optional(),
      metrics: z.array(z.string()).min(1).optional(),
      description: z.string().nullable().optional(),
      chart: z.enum(CHART_TYPES).optional(),
      aggregate: z.enum(AGGREGATES).optional(),
      range_days: z.number().int().positive().nullable().optional(),
      starred: z.boolean().optional(),
      position: z.number().int().optional(),
    },
  }, tool(({ view, ...patch }) => updateView(db, view, patch)))

  server.registerTool('remove_view', {
    title: 'Remove dashboard view',
    description: 'Delete a custom view from the dashboard. Only the view is removed; the underlying metric data is untouched.',
    inputSchema: { view: viewRef },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, tool(({ view }) => ({ ok: true, removed: removeView(db, view) })))

  // ── Health data: bloodwork reads, metric writes ──────────────────────────

  server.registerTool('get_bloodwork', {
    title: 'Get bloodwork',
    description: 'Lab/blood marker results grouped by draw date, with each marker\'s unit, lab reference range (range_low/high) and optimal zone (optimal_low/high). Covers every metric outside the body, sleep, exercise and heart-rate sections.',
    inputSchema: {
      markers: z.array(z.string()).optional().describe('Only these marker keys, e.g. ["testosterone", "ldl"]'),
      from: dateArg.optional().describe('Start date (inclusive)'),
      to: dateArg.optional().describe('End date (inclusive)'),
    },
    annotations: { readOnlyHint: true },
  }, tool(({ ...opts }) => getBloodwork(db, opts)))

  server.registerTool('get_metric_rows', {
    title: 'Get raw metric rows',
    description: 'Raw metric rows with their ids, one per (date, metric, source), not collapsed per day. Use it to find the id to pass to delete_metric, or to see each source\'s value separately.',
    inputSchema: {
      metrics: z.array(z.string()).optional().describe('Metric keys; omit for all'),
      from: dateArg.optional(),
      to: dateArg.optional(),
      source: z.string().optional(),
      limit: z.number().int().positive().max(10000).optional().describe('Keep the newest N rows (default 500)'),
    },
    annotations: { readOnlyHint: true },
  }, tool(({ ...opts }) => getMetricRows(db, opts)))

  const writeArgs = {
    date: dateArg.describe('Date the measurement applies to'),
    source: z.string().optional().describe('Source label (default "manual"). Writing the same date + metric + source again overwrites the value.'),
    notes: z.string().optional(),
  }
  const upsertAnnotations = { destructiveHint: false, idempotentHint: true }

  server.registerTool('log_metrics', {
    title: 'Log metrics',
    description: 'Record any numeric metrics for one date, e.g. { "sleep_hours": 7.5, "resting_heart_rate": 52 }. Keys are normalized to snake_case. Reuse keys from list_metrics so values join existing series. Body, sleep, exercise and heart-rate keys appear in those sections. Every other key appears under Labs.',
    inputSchema: { ...writeArgs, values: z.record(z.string(), z.number()).describe('{ metric_key: number }') },
    annotations: upsertAnnotations,
  }, tool(({ ...input }) => upsertMetrics(db, input)))

  server.registerTool('log_body', {
    title: 'Log body measurements',
    description: 'Record weight and body composition for a date. Weight and masses are in lb, and body_fat is a percentage.',
    inputSchema: {
      ...writeArgs,
      weight: z.number().positive().optional(),
      body_fat: z.number().optional().describe('Body fat %'),
      bmi: z.number().optional(),
      skeletal_muscle_mass: z.number().optional(),
      body_fat_mass: z.number().optional(),
      lean_mass: z.number().optional(),
      visceral_fat: z.number().optional(),
      bmr: z.number().optional(),
      total_body_water: z.number().optional(),
    },
    annotations: upsertAnnotations,
  }, tool(({ date, source, notes, ...measurements }) => {
    const values = Object.fromEntries(Object.entries(measurements).filter(([, v]) => v != null))
    if (!Object.keys(values).length) throw new ViewError('provide at least one measurement (e.g. weight)')
    return upsertMetrics(db, { date, source, notes, values })
  }))

  server.registerTool('log_bloodwork', {
    title: 'Log bloodwork',
    description: 'Record lab marker results for a draw date, e.g. { "testosterone": 650, "ldl": 92 }. Check get_bloodwork or list_metrics for existing marker keys so results join their history rather than starting a new series.',
    inputSchema: { ...writeArgs, markers: z.record(z.string(), z.number()).describe('{ marker_key: value }') },
    annotations: upsertAnnotations,
  }, tool(({ markers, ...input }) => upsertMetrics(db, { ...input, values: markers })))

  server.registerTool('delete_metric', {
    title: 'Delete metric row',
    description: 'Permanently delete one metric row by id (get the id from get_metric_rows).',
    inputSchema: { id: z.number().int() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, tool(({ id }) => ({ ok: true, deleted: deleteMetricRow(db, id) })))

  // ── Events ───────────────────────────────────────────────────────────────

  server.registerTool('list_events', {
    title: 'List events',
    description: 'Life events annotated on the dashboard charts (illness, travel, medication changes, ...).',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, tool(() => listEvents(db)))

  server.registerTool('add_event', {
    title: 'Add event',
    description: 'Annotate a date on the dashboard charts.',
    inputSchema: { date: dateArg, type: z.string().min(1).describe('e.g. illness, travel, medication'), label: z.string().min(1), notes: z.string().optional() },
  }, tool(({ ...input }) => addEvent(db, input)))

  server.registerTool('delete_event', {
    title: 'Delete event',
    description: 'Delete a chart annotation by id.',
    inputSchema: { id: z.number().int() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, tool(({ id }) => ({ ok: true, deleted: deleteEvent(db, id) })))

  // ── Protocols ────────────────────────────────────────────────────────────

  server.registerTool('list_protocols', {
    title: 'List protocols',
    description: 'Supplement and medication protocols, grouped by month. Each protocol lists its sub_protocols, the individual items such as "Vitamin D 5000 IU".',
    inputSchema: { month: monthArg.optional().describe('Only this month') },
    annotations: { readOnlyHint: true },
  }, tool(({ month }) => listProtocols(db, { month })))

  server.registerTool('create_protocol', {
    title: 'Create protocol',
    description: 'Create a protocol for a month, optionally with its items.',
    inputSchema: {
      month: monthArg,
      name: z.string().min(1),
      color: z.string().optional().describe('Hex color (default #7c3aed)'),
      items: z.array(z.string().min(1)).optional().describe('Sub-protocol items, e.g. ["Vitamin D 5000 IU daily"]'),
    },
  }, tool(({ ...input }) => createProtocol(db, input)))

  server.registerTool('update_protocol', {
    title: 'Update protocol',
    description: 'Rename or recolor a protocol.',
    inputSchema: { id: z.number().int(), name: z.string().min(1).optional(), color: z.string().optional() },
    annotations: { idempotentHint: true },
  }, tool(({ id, ...patch }) => updateProtocol(db, id, patch)))

  server.registerTool('delete_protocol', {
    title: 'Delete protocol',
    description: 'Delete a protocol and all of its items.',
    inputSchema: { id: z.number().int() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, tool(({ id }) => ({ ok: true, deleted: deleteProtocol(db, id) })))

  server.registerTool('add_protocol_item', {
    title: 'Add protocol item',
    description: 'Add an item (sub-protocol) to an existing protocol.',
    inputSchema: { protocol_id: z.number().int(), name: z.string().min(1) },
  }, tool(({ protocol_id, name }) => addSubProtocol(db, protocol_id, { name })))

  server.registerTool('update_protocol_item', {
    title: 'Update protocol item',
    description: 'Rename a protocol item (sub-protocol), e.g. to change its dose.',
    inputSchema: { id: z.number().int(), name: z.string().min(1) },
    annotations: { idempotentHint: true },
  }, tool(({ id, name }) => updateSubProtocol(db, id, { name })))

  server.registerTool('delete_protocol_item', {
    title: 'Delete protocol item',
    description: 'Delete one item (sub-protocol) from a protocol.',
    inputSchema: { id: z.number().int() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, tool(({ id }) => ({ ok: true, deleted: deleteSubProtocol(db, id) })))

  server.registerTool('copy_protocol_to_next_month', {
    title: 'Copy protocol to next month',
    description: 'Copy a protocol and its items into the following month. If that month already has a protocol with the same name, only the missing items are added.',
    inputSchema: { id: z.number().int() },
  }, tool(({ id }) => copyProtocolToNextMonth(db, id)))

  return mcp
}

// stdio: pick the profile once at startup and refuse to guess between several.
function resolveStdioUser() {
  const users = readUsers()
  const id = process.env.HEALTH_USER_ID
  if (id) {
    if (!users.some(u => u.id === id)) throw new Error(`HEALTH_USER_ID '${id}' not found (profiles: ${users.map(u => u.id).join(', ') || 'none'})`)
    return id
  }
  if (users.length === 1) return users[0].id
  throw new Error(users.length
    ? `set HEALTH_USER_ID to one of: ${users.map(u => u.id).join(', ')}`
    : 'no profiles exist yet; create one in the dashboard first')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // stdout is the MCP protocol channel. dotenv 17 announces itself on stdout and
  // db.js logs migrations with console.log, so silence the one and reroute the other.
  dotenv.config({ quiet: true })
  console.log = (...a) => console.error(...a)
  let userId
  try { userId = resolveStdioUser() } catch (err) { console.error(`[mcp] ${err.message}`); process.exit(1) }
  await createServer({ userId, readOnly: process.env.HEALTH_MCP_READ_ONLY === '1' }).connect(new StdioServerTransport())
  console.error(`[mcp] health-dashboard MCP server ready on stdio (profile: ${userId})`)
}
