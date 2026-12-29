// Push alerts to the dashboard app on Carlos's phone (standard Web Push: free, no outside service to sign up for).
// The signing keys are made here on first use and kept in the database, so nobody ever has to copy a secret.
// Rows that start with "push_" are left out of backups.
import type { Env } from './env'
import { logEvent, isProd } from './util'

const enc = new TextEncoder()
export const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length } return out }

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } }
export type Vapid = { publicKey: string; privateKey: JsonWebKey }
const MAX_DEVICES = 5

/** Only the real phone and browser push services, so a saved address can't point the server somewhere else. */
export function validSub(s: unknown): s is Sub {
  const x = s as Sub
  if (!x || typeof x.endpoint !== 'string' || x.endpoint.length > 600 || typeof x.keys?.p256dh !== 'string' || typeof x.keys?.auth !== 'string') return false
  try {
    const u = new URL(x.endpoint)
    return u.protocol === 'https:' && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname)
      && unb64(x.keys.p256dh).length === 65 && unb64(x.keys.auth).length === 16
  } catch { return false }
}

async function read<T>(env: Env, key: string): Promise<T | null> {
  const r = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>()
  return r ? (JSON.parse(r.value) as T) : null
}

export async function vapid(env: Env): Promise<Vapid> {
  const have = await read<Vapid>(env, 'push_vapid')
  if (have) return have
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const made: Vapid = { publicKey: b64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey }
  await env.DB.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('push_vapid', ?)").bind(JSON.stringify(made)).run()
  return (await read<Vapid>(env, 'push_vapid'))!
}

export const devices = async (env: Env) => (await read<Sub[]>(env, 'push_subs')) ?? []
const saveDevices = (env: Env, list: Sub[]) => env.DB.prepare("INSERT INTO settings (key, value) VALUES ('push_subs', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(list)).run()
export async function addDevice(env: Env, s: Sub) {
  const rest = (await devices(env)).filter((d) => d.endpoint !== s.endpoint)
  await saveDevices(env, [...rest, { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }].slice(-MAX_DEVICES))
}
export async function removeDevice(env: Env, endpoint: string) {
  await saveDevices(env, (await devices(env)).filter((d) => d.endpoint !== endpoint))
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8))
}

/** Lock the message so only that one phone can read it (RFC 8291, "aes128gcm"). */
export async function encrypt(sub: Sub, text: string): Promise<Uint8Array> {
  const theirs = unb64(sub.keys.p256dh), auth = unb64(sub.keys.auth)
  const mine = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const minePub = new Uint8Array((await crypto.subtle.exportKey('raw', mine.publicKey)) as ArrayBuffer)
  const theirKey = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey } as unknown as SubtleCryptoDeriveKeyAlgorithm, mine.privateKey, 256))
  const ikm = await hkdf(auth, shared, join(enc.encode('WebPush: info\0'), theirs, minePub), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0, minePub.length]), minePub, body)
}

/** Proof to Google/Apple/Mozilla that the message really comes from this website. */
export async function authHeader(v: Vapid, endpoint: string) {
  const part = (o: object) => b64(enc.encode(JSON.stringify(o)))
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:glazedandconfusedkc@gmail.com' })}`
  const key = await crypto.subtle.importKey('jwk', v.privateKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head))
  return `vapid t=${head}.${b64(sig)}, k=${v.publicKey}`
}

export type Note = { title: string; body: string; tag: string }

/** Send to every phone that turned alerts on. A phone that has uninstalled or blocked them is dropped. */
export async function pushAll(env: Env, note: Note) {
  const list = await devices(env)
  if (!list.length) return { sent: 0, failed: 0 }
  const v = await vapid(env)
  let sent = 0, failed = 0
  await Promise.all(list.map(async (d) => {
    try {
      const res = await fetch(d.endpoint, {
        method: 'POST', body: await encrypt(d, JSON.stringify(note)), signal: AbortSignal.timeout(15000),
        headers: { authorization: await authHeader(v, d.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
      })
      if (res.ok) { sent++; return }
      failed++
      if (res.status === 404 || res.status === 410) await removeDevice(env, d.endpoint)
      await logEvent(env, 'push_failed', { status: res.status })
    } catch (e) { failed++; await logEvent(env, 'push_failed', { error: String(e).slice(0, 200) }) }
  }))
  return { sent, failed }
}

/** A new order from the website. Best effort: email is still the backup, and nothing here can stop an order. */
export async function pushOrder(env: Env, id: number) {
  try {
    const o = await env.DB.prepare('SELECT order_no, name, flavor_name, qty_flavor, qty_og, total, bake_day_label, stop_where, stop_when, customer_note FROM orders WHERE id = ?').bind(id)
      .first<{ order_no: string; name: string; flavor_name: string; qty_flavor: number; qty_og: number; total: number; bake_day_label: string; stop_where: string; stop_when: string; customer_note: string | null }>()
    if (!o) return
    const what = [o.qty_flavor ? `${o.qty_flavor} ${o.flavor_name}` : '', o.qty_og ? `${o.qty_og} OG` : ''].filter(Boolean).join(' + ')
    await pushAll(env, {
      title: `${isProd(env) ? '' : 'TEST '}New order #${o.order_no}: $${o.total}`,
      body: `${o.name.slice(0, 30)}, ${what}\n${o.bake_day_label}, ${o.stop_where} ${o.stop_when}${o.customer_note ? '\nHas a note' : ''}`,
      tag: `order-${o.order_no}`,
    })
  } catch (e) { await logEvent(env, 'push_failed', { error: String(e).slice(0, 200) }) }
}

/** The small script the phone keeps, so an alert can show while the dashboard is closed. */
export const SERVICE_WORKER = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let n = {}
  try { n = e.data.json() } catch {}
  e.waitUntil(self.registration.showNotification(n.title || 'New order', { body: n.body || 'Open the dashboard to see it.', tag: n.tag, icon: '/admin-assets/icon-192.png', vibrate: [200, 100, 200] }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => new URL(c.url).pathname === '/admin')
    if (open) { await open.focus(); return open.navigate('/admin').catch(() => {}) }
    return self.clients.openWindow('/admin')
  })())
})
`
