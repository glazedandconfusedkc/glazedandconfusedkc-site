-- What the customer was last told by text ('confirmed' or 'canceled'), so a forgotten text stays on the to-do list.
ALTER TABLE orders ADD COLUMN told TEXT;
UPDATE orders SET told = status WHERE status IN ('confirmed', 'canceled');
-- What they had paid when it was marked paid. If extra icing changes the total later, the difference shows as still owed.
ALTER TABLE orders ADD COLUMN paid_amount INTEGER;
