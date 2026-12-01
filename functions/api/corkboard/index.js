// Photos pinned to the corkboard, shared by everyone. The pictures live in R2
// (bound as PHOTOS), where they hang in D1 (bound as DB).
//   GET    /api/corkboard   → { photos: [{ id, key, w, h, x, y, angle, pin, z }] }
//   POST   /api/corkboard   → pin one up: multipart form with photo (the full
//                             picture), thumb (a small copy for the board),
//                             w, h (its size in pixels) and x, y (where the
//                             pin goes, 0–1 across and down the board).
//                             Answers { photo, token }: keep the token to
//                             take the photo down again.
//   PUT    /api/corkboard   → move one (anyone may)  { id, x, y, angle }
//   DELETE /api/corkboard   → take one down  { id, token }, or any of them
//                             with ?key=ADMIN_KEY
// The pictures themselves are served by ./[key].js.

import { PARTY } from "../../_party.js";

const MAX_PHOTOS = 150; // per party; the board is full after that
const MAX_FULL = 8 * 1024 * 1024; // bytes; the page shrinks photos before sending
const MAX_THUMB = 1024 * 1024;
const MAX_ANGLE = 0.2; // radians: how crooked one may hang on its pin
const PINS = ["red", "blue", "yellow", "green", "white", "black"];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

let ready;
async function db(env) {
  if (!env.DB || !env.PHOTOS) return null;
  ready ??= env.DB.batch([
    env.DB.prepare(`create table if not exists cork_photos (
      id         integer primary key autoincrement,
      party      text not null,
      key        text not null unique,
      width      integer not null,
      height     integer not null,
      x          real not null,
      y          real not null,
      angle      real not null,
      pin        text not null,
      z          integer not null,
      owner_hash text not null,
      created_at text not null default (datetime('now')),
      updated_at text not null default (datetime('now'))
    )`),
    env.DB.prepare("create index if not exists cork_photos_party_idx on cork_photos (party, z)"),
  ]).catch((err) => {
    ready = undefined;
    throw err;
  });
  await ready;
  return env.DB;
}

const NO_BOARD = "The corkboard is not set up yet (bind a D1 database as DB and an R2 bucket as PHOTOS).";

const unit = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;
const row = (r) => ({ id: r.id, key: r.key, w: r.width, h: r.height, x: r.x, y: r.y, angle: r.angle, pin: r.pin, z: r.z });

async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What kind of picture the bytes are, by their first few; null if not one
// we serve. (Never trust the browser's word for it, and never serve SVG.)
function sniff(bytes) {
  const b = new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = String.fromCharCode(...b);
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "image/webp";
  return null;
}

async function nextZ(d1) {
  const top = await d1.prepare("select coalesce(max(z), 0) as z from cork_photos where party = ?").bind(PARTY).first();
  return top.z + 1;
}

export async function onRequestGet({ env }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_BOARD, photos: [] }, 503);
  const { results } = await d1
    .prepare("select id, key, width, height, x, y, angle, pin, z from cork_photos where party = ? order by z")
    .bind(PARTY)
    .all();
  return json({ photos: results.map(row) });
}

export async function onRequestPost({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_BOARD }, 503);
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Expected a photo." }, 400);
  }
  const full = form.get("photo");
  const thumb = form.get("thumb");
  const w = Number(form.get("w"));
  const h = Number(form.get("h"));
  const x = Number(form.get("x"));
  const y = Number(form.get("y"));
  if (!(full instanceof File) || !(thumb instanceof File)) return json({ error: "Expected a photo." }, 400);
  if (full.size > MAX_FULL || thumb.size > MAX_THUMB) return json({ error: "That photo is too big." }, 413);
  if (![w, h].every((n) => Number.isInteger(n) && n >= 16 && n <= 8000)) return json({ error: "Odd photo size." }, 400);
  if (w / h > 4 || h / w > 4) return json({ error: "That photo is too long and thin to pin up." }, 400);
  if (!unit(x) || !unit(y)) return json({ error: "That's off the board." }, 400);

  const [fullBytes, thumbBytes] = await Promise.all([full.arrayBuffer(), thumb.arrayBuffer()]);
  const fullType = sniff(fullBytes);
  const thumbType = sniff(thumbBytes);
  if (!fullType || !thumbType) return json({ error: "Only JPEG, PNG and WebP photos, please." }, 415);

  const { n } = await d1.prepare("select count(*) as n from cork_photos where party = ?").bind(PARTY).first();
  if (n >= MAX_PHOTOS) return json({ error: "The board is full. Somebody take something down." }, 429);

  const key = crypto.randomUUID();
  const token = crypto.randomUUID();
  const meta = (type) => ({ httpMetadata: { contentType: type }, customMetadata: { party: PARTY } });
  await Promise.all([
    env.PHOTOS.put(`${PARTY}/${key}`, fullBytes, meta(fullType)),
    env.PHOTOS.put(`${PARTY}/${key}-thumb`, thumbBytes, meta(thumbType)),
  ]);

  const angle = round((Math.random() * 2 - 1) * MAX_ANGLE * 0.6, 3);
  const pin = PINS[Math.floor(Math.random() * PINS.length)];
  const z = await nextZ(d1);
  const saved = await d1
    .prepare(
      `insert into cork_photos (party, key, width, height, x, y, angle, pin, z, owner_hash)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning id, key, width, height, x, y, angle, pin, z`
    )
    .bind(PARTY, key, w, h, round(x, 4), round(y, 4), angle, pin, z, await sha256(token))
    .first();
  return json({ photo: row(saved), token }, 201);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function onRequestPut({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_BOARD }, 503);
  const body = await readJson(request);
  const id = body?.id;
  const x = Number(body?.x);
  const y = Number(body?.y);
  const angle = Number(body?.angle);
  if (!Number.isInteger(id)) return json({ error: "Which photo?" }, 400);
  if (!unit(x) || !unit(y)) return json({ error: "That's off the board." }, 400);
  if (!Number.isFinite(angle) || Math.abs(angle) > MAX_ANGLE) return json({ error: "It won't hang that crooked." }, 400);
  const z = await nextZ(d1);
  const moved = await d1
    .prepare(
      `update cork_photos set x = ?, y = ?, angle = ?, z = ?, updated_at = datetime('now')
       where id = ? and party = ? returning z`
    )
    .bind(round(x, 4), round(y, 4), round(angle, 3), z, id, PARTY)
    .first();
  if (!moved) return json({ error: "That photo has been taken down." }, 404);
  return json({ ok: true, z: moved.z });
}

export async function onRequestDelete({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_BOARD }, 503);
  const body = await readJson(request);
  const id = body?.id;
  if (!Number.isInteger(id)) return json({ error: "Which photo?" }, 400);
  const photo = await d1
    .prepare("select key, owner_hash from cork_photos where id = ? and party = ?")
    .bind(id, PARTY)
    .first();
  if (!photo) return json({ ok: true });

  const adminKey = new URL(request.url).searchParams.get("key");
  const isAdmin = Boolean(env.ADMIN_KEY) && adminKey === env.ADMIN_KEY;
  const isOwner = typeof body?.token === "string" && (await sha256(body.token)) === photo.owner_hash;
  if (!isAdmin && !isOwner) return json({ error: "Only whoever pinned it up can take it down." }, 403);

  await env.PHOTOS.delete([`${PARTY}/${photo.key}`, `${PARTY}/${photo.key}-thumb`]);
  await d1.prepare("delete from cork_photos where id = ? and party = ?").bind(id, PARTY).run();
  return json({ ok: true });
}
