-- Per-person items (Jan 2027): each half gets its own optional item,
-- backfilled from the old shared item so existing entries keep showing
-- it for both people. The API also runs this automatically on the first
-- write after deploy, so running it by hand is optional; a
-- duplicate-column error just means it is done (skip to the UPDATEs if
-- the columns exist but are still empty).
ALTER TABLE entries ADD COLUMN monkey_item TEXT NOT NULL DEFAULT '';
ALTER TABLE entries ADD COLUMN tree_item TEXT NOT NULL DEFAULT '';
UPDATE entries SET monkey_item = item WHERE monkey_item = '';
UPDATE entries SET tree_item = item WHERE tree_item = '';
