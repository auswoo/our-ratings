import { json, requireRater, validateEntry, decodePhoto, rowToEntry, ensureCategoryColumn, ensureItemColumns, MAX_PHOTOS } from "../_lib.js";

// GET /api/entries — public list, newest first.
export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM entries ORDER BY date DESC, created_at DESC"
  ).all();
  return json({
    raters: ["Monkey", "Tree"],
    entries: results.map(rowToEntry),
  });
}

export async function storePhotos(env, id, photos) {
  const keys = [];
  for (const [i, p] of (photos || []).slice(0, MAX_PHOTOS).entries()) {
    const photo = decodePhoto(p);
    if (photo.error) return photo;
    if (!photo.bytes) continue;
    const key = `${id}-${Date.now()}-${i}.jpg`;
    await env.PHOTOS.put(key, photo.bytes, {
      metadata: { contentType: photo.contentType },
    });
    keys.push(key);
  }
  return { keys };
}

// POST /api/entries — start an entry with your half. Requires passcode.
export async function onRequestPost({ request, env }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Missing entry data." }, 400);
  }
  const { entry, error } = validateEntry(body);
  if (error) return error;
  if (entry.clearHalf) {
    return json({ error: "Rate it to start an entry." }, 400);
  }

  await ensureCategoryColumn(env);
  await ensureItemColumns(env);
  const id = crypto.randomUUID();
  const stored = await storePhotos(env, id, body.photos);
  if (stored.error) return stored.error;

  const p = entry.person;
  const now = Date.now();
  const row = {
    id, category: entry.category, place: entry.place, item: entry.item, date: entry.date,
    monkey_tortilla: null, monkey_fillings: null, monkey_salsa: null,
    monkey_value: null, monkey_overall: null, monkey_comments: "", monkey_item: "",
    tree_tortilla: null, tree_fillings: null, tree_salsa: null,
    tree_value: null, tree_overall: null, tree_comments: "", tree_item: "",
    lat: entry.lat, lng: entry.lng,
    photo_keys: JSON.stringify(stored.keys), created_at: now,
  };
  for (const f of ["tortilla", "fillings", "salsa", "value", "overall"]) row[`${p}_${f}`] = entry[f];
  row[`${p}_comments`] = entry.comments;
  // Either label may be set at creation, even for the half that hasn't
  // rated yet; it persists and prefills when they add their scores.
  row.monkey_item = entry.items.monkey ?? "";
  row.tree_item = entry.items.tree ?? "";
  row.item = row.monkey_item || row.tree_item;

  await env.DB.prepare(
    `INSERT INTO entries
       (id, category, place, item, date,
        monkey_tortilla, monkey_fillings, monkey_salsa, monkey_value, monkey_overall, monkey_comments, monkey_item,
        tree_tortilla, tree_fillings, tree_salsa, tree_value, tree_overall, tree_comments, tree_item,
        lat, lng, photo_keys, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    row.id, row.category, row.place, row.item, row.date,
    row.monkey_tortilla, row.monkey_fillings, row.monkey_salsa, row.monkey_value, row.monkey_overall, row.monkey_comments, row.monkey_item,
    row.tree_tortilla, row.tree_fillings, row.tree_salsa, row.tree_value, row.tree_overall, row.tree_comments, row.tree_item,
    row.lat, row.lng, row.photo_keys, row.created_at
  ).run();

  return json({ entry: rowToEntry(row) }, 201);
}
