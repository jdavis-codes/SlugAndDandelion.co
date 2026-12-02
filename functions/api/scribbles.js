// Crayon scribbles on the wall, shared by everyone, on Cloudflare D1.
//   GET    /api/scribbles   → every stroke for the current party
//   POST   /api/scribbles   → add a stroke  { c: "#rrggbb", p: [x, y, x, y, …] }
//   DELETE /api/scribbles   → remove whole strokes  { ids: [1, 2, …] }
//   PUT    /api/scribbles   → the magic eraser: swap strokes for what is left
//                             of them  { remove: [ids], add: [{ c, p }, …] }
// Anyone may draw and anyone may erase. Points are page pixels: x from the
// page's centre line, y from the top.

import { PARTY } from "../_party.js";
import { logEvent } from "../_history.js";

const MAX_STROKES = 3000; // per party; the wall is full after that
const MAX_POINTS = 400; // per stroke

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

let ready;
async function db(env) {
  if (!env.DB) return null;
  ready ??= env.DB.batch([
    env.DB.prepare(`create table if not exists scribbles (
      id         integer primary key autoincrement,
      party      text not null,
      created_at text not null default (datetime('now')),
      color      text not null,
      points     text not null
    )`),
    env.DB.prepare("create index if not exists scribbles_party_idx on scribbles (party, id)"),
  ]).catch((err) => {
    ready = undefined;
    throw err;
  });
  await ready;
  return env.DB;
}

const NO_DB = "The wall is not set up yet (bind a D1 database as DB).";

async function read(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function onRequestGet({ env }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);
  const { results } = await d1
    .prepare("select id, color as c, points as p from scribbles where party = ? order by id")
    .bind(PARTY)
    .all();
  return json({ strokes: results });
}

// A stroke as it will be stored, or null if it isn't one.
function clean(stroke) {
  const points = stroke?.p;
  if (!/^#[0-9a-f]{6}$/i.test(String(stroke?.c))) return null;
  if (!Array.isArray(points) || points.length < 2 || points.length % 2 || points.length > MAX_POINTS * 2) return null;
  const inRange = points.every((n, i) => Number.isFinite(n) && (i % 2 ? n >= 0 && n <= 30000 : Math.abs(n) <= 4000));
  return inRange ? { c: stroke.c.toLowerCase(), p: JSON.stringify(points.map((n) => Math.round(n))) } : null;
}

export async function onRequestPost({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);
  const stroke = clean(await read(request));
  if (!stroke) return json({ error: "Not a scribble." }, 400);

  const { n } = await d1.prepare("select count(*) as n from scribbles where party = ?").bind(PARTY).first();
  if (n >= MAX_STROKES) return json({ error: "The wall is full. Somebody fetch the eraser." }, 429);

  const row = await d1
    .prepare("insert into scribbles (party, color, points) values (?, ?, ?) returning id")
    .bind(PARTY, stroke.c, stroke.p)
    .first();
  await logEvent(d1, PARTY, "draw", { id: row.id, c: stroke.c, p: JSON.parse(stroke.p) });
  return json({ ok: true, id: row.id }, 201);
}

// Brush erasing cuts strokes into pieces: the originals go and the pieces
// that are left are added, in one go.
export async function onRequestPut({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);
  const body = await read(request);
  const remove = Array.isArray(body?.remove) ? body.remove.filter(Number.isInteger).slice(0, 300) : [];
  const add = Array.isArray(body?.add) ? body.add.slice(0, 600).map(clean) : [];
  if (add.includes(null)) return json({ error: "Not a scribble." }, 400);
  if (!remove.length && !add.length) return json({ ok: true, ids: [] });

  const results = await d1.batch([
    ...remove.map((id) => d1.prepare("delete from scribbles where id = ? and party = ?").bind(id, PARTY)),
    ...add.map((stroke) =>
      d1.prepare("insert into scribbles (party, color, points) values (?, ?, ?) returning id").bind(PARTY, stroke.c, stroke.p)
    ),
  ]);
  const ids = results.slice(remove.length).map((r) => r.results[0].id);
  await logEvent(d1, PARTY, "erase", {
    remove,
    add: add.map((stroke, i) => ({ id: ids[i], c: stroke.c, p: JSON.parse(stroke.p) })),
  });
  return json({ ok: true, ids });
}

export async function onRequestDelete({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);
  const body = await read(request);
  const ids = Array.isArray(body?.ids) ? body.ids.filter(Number.isInteger).slice(0, 200) : [];
  if (!ids.length) return json({ ok: true, erased: 0 });
  await d1.batch(ids.map((id) => d1.prepare("delete from scribbles where id = ? and party = ?").bind(id, PARTY)));
  await logEvent(d1, PARTY, "remove", { ids });
  return json({ ok: true, erased: ids.length });
}
