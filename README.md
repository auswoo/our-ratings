# Our ratings

Public website. Anyone can view. Monkey and Tree rate together: every
entry is a burrito (Tortilla, Fillings, Salsa, Value) or a sandwich
(Bread, Fillings, Build, Value), each score out of 10, plus each
person's own Overall and optional item name (they may
order different things; each person labels only their own item, even
before rating, and labels are auto-standardized on save — trimmed,
title-cased, acronyms like BLT kept; place, date, photos, and
category are shared). Either person's passcode can add, edit, or
delete a joint entry. Rankings can be filtered by category.

## How it works

- `public/index.html` — the whole front end (no build step).
- `functions/api/` — Cloudflare Pages Functions:
  - `GET /api/entries` public list, `POST /api/entries` add (passcode)
  - `PUT` / `DELETE /api/entries/:id` edit or delete a joint entry
  - `GET /api/photo/:key` photo from KV
  - `GET /api/me` who a passcode belongs to
- Ratings live in a D1 database (`schema.sql`), photos in a KV namespace.
  Photos are compressed in the browser before upload.
- Passcodes are Cloudflare secrets (`PASSCODE_1`, `PASSCODE_2`), never in
  the repo. Rater names are the `NAME_1` / `NAME_2` vars in
  `wrangler.toml`. Failed passcodes are rate-limited per IP.

## Deploy (Cloudflare Pages, free tier)

1. Create a free Cloudflare account.
2. Create the storage:
   - `npx wrangler d1 create our-ratings`
   - `npx wrangler kv namespace create PHOTOS`
   - Put the returned IDs into `wrangler.toml`.
3. Create the tables:
   - `npx wrangler d1 execute our-ratings --remote --file=schema.sql`
4. Set the passcodes as secrets (each rater picks their own):
   - `npx wrangler pages secret put PASSCODE_1`
   - `npx wrangler pages secret put PASSCODE_2`
5. Deploy:
   - `npx wrangler pages deploy`
   - Or connect this repo in the Cloudflare dashboard (Workers & Pages →
     Create → Pages → Connect to Git), build output directory `public`,
     and add the D1/KV bindings + secrets in the project settings.
     Git-connected deploys then happen on every push.

The site lands at `https://our-ratings.pages.dev` (or a custom
domain if one is added later).
