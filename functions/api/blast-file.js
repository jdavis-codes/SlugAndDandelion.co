// Files attached to email blasts (see blast.js). They are uploaded here in
// pieces, so no request has to hold a whole big file, and Resend fetches
// each one from here when it sends the email.
//   POST /api/blast-file?key=ADMIN_KEY&name=…&type=…[&id=…]   body: the next piece (raw bytes, 1 MB at most)
//        → { id, size }. Leave out id for a file's first piece; send the
//          rest with the id it returns, in order.
//   GET  /api/blast-file?id=…   → the whole file. The id is long and random:
//        only Resend (and whoever gets the email) learns it.
// Files are kept a week (the table email_files), then cleared out.

import { db } from "./rsvp.js";
import { PARTY } from "../_party.js";

export const PIECE_MAX = 1024 * 1024; // a D1 value holds 2 MB
export const TOTAL_MAX = 40 * 1024 * 1024; // Resend: 40 MB an email, after Base64

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

let ready;
export async function fileTable(d1) {
  ready ??= d1
    .prepare(
      `create table if not exists email_files (
        id         text    not null,
        part       integer not null,
        party      text    not null,
        created_at text    not null default (datetime('now')),
        name       text    not null,
        type       text    not null,
        data       blob    not null,
        primary key (id, part)
      )`
    )
    .run()
    .catch((err) => {
      ready = undefined;
      throw err;
    });
  await ready;
}

// Each uploaded file's name, type and size: { id: { name, type, size } }.
export async function describeFiles(d1, ids) {
  await fileTable(d1);
  const files = {};
  for (const id of ids) {
    const row = await d1
      .prepare("select name, type, sum(length(data)) as size, count(*) as parts from email_files where id = ? group by id")
      .bind(id)
      .first();
    if (row) files[id] = { name: row.name, type: row.type, size: row.size };
  }
  return files;
}

const validId = (id) => /^[0-9a-f]{32}$/.test(id);

export async function onRequestPost({ env, request }) {
  const url = new URL(request.url);
  if (!env.ADMIN_KEY) return json({ error: "ADMIN_KEY is not set on this deployment." }, 503);
  if (url.searchParams.get("key") !== env.ADMIN_KEY) return json({ error: "Wrong key." }, 403);
  const d1 = await db(env);
  if (!d1) return json({ error: "No database is set up yet." }, 503);
  await fileTable(d1);

  const piece = new Uint8Array(await request.arrayBuffer());
  if (!piece.length || piece.length > PIECE_MAX) return json({ error: "Each piece should be 1 MB at most." }, 400);
  const name = (url.searchParams.get("name") || "").replace(/[\\/\u0000-\u001f"]/g, "").trim().slice(-100) || "attachment";
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(url.searchParams.get("type") || "") ? url.searchParams.get("type") : "application/octet-stream";

  let id = url.searchParams.get("id");
  let part = 0;
  if (id) {
    if (!validId(id)) return json({ error: "No such file." }, 404);
    const row = await d1.prepare("select count(*) as parts, sum(length(data)) as size from email_files where id = ?").bind(id).first();
    if (!row?.parts) return json({ error: "No such file." }, 404);
    if (row.size + piece.length > TOTAL_MAX) return json({ error: "That file is too big to email (40 MB at most)." }, 400);
    part = row.parts;
  } else {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    // A new file: clear out last week's.
    await d1.prepare("delete from email_files where created_at < datetime('now', '-7 days')").run();
  }
  await d1
    .prepare("insert into email_files (id, part, party, name, type, data) values (?, ?, ?, ?, ?, ?)")
    .bind(id, part, PARTY, name, type, piece)
    .run();
  const { size } = await d1.prepare("select sum(length(data)) as size from email_files where id = ?").bind(id).first();
  return json({ id, size });
}

export async function onRequestGet({ env, request }) {
  const id = new URL(request.url).searchParams.get("id") || "";
  const d1 = validId(id) && (await db(env));
  if (!d1) return new Response("Not found", { status: 404 });
  await fileTable(d1);
  const head = await d1
    .prepare("select name, type, count(*) as parts, sum(length(data)) as size from email_files where id = ? group by id")
    .bind(id)
    .first();
  if (!head) return new Response("Not found", { status: 404 });
  // Piece by piece, so the whole file is never in memory at once.
  let part = 0;
  const body = new ReadableStream({
    async pull(controller) {
      if (part >= head.parts) return controller.close();
      const row = await d1.prepare("select data from email_files where id = ? and part = ?").bind(id, part++).first();
      controller.enqueue(new Uint8Array(row.data));
    },
  });
  return new Response(body, {
    headers: {
      "content-type": head.type,
      "content-length": String(head.size),
      "content-disposition": `attachment; filename="${encodeURIComponent(head.name)}"; filename*=UTF-8''${encodeURIComponent(head.name)}`,
      "cache-control": "private, max-age=604800",
    },
  });
}
