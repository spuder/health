import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import { useUser } from '../context/UserContext'

// Settings panel for MCP access tokens. Each token is bound to the current
// profile, so an agent using it can only ever see this profile's data.
export default function AgentAccessPanel() {
  const { currentUser } = useUser()
  const userId = currentUser?.id
  const [tokens, setTokens] = useState([])
  const [label, setLabel] = useState('')
  const [access, setAccess] = useState('read')
  const [created, setCreated] = useState(null) // { token, label } — shown once
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(() => {
    if (!userId) return
    api.getMcpTokens(userId).then(setTokens).catch(e => setError(e.message))
  }, [userId])

  useEffect(() => { setCreated(null); load() }, [load])

  const endpoint = `${window.location.origin}/mcp`

  async function create(e) {
    e.preventDefault()
    setError(null)
    try {
      const t = await api.createMcpToken(userId, { label, access })
      setCreated(t)
      setCopied(false)
      setLabel('')
      load()
    } catch (err) { setError(err.message) }
  }

  async function revoke(t) {
    if (!window.confirm(`Revoke "${t.label}"? Agents using it lose access immediately.`)) return
    try { await api.revokeMcpToken(userId, t.id); load() }
    catch (err) { setError(err.message) }
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); setCopied(true) } catch {}
  }

  if (!userId) return null

  return (
    <div className="rounded-xl overflow-hidden border border-[#243450] mt-6">
      <div className="px-4 py-2.5 bg-[#0d1520] border-b border-[#243450]">
        <span className="text-[#94a3b8] text-xs font-semibold uppercase tracking-wider">Agent access (MCP)</span>
      </div>
      <div className="px-5 py-4 space-y-4">
        <p className="text-[#475569] text-xs leading-relaxed">
          Let AI agents (Grok, Claude, ChatGPT, ...) read and update <span className="text-white">{currentUser.name}</span>'s
          data over MCP. Each token only works for this profile. Endpoint:{' '}
          <code className="text-[#a78bfa] break-all">{endpoint}</code>
        </p>

        {created && (
          <div className="rounded-lg border border-[#7c3aed] bg-[#1a1333] p-3 space-y-2">
            <p className="text-white text-xs font-medium">
              Token for “{created.label}”. Copy it now: it won't be shown again.
            </p>
            <div className="flex gap-2 items-center">
              <code className="flex-1 text-[#e2e8f0] text-xs bg-[#0d1520] rounded px-2 py-1.5 break-all">{created.token}</code>
              <button onClick={() => copy(created.token)}
                className="text-xs px-3 py-1.5 rounded bg-[#7c3aed] text-white hover:bg-[#6d28d9] flex-shrink-0">
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="text-[#94a3b8] text-xs">Send it as <code>Authorization: Bearer &lt;token&gt;</code>.</p>
          </div>
        )}

        <form onSubmit={create} className="flex flex-wrap gap-2 items-center">
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder='Label, e.g. "Grok"'
            className="flex-1 min-w-[10rem] bg-[#0d1520] border border-[#243450] rounded px-3 py-1.5 text-sm text-white placeholder-[#475569]" />
          <select value={access} onChange={e => setAccess(e.target.value)}
            className="bg-[#0d1520] border border-[#243450] rounded px-2 py-1.5 text-sm text-white">
            <option value="read">Read only</option>
            <option value="write">Read &amp; write</option>
          </select>
          <button type="submit" disabled={!label.trim()}
            className="text-sm px-3 py-1.5 rounded bg-[#7c3aed] text-white hover:bg-[#6d28d9] disabled:opacity-40">
            Create token
          </button>
        </form>

        {error && <p className="text-red-400 text-xs">{error}</p>}

        {tokens.length > 0 && (
          <div className="divide-y divide-[#1e2d42] border border-[#1e2d42] rounded-lg">
            {tokens.map(t => (
              <div key={t.id} className="flex items-center justify-between px-3 py-2.5 gap-3">
                <div className="min-w-0">
                  <p className="text-white text-sm">
                    {t.label}{' '}
                    <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${t.access === 'write' ? 'bg-[#3b1f1f] text-[#fca5a5]' : 'bg-[#1e2d42] text-[#94a3b8]'}`}>
                      {t.access === 'write' ? 'read & write' : 'read only'}
                    </span>
                  </p>
                  <p className="text-[#475569] text-xs mt-0.5">
                    <code>{t.hint}</code> · created {new Date(t.created_at).toLocaleDateString()} ·{' '}
                    {t.last_used_at ? `last used ${new Date(t.last_used_at).toLocaleString()}` : 'never used'}
                  </p>
                </div>
                <button onClick={() => revoke(t)} className="text-xs text-[#f87171] hover:text-red-300 flex-shrink-0">Revoke</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
