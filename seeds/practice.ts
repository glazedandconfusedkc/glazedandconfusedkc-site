// Prints the SQL for a PRACTICE week on the test site. Never run this on the real database.
import { emptyDrop } from '../shared/week'
const spots = [{ where: "Lee's Summit", when: '9:30 a.m.' }, { where: 'Downtown KC', when: 'after 11 a.m.' }]
const d = { ...emptyDrop(), flavorNo: 10, name: 'MilkRun', aka: 'Cookies & cream cinnamon roll', note: 'Back by request', blurb: 'Tangy cream cheese frosting loaded with crushed chocolate sandwich cookies.',
  build: ['Our OG dough', 'Cream cheese frosting', 'Crushed chocolate sandwich cookies'], photo: 'milkrun', allergensChecked: true,
  days: [{ date: '2026-12-30', preorderOnly: true, byText: true, stops: [], limits: { all: 24, flavor: null, og: null }, cutoff: '' }, { date: '2027-01-02', preorderOnly: false, byText: false, stops: spots, limits: { all: 40, flavor: null, og: null }, cutoff: '' }] }
const at = Date.UTC(2026, 11, 21, 18), j = JSON.stringify(d).replace(/'/g, "''")
console.log(`INSERT INTO drops (live, publish_at, created_at, updated_at) VALUES ('${j}', ${at}, ${at}, ${at}); INSERT INTO drop_versions (drop_id, at, data, publish_at) VALUES (last_insert_rowid(), ${at}, '${j}', ${at});`)
