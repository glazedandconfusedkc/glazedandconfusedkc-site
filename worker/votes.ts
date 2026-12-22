import type { Env } from './env'
import { publicCast, allFlavors } from './drops'
import { json, ipHash, sameOrigin } from './util'

/** Hearts on the Confused Cast. One vote per browser per flavor; a light per-connection cap stops obvious abuse. */
export async function vote(req: Request, env: Env): Promise<Response> {
  if (!sameOrigin(req)) return json({ ok: false }, 403)
  let b: { voter?: unknown; flavorNo?: unknown; on?: unknown }
  try { b = await req.json() } catch { return json({ ok: false }, 400) }
  const voter = typeof b.voter === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(b.voter) ? b.voter : ''
  const no = typeof b.flavorNo === 'number' ? b.flavorNo : NaN
  if (!voter || !Number.isInteger(no) || !(await publicCast(env)).some((f) => f.no === no)) return json({ ok: false }, 400)
  const ip = await ipHash(req, env)
  if (b.on === false) {
    await env.DB.prepare('DELETE FROM votes WHERE voter = ? AND flavor_no = ?').bind(voter, no).run()
    return json({ ok: true })
  }
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM votes WHERE ip_hash = ? AND created_at > ?').bind(ip, Date.now() - 3600 * 1000).first<{ n: number }>()
  if ((n?.n ?? 0) >= 40) return json({ ok: false, error: 'Too many votes from this connection. Try again later.' }, 429)
  await env.DB.prepare('INSERT OR IGNORE INTO votes (voter, flavor_no, created_at, ip_hash) VALUES (?, ?, ?, ?)').bind(voter, no, Date.now(), ip).run()
  return json({ ok: true })
}

export async function tally(env: Env) {
  const rows = await env.DB.prepare('SELECT flavor_no AS no, COUNT(*) AS votes, COUNT(DISTINCT ip_hash) AS connections FROM votes GROUP BY flavor_no ORDER BY votes DESC').all<{ no: number; votes: number; connections: number }>()
  const names = await allFlavors(env)
  return (rows.results ?? []).map((r) => ({ ...r, name: names.find((f) => f.no === r.no)?.name ?? `No. ${r.no}` }))
}
