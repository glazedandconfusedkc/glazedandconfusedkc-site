# Pre-launch test plan and results

Run locally on Dec 21, 2026 against the real Worker code (`wrangler dev`, local database).
Notifications ran in **mock mode**: the exact email and text were built and logged, but **nothing was sent**.

How to rerun: `npm run build && npm test`.

## Results: server + API (137/137 passed)
```
PASS  Home page loads
PASS  SEO title + description + share image present
PASS  Security headers on site
PASS  Share image + favicon + robots served
PASS  Photos and fonts served as files
PASS  Unknown API path gives 404 JSON
PASS  Availability: live week, both days open
PASS  Limit written for that exact date is enforced (Sat practice limit 40)
PASS  Another Saturday's limit, orders, set-aside rolls and sold-out box have no effect
PASS  A day with NO limit set is closed, never unlimited
PASS  Separate flavor + OG limits are enough to open a day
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
PASS  Email includes "#0014"
PASS  Email includes "Jamie Rivera"
PASS  Email includes "(816) 555-0042"
PASS  Email includes "3 x MilkRun"
PASS  Email includes "3 x The OG"
PASS  Email includes "Total rolls: 6"
PASS  Email includes "$29"
PASS  Email includes "Sat, Jan 2"
PASS  Email includes "Lee's Summit, 9:30 a.m."
PASS  Email includes "Submitted:"
PASS  Email includes "Awaiting confirmation"
      SMS text:
        TEST G&C #0014 Jamie Rivera
        3 MilkRun + 3 OG = $29
        Sat, Jan 2, Lee's Summit 9:30 a.m.
        Needs confirm
PASS  SMS has order # and name
PASS  SMS has no phone number (privacy)
PASS  SMS is plain ASCII
PASS  SMS fits in 2 text segments (99 chars)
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
PASS  OG has its own limit ("Only 3 of The OG left")
PASS  Page is told how many OG and flavor are left, separately
PASS  OG sold out by its own limit, flavor still sells
PASS  6 people order 2 flavor at once with 4 left: only 2 succeed
PASS  Same order sent 4 times at the same instant (different tabs) is saved once
PASS  16 of 20 rolls set aside: website shows only 4 left, 3 of them OG
PASS  Website cannot sell rolls that were set aside
PASS  Rush against set-aside rolls: only 2 of 5 orders fit, never oversold
PASS  Day shows sold out while rolls are set aside
PASS  Admin lists each set-aside group
PASS  Releasing the walk-up rolls puts 7 back on sale
PASS  Released rows are kept as history, not deleted
PASS  Setting aside more than is left warns "over your limit"
PASS  Setting aside zero rolls does nothing
PASS  Hand-added order cannot go past the limit either
PASS  Backup email order is added through the same limits and price
PASS  Same backup code typed twice is not counted twice
PASS  Same order typed again without the code is caught too
PASS  Server saved it but the customer never got the answer: backup code finds the real order
PASS  Hand-added order is marked and sends no alert
PASS  Hand-add needs a real phone
PASS  Set-aside and hand-add need the admin password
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
PASS  Resend then leaves exactly one text
PASS  Pressing Resend again after it went out sends nothing
PASS  Failed alert from an OLDER week still shows, with the reason and a Resend button
PASS  Triple-tapping Resend sends one text, not three
PASS  Fixed alerts leave the list
PASS  An alert stuck for 10+ minutes shows too
PASS  Admin "Resend text" button works
PASS  Admin login locks for 15 min after 5 wrong tries
PASS  Real site refuses practice bake days, even with the ordering switch on and the preview trick
PASS  Public JavaScript has no admin password or session secret
```

## Results: time, schedule, pricing (17/17 passed)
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
PASS  New date = no limit carried over = closed
PASS  Real site starts with ordering OFF until it is switched on
PASS  Cheapest valid price for all 961 combinations (0-30 of each)
PASS  Mixed box only used with an even split available
PASS  Phone: accepts (816) 555-0123, 816.555.0123, +18165550123
PASS  Phone: rejects short, letters, 0/1 area codes
```

## Results: backup path + texts, all network calls faked (16/16 passed)
```
PASS  Sold out is final: no retry, no backup email
PASS  Lost answer: retry uses the same key and gets the real order number
PASS  ...and no backup email goes out
PASS  Server down: 3 tries, then exactly one backup email
PASS  Backup result has no order number and no price
PASS  Backup email says not counted, no rolls reserved, and carries the code
PASS  Server down AND stock never loaded: no backup email, customer is asked to text
PASS  Server and backup both down: customer is told nothing is reserved
      typical full = 162 chars, longest full = 214; typical short = 93, longest short = 120
        G&C #0042 Alex Smith
        3 MilkRun + 3 OG = $29
        Sat, Dec 26, Lee's Summit 9:30 a.m.
        Needs confirm
PASS  Full text never passes 250 characters
PASS  Short text keeps name, order number, rolls, price, pickup and status, even at its longest
PASS  Short text always fits one 120-character piece
PASS  Emoji and curly quotes in a name cannot double the cost
PASS  Text goes only to Carlos and the credit balance is remembered
PASS  Text has the order number and name, no customer phone, no web link
PASS  Texts from the test site start with TEST
PASS  Out of credits: text marked failed with the reason, email still sent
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
- Walk-up sales count only when Carlos sets rolls aside in /admin.
- Exactly-once alerts can't be promised: if Textbelt or Cloudflare sends a message but its reply gets lost, the retry can send it again. Same order number, so it's easy to spot.
