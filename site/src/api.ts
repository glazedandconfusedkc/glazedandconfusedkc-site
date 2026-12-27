import { useEffect, useState } from 'react'
import { isPreview, isProdSite, web3formsKey, week, dropId } from './week'

export type DayAvail = { id: string; available: boolean; reason: string; left: number | null; flavorSoldOut: boolean; flavorLeft: number | null; ogSoldOut: boolean; ogLeft: number | null; most: { all: number | null; flavor: number | null; og: number | null } }
export type Avail = { dropId: number; live: boolean; orderingOpen: boolean; days: DayAvail[] }

const headers = { 'content-type': 'application/json' }

export const newKey = () => {
  try { return crypto.randomUUID() } catch { return `${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}` }
}

/** Live availability from the order server; refreshes every minute. null = still loading or server unreachable. */
export function useAvailability() {
  const [avail, setAvail] = useState<Avail | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (isPreview) {
      const has = (d: (typeof week.days)[number]) => d.limits.all != null || (d.limits.flavor != null && d.limits.og != null)
      setAvail({ dropId, live: true, orderingOpen: true, days: week.days.map((d) => ({ id: d.id, available: has(d), reason: has(d) ? '' : 'not_open', left: null, flavorSoldOut: false, flavorLeft: null, ogSoldOut: false, ogLeft: null, most: { all: d.limits.all, flavor: d.limits.flavor, og: d.limits.og } })) })
      return
    }
    let alive = true
    const load = () => fetch('/api/availability', { headers })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Avail) => { if (alive) { setAvail(d); setFailed(false) } })
      .catch(() => { if (alive) setFailed(true) })
    load()
    const t = setInterval(load, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return { avail, failed }
}

export type OrderInput = { dropId: number; total: number; qtyFlavor: number; qtyOg: number; dayId: string; stopId: string; name: string; phone: string; note: string; idemKey: string; startedAt: number; company: string }
/** What the customer asked for, as the server saved it. */
export type Receipt = { flavorName: string; qtyFlavor: number; qtyOg: number; day: string; stopId: string; where: string; when: string }
export type OrderResult =
  | { ok: true; orderNo: string; rolls: number; total: number; receipt?: Receipt; duplicate?: boolean; fallback?: boolean; test?: boolean }
  | { ok: false; error: string; field?: string; reason?: string }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * 1. Send to the order server. If the answer gets lost (bad signal, brief outage), try again up to 2 more times
 *    with the SAME order key. The server saves each key once, so retrying can never create a second order.
 * 2. A real "no" from the server (sold out, limit, bad phone) is final. It never goes to the backup.
 * 3. Only if the server is still unreachable, email Carlos a backup REQUEST. It is not an order: no order number,
 *    no price promise, no rolls held. Carlos adds it in /admin, which checks the limits and spots repeats by code.
 *    Without a stock count loaded on this page we can't tell if anything is left, so we ask for a text instead.
 */
export async function sendOrder(o: OrderInput, summary: string, stockKnown: boolean): Promise<OrderResult> {
  if (isPreview) return { ok: false, error: 'This is a preview, so nothing was sent. The form works like this once you publish.' }
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await wait(attempt * 1500)
    try {
      const r = await fetch('/api/order', { method: 'POST', headers, body: JSON.stringify(o), signal: AbortSignal.timeout(10000) })
      const data = await r.json().catch(() => null)
      if (data && typeof data.ok === 'boolean' && r.status < 500) {
        // Our own retry finding the order we just saved isn't a customer repeat, so don't call it one.
        return (attempt && data.ok ? { ...data, duplicate: false } : data) as OrderResult
      }
    } catch { /* no answer: try again */ }
  }
  const textUs = "We couldn't send your order, so nothing is reserved yet. Please text it to us and Carlos will take care of you."
  if (!stockKnown) return { ok: false, error: textUs, reason: 'unreachable' }
  const sent: OrderResult = { ok: true, orderNo: '', rolls: o.qtyFlavor + o.qtyOg, total: 0, fallback: true }
  if (!isProdSite) return { ...sent, test: true }      // the test site never sends a real backup email
  const code = o.idemKey.slice(0, 8).toLowerCase()
  try {
    const r = await fetch('https://api.web3forms.com/submit', {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        access_key: web3formsKey, from_name: 'G&C KC website (backup)', botcheck: '',
        subject: `BACKUP request from ${o.name}: NOT counted in inventory yet (code ${code})`,
        name: o.name, phone: o.phone,
        message: `${summary}\n\nBackup code: ${code}\nThe order server didn't answer, so NO rolls are reserved.\nBefore you confirm: open /admin, "Add an order by hand", and type this in with the code. It checks what's left and tells you if the order was already saved.`,
      }),
    })
    if ((await r.json().catch(() => ({}))).success) return sent
  } catch { /* fall through */ }
  return { ok: false, error: textUs, reason: 'unreachable' }
}

export function sendVote(voter: string, flavorNo: number, on: boolean) {
  if (isPreview) return
  fetch('/api/vote', { method: 'POST', headers, body: JSON.stringify({ voter, flavorNo, on }) }).catch(() => { /* hearts still save on this device */ })
}
