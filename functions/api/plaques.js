// How the employee of the month plaques hang, shared by everyone.
//   GET /api/plaques   → { plaques: { popcorn: { angle }, toast: { angle } } }
//   PUT /api/plaques   → set one  { name, angle }   (radians; anyone may)

import { PARTY } from "../_party.js";

const NAMES = new Set(["popcorn", "toast"]);
const MAX = 0.35; // about 20°, as far as a plaque will tip on its nail

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

let ready;
async function db(env) {
  if (!env.DB) return null;
  ready ??= env.DB.prepare(
    `create table if not exists plaque_tilts (
      party      text not null,
      name       text not null,
      angle      real not null,
      updated_at text not null default (datetime('now')),
      primary key (party, name)
    )`
  )
    .run()
    .catch((err) => {
      ready = undefined;
      throw err;
    });
  await ready;
  return env.DB;
}

export async function onRequestGet({ env }) {
  const d1 = await db(env);
  if (!d1) return json({ plaques: {} });
  const { results } = await d1.prepare("select name, angle from plaque_tilts where party = ?").bind(PARTY).all();
  return json({ plaques: Object.fromEntries(results.map((r) => [r.name, { angle: r.angle }])) });
}

export async function onRequestPut({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: "Not set up yet." }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected JSON." }, 400);
  }
  const name = String(body?.name ?? "");
  const angle = Number(body?.angle);
  if (!NAMES.has(name)) return json({ error: "No such plaque." }, 400);
  if (!Number.isFinite(angle) || Math.abs(angle) > MAX) return json({ error: "It won't tip that far." }, 400);
  await d1
    .prepare(
      `insert into plaque_tilts (party, name, angle) values (?, ?, ?)
       on conflict (party, name) do update set angle = excluded.angle, updated_at = datetime('now')`
    )
    .bind(PARTY, name, Math.round(angle * 1000) / 1000)
    .run();
  return json({ ok: true });
}
