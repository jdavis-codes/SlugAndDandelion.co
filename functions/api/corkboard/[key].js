// The corkboard's pictures, out of R2 (see ./index.js).
//   GET /api/corkboard/<key>         → the full photo
//   GET /api/corkboard/<key>-thumb   → the small copy pinned on the board
// Keys are random and a photo never changes once pinned up, so browsers may
// keep them for good.

import { PARTY } from "../../_party.js";

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?$/;

export async function onRequestGet({ env, params, request }) {
  const key = String(params.key);
  if (!env.PHOTOS || !KEY.test(key)) return new Response("Not found", { status: 404 });

  const object = await env.PHOTOS.get(`${PARTY}/${key}`, { onlyIf: request.headers });
  if (!object) return new Response("Not found", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-security-policy", "default-src 'none'; sandbox");
  // A conditional request that matched: the browser's copy is current.
  if (!("body" in object) || !object.body) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
}
