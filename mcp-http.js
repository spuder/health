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

export function mountMcpHttp(app) {
  app.post('/mcp', async (req, res) => {
    const auth = verifyToken(bearerToken(req))
    if (!auth) {
      return rpcError(res, 401, -32001, 'Missing or invalid token. Create one under Settings → Agent access (MCP).',
        { 'WWW-Authenticate': 'Bearer realm="health-mcp"' })
    }
    // A token can outlive a profile if it was removed outside the API.
    if (!readUsers().some(u => u.id === auth.user_id)) {
      return rpcError(res, 401, -32001, 'The profile this token belongs to no longer exists.')
    }

    logCalls(auth, req.body)
    const server = createServer({ userId: auth.user_id, readOnly: auth.access !== 'write' })
    // enableJsonResponse: plain JSON replies instead of an SSE stream. Every tool
    // here is a quick request/response, and plain JSON works with more clients.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => { transport.close(); server.close() })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (err) {
      console.error('[mcp] request failed:', err)
      if (!res.headersSent) rpcError(res, 500, -32603, 'Internal server error')
    }
  })

  // Stateless: no server-initiated stream (GET) and no session to end (DELETE).
  const notAllowed = (req, res) => rpcError(res, 405, -32000, 'Method not allowed', { Allow: 'POST' })
  app.get('/mcp', notAllowed)
  app.delete('/mcp', notAllowed)
}
