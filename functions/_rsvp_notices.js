// Tells the hosts about RSVPs (through _notify.js), and keeps track of which
// they have been told about: every RSVP has a notified_at, empty until its
// notice has gone out, so one that failed, or was filed before any channel
// was set up, goes with the next batch.

import { notifyHosts } from "./_notify.js";

const BATCH = 10; // notices per run: Telegram allows a group about 20 a minute
const CLAIM_MS = 2 * 60 * 1000; // how long a run has to send a notice it has claimed

// Sends a notice for each RSVP of this party that has not had one, oldest
// first, and marks the ones that went. Returns { sent, pending }.
export async function sendPendingRsvps(env, d1, party) {
  let sent = 0;
  const { results } = await d1
    .prepare("select * from rsvps where party = ? and notified_at is null order by id limit ?")
    .bind(party, BATCH)
    .all();
  const { n: headcount } = results.length
    ? await d1.prepare("select count(*) + coalesce(sum(guests), 0) as n from rsvps where party = ? and not coalesce(declined, 0)").bind(party).first()
    : {};
  for (const rsvp of results) {
    // Two runs at once must not both send it: whoever claims the row sends.
    const now = Date.now();
    const claim = await d1
      .prepare("update rsvps set notify_claim = ? where id = ? and notified_at is null and (notify_claim is null or notify_claim < ?)")
      .bind(now, rsvp.id, now - CLAIM_MS)
      .run();
    if (!claim.meta.changes) continue;
    // Reaching anyone counts: retrying for one bad chat or one dead phone
    // would send everyone else the same RSVP again and again.
    const { delivered } = await notifyHosts(env, d1, describe(rsvp, headcount));
    await d1
      .prepare(delivered ? "update rsvps set notified_at = datetime('now'), notify_claim = null where id = ?" : "update rsvps set notify_claim = null where id = ?")
      .bind(rsvp.id)
      .run();
    if (!delivered) break; // nobody to tell, or nothing is getting through: leave the rest for next time
    sent++;
  }
  const { n: pending } = await d1.prepare("select count(*) as n from rsvps where party = ? and notified_at is null").bind(party).first();
  return { sent, pending };
}

// What the notice says. This is the part to change for a different form.
export function describe(rsvp, headcount) {
  const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
  // created_at is UTC, "YYYY-MM-DD HH:MM:SS". Only worth saying if it is old news.
  const filed = Date.parse(`${String(rsvp.created_at).replace(" ", "T")}Z`);
  const late = Number.isFinite(filed) && Date.now() - filed > 10 * 60 * 1000;
  const guests = rsvp.guests > 0 ? ` +${rsvp.guests}` : "";
  return {
    // Who, with their guests, and the new headcount, up front: a locked
    // phone shows only the first line.
    title: rsvp.declined ? `${rsvp.name} can't make it · ${headcount} total` : `${rsvp.name}${guests} RSVP'd · ${headcount} total`,
    // Then their message to the host, so it shows on a locked phone too.
    body: [rsvp.message && `“${String(rsvp.message).trim()}”`, role].filter(Boolean).join("\n"),
    fields: [
      ["Email", rsvp.email],
      ["Phone", rsvp.phone],
      ["Filed", late ? `${String(rsvp.created_at).slice(0, 16)} UTC` : null],
    ],
    url: "/hosts/", // tapping it opens the hosts app's guest list
  };
}
