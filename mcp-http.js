// Network MCP endpoint: Streamable HTTP at POST /mcp on the main Express app.
//
// Auth is a per-profile bearer token (mcp-tokens.js). The token alone decides
// which profile and access level the request gets, and a fresh McpServer is
// built for exactly that profile on every request (stateless mode: no session
// table to leak between profiles, nothing lost on restart).
//
// This is the only route meant to be reachable from outside the tailnet (e.g.
// via Tailscale Funnel, so Grok and other cloud-hosted agents can call it). The
// rest of /api has no auth and must stay private: see the README.

import express from 'express'
import cors from 'cors'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { readUsers } from './db.js'
import { verifyToken } from './mcp-tokens.js'
import { createServer } from './mcp-server.js'

const rpcError = (res, status, code, message, headers = {}) =>
  res.status(status).set(headers).json({ jsonrpc: '2.0', error: { code, message }, id: null })

// Accept "Bearer <token>" and, because some clients paste the token verbatim
// into an "authorization" field, a bare token too.
function bearerToken(req) {
  const h = req.get('authorization')
  if (!h) return null
  const m = h.match(/^Bearer\s+(.+)$/i)
  return (m ? m[1] : h).trim()
}

// One line per tool call, so you can see what an agent read or changed.
function logCalls(auth, body) {
  for (const msg of [].concat(body ?? [])) {
    if (msg?.method === 'tools/call') {
      console.log(`[mcp] ${auth.label} (${auth.user_id}, ${auth.access}) → ${msg.params?.name}`)
    }
  }
}

// Public endpoint, so the body is parsed only after the token checks out, and
// with a limit sized for tool calls, not the 50 MB the PDF-import routes need.
const MCP_BODY_LIMIT = '1mb'

// Token-authenticated, so allowing any origin is safe here and lets browser-based
// MCP clients (e.g. the MCP Inspector) connect. Nothing else on the app sends CORS headers.
const mcpCors = cors({ methods: ['POST'], allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'Mcp-Protocol-Version'] })

function authenticate(req, res, next) {
  try {
    const auth = verifyToken(bearerToken(req))
    if (!auth) {
      return rpcError(res, 401, -32001, 'Missing or invalid token. Create one under Settings → Agent access (MCP).',
        { 'WWW-Authenticate': 'Bearer realm="health-mcp"' })
    }
    // A token can outlive a profile if it was removed outside the API.
    if (!readUsers().some(u => u.id === auth.user_id)) {
      return rpcError(res, 401, -32001, 'The profile this token belongs to no longer exists.')
    }
    req.mcpAuth = auth
    next()
  } catch (err) {
    console.error('[mcp] auth failed:', err)
    rpcError(res, 500, -32603, 'Internal server error')
  }
}

export function mountMcpHttp(app) {
  app.options('/mcp', mcpCors)
  app.post('/mcp', mcpCors, authenticate, express.json({ limit: MCP_BODY_LIMIT }), async (req, res) => {
    const auth = req.mcpAuth
    let server, transport
    try {
      logCalls(auth, req.body)
      server = createServer({ userId: auth.user_id, readOnly: auth.access !== 'write' })
      // enableJsonResponse: plain JSON replies instead of an SSE stream. Every tool
      // here is a quick request/response, and plain JSON works with more clients.
      transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on('close', () => { transport.close(); server.close() })
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (err) {
      console.error('[mcp] request failed:', err)
      if (!res.headersSent) rpcError(res, 500, -32603, 'Internal server error')
    }
  })

  // Body parser errors (malformed JSON, over the limit) → JSON-RPC errors, not Express HTML.
  app.use('/mcp', (err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.type === 'entity.too.large') return rpcError(res, 413, -32600, `Request body exceeds ${MCP_BODY_LIMIT}`)
    if (err.type === 'entity.parse.failed') return rpcError(res, 400, -32700, 'Parse error')
    console.error('[mcp] request failed:', err)
    rpcError(res, 500, -32603, 'Internal server error')
  })

  // Stateless: no server-initiated stream (GET) and no session to end (DELETE).
  const notAllowed = (req, res) => rpcError(res, 405, -32000, 'Method not allowed', { Allow: 'POST' })
  app.get('/mcp', notAllowed)
  app.delete('/mcp', notAllowed)
}
