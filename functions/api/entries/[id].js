import { json, requireRater, validateEntry, decodePhoto, rowToEntry } from "../../_lib.js";

async function getEntry(env, id) {
  return env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first();
}

// PUT /api/entries/:id — edit a joint entry (either passcode).
export async function onRequestPut({ request, env, params }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;

  const existing = await getEntry(env, params.id);
  if (!existing) return json({ error: "That entry is gone." }, 404);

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

  let photoKey = existing.photo_key;
  if (photo.bytes) {
    photoKey = `${params.id}-${Date.now()}.jpg`;
    await env.PHOTOS.put(photoKey, photo.bytes, {
      metadata: { contentType: photo.contentType },
    });
    if (existing.photo_key) await env.PHOTOS.delete(existing.photo_key);
  }

  await env.DB.prepare(
    `UPDATE entries SET place = ?, item = ?, date = ?,
       monkey_tortilla = ?, monkey_fillings = ?, monkey_salsa = ?, monkey_value = ?,
       tree_tortilla = ?, tree_fillings = ?, tree_salsa = ?, tree_value = ?,
       comments = ?, photo_key = ?
     WHERE id = ?`
  ).bind(
    entry.place, entry.item, entry.date,
    entry.monkey_tortilla, entry.monkey_fillings, entry.monkey_salsa, entry.monkey_value,
    entry.tree_tortilla, entry.tree_fillings, entry.tree_salsa, entry.tree_value,
    entry.comments, photoKey, params.id
  ).run();

  return json({
    entry: rowToEntry({
      ...existing, ...entry, photo_key: photoKey,
    }),
  });
}

// DELETE /api/entries/:id — delete a joint entry (either passcode).
export async function onRequestDelete({ request, env, params }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;

  const existing = await getEntry(env, params.id);
  if (!existing) return json({ error: "That entry is gone." }, 404);

  await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(params.id).run();
  if (existing.photo_key) await env.PHOTOS.delete(existing.photo_key);
  return json({ ok: true });
}
