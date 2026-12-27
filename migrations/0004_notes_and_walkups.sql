-- What the customer typed under "Special instructions" on the order form.
ALTER TABLE orders ADD COLUMN customer_note TEXT;
-- Walk-up sales: which set-aside rolls the sale used, as JSON [[holdId, flavor, og], ...], so canceling puts them back.
ALTER TABLE orders ADD COLUMN from_holds TEXT;
