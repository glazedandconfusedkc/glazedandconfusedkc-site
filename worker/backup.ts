// Full backup and safe restore. The browser pulls and pushes small pieces, so it works on the free plan at any size.
import type { Env } from './env'
import { json, logEvent } from './util'

const TABLES: Record<string, { key: string; cols: string[]; page: number }> = {
  drops: { key: 'id', page: 50, cols: ['id', 'draft', 'live', 'publish_at', 'rev', 'created_at', 'updated_at'] },
  drop_versions: { key: 'id', page: 50, cols: ['id', 'drop_id', 'at', 'data', 'publish_at', 'cast_before', 'undone'] },
  flavors: { key: 'no', page: 200, cols: ['no', 'name', 'name_key', 'aka', 'month', 'build', 'field', 'ink', 'photo', 'allergens', 'drop_id', 'created_at', 'blurb'] },
  photos: { key: 'rowid', page: 2, cols: ['id', 'type', 'data', 'label', 'created_at'] },
  holds: { key: 'id', page: 200, cols: ['id', 'created_at', 'week_key', 'bake_day_id', 'kind', 'label', 'qty_flavor', 'qty_og', 'released_at'] },
  settings: { key: 'rowid', page: 200, cols: ['key', 'value'] },
  votes: { key: 'rowid', page: 500, cols: ['voter', 'flavor_no', 'created_at', 'ip_hash'] },
  orders: { key: 'id', page: 200, cols: ['id', 'order_no', 'idem_key', 'created_at', 'week_key', 'flavor_no', 'flavor_name', 'bake_day_id', 'bake_day_label', 'bake_date', 'stop_id', 'stop_where', 'stop_when', 'name', 'phone', 'qty_flavor', 'qty_og', 'rolls', 'total', 'price_note', 'status', 'paid', 'admin_note', 'email_status', 'email_attempts', 'email_claimed_at', 'email_error', 'email_sent_at', 'sms_status', 'sms_attempts', 'sms_claimed_at', 'sms_error', 'sms_sent_at', 'ip_hash', 'test', 'source', 'drop_id', 'prices', 'customer_note', 'from_holds', 'extra_icing', 'told', 'paid_amount'] },
}
export const TABLE_NAMES = Object.keys(TABLES)

export async function backupRows(env: Env, url: URL) {
  const name = url.searchParams.get('table') ?? '', t = Object.hasOwn(TABLES, name) ? TABLES[name] : null, after = Number(url.searchParams.get('after')) || 0
  if (!t) return json({ ok: true, tables: TABLE_NAMES })
  const rows = (await env.DB.prepare(`SELECT ${t.key} AS _k, ${t.cols.join(', ')} FROM ${name} WHERE ${t.key} > ?${name === 'settings' ? " AND key NOT LIKE 'push!_%' ESCAPE '!'" : ''} ORDER BY ${t.key} LIMIT ?`).bind(after, t.page).all<Record<string, unknown> & { _k: number }>()).results ?? []
  return json({ ok: true, next: rows.length === t.page ? rows[rows.length - 1]._k : null, rows: rows.map(({ _k, ...r }) => r) })
}

/** Adds rows that are missing. Anything already here wins, so a restore can't overwrite a newer order. */
export async function restoreRows(req: Request, env: Env) {
  const b = (await req.json().catch(() => null)) as { table?: string; rows?: Record<string, unknown>[] } | null
  const name = b?.table ?? '', t = Object.hasOwn(TABLES, name) ? TABLES[name] : null
  if (!t || !Array.isArray(b?.rows) || b.rows.length > 25) return json({ ok: false, error: 'That isn\'t a backup from this website.' }, 400)
  if (!b.rows.length) return json({ ok: true, added: 0 })
  const val = (v: unknown) => (v === undefined || v === null ? null : typeof v === 'number' || typeof v === 'string' ? v : JSON.stringify(v))
  const res = await env.DB.batch(b.rows.map((r) => env.DB.prepare(`INSERT OR IGNORE INTO ${name} (${t.cols.join(', ')}) VALUES (${t.cols.map(() => '?').join(', ')})`).bind(...t.cols.map((c) => val(r?.[c])))))
  const added = res.reduce((a, r) => a + (r.meta.changes ?? 0), 0)
  if (added) await logEvent(env, 'restored', { table: name, added })
  return json({ ok: true, added })
}
