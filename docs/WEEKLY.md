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
- Per bake day: open/close, separate limits for the flavor, The OG and all rolls together, sold-out boxes, deadline.
- Set rolls aside for coworkers, businesses and walk-ups. Release them any time.
- Add an order by hand (texted orders, backup emails).
- Changes show on the site within a minute.
- Admin overrides are per week (keyed by `announce`), so a new week starts clean from `shared/week.ts`.

## How inventory works (automatic counting, manual limits)
Rolls left = your limit, minus orders that aren't canceled, minus rolls you set aside.
- The flavor limit, the OG limit and the all-rolls limit all apply at once. An order must fit every one you filled in. Blank = no limit.
- Bake plan example, 26 MilkRun + 34 OG: flavor limit 26, OG limit 34, all rolls 60.
- Coworker with a name and number? Use "Add an order by hand". No name, just a count? Use "Set rolls aside". Never both, or it counts twice.
- Walk-ups: set aside what you want on the table. Selling them changes nothing online. Release them if you'd rather sell them online.
- The site shows "Only N left" at 6 or fewer and "Sold out" at 0. Orders marked TEST never count.
