-- Weekly drops, edited by Carlos in /admin. draft = being worked on (never public). live = what customers get
-- once publish_at has passed. A future publish_at is a scheduled drop: no timer needed, it is worked out on each visit.
CREATE TABLE IF NOT EXISTS drops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  draft TEXT, live TEXT, publish_at INTEGER,
  rev INTEGER NOT NULL DEFAULT 1,           -- goes up on every save, so two open editors can't overwrite each other
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS drops_live ON drops (publish_at);

-- One row per publish, so any publish can be undone.
CREATE TABLE IF NOT EXISTS drop_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, drop_id INTEGER NOT NULL, at INTEGER NOT NULL,
  data TEXT NOT NULL, publish_at INTEGER NOT NULL, cast_before TEXT, undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS versions_drop ON drop_versions (drop_id, id);

-- The Confused Cast. name_key is unique, so the same flavor can't be added twice. drop_id = the drop that introduced it;
-- it stays hidden until that drop is out.
CREATE TABLE IF NOT EXISTS flavors (
  no INTEGER PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE, aka TEXT, month TEXT, build TEXT NOT NULL,
  field TEXT, ink TEXT, photo TEXT, allergens TEXT NOT NULL DEFAULT '[]', drop_id INTEGER, created_at INTEGER NOT NULL, blurb TEXT
);
INSERT OR IGNORE INTO flavors (no, name, name_key, aka, month, build, field, ink, photo, allergens, created_at) VALUES
(1, 'Say Cheese', 'saycheese', 'Strawberry cheesecake', 'Sep', '["Cream cheese glaze", "Strawberry jam compote", "Graham crumble"]', '#ff8fb1', '#3a0d1c', 'cheesecake', '[]', 0),
(2, 'Jam Session', 'jamsession', 'PB&J', 'Sep', '["Peanut butter frosting", "A dollop of real jelly", "Crushed salted peanuts"]', '#8c3bff', '#fff', 'pbj', '["Peanuts"]', 0),
(3, 'Upper Crust', 'uppercrust', 'Apple pie', 'Oct', '["Spiced glaze", "Apple preserves", "Graham streusel"]', '#c8e34a', '#1d2405', 'applepie', '[]', 0),
(4, 'Fall Damage', 'falldamage', 'Pumpkin spice', 'Oct', '["Pumpkin in the dough", "Pumpkin spice filling", "Caramel glaze", "Pecans"]', '#ff7a1a', '#2a1205', 'pumpkin', '["Tree nuts"]', 0),
(5, 'Sunset Strip', 'sunsetstrip', 'Orange creamsicle', 'Oct', '["Orange zest dough", "White vanilla frosting", "Orange drizzle"]', '#ffb21f', '#2a1a00', 'creamsicle', '[]', 0),
(6, 'Black Cat S’mores', 'blackcatsmores', '', 'Oct', '["Black cocoa dough", "Chocolate ganache", "Torched marshmallows", "Graham crumble"]', '#16c7d4', '#04262a', 'blackcat', '[]', 0),
(7, 'The King', 'king', 'Peanut butter & banana', 'Nov', '["Caramelized banana jam", "Peanut butter frosting", "Salty peanuts"]', '#ffe14d', '#2b2300', 'elvis', '["Peanuts"]', 0),
(8, 'Cast Away', 'castaway', 'Toasted coconut', 'Nov', '["White snow frosting", "Toasted coconut"]', '#e9f6ff', '#06324a', 'castaway', '["Tree nuts"]', 0),
(9, 'Pecanfused', 'pecanfused', 'Pecan pie', 'Nov', '["Pecan pie topping", "Candied pecans"]', '#3a1d12', '#ffd9a8', 'pecan', '["Tree nuts"]', 0),
(10, 'MilkRun', 'milkrun', 'Cookies & cream', 'Dec', '["Cream cheese frosting", "Crushed chocolate sandwich cookies"]', '#f2f2ee', '#141414', 'milkrun', '[]', 0),
(11, 'Mug Shot', 'mugshot', 'Hot cocoa', 'Dec', '["Whipped chocolate ganache", "Torched mini marshmallows", "A mini candy cane handle"]', '#5a2812', '#fff1e3', 'mugshot', '[]', 0),
(12, 'Snapback', 'snapback', 'Gingerbread', 'Dec', '["Gingerbread cream cheese frosting", "Gingersnap crunch"]', '#8a4a22', '#fff1e3', 'snapback', '[]', 0);
UPDATE flavors SET blurb = 'Tangy cream cheese frosting loaded with crushed chocolate sandwich cookies.' WHERE no = 10;

-- Uploaded photos, already cropped and shrunk in the browser (base64 JPEG).
CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL, label TEXT, created_at INTEGER NOT NULL);

-- Orders remember which drop they came from and the prices on that day.
ALTER TABLE orders ADD COLUMN drop_id INTEGER;
ALTER TABLE orders ADD COLUMN prices TEXT;
CREATE INDEX IF NOT EXISTS orders_drop ON orders (drop_id);
