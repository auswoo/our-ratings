// GET /api/photo/:key — public photo, served from KV with a long cache.
// Keys are unguessable (entry UUIDs) and change when a photo is replaced.
export async function onRequestGet({ env, params }) {
  const { value, metadata } = await env.PHOTOS.getWithMetadata(params.key, {
    type: "arrayBuffer",
  });
  if (!value) return new Response("Not found", { status: 404 });
  return new Response(value, {
    headers: {
      "content-type": (metadata && metadata.contentType) || "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
