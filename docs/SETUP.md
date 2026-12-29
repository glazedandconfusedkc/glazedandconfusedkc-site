# Setup: what Carlos does (in order)

Plain-English steps to go from "prepared" to "live." Nothing here costs money except step 6 (texts, prepaid).
Do these in order. Claude can walk you through each one on a call-style chat.

## 0. What's already done
- The V5.1 site plus the order server is on GitHub, branch `v5-ordering` (public repo: never put passwords or customer info in it). `main` and the live domain are untouched.
- All tests pass locally (see TEST-PLAN.md). No real emails or texts were sent.

## 1. Test database: DONE by Claude (Dec 21, 2026)
`gc-orders-test` exists on the free plan with all its tables and a practice week. The real one (`gc-orders`) gets made at launch: all three files in `migrations/`, never `seeds/`. It starts with no drop and ordering OFF.

## 2. Put up the TEST site (free) - Cloudflare dashboard > Workers & Pages > Create application
- Choose GitHub, repository `glazedandconfusedkc-site`.
- Project name: `gc-site-test` (exactly)
- Turn "Enable Preview builds" OFF.
- The first build uses `main` and fails, which is expected: `main` is the old site and has no build files. Then go to Settings > Builds > Production branch, pick `v5-ordering`, Save. "Retry build" keeps using `main`, so the next push to `v5-ordering` is what starts the right build.
- Production branch: `v5-ordering` ("production" here only means "the branch this TEST site follows")
- Build command: `npm ci && npm --prefix site ci && npm run build`
- Deploy command: `npx wrangler deploy --env test`
- Result: `https://gc-site-test.glazedandconfusedkc.workers.dev`. It does NOT touch glazedandconfusedkc.com.
- If the deploy command says plain `npx wrangler deploy`, fix it. The `--env test` part matters.

## 3. Set the secrets (never in code) - `gc-site-test` > Settings > Variables and Secrets > Add, type "Secret"
| Name | What to put |
|---|---|
| `ADMIN_PASSWORD` | A password for the TEST site only. Use a different one at launch. |
| `SESSION_SECRET` | A long random string from your password manager (40+ characters). |
| `HASH_SALT` | Another long random string. |

Later, only when texts are approved: `TEXTBELT_KEY` and `NOTIFY_SMS_TO` (your cell, 10 digits).
Without `ADMIN_PASSWORD` and `SESSION_SECRET`, /admin stays locked. The order form still works.

## 4. Try the test site (still free, still no real messages)
- Notifications are in "mock" mode on the test site: orders are saved and you can see the email/text wording in the event log, but nothing is sent.
- Open `/admin` on the test address, sign in, place a few orders from your phone, mark them confirmed/paid, try sold out.

## 5. Turn on order emails (free) - needs your OK because it changes the domain's mail records
1. Cloudflare > your domain > Email > Email Routing > Enable. Cloudflare adds MX + TXT records.
   - Check first: if the domain receives email anywhere else today, tell Claude before enabling (it would replace those mail records).
2. Destination addresses > add `glazedandconfusedkc@gmail.com` > click the link Cloudflare emails you.
3. Then uncomment the `send_email` line under `[env.test]` in wrangler.toml and set `NOTIFY_MODE = "live"` for the test site, when you approve sending real test messages.

## 6. Turn on order texts (prepaid, $3 pack) - needs your OK to buy
1. textbelt.com > smallest pack: $3 for 50 credits.
2. A credit is one PIECE of a text, not one text. The short text (Carlos's choice) is under 120 characters, so it should use
   1 credit: about 50 orders per $3 pack. The full 8-line format would use about 2 (`SMS_STYLE = "full"` in wrangler.toml).
3. Add the key as secret `TEXTBELT_KEY` (step 3). Never paste it in chat, code or GitHub.
4. /admin shows the credits left after each text and warns under 15. Undelivered texts still use credits.
   Credits expire after a year with no use.

## 7. Real test, then launch (needs your explicit approval)
0. Do the ChatGPT review BEFORE switching to live messages. Otherwise every review order texts you and uses credits. Messages from the test site start with TEST.
1. With your OK: set the test site to `NOTIFY_MODE = "live"` and place one test order. You should get one email and one text.
2. Launch: connect the production Worker `gc-site-production` (same repo, branch you approve, deploy command `npx wrangler deploy --env production`), add the custom domain `glazedandconfusedkc.com` in the Worker's Settings > Domains & Routes.
3. Keep the old site files in `legacy/` until you're happy, then archive.

## Real site (set up Dec 29, 2026)
Worker `gc-site-production` builds from branch `live` only, with database `gc-orders`. To update the real site, test on `v5-ordering` first, then run `git push origin v5-ordering:live`. Ordering starts off.

## If something breaks on launch day
- Turn ordering off in /admin (one button). The site still shows the flavor and tells people to text you.
- If the order server is down, the form retries, then emails you a BACKUP request. It is not an order and holds no rolls. Open /admin > "Add an order by hand", type it in with its code. It checks your limits and catches repeats.
