# Pre-launch test plan and results

Run locally on Dec 21, 2026 against the real Worker code (`wrangler dev`, local database).
Notifications ran in **mock mode**: the exact email and text were built and logged, but **nothing was sent**.

How to rerun: `npm run build && node tests/run.mjs` (server tests) and `npx tsx tests/unit.ts` (time, schedule, pricing).

## Results: server + API (105/105 passed)
```
PASS  Home page loads
PASS  SEO title + description + share image present
PASS  Security headers on site
PASS  Share image + favicon + robots served
PASS  Photos and fonts served as files
PASS  Unknown API path gives 404 JSON
PASS  Availability: live week, both days open
PASS  Default production limits come from shared/week.ts (Sat 60, Wed 36)
PASS  Price 1 flavor + 0 OG = $6
PASS  Price 0 flavor + 1 OG = $5
PASS  Price 3 flavor + 3 OG = $29
PASS  Price 6 flavor + 6 OG = $54
PASS  Price 6 flavor + 0 OG = $32
PASS  Price 0 flavor + 6 OG = $25
PASS  Price 12 flavor + 0 OG = $60
PASS  Price 0 flavor + 12 OG = $48
PASS  Price 4 flavor + 3 OG = $35
PASS  Price 7 flavor + 6 OG = $60
PASS  Price 9 flavor + 9 OG = $83
PASS  Client cannot set its own price (extra fields ignored)
PASS  Order number is 4 digits, sequential
PASS  Email notification produced (test mode, not sent)
PASS  SMS notification produced (test mode, not sent)
PASS  Email includes "#0013"
PASS  Email includes "Jamie Rivera"
PASS  Email includes "(816) 555-0042"
PASS  Email includes "3 x MilkRun"
PASS  Email includes "3 x The OG"
PASS  Email includes "Total rolls: 6"
PASS  Email includes "$29"
PASS  Email includes "Sat, Dec 26"
PASS  Email includes "Lee's Summit, 9:30 a.m."
PASS  Email includes "Submitted:"
PASS  Email includes "Awaiting confirmation"
      SMS text:
        G&C KC NEW ORDER #0013
        Customer: Jamie Rivera
        3 x MilkRun
        3 x The OG
        Total: 6 rolls - $29
        Pickup: Sat, Dec 26
        Lee's Summit - 9:30 a.m.
        Status: Awaiting confirmation
PASS  SMS has order # and name
PASS  SMS has no phone number (privacy)
PASS  SMS is plain ASCII
PASS  SMS fits in 2 text segments (164 chars)
PASS  Order record saved as pending, both notifications sent
PASS  Double tap (same form) returns same order, not a new one
PASS  Same phone + day + rolls within 15 min is treated as a repeat
PASS  Repeat submits send only ONE text
PASS  Same phone, different rolls = new order
PASS  Rejects zero rolls
PASS  Rejects more than 48 of one roll
PASS  Rejects negative quantity
PASS  Rejects fractional quantity
PASS  Rejects missing name
PASS  Rejects HTML in name
PASS  Rejects 9-digit phone
PASS  Rejects fake 555-0000-style area code (011)
PASS  Accepts +1 (816) 555-0199 format
PASS  Rejects unknown bake day
PASS  Rejects Saturday with no pickup spot
PASS  Rejects a Wednesday stop on Saturday
PASS  Wednesday works with its text-only stop
PASS  Spam trap: hidden field filled is rejected
PASS  Spam trap: form sent in under 2.5 seconds is rejected
PASS  Rejects orders posted from another website
PASS  Broken request gives a clear error, not a crash
PASS  Rate limit: 6th order from one connection in 10 min is blocked
PASS  Admin page requires a password
PASS  Customer CSV is not reachable without login
PASS  Admin page is no-index
PASS  Wrong password refused
PASS  Right password signs in with a secure cookie
PASS  Forged cookie refused
PASS  Dashboard shows orders grouped by day with totals
PASS  Admin changes from another website are blocked
PASS  Mark order confirmed + paid + note
PASS  Unknown status refused
PASS  CSV export has orders
PASS  CSV blocks spreadsheet formula tricks
PASS  Low stock shows "only N left" at 6 or fewer (8 left: hidden)
PASS  After 4 more: "Only 4 left" shown
PASS  Order bigger than what is left is refused with the count
PASS  Exactly filling the limit works, day then shows sold out
PASS  Sold-out day refuses orders
PASS  Other day still open
PASS  Canceling an order puts its rolls back
PASS  8 people order 3 rolls at once with 10 left: only 3 succeed, never oversold (3 ok)
PASS  Flavor marked sold out: flavor refused, OG still sells
PASS  Availability shows flavor sold out
PASS  Flavor-only limit enforced ("Only 2 MilkRun left")
PASS  Closed day refuses orders
PASS  Past order deadline refuses orders
PASS  Future deadline still accepts orders
PASS  Master switch OFF: availability closed and orders refused
PASS  Master switch back ON
PASS  Preview order on non-production site is saved as TEST
PASS  Vote counts once per browser per flavor
PASS  Vote for a flavor that does not exist is refused
PASS  Vote tally visible in admin
PASS  Text fails: order still saved and customer still sees success
PASS  Text fails: email still goes out (independent)
PASS  Email fails: text still goes out (independent)
PASS  Both fail: order still saved for the admin list
PASS  Admin shows a warning for failed notifications
PASS  Retry timer resends what failed once service is back
PASS  Retry did not re-send the email that already went out
PASS  Running the retry again sends nothing new
PASS  Stops retrying after 4 tries (no endless texts)
PASS  Admin "Resend text" button works
PASS  Admin login locks for 15 min after 5 wrong tries
PASS  Public JavaScript has no admin password or session secret
```

## Results: unit checks (15/15 passed)
```
PASS  Dec noon KC = 18:00 UTC (CST)
PASS  July noon KC = 17:00 UTC (CDT)
PASS  Day after spring-forward (Mar 9 2026) 9:00 = 14:00 UTC
PASS  Day after fall-back (Nov 2 2026) 9:00 = 15:00 UTC
PASS  Format shows KC time
PASS  Empty/invalid time is not a date
PASS  One minute before announce = before (ordering closed)
PASS  At announce = live
PASS  One minute after end = after (closes by itself)
PASS  Before announce: no day can be ordered
PASS  After Wednesday ends, Wed is closed but Sat stays open
PASS  Cheapest valid price for all 961 combinations (0-30 of each)
PASS  Mixed box only used with an even split available
PASS  Phone: accepts (816) 555-0123, 816.555.0123, +18165550123
PASS  Phone: rejects short, letters, 0/1 area codes
```

## Browser click-through (Chromium, desktop 1440px + phone 390px): passed
- Order form: empty submit shows 4 clear errors; 3 MilkRun + 3 OG shows $29 with the mixed-box note; sending shows "Order request sent, #00NN" and the "this is a request" wording; confirmation scrolls into view on phone.
- Re-sending the same form shows "We already had this order, so we didn't send it twice."
- With MilkRun marked sold out and Wednesday closed in /admin: MilkRun shows "Sold out for Sat, Dec 26" with + disabled; Wednesday shows "Closed" and can't be picked.
- Founder bio shows all restored lines. Hearts save to the shared tally.
- No console or page errors (security policy blocks nothing the page needs).
- /admin works on desktop and phone.

## Still to test on the TEST site (needs Carlos's setup + approval)
| Test | Why it can't run here |
|---|---|
| One real email to the business Gmail | Needs Email Routing enabled + Gmail verified (domain change, needs approval) |
| One real text to Carlos's phone | Needs a Textbelt key (purchase, needs approval) |
| Retry timer firing on its own every 5 minutes | Cron only runs on Cloudflare, not locally (tested by triggering it by hand) |
| Real phones (iPhone Safari, Android Chrome) | Tested in an emulated phone browser only |
| Lighthouse speed score on the real host | Local server isn't representative |

## Not covered on purpose
- Online card payment (not offered).
- Walk-up sales count against inventory only if Carlos lowers the limit by hand.
