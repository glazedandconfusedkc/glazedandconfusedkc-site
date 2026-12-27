-- How many $1 cups of extra icing Carlos agreed to. orders.total already includes them.
ALTER TABLE orders ADD COLUMN extra_icing INTEGER NOT NULL DEFAULT 0;
