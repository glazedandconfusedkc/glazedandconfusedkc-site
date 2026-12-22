// The page reads this week's details from shared/week.ts (the same file the order server checks).
// Nothing to edit here each week.
import { week as w, prices, mixed, contact, founder, web3formsKey } from '../../shared/week'
import { kcToUtc } from '../../shared/time'

export { prices, mixed, contact, founder, web3formsKey }

// Preview a week early with ?live=1, but never on the real domain (the order server also refuses it there).
function preview(): boolean {
  try {
    const prod = /(^|\.)glazedandconfusedkc\.com$/.test(location.hostname)
    return !prod && new URLSearchParams(location.search).get('live') === '1'
  } catch { return false }
}

function isLive(): boolean {
  if (preview()) return true
  const now = Date.now()
  return now >= kcToUtc(w.announce) && now <= kcToUtc(w.ends)
}

export const isPreview = preview()
export const week = {
  ...w.flavor,
  days: w.bakeDays,
  bakeDays: w.bakeDays,
  allergens: w.allergens,
  live: isLive(),
  // Stops shown when ordering is closed (all distinct non-text stops of the week).
  stops: w.bakeDays.flatMap((d) => d.stops).filter((s, i, a) => s.id !== 'text' && a.findIndex((x) => x.id === s.id) === i),
}
