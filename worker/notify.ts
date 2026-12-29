import type { Env } from './env'
import { kcFormat } from '../shared/time'
import { formatPhone } from '../shared/pricing'
import { logEvent, esc, isProd } from './util'

export type OrderRow = {
  id: number; order_no: string; created_at: number; flavor_name: string
  bake_day_label: string; bake_date: string; stop_where: string; stop_when: string
  name: string; phone: string; qty_flavor: number; qty_og: number; rolls: number; total: number
  price_note: string | null; status: string; test: number; customer_note?: string | null
}

const statusLabel = (s: string) => ({ pending: 'Awaiting confirmation', confirmed: 'Confirmed', completed: 'Completed', canceled: 'Canceled' })[s] ?? s

/** Never let a text go past this many characters: Textbelt only splits texts up to 256 bytes. */
export const SMS_MAX = 250
const ascii = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').normalize('NFKD').replace(/[^\x0A\x20-\x7E]/g, '')

/** One-credit version (about 90 characters): same facts, tighter. Turned on with SMS_STYLE = "short". */
export function smsShort(o: OrderRow): string {
  const what = [o.qty_flavor ? `${o.qty_flavor} ${ascii(o.flavor_name).slice(0, 16)}` : '', o.qty_og ? `${o.qty_og} OG` : ''].filter(Boolean).join(' + ')
  const spot = /by text/i.test(o.stop_where) ? 'spot by text' : `${o.stop_where} ${o.stop_when}`
  // Everything but the name is fixed; the name gets whatever room is left in 120 characters.
  const head = `${o.test ? 'TEST ' : ''}G&C #${o.order_no} `
  const rest = ascii(`\n${what} = $${o.total}\n${o.bake_day_label}, ${spot}`)
  const status = `\nNeeds confirm${o.customer_note ? '. HAS A NOTE' : ''}`
  const room = Math.max(12, 120 - head.length - rest.length - status.length)
  const top = head + ascii(o.name).trim().slice(0, room)
  return top + rest.slice(0, 120 - top.length - status.length) + status   // the status line is never cut
}

/** Full SMS text (Carlos's format). Plain ASCII on purpose: one fancy character (like an em dash) roughly halves what fits. */
export function smsText(o: OrderRow): string {
  const lines = [
    `${o.test ? '[TEST] ' : ''}G&C KC NEW ORDER #${o.order_no}`,
    `Customer: ${ascii(o.name).slice(0, 30)}`,
    ...(o.qty_flavor ? [`${o.qty_flavor} x ${o.flavor_name}`] : []),
    ...(o.qty_og ? [`${o.qty_og} x The OG`] : []),
    `Total: ${o.rolls} roll${o.rolls === 1 ? '' : 's'} - $${o.total}`,
    `Pickup: ${o.bake_day_label}`,
    `${o.stop_where} - ${o.stop_when}`,
    `Status: ${statusLabel(o.status)}${o.customer_note ? '. HAS A NOTE' : ''}`,
  ]
  return ascii(lines.join('\n')).slice(0, SMS_MAX)
}

export function emailContent(o: OrderRow, env: Env) {
  const when = kcFormat(o.created_at)
  const items = [
    o.qty_flavor ? `${o.qty_flavor} x ${o.flavor_name}` : '',
    o.qty_og ? `${o.qty_og} x The OG` : '',
  ].filter(Boolean)
  const subject = `${o.test ? '[TEST] ' : ''}New order #${o.order_no} - ${o.name} - ${o.rolls} roll${o.rolls === 1 ? '' : 's'} - $${o.total} - ${o.bake_day_label}`
  const rows: [string, string][] = [
    ['Order ID', `#${o.order_no}`],
    ['Status', statusLabel(o.status)],
    ['Customer', o.name],
    ['Phone', formatPhone(o.phone)],
    ['Items', items.join(', ')],
    ...(o.customer_note ? [['Special instructions', o.customer_note] as [string, string]] : []),
    ['Total rolls', String(o.rolls)],
    ['Total price', `$${o.total}${o.price_note ? ` (${o.price_note})` : ''}`],
    ['Bake day', `${o.bake_day_label} (${o.bake_date})`],
    ['Pickup', `${o.stop_where}, ${o.stop_when}`],
    ['Submitted', when],
  ]
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
    `\n\nThis is an order REQUEST. Text the customer to confirm, then mark it confirmed in ${env.SITE_URL}/admin`
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#2a1209">
<h2 style="margin:0 0 12px">New order #${esc(o.order_no)}${o.test ? ' (TEST)' : ''}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#6b4a37;border-bottom:1px solid #eee"><b>${esc(k)}</b></td><td style="border-bottom:1px solid #eee">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin-top:16px">This is an order <b>request</b>. Text <a href="sms:+1${esc(o.phone)}">${esc(formatPhone(o.phone))}</a> to confirm, then mark it in <a href="${esc(env.SITE_URL)}/admin">the order list</a>.</p></div>`
  return { subject, text, html }
}

async function sendEmail(env: Env, o: OrderRow) {
  const { subject, text, html } = emailContent(o, env)
  if (env.NOTIFY_MODE !== 'live') {
    if (env.NOTIFY_MODE === 'mock-fail-email' || env.NOTIFY_MODE === 'mock-fail-both') throw new Error('Simulated email failure (test mode)')
    await logEvent(env, 'mock_email', { order: o.order_no, subject, text })
    return
  }
  if (!env.EMAIL) throw new Error('Email binding is not set up')
  await env.EMAIL.send({ from: { email: env.NOTIFY_EMAIL_FROM, name: 'G&C KC Orders' }, to: env.NOTIFY_EMAIL_TO, subject, text, html })
}

async function sendSms(env: Env, o: OrderRow) {
  const message = env.SMS_STYLE === 'short' ? smsShort(o) : smsText(o)
  if (env.NOTIFY_MODE !== 'live') {
    if (env.NOTIFY_MODE === 'mock-fail-sms' || env.NOTIFY_MODE === 'mock-fail-both') throw new Error('Simulated SMS failure (test mode)')
    await logEvent(env, 'mock_sms', { order: o.order_no, message, chars: message.length })
    return
  }
  if (!env.TEXTBELT_KEY || !env.NOTIFY_SMS_TO) throw new Error('SMS is not set up (missing key or phone)')
  const res = await fetch('https://textbelt.com/text', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: env.NOTIFY_SMS_TO, message, key: env.TEXTBELT_KEY }),
    signal: AbortSignal.timeout(15000),
  })
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; quotaRemaining?: number; textId?: string | number }
  if (!data.success) throw new Error(`Textbelt: ${data.error ?? `HTTP ${res.status}`}`)
  // "success" only means Textbelt accepted it. Keep the id so delivery can be checked at textbelt.com/status/<id>.
  try { await logEvent(env, 'sms_accepted', { order: o.order_no, textId: data.textId ?? null }) } catch { /* diagnostics only */ }
  // Remember the credit balance Textbelt reports, so /admin can show it. Never let this break a send that worked.
  if (typeof data.quotaRemaining === 'number') {
    try {
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('sms_credit', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify({ left: data.quotaRemaining, at: Date.now() })).run()
    } catch { /* display only */ }
  }
}

export const MAX_ATTEMPTS = 4
const STALE_MS = 5 * 60 * 1000

/**
 * Send one channel for one order, at most once. The UPDATE "claims" the send, so two copies of
 * this code (the order request and the retry timer) can never both send the same notification.
 */
async function deliver(env: Env, id: number, ch: 'email' | 'sms') {
  // Texts not set up (no key or phone): that's a choice, not a failure, so nothing to warn about or retry.
  if (ch === 'sms' && env.NOTIFY_MODE === 'live' && (!env.TEXTBELT_KEY || !env.NOTIFY_SMS_TO)) {
    await env.DB.prepare("UPDATE orders SET sms_status = 'none', sms_error = NULL WHERE id = ?").bind(id).run()
    return 'skipped'
  }
  const now = Date.now()
  const claim = await env.DB.prepare(
    `UPDATE orders SET ${ch}_status = 'sending', ${ch}_attempts = ${ch}_attempts + 1, ${ch}_claimed_at = ?
     WHERE id = ? AND ${ch}_attempts < ? AND (${ch}_status IN ('pending', 'failed') OR (${ch}_status = 'sending' AND ${ch}_claimed_at < ?))`,
  ).bind(now, id, MAX_ATTEMPTS, now - STALE_MS).run()
  if (claim.meta.changes !== 1) return 'skipped'
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<OrderRow>()
  if (!o) return 'skipped'
  if (!isProd(env)) o.test = 1   // anything sent from the test site says TEST
  try {
    await (ch === 'email' ? sendEmail(env, o) : sendSms(env, o))
    await env.DB.prepare(`UPDATE orders SET ${ch}_status = 'sent', ${ch}_sent_at = ?, ${ch}_error = NULL WHERE id = ?`).bind(Date.now(), id).run()
    return 'sent'
  } catch (e) {
    const msg = (e as Error).message?.slice(0, 300) ?? 'unknown error'
    await env.DB.prepare(`UPDATE orders SET ${ch}_status = 'failed', ${ch}_error = ? WHERE id = ?`).bind(msg, id).run()
    await logEvent(env, `${ch}_failed`, { order: o.order_no, error: msg })
    return 'failed'
  }
}

/** Email and SMS are attempted independently: one failing never stops the other. */
export async function notifyOrder(env: Env, id: number) {
  const [email, sms] = await Promise.allSettled([deliver(env, id, 'email'), deliver(env, id, 'sms')])
  return { email: email.status === 'fulfilled' ? email.value : 'failed', sms: sms.status === 'fulfilled' ? sms.value : 'failed' }
}

/** Retry timer (every 5 minutes): resend anything that failed or got stuck, up to MAX_ATTEMPTS. */
export async function retryPending(env: Env) {
  const cutoff = Date.now() - 60 * 1000
  const rows = await env.DB.prepare(
    `SELECT id FROM orders WHERE created_at < ? AND created_at > ? AND (
       (email_status IN ('pending','failed','sending') AND email_attempts < ?) OR
       (sms_status IN ('pending','failed','sending') AND sms_attempts < ?)) LIMIT 20`,
  ).bind(cutoff, Date.now() - 3 * 24 * 3600 * 1000, MAX_ATTEMPTS, MAX_ATTEMPTS).all<{ id: number }>()
  for (const r of rows.results ?? []) await notifyOrder(env, r.id)
  return (rows.results ?? []).length
}

/** Alerts that need Carlos: failed, or still not sent 10 minutes after the order. Any week, last 30 days. */
const STUCK = (ch: string) => `(${ch}_status = 'failed' OR (${ch}_status IN ('pending', 'sending') AND created_at < ?1))`
export async function needsAttention(env: Env) {
  const now = Date.now()
  return (await env.DB.prepare(
    `SELECT id, order_no, name, phone, bake_day_label, email_status, email_error, email_attempts, sms_status, sms_error, sms_attempts,
       ${STUCK('email')} AS email_bad, ${STUCK('sms')} AS sms_bad
     FROM orders WHERE created_at > ?2 AND (${STUCK('email')} OR ${STUCK('sms')}) ORDER BY id DESC LIMIT 50`,
  ).bind(now - 10 * 60 * 1000, now - 30 * 86400000).all<{
    id: number; order_no: string; name: string; phone: string; bake_day_label: string; email_bad: number; sms_bad: number
    email_status: string; email_error: string | null; email_attempts: number; sms_status: string; sms_error: string | null; sms_attempts: number
  }>()).results ?? []
}

/**
 * Admin "resend" button: one more try, even after the 4 automatic ones. Only a FAILED or stuck alert can be
 * resent. One that already went out, or is going out right now, is left alone, so a double tap sends once.
 */
export async function resend(env: Env, id: number, ch: 'email' | 'sms') {
  await env.DB.prepare(`UPDATE orders SET ${ch}_attempts = MIN(${ch}_attempts, ?) WHERE id = ? AND (${ch}_status IN ('failed', 'pending') OR (${ch}_status = 'sending' AND ${ch}_claimed_at < ?))`)
    .bind(MAX_ATTEMPTS - 1, id, Date.now() - STALE_MS).run()
  return deliver(env, id, ch)
}
