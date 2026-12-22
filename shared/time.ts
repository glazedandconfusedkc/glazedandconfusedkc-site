// Kansas City time helpers. 'YYYY-MM-DD HH:MM' strings are read as America/Chicago local time,
// so the schedule stays right across daylight saving changes.
export const TZ = 'America/Chicago'

function offsetMs(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs))
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - utcMs
}

/** KC local 'YYYY-MM-DD HH:MM' (or 'YYYY-MM-DD') -> UTC milliseconds. NaN if empty/invalid. */
export function kcToUtc(local: string): number {
  if (!local) return NaN
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(local.trim())
  if (!m) return NaN
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0))
  let ms = guess - offsetMs(guess)
  const second = guess - offsetMs(ms)
  if (second !== ms) ms = second
  return ms
}

/** Human KC time for emails and admin: 'Mon, Dec 21, 7:45 PM CST'. */
export function kcFormat(utcMs: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(utcMs))
}

/** Today's date in Kansas City, 'YYYY-MM-DD'. */
export const kcDate = (utcMs: number) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(utcMs))
/** UTC -> 'YYYY-MM-DD HH:MM' in Kansas City. */
export const kcLocal = (utcMs: number) => new Date(utcMs + offsetMs(utcMs)).toISOString().slice(0, 16).replace('T', ' ')
