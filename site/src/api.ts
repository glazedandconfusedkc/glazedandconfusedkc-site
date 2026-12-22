import { useEffect, useState } from 'react'
import { isPreview, web3formsKey } from './week'

export type DayAvail = { id: string; available: boolean; reason: string; left: number | null; flavorSoldOut: boolean; flavorLeft: number | null; ogSoldOut: boolean }
export type Avail = { phase: string; orderingOpen: boolean; days: DayAvail[] }

const headers = (): Record<string, string> => ({ 'content-type': 'application/json', ...(isPreview ? { 'x-gc-preview': '1' } : {}) })

export const newKey = () => {
  try { return crypto.randomUUID() } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}` }
}

/** Live availability from the order server; refreshes every minute. null = still loading or server unreachable. */
export function useAvailability() {
  const [avail, setAvail] = useState<Avail | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    const load = () => fetch('/api/availability', { headers: headers() })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: Avail) => { if (alive) { setAvail(d); setFailed(false) } })
      .catch(() => { if (alive) setFailed(true) })
    load()
    const t = setInterval(load, 60000)
    return () => { alive = false; clearInterval(t) }
  }, [])
  return { avail, failed }
}

export type OrderInput = { qtyFlavor: number; qtyOg: number; dayId: string; stopId: string; name: string; phone: string; idemKey: string; startedAt: number; company: string }
export type OrderResult =
  | { ok: true; orderNo: string; rolls: number; total: number; duplicate?: boolean; fallback?: boolean; test?: boolean }
  | { ok: false; error: string; field?: string; reason?: string }

/**
 * Send to our order server. If the server can't be reached at all (network down, outage), fall back to
 * Web3Forms so the request still reaches Carlos's inbox. A "no" from the server (sold out, bad phone)
 * is shown to the customer and never sent through the fallback.
 */
export async function sendOrder(o: OrderInput, summary: string): Promise<OrderResult> {
  try {
    const r = await fetch('/api/order', { method: 'POST', headers: headers(), body: JSON.stringify(o) })
    const data = await r.json().catch(() => null)
    if (data && typeof data.ok === 'boolean' && r.status < 500) return data as OrderResult
    throw new Error(`server ${r.status}`)
  } catch {
    if (isPreview) return { ok: false, error: 'The order server is not reachable (preview mode, no fallback).' }
    try {
      const r = await fetch('https://api.web3forms.com/submit', {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ access_key: web3formsKey, subject: `BACKUP order request from ${o.name} (order server was down)`, from_name: 'G&C KC website (backup)', name: o.name, phone: o.phone, message: summary, botcheck: '' }),
      })
      const d = await r.json().catch(() => ({}))
      if (d.success) return { ok: true, orderNo: '', rolls: o.qtyFlavor + o.qtyOg, total: 0, fallback: true }
    } catch { /* fall through */ }
    return { ok: false, error: "We couldn't send your order. Please text it to us instead." }
  }
}

export function sendVote(voter: string, flavorNo: number, on: boolean) {
  fetch('/api/vote', { method: 'POST', headers: headers(), body: JSON.stringify({ voter, flavorNo, on }) }).catch(() => { /* hearts still save on this device */ })
}
