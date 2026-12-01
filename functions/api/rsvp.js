// RSVP API on Cloudflare Pages Functions + D1.
//   GET  /api/rsvp            → public guest list (name + guests only)
//   GET  /api/rsvp?key=...    → everything, if key matches the ADMIN_KEY secret
//   POST /api/rsvp            → add an RSVP  { name, guests, message }
// Needs a D1 database bound to the Pages project as `DB`.

import { PARTY } from "../_party.js";

const SCHEMA = `
  create table if not exists rsvps (
    id         integer primary key autoincrement,
    party      text    not null,
    created_at text    not null default (datetime('now')),
    name       text    not null,
    guests     integer not null default 0,
    message    text
  )`;
const INDEX = `create index if not exists rsvps_party_idx on rsvps (party, id)`;

const MAX_PER_PARTY = 500;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// The table is created on first use, so the schema ships with a git push.
async function db(env) {
  if (!env.DB) return null;
  await env.DB.batch([env.DB.prepare(SCHEMA), env.DB.prepare(INDEX)]);
  return env.DB;
}

const NO_DB = "RSVP database is not set up yet (bind a D1 database as DB).";

export async function onRequestGet({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);

  const key = new URL(request.url).searchParams.get("key");
  const admin = Boolean(env.ADMIN_KEY) && key === env.ADMIN_KEY;
  if (key && !admin) return json({ error: "Wrong key." }, 403);

  const columns = admin ? "id, created_at, name, guests, message" : "name, guests";
  const { results } = await d1
    .prepare(`select ${columns} from rsvps where party = ? order by id`)
    .bind(PARTY)
    .all();
  const headcount = results.reduce((sum, r) => sum + 1 + r.guests, 0);
  return json({ party: PARTY, headcount, rsvps: results });
}

export async function onRequestPost({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected JSON." }, 400);
  }

  const name = String(body?.name ?? "").trim();
  const message = String(body?.message ?? "").trim();
  const guests = Number(body?.guests ?? 0);

  if (!name || name.length > 80) return json({ error: "Please enter a name (80 characters max)." }, 400);
  if (!Number.isInteger(guests) || guests < 0 || guests > 10) return json({ error: "Guests must be 0–10." }, 400);
  if (message.length > 280) return json({ error: "Message is too long (280 characters max)." }, 400);

  const { n } = await d1.prepare("select count(*) as n from rsvps where party = ?").bind(PARTY).first();
  if (n >= MAX_PER_PARTY) return json({ error: "The guest list is full." }, 429);

  await d1
    .prepare("insert into rsvps (party, name, guests, message) values (?, ?, ?, ?)")
    .bind(PARTY, name, guests, message || null)
    .run();
  return json({ ok: true }, 201);
}
