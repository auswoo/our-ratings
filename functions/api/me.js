import { json, requireRater } from "../_lib.js";

// GET /api/me — who does this passcode belong to? Used by the page to
// show edit/delete only on your own entries.
export async function onRequestGet({ request, env }) {
  const auth = await requireRater(request, env);
  if (auth.error) return auth.error;
  return json({ rater: auth.rater });
}
