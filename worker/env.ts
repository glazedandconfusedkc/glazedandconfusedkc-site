export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  EMAIL?: SendEmail                 // Cloudflare send_email binding (free to verified addresses)
  ENVIRONMENT: 'production' | 'test' | 'local'
  NOTIFY_MODE: 'live' | 'mock' | 'mock-fail-email' | 'mock-fail-sms' | 'mock-fail-both'
  NOTIFY_EMAIL_TO: string           // business Gmail (verified destination in Cloudflare Email Routing)
  NOTIFY_EMAIL_FROM: string         // e.g. orders@glazedandconfusedkc.com
  SITE_URL: string                  // e.g. https://glazedandconfusedkc.com
  SMS_STYLE?: 'full' | 'short'      // full = Carlos's 8-line format; short = fits one text credit
  // secrets (set with `wrangler secret put`, never in code)
  TEXTBELT_KEY?: string
  NOTIFY_SMS_TO?: string            // Carlos's phone for order texts
  ADMIN_PASSWORD?: string
  SESSION_SECRET?: string           // random string used to sign the admin login cookie
  HASH_SALT?: string                // random string used to hash IP addresses
}

export type SendEmail = { send(message: unknown): Promise<{ messageId?: string }> }
