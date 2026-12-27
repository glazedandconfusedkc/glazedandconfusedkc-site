// THE CONFUSED CAST as of December 2026. The live list is in the database: new flavors join it by themselves when
// Carlos publishes them. This copy filled the database the first time, and is what the page shows if the server is down.
export type CastFlavor = {
  no: number
  name: string
  aka?: string
  month: string
  build: string[]
  field: string // card colour
  ink: string
  photo?: string // built-in key (img/<photo>_fr.webp) or an uploaded photo ('/photos/xxxx')
  note?: string
}

export const starterCast: CastFlavor[] = [
  { no: 1, name: 'Say Cheese', aka: 'Strawberry cheesecake', month: 'Sep', build: ['Cream cheese glaze', 'Strawberry jam compote', 'Graham crumble'], field: '#ff8fb1', ink: '#3a0d1c', photo: 'cheesecake' },
  { no: 2, name: 'Jam Session', aka: 'PB&J', month: 'Sep', build: ['Peanut butter frosting', 'A dollop of real jelly', 'Crushed salted peanuts'], field: '#8c3bff', ink: '#fff', photo: 'pbj', note: 'Crowd favorite' },
  { no: 3, name: 'Upper Crust', aka: 'Apple pie', month: 'Oct', build: ['Spiced glaze', 'Apple preserves', 'Graham streusel'], field: '#c8e34a', ink: '#1d2405', photo: 'applepie' },
  { no: 4, name: 'Fall Damage', aka: 'Pumpkin spice', month: 'Oct', build: ['Pumpkin in the dough', 'Pumpkin spice filling', 'Caramel glaze', 'Pecans'], field: '#ff7a1a', ink: '#2a1205', photo: 'pumpkin' },
  { no: 5, name: 'Sunset Strip', aka: 'Orange creamsicle', month: 'Oct', build: ['Orange zest dough', 'White vanilla frosting', 'Orange drizzle'], field: '#ffb21f', ink: '#2a1a00', photo: 'creamsicle' },
  { no: 6, name: 'Black Cat', aka: 'S’mores', month: 'Oct', build: ['Black cocoa dough', 'Chocolate ganache', 'Torched marshmallows', 'Graham crumble'], field: '#16c7d4', ink: '#04262a', photo: 'blackcat' },
  { no: 7, name: 'The King', aka: 'Peanut butter & banana', month: 'Nov', build: ['Caramelized banana jam', 'Peanut butter frosting', 'Salty peanuts'], field: '#ffe14d', ink: '#2b2300', photo: 'elvis' },
  { no: 8, name: 'Cast Away', aka: 'Toasted coconut', month: 'Nov', build: ['White snow frosting', 'Toasted coconut'], field: '#e9f6ff', ink: '#06324a', photo: 'castaway' },
  { no: 9, name: 'Pecanfused', aka: 'Pecan pie', month: 'Nov', build: ['Pecan pie topping', 'Candied pecans'], field: '#3a1d12', ink: '#ffd9a8', photo: 'pecan' },
  { no: 10, name: 'MilkRun', aka: 'Cookies & cream', month: 'Dec', build: ['Cream cheese frosting', 'Crushed chocolate sandwich cookies'], field: '#f2f2ee', ink: '#141414', photo: 'milkrun' },
  { no: 11, name: 'Mug Shot', aka: 'Hot cocoa', month: 'Dec', build: ['Whipped chocolate ganache', 'Torched mini marshmallows', 'A mini candy cane handle'], field: '#5a2812', ink: '#fff1e3', photo: 'mugshot' },
  { no: 12, name: 'Snapback', aka: 'Gingerbread', month: 'Dec', build: ['Gingerbread cream cheese frosting', 'Gingersnap crunch'], field: '#8a4a22', ink: '#fff1e3', photo: 'snapback' },
]
