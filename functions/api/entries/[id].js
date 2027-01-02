import { json, requireRater, validateEntry, rowToEntry, ensureCategoryColumn, MAX_PHOTOS } from "../../_lib.js";
import { storePhotos } from "../entries.js";

async function getEntry(env, id) {
  return env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first();
}

// PUT /api/entries/:id — add or edit YOUR half (scores + your comment),
// plus shared fields (place, item, date, photos). Either person, shared
// passcode; the other half is left untouched.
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
  await ensureCategoryColumn(env);

  // Photos: keep the ones the form kept, add newly uploaded ones,
  // delete removed ones from KV.
  let oldKeys = [];
  try { oldKeys = JSON.parse(existing.photo_keys || "[]"); } catch { oldKeys = []; }
  const keepUrls = entry.keepPhotos ?? oldKeys.map((k) => `/api/photo/${k}`);
  const keepKeys = oldKeys.filter((k) => keepUrls.includes(`/api/photo/${k}`));
  const removedKeys = oldKeys.filter((k) => !keepKeys.includes(k));

  const stored = await storePhotos(env, params.id, body.photos);
  if (stored.error) return stored.error;
  const photoKeys = [...keepKeys, ...stored.keys].slice(0, MAX_PHOTOS);
  for (const k of removedKeys) await env.PHOTOS.delete(k);

  const p = entry.person;
  const row = {
    ...existing,
    category: entry.category,
    place: entry.place, item: entry.item, date: entry.date,
    lat: entry.lat, lng: entry.lng,
    photo_keys: JSON.stringify(photoKeys),
  };
  if (entry.clearHalf) {
    for (const f of ["tortilla", "fillings", "salsa", "value", "overall"]) row[`${p}_${f}`] = null;
    row[`${p}_comments`] = "";
  } else {
    for (const f of ["tortilla", "fillings", "salsa", "value", "overall"]) row[`${p}_${f}`] = entry[f];
    row[`${p}_comments`] = entry.comments;
  }

  await env.DB.prepare(
    `UPDATE entries SET category = ?, place = ?, item = ?, date = ?,
       monkey_tortilla = ?, monkey_fillings = ?, monkey_salsa = ?, monkey_value = ?, monkey_overall = ?, monkey_comments = ?,
       tree_tortilla = ?, tree_fillings = ?, tree_salsa = ?, tree_value = ?, tree_overall = ?, tree_comments = ?,
       lat = ?, lng = ?, photo_keys = ?
     WHERE id = ?`
  ).bind(
    row.category, row.place, row.item, row.date,
    row.monkey_tortilla, row.monkey_fillings, row.monkey_salsa, row.monkey_value, row.monkey_overall, row.monkey_comments,
    row.tree_tortilla, row.tree_fillings, row.tree_salsa, row.tree_value, row.tree_overall, row.tree_comments,
    row.lat, row.lng, row.photo_keys, params.id
  ).run();

  return json({ entry: rowToEntry(row) });
}

// DELETE /api/entries/:id — delete the whole entry (shared passcode).
export async function onRequestDelete({ request, env, params }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;

  const existing = await getEntry(env, params.id);
  if (!existing) return json({ error: "That entry is gone." }, 404);

  await env.DB.prepare("DELETE FROM entries WHERE id = ?").bind(params.id).run();
  let keys = [];
  try { keys = JSON.parse(existing.photo_keys || "[]"); } catch { keys = []; }
  for (const k of keys) await env.PHOTOS.delete(k);
  return json({ ok: true });
}
