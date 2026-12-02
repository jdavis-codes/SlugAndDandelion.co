// Messages the hosts on Telegram when an RSVP is filed.
// Set on the Pages project (Settings → Variables and Secrets):
//   TELEGRAM_BOT_TOKEN   the bot's token from @BotFather (as a secret)
//   TELEGRAM_CHAT_ID     who to message: one chat id or several, comma separated
// With either missing, nothing is sent. /api/notify-test?key=ADMIN_KEY sends a
// test message and reports what Telegram said.

export async function notifyRsvp(env, rsvp, headcount) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;

  const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
  const lines = [
    `RSVP: ${rsvp.name}${rsvp.guests ? ` +${rsvp.guests}` : ""}${role ? ` (${role})` : ""}`,
    rsvp.boss_message && `To the boss: ${rsvp.boss_message}`,
    rsvp.message && `To the host: ${rsvp.message}`,
    rsvp.email && `Email: ${rsvp.email}`,
    rsvp.phone && `Phone: ${rsvp.phone}`,
    `Headcount: ${headcount}`,
  ];
  await sendTelegram(env, lines.filter(Boolean).join("\n"));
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
