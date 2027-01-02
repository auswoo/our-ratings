-- Categories (Jan 2027): existing entries are burritos. The API also
-- runs this automatically on the first write after deploy, so running it
-- by hand is optional; a duplicate-column error just means it is done.
ALTER TABLE entries ADD COLUMN category TEXT NOT NULL DEFAULT 'burrito';
