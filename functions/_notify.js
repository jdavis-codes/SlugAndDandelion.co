// Messages the hosts on Telegram when an RSVP is filed.
// Set on the Pages project (Settings → Variables and Secrets):
//   TELEGRAM_BOT_TOKEN   the bot's token from @BotFather (as a secret)
//   TELEGRAM_CHAT_ID     who to message: one chat id or several, comma separated
// With either missing, nothing is sent (RSVPs wait until they are set).
// /api/notify-test?key=ADMIN_KEY sends a test message, reports what Telegram
// said, and sends any RSVPs still waiting.

// Every RSVP has a notified_at, empty until its message has gone out, so one
// that failed (Telegram down, variables not set yet) goes with the next batch.
const BATCH = 10; // messages per run: Telegram allows a group about 20 a minute
const CLAIM_MS = 2 * 60 * 1000; // how long a run has to send a message it has claimed

// Sends a message for each RSVP of this party that has not had one, oldest
// first, and marks the ones that went. Returns { sent, pending }.
export async function sendPending(env, d1, party) {
  let sent = 0;
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    const { results } = await d1
      .prepare("select * from rsvps where party = ? and notified_at is null order by id limit ?")
      .bind(party, BATCH)
      .all();
    const { n: headcount } = results.length
      ? await d1.prepare("select count(*) + coalesce(sum(guests), 0) as n from rsvps where party = ?").bind(party).first()
      : {};
    for (const rsvp of results) {
      // Two runs at once must not both send it: whoever claims the row sends.
      const now = Date.now();
      const claim = await d1
        .prepare("update rsvps set notify_claim = ? where id = ? and notified_at is null and (notify_claim is null or notify_claim < ?)")
        .bind(now, rsvp.id, now - CLAIM_MS)
        .run();
      if (!claim.meta.changes) continue;
      // With several chats, reaching any of them counts: retrying for one bad
      // chat id would send the others the same RSVP again and again.
      const delivered = (await sendTelegram(env, describe(rsvp, headcount))).some((r) => r.ok);
      await d1
        .prepare(delivered ? "update rsvps set notified_at = datetime('now'), notify_claim = null where id = ?" : "update rsvps set notify_claim = null where id = ?")
        .bind(rsvp.id)
        .run();
      if (!delivered) break; // Telegram is refusing: leave the rest for next time
      sent++;
    }
  }
  const { n: pending } = await d1.prepare("select count(*) as n from rsvps where party = ? and notified_at is null").bind(party).first();
  return { sent, pending };
}

function describe(rsvp, headcount) {
  const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
  // created_at is UTC, "YYYY-MM-DD HH:MM:SS". Only worth saying if it is old news.
  const filed = Date.parse(`${String(rsvp.created_at).replace(" ", "T")}Z`);
  const late = Number.isFinite(filed) && Date.now() - filed > 10 * 60 * 1000;
  const lines = [
    `RSVP: ${rsvp.name}${rsvp.guests ? ` +${rsvp.guests}` : ""}${role ? ` (${role})` : ""}`,
    rsvp.boss_message && `To the boss: ${rsvp.boss_message}`,
    rsvp.message && `To the host: ${rsvp.message}`,
    rsvp.email && `Email: ${rsvp.email}`,
    rsvp.phone && `Phone: ${rsvp.phone}`,
    late && `Filed: ${String(rsvp.created_at).slice(0, 16)} UTC`,
    `Headcount: ${headcount}`,
  ];
  return lines.filter(Boolean).join("\n");
}

// Sends one message to every chat in TELEGRAM_CHAT_ID and says how each went:
// [{ chat, ok, status, detail }]. Never throws.
export async function sendTelegram(env, text) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: to } = env;
  if (!token || !to) return [];
  const chats = to.split(",").map((id) => id.trim()).filter(Boolean);
  return Promise.all(
    chats.map(async (chat) => {
      try {
        const resp = await fetch(`https://api.telegram.org/bot${token.trim()}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
        });
        const detail = resp.ok ? "sent" : (await resp.text()).slice(0, 300);
        if (!resp.ok) console.error("RSVP message failed", resp.status, detail);
        return { chat, ok: resp.ok, status: resp.status, detail };
      } catch (err) {
        // (not the error itself: its URL holds the token)
        console.error("RSVP message failed", String(err?.message));
        return { chat, ok: false, status: 0, detail: "Could not reach Telegram." };
      }
    })
  );
}
