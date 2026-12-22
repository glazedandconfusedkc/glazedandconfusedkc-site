// Shared tools for the local tests.
// Full local test run for the Glazed & Confused ordering system.
// Starts the real Worker locally (wrangler dev, local database, NO real emails or texts),
// runs every scenario, prints PASS/FAIL. Usage: npm run build && node tests/run.mjs
import { spawn, execSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const PORT = 8799
const BASE = `http://localhost:${PORT}`
const results = []
let n = 0
const check = (name, cond, detail = '') => { results.push({ name, ok: !!cond, detail }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${!cond && detail ? `  -> ${detail}` : ''}`) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function sql(command) {
  const out = execSync(`npx wrangler d1 execute gc-orders --local --json --command ${JSON.stringify(command)}`, { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }).toString()
  return JSON.parse(out)[0].results
}

export const DAY = { sat: '2027-01-02', wed: '2026-12-30' }, STOP = { ls: 'lee-s-summit-9-30-a-m', dt: 'downtown-kc-after-11-a-m' }
let proc
const stop = () => { try { process.kill(-proc.pid, 'SIGTERM') } catch { /* already gone */ } }
async function waitDown() { for (let i = 0; i < 40; i++) { try { await fetch(`${BASE}/api/availability`) } catch { return } await sleep(250) } }
async function start(mode, extra = []) {
  if (proc) { stop(); await waitDown() }
  proc = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--test-scheduled', '--var', `NOTIFY_MODE:${mode}`, ...extra], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
  for (let i = 0; i < 60; i++) {
    await sleep(500)
    try { if ((await fetch(`${BASE}/api/availability`)).ok) return } catch { /* not up yet */ }
  }
  throw new Error('wrangler dev did not start')
}

let ipCounter = 0
const freshIp = () => `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`
const key = () => `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
async function order(body, { ip = freshIp(), headers = {} } = {}) {
  const r = await fetch(`${BASE}/api/order`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers },
    body: JSON.stringify({ qtyFlavor: 0, qtyOg: 0, name: 'Alex Smith', phone: `(816) 555-${String(1000 + ++n).slice(-4)}`, idemKey: key(), startedAt: Date.now() - 10000, company: '', ...body, dayId: DAY[body.dayId ?? 'sat'] ?? body.dayId, stopId: STOP[body.stopId ?? 'ls'] ?? body.stopId }),
  })
  return { status: r.status, ...(await r.json()) }
}
const avail = async () => { const a = await (await fetch(`${BASE}/api/availability`)).json(); for (const d of a.days) d.id = Object.keys(DAY).find((k) => DAY[k] === d.id) ?? d.id; return a }

let cookie = ''
async function signIn() { cookie = ''; const r = await admin('/admin/login', { password: 'local-test-password' }); cookie = (r.headers.get('set-cookie') || '').split(';')[0]; return r }
const signOut = () => { cookie = '' }
async function api(path, body) { const r = await fetch(`${BASE}/admin/api/${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json', origin: BASE }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) } }
async function admin(path, form) {
  const r = await fetch(`${BASE}${path}`, {
    method: form ? 'POST' : 'GET', redirect: 'manual',
    headers: { cookie, ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: BASE } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  })
  return r
}
async function setDay(day, patch) {
  const f = { limit: '500', flavorLimit: '', ogLimit: '', cutoff: '', ...patch }, base = { drop: 1, day: DAY[day] ?? day }
  const sw = { ...base }; if (f.open !== false) sw.open = 'on'; for (const k of ['flavorSoldOut', 'ogSoldOut']) if (f[k]) sw[k] = 'on'
  await admin('/admin/switch', sw)
  return admin('/admin/day', { ...base, limit: f.limit, flavorLimit: f.flavorLimit, ogLimit: f.ogLimit, cutoff: f.cutoff })
}
const waitNotify = () => sleep(700)

/** Fresh local database with the practice week in it. */
function resetDb(seed = true) {
  const o = { stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } }
  rmSync('.wrangler/state', { recursive: true, force: true })
  execSync('npx wrangler d1 migrations apply gc-orders --local', o)
  if (seed) execSync('npx tsx seeds/practice.ts > .wrangler/seed.sql && npx wrangler d1 execute gc-orders --local --file .wrangler/seed.sql', { ...o, shell: true })
}
const say = async (path, form) => decodeURIComponent(((await admin(path, form)).headers.get('location') || '').split('flash=')[1] || '').split('#o')[0]
function finish() {
  stop()
  const bad = results.filter((r) => !r.ok)
  console.log(`\n${results.length - bad.length}/${results.length} passed`)
  process.exit(bad.length ? 1 : 0)
}
const crash = (e) => { console.error(e); if (proc) stop(); process.exit(1) }
export { BASE, check, sleep, sql, start, stop, order, avail, admin, api, setDay, signIn, signOut, waitNotify, resetDb, say, finish, crash, key, freshIp, cookie }
