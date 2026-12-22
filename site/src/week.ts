// This week's drop, as the page sees it. Carlos sets it in /admin; the server puts it inside the page.
// If the server can't answer, the page still opens with the brand, the Cast and "text us".
import { DEFAULT_PRICES, contact, founder, web3formsKey, type Week } from '../../shared/week'
import { starterCast, type CastFlavor } from '../../shared/flavors'
import { photos } from './photos'

export { contact, founder, web3formsKey }
export type SiteData = { dropId: number; live: boolean; week: Week | null; cast: CastFlavor[]; preview?: boolean }
declare global { interface Window { __gc?: SiteData | null } }

const d = window.__gc
export const dropId = d?.dropId ?? 0
/** Looking at an unpublished draft from /admin. Nothing can be ordered here. */
export const isPreview = d?.preview === true
/** True only on the real domain. Everywhere else is a test copy: no real backup emails, hidden from Google. */
export const isProdSite = /(^|\.)glazedandconfusedkc\.com$/.test(location.hostname)

export const cast: CastFlavor[] = d?.cast?.length ? d.cast : starterCast
const newest = cast[cast.length - 1]
const w = d?.week ?? null
export const prices = w?.prices ?? DEFAULT_PRICES
export const mixed = prices.mixed
export const photo = (key?: string) => (!key ? photos.logo : key.startsWith('/') ? key : photos[`${key}_fr`] ?? photos.logo)
export const ogPhoto = w?.ogPhoto ? photo(w.ogPhoto) : photos.og_fr
export const week = {
  ...(w?.flavor ?? { no: newest.no, name: newest.name, aka: newest.aka ?? '', note: '', photo: newest.photo ?? '', blurb: '', accent: newest.field, accentInk: newest.ink, build: newest.build }),
  days: w?.bakeDays ?? [],
  allergens: w?.allergens ?? [],
  live: !!w && d!.live,
  // Pickup spots shown while ordering is closed.
  stops: (w?.bakeDays ?? []).flatMap((x) => x.stops).filter((s, i, a) => s.id !== 'text' && a.findIndex((x) => x.id === s.id) === i),
}
