// RSVP API on Cloudflare Pages Functions + D1.
//   GET  /api/rsvp            → public guest list (name, position, dept, guests, boss_message, when filed)
//   GET  /api/rsvp?key=...    → every column (email, phone, etc.), if key matches the ADMIN_KEY secret
//   POST /api/rsvp            → add an RSVP; it lands in a random free pocket.
//                               Returns its id, pocket and a private edit key.
//   PATCH /api/rsvp           → change your own card  { id, key, slot?, doodle? }
//                               slot moves it; doodle is its crayon scribble.
//                               Anyone may rub scribbles off any card with the
//                               magic eraser: { id, erase } where erase is the
//                               card's doodle with parts rubbed away.
// Needs a D1 database bound to the Pages project as `DB`.

import { PARTY } from "../_party.js";

// Optional text fields: column name → max length. Add one here and it is
// accepted by POST and added to the table automatically on the next request.
const TEXT_FIELDS = { position: 40, dept: 40, fav_color: 30, birthday: 30, email: 120, phone: 30, message: 280, boss_message: 200 };
// `message` is the private note to the host; `boss_message` is shown on the card.
const PUBLIC_COLUMNS = "id, slot, created_at, name, position, dept, guests, boss_message, doodle";

const RACK_POCKETS = 24; // pockets in the rack photo; past that the rack grows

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
  // slot: which rack pocket the card sits in. edit_key: lets its owner move it.
  const columns = { ...Object.fromEntries(Object.keys(TEXT_FIELDS).map((c) => [c, "text"])), slot: "integer", edit_key: "text", doodle: "text" };
  for (const [column, type] of Object.entries(columns)) {
    if (!existing.has(column)) await d1.prepare(`alter table rsvps add column ${column} ${type}`).run();
  }

  // Cards filed before pockets were tracked take the first free pockets, in order.
  const loose = await d1.prepare("select id, party from rsvps where slot is null order by id").all();
  for (const row of loose.results) {
    const taken = await takenSlots(d1, row.party);
    let slot = 1;
    while (taken.has(slot)) slot++;
    await d1.prepare("update rsvps set slot = ? where id = ?").bind(slot, row.id).run();
  }
  await d1.prepare("create unique index if not exists rsvps_party_slot on rsvps (party, slot)").run();
}

async function takenSlots(d1, party) {
  const { results } = await d1.prepare("select slot from rsvps where party = ? and slot is not null").bind(party).all();
  return new Set(results.map((r) => r.slot));
}

// A random empty pocket in the rack, or a new one past the end if it is full.
function randomFreeSlot(taken) {
  const free = [];
  for (let slot = 1; slot <= RACK_POCKETS; slot++) if (!taken.has(slot)) free.push(slot);
  if (free.length) return free[Math.floor(Math.random() * free.length)];
  return Math.max(RACK_POCKETS, ...taken) + 1;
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
    .prepare(`select ${admin ? "*" : PUBLIC_COLUMNS} from rsvps where party = ? order by slot`)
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

  // Two people filing at once can pick the same pocket; the unique index
  // refuses the second, which then just picks again.
  const key = crypto.randomUUID();
  for (let attempt = 0; attempt < 5; attempt++) {
    const slot = randomFreeSlot(await takenSlots(d1, PARTY));
    try {
      const row = await d1
        .prepare(`insert into rsvps (${columns.join(", ")}, slot, edit_key) values (${columns.map(() => "?").join(", ")}, ?, ?) returning id`)
        .bind(...values, slot, key)
        .first();
      return json({ ok: true, id: row.id, slot, key }, 201);
    } catch (err) {
      if (!/unique/i.test(String(err?.message))) throw err;
    }
  }
  return json({ error: "The rack is busy. Try again?" }, 503);
}

export async function onRequestPatch({ env, request }) {
  const d1 = await db(env);
  if (!d1) return json({ error: NO_DB }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected JSON." }, 400);
  }

  const id = Number(body?.id);
  if (body?.erase !== undefined) {
    // The magic eraser needs no key, but it can only take strokes away.
    const card = Number.isInteger(id)
      ? await d1.prepare("select doodle from rsvps where id = ? and party = ?").bind(id, PARTY).first()
      : null;
    if (!card) return json({ error: "No such card." }, 404);
    const left = cleanDoodle(body.erase);
    if (left === null) return json({ error: "That isn't erasing." }, 400);
    // Every stroke left must be a piece of one that was there: same colour,
    // and its points an unbroken run of that stroke's points.
    const before = JSON.parse(card.doodle || "[]").map((stroke) => ({ c: stroke.c, run: `,${stroke.p.join(",")},` }));
    const isPiece = (stroke) => before.some((old) => old.c === stroke.c && old.run.includes(`,${stroke.p.join(",")},`));
    if (!JSON.parse(left).every(isPiece)) return json({ error: "That isn't erasing." }, 400);
    await d1.prepare("update rsvps set doodle = ? where id = ?").bind(left, id).run();
    return json({ ok: true });
  }

  const key = String(body?.key ?? "");
  if (!Number.isInteger(id) || !key) return json({ error: "That isn't your card." }, 403);
  const mine = await d1
    .prepare("select id from rsvps where id = ? and edit_key = ? and party = ?")
    .bind(id, key, PARTY)
    .first();
  if (!mine) return json({ error: "That isn't your card." }, 403);

  if (body.doodle !== undefined) {
    const doodle = cleanDoodle(body.doodle);
    if (doodle === null) return json({ error: "That scribble is too much." }, 400);
    await d1.prepare("update rsvps set doodle = ? where id = ?").bind(doodle, id).run();
  }

  if (body.slot !== undefined) {
    const slot = Number(body.slot);
    const taken = await takenSlots(d1, PARTY);
    const last = Math.max(RACK_POCKETS, ...taken);
    if (!Number.isInteger(slot) || slot < 1 || slot > last) return json({ error: "No such pocket." }, 400);
    try {
      await d1.prepare("update rsvps set slot = ? where id = ?").bind(slot, id).run();
    } catch (err) {
      if (!/unique/i.test(String(err?.message))) throw err;
      return json({ error: "That pocket is taken." }, 409);
    }
  }
  return json({ ok: true });
}

// A doodle is a list of crayon strokes on the card: [{ c: "#rrggbb", p: [x, y, x, y, …] }]
// in card units. Returns it as compact JSON, or null if it is malformed or too big.
function cleanDoodle(input) {
  if (!Array.isArray(input) || input.length > 80) return null;
  const strokes = [];
  for (const stroke of input) {
    const points = stroke?.p;
    if (!/^#[0-9a-f]{6}$/i.test(String(stroke?.c))) return null;
    if (!Array.isArray(points) || points.length < 2 || points.length % 2 || points.length > 600) return null;
    if (!points.every((n) => Number.isFinite(n) && n >= -5 && n <= 215)) return null;
    strokes.push({ c: stroke.c.toLowerCase(), p: points.map((n) => Math.round(n)) });
  }
  const text = JSON.stringify(strokes);
  return text.length > 8000 ? null : text;
}
