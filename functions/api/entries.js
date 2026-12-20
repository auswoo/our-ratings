import { json, requireRater, validateEntry, decodePhoto, rowToEntry } from "../_lib.js";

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

// POST /api/entries — add an entry. Requires a rater passcode.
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

  const photo = decodePhoto(body.photo);
  if (photo.error) return photo.error;

  const id = crypto.randomUUID();
  let photoKey = null;
  if (photo.bytes) {
    photoKey = `${id}.jpg`;
    await env.PHOTOS.put(photoKey, photo.bytes, {
      metadata: { contentType: photo.contentType },
    });
  }

  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO entries
       (id, place, item, date,
        monkey_tortilla, monkey_fillings, monkey_salsa, monkey_value,
        tree_tortilla, tree_fillings, tree_salsa, tree_value,
        comments, photo_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, entry.place, entry.item, entry.date,
    entry.monkey_tortilla, entry.monkey_fillings, entry.monkey_salsa, entry.monkey_value,
    entry.tree_tortilla, entry.tree_fillings, entry.tree_salsa, entry.tree_value,
    entry.comments, photoKey, now
  ).run();

  return json({
    entry: rowToEntry({
      id, ...entry, photo_key: photoKey, created_at: now,
    }),
  }, 201);
}
