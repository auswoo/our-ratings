import { json, requireRater, validateEntry, rowToEntry, ensureCategoryColumn, ensureItemColumns, MAX_PHOTOS } from "../../_lib.js";
import { storePhotos } from "../entries.js";

async function getEntry(env, id) {
  return env.DB.prepare("SELECT * FROM entries WHERE id = ?").bind(id).first();
}

// PUT /api/entries/:id — add or edit YOUR half (scores, your comment,
// your optional item label), plus shared fields (place, date, photos).
// The other person's half and item label are left untouched; omitting
// your item field leaves your label unchanged, an empty string clears it.
export async function onRequestPut({ request, env, params }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;

  await ensureCategoryColumn(env);
  await ensureItemColumns(env);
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
    place: entry.place, date: entry.date,
    lat: entry.lat, lng: entry.lng,
    photo_keys: JSON.stringify(photoKeys),
  };
  // Own item label first: it may be set/cleared including on a
  // shared-details edit with no rating included, without touching
  // either half's scores or the partner's label.
  if (Object.prototype.hasOwnProperty.call(entry.items, p)) {
    row[`${p}_item`] = entry.items[p];
  }
  if (entry.clearHalf) {
    // Removing an existing rating clears that half and its own item
    // (overriding any label sent with the removal). Editing shared
    // details before rating (no half yet) adds no rating and keeps
    // the own label set above.
    if (existing[`${p}_tortilla`] != null) {
      for (const f of ["tortilla", "fillings", "salsa", "value", "overall"]) row[`${p}_${f}`] = null;
      row[`${p}_comments`] = "";
      row[`${p}_item`] = "";
    }
  } else {
    for (const f of ["tortilla", "fillings", "salsa", "value", "overall"]) row[`${p}_${f}`] = entry[f];
    row[`${p}_comments`] = entry.comments;
  }

  await env.DB.prepare(
    `UPDATE entries SET category = ?, place = ?, date = ?,
       monkey_tortilla = ?, monkey_fillings = ?, monkey_salsa = ?, monkey_value = ?, monkey_overall = ?, monkey_comments = ?, monkey_item = ?,
       tree_tortilla = ?, tree_fillings = ?, tree_salsa = ?, tree_value = ?, tree_overall = ?, tree_comments = ?, tree_item = ?,
       lat = ?, lng = ?, photo_keys = ?
     WHERE id = ?`
  ).bind(
    row.category, row.place, row.date,
    row.monkey_tortilla, row.monkey_fillings, row.monkey_salsa, row.monkey_value, row.monkey_overall, row.monkey_comments, row.monkey_item ?? "",
    row.tree_tortilla, row.tree_fillings, row.tree_salsa, row.tree_value, row.tree_overall, row.tree_comments, row.tree_item ?? "",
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
