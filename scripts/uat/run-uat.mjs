// Distill UAT: Claude 5.6 model upgrade, plus the behaviours the test fixes cover.
// See docs/uat/claude-5-6-upgrade.md for setup, the manual checks and cleanup.
//
// Usage:
//   UAT_BASE_URL=http://localhost:3100 \
//   UAT_SESSION=<session token on the branch> \
//   UAT_DATABASE_URL=<branch connection string> \
//   node scripts/uat/run-uat.mjs
//
// Run ONLY against a throwaway Neon branch: it creates inputs, a synthesis,
// signals and an agent brief, and deletes inputs.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { neon } = require('@neondatabase/serverless')

const base = process.env.UAT_BASE_URL || 'http://localhost:3100'
const session = process.env.UAT_SESSION
const dbUrl = process.env.UAT_DATABASE_URL
if (!session || !dbUrl) {
  console.error('Set UAT_SESSION and UAT_DATABASE_URL (see docs/uat/claude-5-6-upgrade.md).')
  process.exit(2)
}
if (/ep-misty-tree-ama9rkd5/.test(dbUrl)) {
  console.error('UAT_DATABASE_URL points at the production branch. Use a throwaway Neon branch.')
  process.exit(2)
}
const sql = neon(dbUrl)
const runTag = `uat-${Date.now()}`

const results = []
function record(id, name, pass, detail) {
  results.push({ id, name, pass, detail })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${id.padEnd(5)} ${name}${detail ? `  — ${detail}` : ''}`)
}
async function step(id, name, fn) {
  try {
    const out = await fn()
    record(id, name, out?.pass ?? true, out?.detail ?? '')
    return out
  } catch (e) {
    record(id, name, false, e instanceof Error ? e.message : String(e))
    return null
  }
}
async function api(path, { method = 'GET', body, auth = true, origin = true } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (auth) headers.cookie = `session=${session}`
  if (origin && method !== 'GET') headers.origin = base
  const t = Date.now()
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  return { status: res.status, json, text, ms: Date.now() - t }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function waitForProcessed(id, timeoutMs = 60000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    const [row] = await sql`SELECT status, summary, type, themes, urgency, confidence, is_feedback, stream FROM inputs WHERE id = ${id}`
    if (row && row.status !== 'unprocessed') return row
    await sleep(1500)
  }
  throw new Error('input still unprocessed after 60s')
}

// ── A. Access control ────────────────────────────────────────────────────────
await step('A1', 'Health endpoint responds', async () => {
  const r = await api('/api/health', { auth: false })
  return { pass: r.status === 200, detail: `HTTP ${r.status}` }
})
await step('A2', 'API rejects requests without a session', async () => {
  const r = await api('/api/synthesis', { auth: false })
  return { pass: r.status === 401, detail: `HTTP ${r.status}` }
})
await step('A3', 'Mutating request from a foreign origin is blocked (CSRF)', async () => {
  const r = await fetch(base + '/api/intake/paste', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `session=${session}`, origin: 'https://evil.example' },
    body: '{}',
  })
  return { pass: r.status === 403, detail: `HTTP ${r.status}` }
})
await step('A4', 'Synthesis cron rejects a wrong secret', async () => {
  const r = await fetch(base + '/api/cron/synthesis', { headers: { authorization: 'Bearer wrong' } })
  return { pass: r.status === 401, detail: `HTTP ${r.status}` }
})

// ── B. Intake + structuring (Haiku 5.5, low effort) ─────────────────────────
const feedback = [
  `[${runTag}] When I export a budget to Excel, all the line-item notes disappear. I have to copy them by hand before every client review.`,
  `[${runTag}] Our producer says the XLSX export drops the comments column, so the vendor notes never reach finance.`,
  `[${runTag}] Excel export is missing notes on each line item — we rebuild them manually for every event budget.`,
]
const created = []
await step('B1', 'Paste intake accepts feedback (201)', async () => {
  for (const content of feedback) {
    const r = await api('/api/intake/paste', { method: 'POST', body: { content, source: 'paste', contributor: 'uat@example.com' } })
    if (r.status !== 201) throw new Error(`HTTP ${r.status} ${r.text.slice(0, 120)}`)
    created.push(r.json.id)
  }
  return { detail: `${created.length} inputs created` }
})
await step('B2', 'Duplicate paste is rejected (409)', async () => {
  const r = await api('/api/intake/paste', { method: 'POST', body: { content: feedback[0], source: 'paste', contributor: 'uat@example.com' } })
  return { pass: r.status === 409, detail: `HTTP ${r.status}` }
})
await step('B3', 'Missing fields are rejected (400)', async () => {
  const r = await api('/api/intake/paste', { method: 'POST', body: { content: 'x' } })
  return { pass: r.status === 400, detail: `HTTP ${r.status}` }
})
let structured = []
await step('B4', 'Inputs are structured by the model (summary, type, themes, urgency, is_feedback)', async () => {
  structured = await Promise.all(created.map((id) => waitForProcessed(id)))
  const bad = structured.filter((s) => s.status !== 'processed' || !s.summary || !s.type || !s.themes?.length || !(s.urgency >= 1 && s.urgency <= 5))
  const s = structured[0]
  return {
    pass: bad.length === 0,
    detail: bad.length ? `${bad.length} not structured (status ${bad.map((b) => b.status).join(',')})` : `type=${s.type}, urgency=${s.urgency}, themes=[${s.themes.join(', ')}], is_feedback=${s.is_feedback}, stream=${s.stream}`,
  }
})
await step('B5', 'Product feedback is classified as feedback, not noise', async () => {
  const noise = structured.filter((s) => s.is_feedback !== true)
  return { pass: noise.length === 0, detail: `${structured.length - noise.length}/${structured.length} flagged as feedback` }
})
const noiseText = `[${runTag}] Your verification code is 482913. It expires in 10 minutes. If you didn't request this, ignore this email.`
let noiseId
await step('B6', 'Transactional noise is classified as not-feedback', async () => {
  const r = await api('/api/intake/paste', { method: 'POST', body: { content: noiseText, source: 'email', contributor: 'no-reply@example.com' } })
  if (r.status !== 201) throw new Error(`HTTP ${r.status}`)
  noiseId = r.json.id
  const row = await waitForProcessed(noiseId)
  return { pass: row.is_feedback === false, detail: `is_feedback=${row.is_feedback}` }
})

// ── C. Synthesis (Sonnet 5.6) + narrative (Opus 5.6) ───────────────────────
let synth
await step('C1', 'Manual synthesis completes', async () => {
  const r = await api('/api/synthesis', { method: 'POST' })
  synth = r.json
  return { pass: r.status === 200 && synth?.status === 'completed', detail: `HTTP ${r.status}, ${synth?.signalCount} signals from ${synth?.inputCount} inputs, ${(r.ms / 1000).toFixed(1)}s` }
})
let newSignals = []
await step('C2', 'Signals are specific and backed by evidence', async () => {
  newSignals = await sql`SELECT id, statement, evidence, suggested_action, themes, strength FROM signals WHERE synthesis_id = ${synth.synthesisId} ORDER BY strength DESC`
  const bad = newSignals.filter((s) => !s.statement || !s.suggested_action || !Array.isArray(s.evidence) || s.evidence.length === 0)
  return { pass: newSignals.length > 0 && bad.length === 0, detail: `${newSignals.length} signals; top: "${newSignals[0]?.statement}"` }
})
await step('C3', 'The UAT feedback cluster appears as a signal (export drops notes)', async () => {
  const hit = newSignals.find((s) => created.some((id) => s.evidence.includes(id)))
  return { pass: !!hit, detail: hit ? `"${hit.statement}" cites ${hit.evidence.filter((e) => created.includes(e)).length}/3 UAT inputs` : 'no signal cites the UAT inputs' }
})
await step('C4', 'Signal evidence only cites real input IDs', async () => {
  const ids = [...new Set(newSignals.flatMap((s) => s.evidence))]
  const found = ids.length ? await sql`SELECT count(*)::int AS n FROM inputs WHERE id = ANY(${ids}::uuid[])` : [{ n: 0 }]
  return { pass: found[0].n === ids.length, detail: `${found[0].n}/${ids.length} evidence IDs exist` }
})
await step('C5', 'Narrative is generated and stored with the expected sections', async () => {
  const [row] = await sql`SELECT digest_markdown, trigger FROM syntheses WHERE id = ${synth.synthesisId}`
  const md = row?.digest_markdown ?? ''
  const sections = ['### The Story', '### Technical Update', '### Industry Validation', '### Cross-Stream Patterns', '### Watch For']
  const missing = sections.filter((h) => !md.includes(h))
  return { pass: md.length > 200 && missing.length === 0 && row.trigger === 'manual', detail: missing.length ? `missing: ${missing.join(', ')}` : `${md.length} chars, all 5 sections, trigger=${row.trigger}` }
})
await step('C6', 'Latest synthesis is returned by the API', async () => {
  const r = await api('/api/synthesis')
  const s = JSON.stringify(r.json ?? {})
  return { pass: r.status === 200 && s.includes(synth.synthesisId), detail: `HTTP ${r.status}` }
})

// ── D. Agent brief (Sonnet 5.6) ──────────────────────────────────────────────
await step('D1', 'Agent brief drafts for a new signal', async () => {
  const sig = newSignals[0]
  const r = await api(`/api/signals/${sig.id}/agent-brief`, { method: 'POST' })
  const keys = r.json ? Object.keys(r.json) : []
  return { pass: r.status === 200 && keys.length > 0, detail: `HTTP ${r.status}, ${(r.ms / 1000).toFixed(1)}s, fields: ${keys.slice(0, 6).join(', ')}` }
})
await step('D2', 'Agent brief rejects a bad ID (400)', async () => {
  const r = await api('/api/signals/not-a-uuid/agent-brief', { method: 'POST' })
  return { pass: r.status === 400, detail: `HTTP ${r.status}` }
})

// ── E. Chat (Sonnet 5.6, streaming + tools) ─────────────────────────────────
await step('E1', 'Chat streams an answer and uses a tool to look up signals', async () => {
  const res = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: `session=${session}`, origin: base },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'What are the top 3 signals right now? Use your tools to check.' }] }),
  })
  const raw = await res.text()
  const events = raw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
  const text = events.filter((e) => e.type === 'text').map((e) => e.value).join('')
  const tools = events.filter((e) => e.type === 'tool').map((e) => e.name)
  const err = events.find((e) => e.type === 'error')
  const done = events.some((e) => e.type === 'done')
  return { pass: res.status === 200 && done && !err && tools.length > 0 && text.length > 50, detail: err ? `error: ${err.message}` : `tools: ${tools.join(', ')}; ${text.length} chars of text; done=${done}` }
})
await step('E2', 'Chat rejects a malformed body (400)', async () => {
  const r = await api('/api/chat', { method: 'POST', body: { nope: true } })
  return { pass: r.status === 400, detail: `HTTP ${r.status}` }
})

// ── F. Radar synopsis (Haiku 5.5, low effort) ───────────────────────────────
await step('F1', 'Radar page renders AI synopses (not the fallback text)', async () => {
  const r = await api('/dashboard/radar')
  const fallbacks = (r.text.match(/activity with \d+ items tracked\./g) ?? []).length
  return { pass: r.status === 200 && fallbacks === 0, detail: `HTTP ${r.status}, ${(r.ms / 1000).toFixed(1)}s, fallback synopses: ${fallbacks}` }
})

// ── G. Source doctor (explanations via Haiku 5.5) ───────────────────────────
await step('G1', 'Source doctor runs and returns a report', async () => {
  const r = await api('/api/sources/doctor', { method: 'POST' })
  const report = r.json?.report
  const findings = JSON.stringify(report ?? {})
  const explained = (findings.match(/"explanation":"/g) ?? []).length
  return { pass: r.status === 200 && !!report, detail: `HTTP ${r.status}, ${(r.ms / 1000).toFixed(1)}s, AI explanations: ${explained}` }
})

// ── H. Themes ────────────────────────────────────────────────────────────────
await step('H1', 'Themes are aggregated and sorted by count', async () => {
  const r = await api('/api/themes')
  const t = r.json?.themes ?? []
  const sorted = t.every((x, i) => i === 0 || t[i - 1].count >= x.count)
  return { pass: r.status === 200 && t.length > 0 && sorted, detail: `${t.length} themes, top: ${t.slice(0, 3).map((x) => `${x.name}(${x.count})`).join(', ')}` }
})

// ── I. Input deletion ───────────────────────────────────────────────────────
const cited = newSignals.find((s) => s.evidence.some((e) => created.includes(e)))
const citedInput = cited?.evidence.find((e) => created.includes(e))
await step('I1', 'Deleting an input cited by a signal is blocked (409)', async () => {
  if (!citedInput) throw new Error('no UAT input is cited by a signal (see C3)')
  const r = await api(`/api/inputs/${citedInput}`, { method: 'DELETE' })
  return { pass: r.status === 409, detail: `HTTP ${r.status}` }
})
await step('I2', 'Force delete removes it and strips it from signal evidence', async () => {
  const r = await api(`/api/inputs/${citedInput}?force=true`, { method: 'DELETE' })
  const [gone] = await sql`SELECT count(*)::int AS n FROM inputs WHERE id = ${citedInput}`
  const [still] = await sql`SELECT count(*)::int AS n FROM signals WHERE evidence::jsonb @> ${JSON.stringify([citedInput])}::jsonb`
  return { pass: r.status === 200 && r.json?.strippedSignals >= 1 && gone.n === 0 && still.n === 0, detail: `HTTP ${r.status}, strippedSignals=${r.json?.strippedSignals}, input left=${gone.n}, signals still citing=${still.n}` }
})
await step('I3', 'Deleting an uncited input works (200)', async () => {
  const r = await api(`/api/inputs/${noiseId}`, { method: 'DELETE' })
  return { pass: r.status === 200 && r.json?.strippedSignals === 0, detail: `HTTP ${r.status}` }
})
await step('I4', 'Deleting a missing input returns 404', async () => {
  const r = await api('/api/inputs/00000000-0000-0000-0000-000000000000', { method: 'DELETE' })
  return { pass: r.status === 404, detail: `HTTP ${r.status}` }
})

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
