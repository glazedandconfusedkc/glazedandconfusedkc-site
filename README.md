# Glazed & Confused KC website (V5.1 + ordering)

One Cloudflare Worker serves the V5.1 site and a small order server. Free plan.

- `site/` the approved V5.1 page (React + Vite). Photos and fonts are separate files in `site/public/`.
- `shared/` what a weekly drop is and its rules (`week.ts`), starter flavor list, pricing and Kansas City time helpers, used by the page AND the server.
- `worker/` order API, availability/inventory, notifications (email + text), admin page, retry timer.
- `migrations/` database tables.
- `tests/` automated tests. `docs/` setup, weekly update, test plan.
- `legacy/` the previous 5-page draft site, kept for reference.

Weekly update: Carlos does it at `/admin`. How it works: `docs/WEEKLY.md`. First-time setup: `docs/SETUP.md`.

Local run: `npm ci && npm --prefix site ci && npm run build && npm run db:local && npx wrangler dev --local`
(create a `.dev.vars` with ADMIN_PASSWORD, SESSION_SECRET, HASH_SALT; it is git-ignored).

Secrets are never stored in this repo.
