// A picture sent in an email blast (see blast.js), for guests' mail apps.
//   GET /api/blast-image?id=…   → the image. The id is long and random, so
//                                 only those who got the email can find it.
import { db } from "./rsvp.js";

export async function onRequestGet({ env, request }) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[0-9a-f]{32}$/.test(id) || !env.DB) return new Response("Not found", { status: 404 });
  const d1 = await db(env);
  let row = null;
  try {
    row = await d1.prepare("select type, data from email_images where id = ?").bind(id).first();
  } catch {} // no table yet: nothing has been sent
  if (!row) return new Response("Not found", { status: 404 });
  const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { "content-type": row.type, "cache-control": "public, max-age=31536000, immutable" },
  });
}
