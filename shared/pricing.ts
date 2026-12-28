import type { Prices, Tier } from './week'

/** Straight bundles for one product: dozens, then half dozens, then singles. */
export const cost = (q: number, p: Tier) => Math.floor(q / 12) * p.twelve + Math.floor((q % 12) / 6) * p.six + (q % 6) * p.one

/** Extra icing, per roll. On the side is free. Carlos adds it to the order when he confirms. */
export const EXTRA_ICING = 1

export type Price = { total: number; mixedDozens: number; mixedHalfDozens: number }

/** A week when the flavor costs the same as The OG: any mix of rolls counts together (4 + 2 is six), and mixed box prices don't apply. */
export const onePrice = ({ flavor, og }: Prices) => flavor.one === og.one && flavor.six === og.six && flavor.twelve === og.twelve

/** Cheapest valid total for f flavor rolls + o OG rolls, using even-split mixed boxes (6+6, 3+3) when they help. */
export function bestPrice(f: number, o: number, prices: Prices): Price {
  const { mixed } = prices
  if (onePrice(prices)) return { total: cost(f + o, prices.og), mixedDozens: 0, mixedHalfDozens: 0 }
  let best: Price = { total: cost(f, prices.flavor) + cost(o, prices.og), mixedDozens: 0, mixedHalfDozens: 0 }
  const both = Math.min(f, o)
  for (let a = 0; a * 6 <= both; a++) {
    for (let b = 0; a * 6 + b * 3 <= both; b++) {
      const used = a * 6 + b * 3
      const total = a * mixed.twelve + b * mixed.six + cost(f - used, prices.flavor) + cost(o - used, prices.og)
      if (total < best.total) best = { total, mixedDozens: a, mixedHalfDozens: b }
    }
  }
  return best
}

export function mixedNote(p: Price): string {
  if (!p.mixedDozens && !p.mixedHalfDozens) return ''
  const parts = []
  if (p.mixedDozens) parts.push(`${p.mixedDozens} mixed dozen`)
  if (p.mixedHalfDozens) parts.push(`${p.mixedHalfDozens} mixed half dozen`)
  return `Mixed box price applied: ${parts.join(', ')}.`
}

/** The same deal for the customer, in words: which box they got and what it saves against buying the rolls separately. */
export function mixedDeal(f: number, o: number, prices: Prices): string {
  const p = bestPrice(f, o, prices), n = (k: number, w: string) => (k ? [k === 1 ? `Mixed ${w} box` : `${k} mixed ${w} boxes`] : [])
  const boxes = [...n(p.mixedDozens, 'dozen'), ...n(p.mixedHalfDozens, 'half dozen')]
  const apart = cost(f, prices.flavor) + cost(o, prices.og)
  return boxes.length ? `${boxes.join(' + ')}: you save $${apart - p.total} (normally $${apart}).` : ''
}

/** US phone -> 10 digits, or '' if not valid. */
export function normalizePhone(raw: string): string {
  const d = String(raw ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : ''
}
export const formatPhone = (d: string) => (d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d)
