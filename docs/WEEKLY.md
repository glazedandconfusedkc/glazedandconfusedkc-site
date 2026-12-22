# Weekly update (about 5 minutes)

## Every bake week: edit ONE file, `shared/week.ts`
The website and the order server both read it, so prices and days can never disagree.

| What | Where in `shared/week.ts` |
|---|---|
| Flavor name, nickname, description, toppings | `flavor.name`, `flavor.aka`, `flavor.blurb`, `flavor.build` |
| "Back by request" style line | `flavor.note` ('' for a brand-new flavor) |
| Photo | put `site/public/img/<name>_fr.webp` (880x1100), set `flavor.photo` to `<name>` and add it to `site/src/photos.ts` |
| Accent color + text color on it | `flavor.accent`, `flavor.accentInk` |
| When the flavor appears / disappears | `announce`, `ends` (Kansas City time, `'YYYY-MM-DD HH:MM'`, daylight saving handled) |
| Bake days, pickup stops and times | `bakeDays` (each day: `id`, `date`, `label`, `note`, `stops`) |
| Default production limit per day | `bakeDays[].limit` (rolls; `null` = no limit) |
| Pre-order deadline (optional) | `bakeDays[].cutoff`, e.g. `'2026-12-22 20:00'`, or `''` |
| Prices | `prices`, `mixed` |

Then: commit to the branch. The site rebuilds itself in about a minute.
Preview early on the TEST site by adding `?live=1` to the address (ignored on the real domain).

## When a flavor joins the Confused Cast
Add it to `shared/flavors.ts` (same shape as the others). Hearts start counting automatically.

## During the week: no code, use /admin
- Turn all ordering on/off.
- Per bake day: open/close, roll limit, flavor-only limit, flavor sold out, OG sold out, deadline.
- Changes show on the site within a minute.
- Admin overrides are per week (keyed by `announce`), so a new week starts clean from `shared/week.ts`.

## How inventory works (automatic counting, manual limits)
Rolls left = your limit minus all rolls in orders that are not canceled. Canceling an order puts its rolls back.
The site only shows "Only N left" at 6 or fewer, and "Sold out" at 0. Test orders never count.
Walk-up sales are not counted: if you sell walk-ups, lower the limit in /admin or mark sold out.
