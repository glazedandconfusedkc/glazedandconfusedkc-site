import type { Env } from './env'

export const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  })

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function ipHash(req: Request, env: Env): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local'
  return (await sha256(`${env.HASH_SALT ?? 'gc-local'}|${ip}`)).slice(0, 32)
}

export async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Constant-time string compare. */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export async function logEvent(env: Env, kind: string, detail: unknown) {
  try {
    await env.DB.prepare('INSERT INTO events (at, kind, detail) VALUES (?, ?, ?)').bind(Date.now(), kind, typeof detail === 'string' ? detail : JSON.stringify(detail)).run()
  } catch { /* logging must never break ordering */ }
}

export const isProd = (env: Env) => env.ENVIRONMENT === 'production'

/** True if the request has no Origin header or comes from this same site. A bad or "null" Origin is refused. */
export function sameOrigin(req: Request): boolean {
  const o = req.headers.get('origin')
  if (!o) return true
  try { return new URL(o).host === new URL(req.url).host } catch { return false }
}
