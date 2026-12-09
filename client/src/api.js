async function req(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) throw new Error(`API error ${res.status}: ${await res.text()}`)
  return res.json()
}

export const api = {
  // ── Users ─────────────────────────────────────────────────
  getUsers:    ()           => req('/users'),
  addUser:     (data)       => req('/users', { method: 'POST',  body: JSON.stringify(data) }),
  updateUser:  (userId, d)  => req(`/users/${userId}`, { method: 'PATCH', body: JSON.stringify(d) }),
  deleteUser:  (userId)     => req(`/users/${userId}`, { method: 'DELETE' }),

  // ── Body ──────────────────────────────────────────────────
  getBody:    (userId)     => req(`/${userId}/body`),
  logBody:    (userId, e)  => req(`/${userId}/body`,    { method: 'POST', body: JSON.stringify(e) }),
  deleteBody: (userId, id) => req(`/${userId}/body/${id}`, { method: 'DELETE' }),

  // ── Blood ─────────────────────────────────────────────────
  getBlood:    (userId)     => req(`/${userId}/blood`),
  logBlood:    (userId, e)  => req(`/${userId}/blood`,    { method: 'POST', body: JSON.stringify(e) }),
  deleteBlood: (userId, id) => req(`/${userId}/blood/${id}`, { method: 'DELETE' }),
  mergeMarkers:(userId, e)  => req(`/${userId}/markers/merge`, { method: 'POST', body: JSON.stringify(e) }),

  // ── Sleep ─────────────────────────────────────────────────
  getSleep:    (userId)     => req(`/${userId}/sleep`),
  logSleep:    (userId, e)  => req(`/${userId}/sleep`, { method: 'POST', body: JSON.stringify(e) }),

  // ── Exercise ──────────────────────────────────────────────
  getExercise: (userId)     => req(`/${userId}/exercise`),
  logExercise: (userId, e)  => req(`/${userId}/exercise`, { method: 'POST', body: JSON.stringify(e) }),

  // ── Heart Rate ────────────────────────────────────────────
  getHeartRate: (userId)    => req(`/${userId}/heartrate`),

  // ── Events ────────────────────────────────────────────────
  getEvents:    (userId)     => req(`/${userId}/events`),
  addEvent:     (userId, e)  => req(`/${userId}/events`,    { method: 'POST', body: JSON.stringify(e) }),
  deleteEvent:  (userId, id) => req(`/${userId}/events/${id}`, { method: 'DELETE' }),

  // ── Import ────────────────────────────────────────────────
  getImportStats:    (userId)          => req(`/${userId}/import/stats`),
  importAppleHealth: (userId, payload) =>
    req(`/${userId}/import/apple-health`, { method: 'POST', body: JSON.stringify(payload) }),

  getLabReports:  (userId)     => req(`/${userId}/lab-reports`),
  labReportPdfUrl:(userId, id) => `/api/${userId}/lab-reports/${id}/pdf`,
  deleteLabReport:(userId, id) => req(`/${userId}/lab-reports/${id}`, { method: 'DELETE' }),

  confirmLabsImport: (userId, data) =>
    req(`/${userId}/import/labs-confirm`, { method: 'POST', body: JSON.stringify(data) }),

  // ── Protocols ─────────────────────────────────────────────
  getProtocols:      (userId)           => req(`/${userId}/protocols`),
  addProtocol:       (userId, data)     => req(`/${userId}/protocols`, { method: 'POST', body: JSON.stringify(data) }),
  updateProtocol:    (userId, id, data) => req(`/${userId}/protocols/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteProtocol:    (userId, id)       => req(`/${userId}/protocols/${id}`, { method: 'DELETE' }),
  addSubProtocol:    (userId, pid, data)=> req(`/${userId}/protocols/${pid}/sub`, { method: 'POST', body: JSON.stringify(data) }),
  updateSubProtocol: (userId, id, data) => req(`/${userId}/sub-protocols/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSubProtocol:      (userId, id)       => req(`/${userId}/sub-protocols/${id}`, { method: 'DELETE' }),
  copyProtocolToNextMonth:(userId, id)       => req(`/${userId}/protocols/${id}/copy-to-next`, { method: 'POST' }),

  // ── Views (custom dashboard charts; also managed by the MCP server) ──
  getMetrics:   (userId)          => req(`/${userId}/metrics`),
  getViews:     (userId, starred) => req(`/${userId}/views${starred ? '?starred=1' : ''}`),
  getViewData:  (userId, view)    => req(`/${userId}/views/${encodeURIComponent(view)}/data`),
  addView:      (userId, spec)    => req(`/${userId}/views`, { method: 'POST', body: JSON.stringify(spec) }),
  updateView:   (userId, view, p) => req(`/${userId}/views/${encodeURIComponent(view)}`, { method: 'PATCH', body: JSON.stringify(p) }),
  removeView:   (userId, view)    => req(`/${userId}/views/${encodeURIComponent(view)}`, { method: 'DELETE' }),

  // ── Agent access (MCP tokens) ─────────────────────────────
  getMcpTokens:    (userId)       => req(`/${userId}/mcp-tokens`),
  createMcpToken:  (userId, data) => req(`/${userId}/mcp-tokens`, { method: 'POST', body: JSON.stringify(data) }),
  revokeMcpToken:  (userId, id)   => req(`/${userId}/mcp-tokens/${id}`, { method: 'DELETE' }),

  // ── DNA ───────────────────────────────────────────────────
  getDna:         (userId)     => req(`/${userId}/dna`),
  addDnaTrait:    (userId, e)  => req(`/${userId}/dna/traits`, { method: 'POST', body: JSON.stringify(e) }),
  updateDnaTrait: (userId, id, e) => req(`/${userId}/dna/traits/${id}`, { method: 'PATCH', body: JSON.stringify(e) }),
  deleteDnaTrait: (userId, id) => req(`/${userId}/dna/traits/${id}`, { method: 'DELETE' }),
  deleteDnaFile:  (userId, id) => req(`/${userId}/dna/files/${id}`, { method: 'DELETE' }),
  dnaFileUrl:     (userId, id) => `/api/${userId}/dna/files/${id}/download`,

  uploadDnaFile: async (userId, file) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`/api/${userId}/dna/upload`, { method: 'POST', body: form })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error ?? `Upload failed (${res.status})`)
    return json
  },

  importLabsPdf: async (userId, file) => {
    const form = new FormData()
    form.append('pdf', file)
    const res = await fetch(`/api/${userId}/import/labs-pdf`, { method: 'POST', body: form })
    const json = await res.json()
    if (!res.ok) {
      const err = new Error(json.error ?? `Upload failed (${res.status})`)
      err.debug = json.debug
      throw err
    }
    return json
  },
}
