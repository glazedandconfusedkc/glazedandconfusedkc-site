// =====================================================================
// THIS WEEK: the one file that changes each bake week.
// The website AND the order server both read this file, so prices and
// bake days can never disagree between the page and the order check.
//
// All times are Kansas City local time ("YYYY-MM-DD HH:MM"). Daylight
// saving time is handled automatically (see shared/time.ts).
//
// What lives here: flavor content, photos, colors, bake days, pickup stops,
// default production limits, announce/end times.
// What does NOT live here: day-to-day inventory switches (open/close ordering,
// sold out, changing a limit mid-week). Carlos changes those in /admin with
// no code edit; /admin settings override the defaults below.
// =====================================================================

export type Stop = { id: string; where: string; when: string }
export type BakeDay = {
  id: string            // short code, never reuse within a week: 'wed', 'sat'
  date: string          // 'YYYY-MM-DD'
  label: string         // shown to customers: 'Sat, Dec 26'
  note: string          // one line under the day
  preorderOnly: boolean
  stops: Stop[]         // pickup choices for this day
  cutoff: string        // optional pre-order deadline 'YYYY-MM-DD HH:MM'; '' = none
}

// ROLL LIMITS, BY EXACT DATE. They can't carry into another week: change a bake day's date and its limit is gone.
// A bake day with no limit here stays CLOSED until Carlos sets one here or in /admin. Never copy last week's numbers.
//   all = every roll that day.  flavor / og = optional separate limits.
// History: MilkRun week was all 36 on Wed Dec 23 and all 60 on Sat Dec 26, 2026. Those were for that week only.
export type DayLimit = { all?: number; flavor?: number; og?: number }
export const limits: Record<string, DayLimit> = {
  '2026-12-30': { all: 24 },      // PRACTICE number for the test site
  '2027-01-02': { all: 40 },      // PRACTICE number for the test site
}

export const week = {
  // PRACTICE WEEK for the test site, Dec 21 to Jan 2. These bake days are made up. While this is true the real
  // website refuses every order, no matter what. Set to false when Carlos confirms the launch week.
  practice: true as boolean,
  flavor: {
    no: 10,                       // MilkRun is back (it first dropped as No. 10)
    name: 'MilkRun',
    aka: 'Cookies & cream cinnamon roll',
    note: 'Back by request',      // optional; '' for a brand-new flavor
    photo: 'milkrun',             // file img/<photo>_fr.webp
    blurb: 'Tangy cream cheese frosting loaded with crushed chocolate sandwich cookies.',
    accent: '#1d1a17',            // this week's color (cookies & cream = near-black)
    accentInk: '#fbf4e8',         // text color on top of the accent
    build: ['Our OG dough', 'Cream cheese frosting', 'Crushed chocolate sandwich cookies'],
  },
  announce: '2026-12-21 12:00',   // flavor goes live on the site
  ends: '2027-01-02 15:00',       // after the last pickup; site flips to "coming soon"
  bakeDays: [
    {
      id: 'wed', date: '2026-12-30', label: 'Wed, Dec 30', note: 'Pre-order only. Spot and time by text.',
      preorderOnly: true,
      stops: [{ id: 'text', where: 'Pickup spot by text', when: 'Time set by text' }],
      cutoff: '',
    },
    {
      id: 'sat', date: '2027-01-02', label: 'Sat, Jan 2', note: "Lee's Summit 9:30 a.m. or Downtown KC after 11 a.m.",
      preorderOnly: false,
      stops: [
        { id: 'ls', where: "Lee's Summit", when: '9:30 a.m.' },
        { id: 'dt', where: 'Downtown KC', when: 'after 11 a.m.' },
      ],
      cutoff: '',
    },
  ] as BakeDay[],
  lowAt: 6,                       // show "Only N left" at this many or fewer
  allergens: 'Wheat, milk, eggs, soy',
}

export const prices = {
  flavor: { one: 6, six: 32, twelve: 60 },
  og: { one: 5, six: 25, twelve: 48 },
}
// Mixed box: even split only (3 OG + 3 Confused, or 6 + 6).
export const mixed = { six: 29, twelve: 54 }
export const maxPerItem = 48

export const contact = {
  phone: '(816) 366-8318',
  tel: '+18163668318',
  email: 'glazedandconfusedkc@gmail.com',
  instagram: 'glazedandconfused.kc',
  instagramUrl: 'https://www.instagram.com/glazedandconfused.kc/',
  facebookUrl: 'https://www.facebook.com/profile.php?id=61595462633655',
}

// Founder section. When the portrait is ready, add img/carlos.webp and set portrait: 'img/carlos.webp'.
export const founder = { portrait: '', portraitAlt: 'Carlos Perez, chef and founder of Glazed & Confused KC' }

// Web3Forms public access key (designed to be public; used ONLY as a browser fallback if our
// order server can't be reached, so an order is never silently lost).
export const web3formsKey = 'e91a8455-fa63-4fc6-a707-c33f9ef72cc3'
