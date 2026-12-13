// Hosts only: email everyone who RSVP'd to this party with an email address.
// Slug Central's "Email everyone" box uses this.
//   GET  /api/blast?key=ADMIN_KEY   → { ready, from, recipients, blasts: [the ones sent before] }
//   POST /api/blast  { key, subject, message, together?, test_to?, image?, files? }
//        sends it to every guest: one email each, or with together, one email
//        with everyone on it (they see each other and can reply all; 50 a
//        time, Resend's limit). With test_to, only to that address.
//        image is an optional picture as a data: URL (JPEG, PNG, GIF or
//        WebP, 1.5 MB at most), shown under the message: it goes in the
//        email itself as an inline attachment. files are attachments (PDFs,
//        say), uploaded first to /api/blast-file: a list of their ids. All
//        together they can be as big as Resend allows (40 MB an email, after
//        Base64). With a picture or files, the emails go one at a time
//        (Resend's batch sending can't carry attachments).
// Older blasts showed their picture from /api/blast-image; that still works.
//        Returns { sent, failed, results }: sent and failed count guests.
// Sending needs email set up (see ../_email.js). Blasts are logged in the
// email_blasts table.

import { PARTY } from "../_party.js";
import { emailReady, sendEmails } from "../_email.js";
import { db } from "./rsvp.js";
import { describeFiles, TOTAL_MAX } from "./blast-file.js";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const isEmail = (text) => /^\S+@\S+\.\S+$/.test(text);
const TOGETHER_MAX = 50; // addresses on one email, Resend's limit
const IMAGE_MAX = 1.5 * 1024 * 1024; // bytes, decoded
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
// "2026-12-Company-Holiday-Party" → "Company Holiday Party"
const partyName = PARTY.replace(/^\d{4}-\d{2}-/, "").replace(/-/g, " ");

let ready;
async function table(d1) {
  ready ??= d1
    .prepare(
      `create table if not exists email_blasts (
        id         integer primary key autoincrement,
        party      text    not null,
        sent_at    text    not null default (datetime('now')),
        subject    text    not null,
        message    text    not null,
        recipients integer not null,
        delivered  integer not null
      )`
    )
    .run()
    .catch((err) => {
      ready = undefined;
      throw err;
    });
  await ready;
}

// Everyone coming to this party with an email, once each (not those who can't make it).
async function guests(d1) {
  const { results } = await d1
    .prepare("select name, email from rsvps where party = ? and not coalesce(declined, 0) and email is not null and trim(email) != '' order by id")
    .bind(PARTY)
    .all();
  const seen = new Map();
  for (const r of results) {
    const email = r.email.trim();
    if (isEmail(email) && !seen.has(email.toLowerCase())) seen.set(email.toLowerCase(), { name: r.name, email });
  }
  return [...seen.values()];
}

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A picture from the form, { type, data (base64) }, or { error }.
function readImage(input) {
  const match = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(input));
  if (!match || !IMAGE_TYPES.includes(match[1])) return { error: "The picture should be a JPEG, PNG, GIF or WebP." };
  if (match[2].length * 0.75 > IMAGE_MAX) return { error: "The picture is too big (1.5 MB at most)." };
  return { type: match[1], data: match[2] };
}

// The email itself, dressed like the party site: the envelope (logo and the
// party's name) on the wall, the time card under it with the date, the
// subject and the hosts' message typed on it, the picture under that if
// there is one (cid:picture, attached inline), and a line on the wall
// saying why it came. The textures and logo are /email/* (shared/email),
// plain JPEG and PNG for mail apps. Mail apps that can't load the
// typewriter font fall back to Courier.
function compose(subject, message, site, together, hasPicture, origin) {
  const why = together
    ? `Sent to everyone who RSVP'd to the ${partyName} at ${site} with an email, so "reply all" reaches the whole list. Reply just to us if you'd rather not get these.`
    : `You're getting this because you RSVP'd to the ${partyName} at ${site}. Reply if you'd rather not get these.`;
  const text = `${message}${hasPicture ? "\n\n(A picture is attached.)" : ""}\n\n—\n${why}`;
  const asset = (name) => `${origin}/email/${name}`;
  const type = `'Special Elite','Courier New',Courier,monospace`;
  const ink = "#1b1d2a";
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "2-digit", year: "numeric" })
    .format(new Date())
    .toUpperCase();
  const field = (label, value) =>
    `<tr><td style="padding:0 0 10px;font:15px/1.3 ${type};color:${ink};white-space:nowrap;vertical-align:bottom;width:1%">${label}</td>` +
    `<td style="padding:0 0 10px 8px;vertical-align:bottom"><div style="border-bottom:2px solid ${ink};padding:0 2px 1px;font:bold 17px/1.25 ${type};color:${ink}">${escape(value)}</div></td></tr>`;
  const picture = hasPicture
    ? `<img src="cid:picture" alt="" width="408" style="display:block;width:100%;max-width:408px;height:auto;margin:22px 0 0;border:0;box-shadow:0 3px 8px rgba(0,0,0,0.3)">`
    : "";
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Special+Elite&display=swap" rel="stylesheet">
<title>${escape(subject)}</title></head>
<body style="margin:0;padding:0;background:#b2b7a8 url('${asset("wall.jpg")}') 0 0 / 500px auto">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" background="${asset("wall.jpg")}" bgcolor="#b2b7a8" style="background:#b2b7a8 url('${asset("wall.jpg")}') 0 0 / 500px auto">
<tr><td align="center" style="padding:28px 12px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px">
<tr><td background="${asset("sleeve.jpg")}" bgcolor="#d8d2bd" align="center" style="padding:26px 18px 30px;background:#d8d2bd url('${asset("sleeve.jpg")}') 0 0 / 400px auto;border-radius:22px 22px 3px 3px;box-shadow:0 8px 14px rgba(0,0,0,0.35)">
<img src="${asset("logo.png")}" width="150" height="83" alt="S&amp;D" style="display:block;margin:0 auto;border:0;width:150px;height:auto">
<div style="margin:18px 0 0;font:bold 26px/1.1 ${type};color:#3a4048;text-decoration:underline">${escape(partyName)}</div>
</td></tr>
<tr><td style="padding:0 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td background="${asset("card.jpg")}" bgcolor="#f0eee9" style="padding:26px 20px 28px;background:#f0eee9 url('${asset("card.jpg")}') 0 0 / 400px auto;border-top:4px solid ${ink};box-shadow:0 6px 14px rgba(0,0,0,0.3)">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${field("Date", date)}${field("Re", subject)}</table>
<div style="margin:16px 0 0;padding:18px 0 0;border-top:2px solid ${ink};white-space:pre-wrap;font:17px/1.5 ${type};color:${ink}">${escape(message)}</div>${picture}
</td></tr>
</table>
</td></tr>
<tr><td style="padding:22px 24px 0;font:12px/1.5 ${type};color:#2c3138;text-align:center">${escape(why)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject, text, html };
}

async function fromHost(env, key) {
  if (!env.ADMIN_KEY) return json({ error: "ADMIN_KEY is not set on this deployment." }, 503);
  if (key !== env.ADMIN_KEY) return json({ error: "Wrong key." }, 403);
  if (!env.DB) return json({ error: "No database is set up yet." }, 503);
  return null;
}

export async function onRequestGet({ env, request }) {
  const refusal = await fromHost(env, new URL(request.url).searchParams.get("key"));
  if (refusal) return refusal;
  const d1 = await db(env);
  await table(d1);
  const { results } = await d1
    .prepare("select sent_at, subject, recipients, delivered from email_blasts where party = ? order by id desc")
    .bind(PARTY)
    .all();
  return json({
    ready: emailReady(env),
    missing: ["RESEND_API_KEY", "EMAIL_FROM"].filter((name) => !env[name]),
    from: env.EMAIL_FROM || null,
    recipients: (await guests(d1)).length,
    blasts: results,
  });
}

export async function onRequestPost({ env, request }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Expected JSON." }, 400);
  }
  const refusal = await fromHost(env, body?.key);
  if (refusal) return refusal;
  if (!emailReady(env)) return json({ error: "Email isn't set up yet (RESEND_API_KEY and EMAIL_FROM)." }, 503);

  const subject = String(body.subject ?? "").trim();
  const message = String(body.message ?? "").replace(/\r\n/g, "\n").trim();
  if (!subject || subject.length > 150) return json({ error: "Write a subject (150 characters at most)." }, 400);
  if (!message || message.length > 5000) return json({ error: "Write a message (5,000 characters at most)." }, 400);
  const testTo = String(body.test_to ?? "").trim();
  if (testTo && !isEmail(testTo)) return json({ error: "That test address doesn't look right." }, 400);

  let image = null;
  if (body.image) {
    image = readImage(body.image);
    if (image.error) return json({ error: image.error }, 400);
  }
  const fileIds = [...new Set([].concat(body.files ?? []).map(String))];
  if (fileIds.length > 20) return json({ error: "Attach 20 files at most." }, 400);

  const d1 = await db(env);
  await table(d1);
  const to = testTo ? [{ email: testTo }] : await guests(d1);
  if (!to.length) return json({ error: "Nobody who RSVP'd gave an email address yet." }, 400);

  const site = new URL(request.url);
  const files = await describeFiles(d1, fileIds);
  if (Object.keys(files).length < fileIds.length) return json({ error: "An attached file went missing: attach it again." }, 400);
  // Resend counts attachments after Base64, which makes them a third bigger.
  const base64 = (bytes) => Math.ceil(bytes / 3) * 4;
  const total = (image ? image.data.length : 0) + Object.values(files).reduce((n, f) => n + base64(f.size), 0);
  if (total > TOTAL_MAX) return json({ error: "The attachments are too big together (about 30 MB of files at most)." }, 400);
  const attachments = [];
  if (image) {
    const ext = image.type.split("/")[1].replace("jpeg", "jpg");
    attachments.push({ filename: `picture.${ext}`, content: image.data, content_type: image.type, content_id: "picture" });
  }
  // Resend fetches each file from the site as it sends.
  for (const [id, f] of Object.entries(files)) attachments.push({ filename: f.name, path: `${site.origin}/api/blast-file?id=${id}` });

  const together = Boolean(body.together);
  const email = {
    ...compose(testTo ? `[Test] ${subject}` : subject, message, site.host, together, Boolean(image), site.origin),
    ...(attachments.length ? { attachments } : {}),
  };
  const addresses = to.map((guest) => guest.email);
  // One email each, or everyone together on as few emails as Resend allows.
  const groups = [];
  if (together && !testTo) for (let i = 0; i < addresses.length; i += TOGETHER_MAX) groups.push(addresses.slice(i, i + TOGETHER_MAX));
  else groups.push(...addresses);
  const results = await sendEmails(env, groups.map((group) => ({ to: group, ...email })));
  const sent = results.reduce((n, r) => n + (r.ok ? [].concat(r.to).length : 0), 0);
  const failed = addresses.length - sent;
  if (!testTo) {
    await d1
      .prepare("insert into email_blasts (party, subject, message, recipients, delivered) values (?, ?, ?, ?, ?)")
      .bind(PARTY, subject, message, to.length, sent)
      .run();
  }
  return json({ sent, failed, results }, sent ? 200 : 502);
}
