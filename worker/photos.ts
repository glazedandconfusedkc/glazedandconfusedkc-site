import type { Env } from './env'
import { json } from './util'

/** Uploaded photos arrive already cropped to 4:5 and shrunk by the editor. Re-drawing them there also strips location data. */
export async function savePhoto(req: Request, env: Env): Promise<Response> {
  const b = (await req.json().catch(() => ({}))) as { data?: string; label?: string }
  const data = String(b.data ?? '')
  // /9j/ is how every JPEG starts in base64
  if (!data.startsWith('/9j/') || !/^[A-Za-z0-9+/]+=*$/.test(data.slice(0, 400)) || !/^[A-Za-z0-9+/]*=*$/.test(data.slice(-400))) return json({ ok: false, error: 'That file isn\'t a photo I can use. Try a normal photo from your camera roll.' }, 400)
  if (data.length > 1_500_000) return json({ ok: false, error: 'That photo is too big. Try again, or pick another one.' }, 400)
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  await env.DB.prepare('INSERT INTO photos (id, type, data, label, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, 'image/jpeg', data, String(b.label ?? '').replace(/[<>]/g, '').slice(0, 60), Date.now()).run()
  return json({ ok: true, path: `/photos/${id}` })
}

export async function sendPhoto(env: Env, id: string): Promise<Response> {
  const r = /^[a-z0-9]{8,40}$/.test(id) ? await env.DB.prepare('SELECT type, data FROM photos WHERE id = ?').bind(id).first<{ type: string; data: string }>() : null
  if (!r) return new Response('Not found', { status: 404 })
  // A photo never changes once saved (a new crop gets a new address), so browsers can keep it.
  return new Response(Buffer.from(r.data, 'base64'), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } })
}
