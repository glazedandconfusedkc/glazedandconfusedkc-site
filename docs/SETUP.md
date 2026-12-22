# Setup: what Carlos does (in order)

Plain-English steps to go from "prepared" to "live." Nothing here costs money except step 6 (texts, prepaid).
Do these in order. Claude can walk you through each one on a call-style chat.

## 0. What's already done
- The V5.1 site plus the order server is on GitHub, branch `v5-ordering` (private repo). `main` and the live domain are untouched.
- All tests pass locally (see TEST-PLAN.md). No real emails or texts were sent.

## 1. Create the two databases (free) - Cloudflare dashboard
1. Cloudflare dashboard > Storage & Databases > D1 > Create.
2. Name `gc-orders-test`. Create a second one named `gc-orders`.
3. Copy each "Database ID" and paste them into `wrangler.toml` where it says `REPLACE_WITH_TEST_DB_ID` and `REPLACE_WITH_PROD_DB_ID` (or send them to Claude to do it).
4. Run the table setup once per database: Console tab of each database, paste the contents of `migrations/0001_init.sql`, Execute.

## 2. Connect the repo for the TEST site (free) - Workers & Pages > Create > Import a repository
- Repository: `glazedandconfusedkc/glazedandconfusedkc-site`, branch `v5-ordering`.
- Build command: `npm ci && npm --prefix site ci && npm run build`
- Deploy command: `npx wrangler deploy --env test`
- Result: a private-ish test address like `gc-site-test.<your-account>.workers.dev`. It does NOT touch glazedandconfusedkc.com.

## 3. Set the secrets (never in code) - Worker `gc-site-test` > Settings > Variables and Secrets > Add, type "Secret"
| Name | What to put |
|---|---|
| `ADMIN_PASSWORD` | A long password only you know (for /admin). Use a password manager. |
| `SESSION_SECRET` | Any long random string (Claude can generate one for you to paste). |
| `HASH_SALT` | Another long random string. |
| `TEXTBELT_KEY` | Only after step 6. |
| `NOTIFY_SMS_TO` | Your cell number for order texts, digits only, e.g. 8165551234. |

Repeat for the production Worker `gc-site` at launch.

## 4. Try the test site (still free, still no real messages)
- Notifications are in "mock" mode on the test site: orders are saved and you can see the email/text wording in the event log, but nothing is sent.
- Open `/admin` on the test address, sign in, place a few orders from your phone, mark them confirmed/paid, try sold out.

## 5. Turn on order emails (free) - needs your OK because it changes the domain's mail records
1. Cloudflare > your domain > Email > Email Routing > Enable. Cloudflare adds MX + TXT records.
   - Check first: if the domain receives email anywhere else today, tell Claude before enabling (it would replace those mail records).
2. Destination addresses > add `glazedandconfusedkc@gmail.com` > click the link Cloudflare emails you.
3. Then uncomment the `send_email` line under `[env.test]` in wrangler.toml and set `NOTIFY_MODE = "live"` for the test site, when you approve sending real test messages.

## 6. Turn on order texts (prepaid, about $3 for 50 texts) - needs your OK to buy
1. textbelt.com > buy the smallest pack. You get a key.
2. Add it as secret `TEXTBELT_KEY` (step 3). Never paste it in chat, code or GitHub.
3. When credit drops under 15 texts, the admin event log records a "low credit" warning.

## 7. Real test, then launch (needs your explicit approval)
1. With your OK: set the test site to `NOTIFY_MODE = "live"` and place one test order. You should get one email and one text.
2. Launch: connect the production Worker `gc-site` (same repo, branch you approve, deploy command `npx wrangler deploy --env production`), add the custom domain `glazedandconfusedkc.com` in the Worker's Settings > Domains & Routes.
3. Keep the old site files in `legacy/` until you're happy, then archive.

## If something breaks on launch day
- Turn ordering off in /admin (one button). The site still shows the flavor and tells people to text you.
- If the order server itself is down, the form automatically sends the order by Web3Forms email as a backup.
