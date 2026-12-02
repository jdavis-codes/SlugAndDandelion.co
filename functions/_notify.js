// Messages the hosts on Telegram when an RSVP is filed.
// Set on the Pages project (Settings → Variables and Secrets):
//   TELEGRAM_BOT_TOKEN   the bot's token from @BotFather (as a secret)
//   TELEGRAM_CHAT_ID     who to message: one chat id or several, comma separated
// With either missing, nothing is sent.

export async function notifyRsvp(env, rsvp, headcount) {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: to } = env;
  if (!token || !to) return;

  const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
  const lines = [
    `RSVP: ${rsvp.name}${rsvp.guests ? ` +${rsvp.guests}` : ""}${role ? ` (${role})` : ""}`,
    rsvp.boss_message && `To the boss: ${rsvp.boss_message}`,
    rsvp.message && `Note: ${rsvp.message}`,
    [rsvp.email, rsvp.phone].filter(Boolean).join(" · "),
    `Headcount: ${headcount}`,
  ];
  const text = lines.filter(Boolean).join("\n");

  const chats = to.split(",").map((id) => id.trim()).filter(Boolean);
  // A message is a nice-to-have: an RSVP is never refused because one failed.
  await Promise.all(
    chats.map(async (chat) => {
      try {
        const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text, link_preview_options: { is_disabled: true } }),
        });
        if (!resp.ok) console.error("RSVP message failed", resp.status, await resp.text());
      } catch (err) {
        console.error("RSVP message failed", String(err?.message)); // (not the error itself: its URL holds the token)
      }
    })
  );
}
