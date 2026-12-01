// RSVP API on Cloudflare Pages Functions + D1.
//   GET  /api/rsvp            → public guest list (name, position, dept, guests, boss_message)
//   GET  /api/rsvp?key=...    → every column (email, phone, etc.), if key matches the ADMIN_KEY secret
//   POST /api/rsvp            → add an RSVP
// Needs a D1 database bound to the Pages project as `DB`.

import { PARTY } from "../_party.js";

// Optional text fields: column name → max length. Add one here and it is
// accepted by POST and added to the table automatically on the next request.
const TEXT_FIELDS = { position: 40, dept: 40, fav_color: 30, birthday: 30, email: 120, phone: 30, message: 280, boss_message: 200 };
// `message` is the private note to the host; `boss_message` is shown on the card.
const PUBLIC_COLUMNS = "name, position, dept, guests, boss_message";

const MAX_PER_PARTY = 500;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

// The schema ships with a git push: the table is created on first use and any
// columns added to TEXT_FIELDS later are added to it.
let ready;
async function migrate(d1) {
  await d1.batch([
    d1.prepare(`create table if not exists rsvps (
      id         integer primary key autoincrement,
      party      text    not null,
      created_at text    not null default (datetime('now')),
      name       text    not null,
      guests     integer not null default 0
    )`),
    d1.prepare("create index if not exists rsvps_party_idx on rsvps (party, id)"),
  ]);
  const { results } = await d1.prepare("pragma table_info(rsvps)").all();
  const existing = new Set(results.map((c) => c.name));
  for (const column of Object.keys(TEXT_FIELDS)) {
    if (!existing.has(column)) await d1.prepare(`alter table rsvps add column ${column} text`).run();
  }
}

async function db(env) {
  if (!env.DB) return null;
  ready ??= migrate(env.DB).catch((err) => {
    ready = undefined;
    throw err;
  });
  await ready;
  return env.DB;
}

const NO_DB = "RSVP database is not set up yet (bind a D1 database as DB).";

export async function onRequestGet({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);

  const key = new URL(request.url).searchParams.get("key");
  const admin = Boolean(env.ADMIN_KEY) && key === env.ADMIN_KEY;
  if (key && !admin) return json({ error: "Wrong key." }, 403);

  const { results } = await d1
    .prepare(`select ${admin ? "*" : PUBLIC_COLUMNS} from rsvps where party = ? order by id`)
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
  const guests = Number(body?.guests ?? 0);
  if (!name || name.length > 80) return json({ error: "Please enter a name (80 characters max)." }, 400);
  if (!Number.isInteger(guests) || guests < 0 || guests > 10) return json({ error: "Guests must be 0–10." }, 400);

  const columns = ["party", "name", "guests"];
  const values = [PARTY, name, guests];
  for (const [column, max] of Object.entries(TEXT_FIELDS)) {
    const value = String(body?.[column] ?? "").trim();
    if (value.length > max) return json({ error: `${column} is too long (${max} characters max).` }, 400);
    columns.push(column);
    values.push(value || null);
  }

  const email = values[columns.indexOf("email")];
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return json({ error: "That email doesn't look right." }, 400);

  const { n } = await d1.prepare("select count(*) as n from rsvps where party = ?").bind(PARTY).first();
  if (n >= MAX_PER_PARTY) return json({ error: "The guest list is full." }, 429);

  await d1
    .prepare(`insert into rsvps (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`)
    .bind(...values)
    .run();
  return json({ ok: true }, 201);
}
