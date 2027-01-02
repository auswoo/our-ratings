// Shared helpers for the Two Halves ratings API.
//
// Monkey and Tree rate separately: one entry, two halves, combined
// score once both are in. One shared passcode lives in the Cloudflare
// secret PASSCODE_1 — never in this repo. Tapping a character declares
// who is rating (honor system).

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function timingSafeEqual(a, b) {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const len = Math.max(ab.length, bb.length);
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0;
}

// Returns the rater's name if the passcode matches, otherwise null.
export function raterForPasscode(env, passcode) {
  if (!passcode || typeof passcode !== "string") return null;
  const raters = [
    { name: env.NAME_1 || "Tree", passcode: env.PASSCODE_1 },
    { name: env.NAME_2 || "Monkey", passcode: env.PASSCODE_2 },
  ];
  for (const r of raters) {
    if (r.passcode && timingSafeEqual(passcode, r.passcode)) return r.name;
  }
  return null;
}

const MAX_FAILED = 10;
const WINDOW_MS = 15 * 60 * 1000;

// Brute-force guard: too many failed passcodes from one IP in 15 minutes
// locks that IP out until the window passes.
export async function isLockedOut(env, ip) {
  const since = Date.now() - WINDOW_MS;
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM auth_attempts WHERE ip = ? AND ts > ?"
  ).bind(ip, since).first();
  return row && row.n >= MAX_FAILED;
}

export async function recordFailedAttempt(env, ip) {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO auth_attempts (ip, ts) VALUES (?, ?)")
    .bind(ip, now).run();
  // Occasional cleanup so the table stays tiny.
  if (Math.random() < 0.05) {
    await env.DB.prepare("DELETE FROM auth_attempts WHERE ts < ?")
      .bind(now - WINDOW_MS).run();
  }
}

// Authenticate a write request. Returns { rater } or { error: Response }.
export async function requireRater(request, env) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (await isLockedOut(env, ip)) {
    return { error: json({ error: "Too many wrong passcodes. Try again in 15 minutes." }, 429) };
  }
  const rater = raterForPasscode(env, request.headers.get("x-passcode"));
  if (!rater) {
    await recordFailedAttempt(env, ip);
    return { error: json({ error: "That passcode isn't right." }, 401) };
  }
  return { rater };
}

// Four score slots are shared by every category; only the labels change
// (burrito: Tortilla/Fillings/Salsa/Value, sandwich: Bread/Fillings/
// Build/Value), so existing scores keep their meaning per category.
const RATING_FIELDS = ["tortilla", "fillings", "salsa", "value"];
export const PEOPLE = ["monkey", "tree"];
export const CATEGORIES = ["burrito", "sandwich"];
export const normalizeCategory = (c) => CATEGORIES.includes(c) ? c : "burrito";

let categoryColumnReady = null;
// Entries predating categories have no category column yet. Add it on the
// first write after deploy (existing rows default to burrito) so shipping
// the code never depends on a separate manual migration step.
export function ensureCategoryColumn(env) {
  if (!categoryColumnReady) {
    categoryColumnReady = env.DB.prepare(
      "ALTER TABLE entries ADD COLUMN category TEXT NOT NULL DEFAULT 'burrito'"
    ).run().catch((err) => {
      if (!/duplicate column/i.test(String(err?.message || err))) {
        categoryColumnReady = null;
        throw err;
      }
    });
  }
  return categoryColumnReady;
}

let itemColumnsReady = null;
// Items used to be one shared column; now each half has its own optional
// item (Monkey and Tree may order different things). Add the per-person
// columns on the first write after deploy and backfill both from the old
// shared item so nothing is lost. Backfill only runs for a column that
// was just added, so an item someone later clears stays cleared.
export function ensureItemColumns(env) {
  if (!itemColumnsReady) {
    itemColumnsReady = (async () => {
      for (const person of PEOPLE) {
        let added = false;
        try {
          await env.DB.prepare(
            `ALTER TABLE entries ADD COLUMN ${person}_item TEXT NOT NULL DEFAULT ''`
          ).run();
          added = true;
        } catch (err) {
          if (!/duplicate column/i.test(String(err?.message || err))) throw err;
        }
        if (added) {
          await env.DB.prepare(
            `UPDATE entries SET ${person}_item = item WHERE ${person}_item = ''`
          ).run();
        }
      }
    })().catch((err) => {
      itemColumnsReady = null;
      throw err;
    });
  }
  return itemColumnsReady;
}

// Standardize an item label so the same item doesn't get typed three
// ways: trim, collapse whitespace, title-case. Small words stay
// lowercase mid-label, known acronyms stay caps, and mixed-case words
// (McMuffin) are kept as typed. Applied to item labels only, never to
// place or comments. Existing labels normalize on their next edit.
const SMALL_WORDS = new Set(["a", "an", "the", "and", "or", "with", "of", "on", "in", "to", "for"]);
const ACRONYMS = new Set(["BLT", "BBQ", "XL", "PB&J", "PBJ", "BEC", "SEC"]);
function titlePart(part, isEdge) {
  // Keep leading/trailing punctuation (#2, "burrito,") out of the casing.
  const m = part.match(/^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/);
  const [, lead, core, trail] = m;
  if (!core) return part;
  if (/^\d/.test(core)) return part; // 2x, #2: leave numbers alone
  const upper = core.toUpperCase();
  if (ACRONYMS.has(upper)) return lead + upper + trail;
  const lower = core.toLowerCase();
  if (!isEdge && SMALL_WORDS.has(lower)) return lead + lower + trail;
  // Mixed case as typed (McMuffin) is deliberate; all-upper/all-lower
  // gets title-cased. Apostrophes: don't -> Don't.
  if (core !== upper && core !== lower) return part;
  return lead + lower.charAt(0).toUpperCase() + lower.slice(1) + trail;
}
export function normalizeItemLabel(value) {
  const clean = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return "";
  const words = clean.split(" ");
  return words
    .map((word, i) => {
      const isEdge = i === 0 || i === words.length - 1;
      return word.split("-").map((part) => titlePart(part, isEdge)).join("-");
    })
    .join(" ")
    .slice(0, 120);
}

// One entry, two halves: each person submits only their own scores,
// comment, and optional item label. A half is either fully present or
// absent; an item label can exist before that half is rated.
// Validate a create/edit payload. Returns { entry } or { error }.
export function validateEntry(body) {
  if (!body || typeof body !== "object") {
    return { error: json({ error: "Missing entry data." }, 400) };
  }
  const person = body.person;
  if (!PEOPLE.includes(person)) {
    return { error: json({ error: "Tap Monkey or Tree first." }, 400) };
  }
  const place = String(body.place || "").trim().slice(0, 120);
  if (!place) return { error: json({ error: "Add where it's from." }, 400) };

  // Own-half only: only the sender's item label may be set. A partner
  // item field (e.g. from an old cached client) is ignored, leaving
  // that label unchanged. Omitting your own field leaves it unchanged;
  // an empty string clears it. Legacy clients sending only `item` set
  // their own label.
  const items = {};
  const ownKey = `${person}Item`;
  if (Object.prototype.hasOwnProperty.call(body, ownKey) && body[ownKey] != null) {
    items[person] = normalizeItemLabel(body[ownKey]);
  } else if (Object.prototype.hasOwnProperty.call(body, "item") && body.item != null) {
    items[person] = normalizeItemLabel(body.item);
  }

  const entry = {
    person,
    category: normalizeCategory(body.category),
    place,
    items,
    item: items[person] || "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(body.date || "")
      ? body.date
      : new Date().toISOString().slice(0, 10),
    comments: String(body.comments || "").trim().slice(0, 1000),
    lat: Number.isFinite(Number(body.lat)) && body.lat !== null && Math.abs(Number(body.lat)) <= 90
      ? Number(body.lat) : null,
    lng: Number.isFinite(Number(body.lng)) && body.lng !== null && Math.abs(Number(body.lng)) <= 180
      ? Number(body.lng) : null,
    keepPhotos: Array.isArray(body.keepPhotos)
      ? body.keepPhotos.filter((u) => typeof u === "string").slice(0, 8)
      : null,
  };
  // clearHalf: save the shared fields (place, date, location, photos)
  // without this person's rating — either removing a rating that was
  // added by mistake, or editing shared details before rating.
  entry.clearHalf = body.clearHalf === true;
  if (!entry.clearHalf) {
    for (const field of [...RATING_FIELDS, "overall"]) {
      const v = Number(body.ratings?.[field]);
      if (!Number.isFinite(v) || v < 0 || v > 10) {
        return { error: json({ error: `Rate the ${field} from 0 to 10.` }, 400) };
      }
      entry[field] = Math.round(v * 2) / 2; // half-point steps
    }
  }
  return { entry };
}

export const MAX_PHOTOS = 8;

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

// Decode a base64 photo (the browser compresses before sending).
// Returns { bytes, contentType } or { error: Response }.
export function decodePhoto(photo) {
  if (!photo || typeof photo.data !== "string") return { bytes: null };
  const contentType = photo.contentType || "image/jpeg";
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) {
    return { error: json({ error: "Photo needs to be a JPEG, PNG, or WebP." }, 400) };
  }
  let binary;
  try {
    binary = atob(photo.data);
  } catch {
    return { error: json({ error: "That photo didn't upload cleanly. Try again." }, 400) };
  }
  if (binary.length > MAX_PHOTO_BYTES) {
    return { error: json({ error: "That photo is too big." }, 413) };
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { bytes, contentType };
}

function personScores(row, person) {
  if (row[`${person}_tortilla`] === null || row[`${person}_tortilla`] === undefined) {
    return null; // this half hasn't been rated yet
  }
  const scores = {};
  let total = 0;
  for (const field of RATING_FIELDS) {
    scores[field] = row[`${person}_${field}`];
    total += scores[field];
  }
  // Overall is the rater's own score; older entries fall back to the
  // category average until edited.
  scores.overall = row[`${person}_overall`] != null
    ? row[`${person}_overall`]
    : Math.round((total / 4) * 10) / 10;
  scores.comments = row[`${person}_comments`] || "";
  // Rows read before the per-person columns exist fall back to the old
  // shared item for both halves; once the column exists, '' means the
  // person deliberately left it blank.
  scores.item = row[`${person}_item`] != null ? row[`${person}_item`] : (row.item || "");
  return scores;
}

export function rowToEntry(row) {
  const monkey = personScores(row, "monkey");
  const tree = personScores(row, "tree");
  // Item labels live outside the halves so a label set before rating
  // shows (and prefills) before that person has rated. Rows read before
  // the per-person columns exist fall back to the old shared item.
  const items = {
    monkey: row.monkey_item != null ? row.monkey_item : (row.item || ""),
    tree: row.tree_item != null ? row.tree_item : (row.item || ""),
  };
  const complete = Boolean(monkey && tree);
  let photoKeys = [];
  try { photoKeys = JSON.parse(row.photo_keys || "[]"); } catch { photoKeys = []; }
  return {
    id: row.id,
    category: normalizeCategory(row.category),
    place: row.place,
    items,
    // Legacy shared item, kept for alt text / form prefill fallback.
    item: items.monkey || items.tree || row.item || "",
    date: row.date,
    monkey,
    tree,
    complete,
    waitingOn: complete ? null
      : monkey && !tree ? "tree"
      : tree && !monkey ? "monkey"
      : null, // neither half in yet
    overall: complete
      ? Math.round(((monkey.overall + tree.overall) / 2) * 10) / 10
      : null,
    lat: row.lat ?? null,
    lng: row.lng ?? null,
    photoUrls: photoKeys.map((k) => `/api/photo/${k}`),
    createdAt: row.created_at,
  };
}
