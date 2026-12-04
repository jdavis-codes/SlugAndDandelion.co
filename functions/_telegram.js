// The Telegram channel for host notices (see _notify.js).
// Set on the Pages project (Settings → Variables and Secrets):
//   TELEGRAM_BOT_TOKEN   the bot's token from @BotFather (as a secret)
//   TELEGRAM_CHAT_ID     who to message: one chat id or several, comma
//                        separated (a group's id starts with a minus)
// With either missing this channel is off.

// Sends one message to every chat and says how each went:
// [{ to, ok, status, detail }]. Never throws. `message` is plain text, or
// { html, text }: Telegram-flavoured HTML (<b>, <i>, with &, < and >
// escaped), and the same as plain text in case Telegram won't take the HTML.
export async function sendTelegram(env, message) {
  const { html, text } = typeof message === "string" ? { text: message } : message;
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: to } = env;
  if (!token || !to) return [];
  const chats = to.split(",").map((id) => id.trim()).filter(Boolean);
  return Promise.all(
    chats.map(async (chat) => {
      try {
        const send = (body) =>
          fetch(`https://api.telegram.org/bot${token.trim()}/sendMessage`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: chat, link_preview_options: { is_disabled: true }, ...body }),
          });
        let resp = await send(html ? { text: html, parse_mode: "HTML" } : { text });
        // Formatting it couldn't read: send it plain rather than not at all.
        if (html && resp.status === 400 && /parse entities/i.test(await resp.clone().text())) resp = await send({ text });
        const detail = resp.ok ? "sent" : (await resp.text()).slice(0, 300);
        if (!resp.ok) console.error("Telegram notice failed", resp.status, detail);
        return { to: chat, ok: resp.ok, status: resp.status, detail };
      } catch (err) {
        // (not the error itself: its URL holds the token)
        console.error("Telegram notice failed", String(err?.message));
        return { to: chat, ok: false, status: 0, detail: "Could not reach Telegram." };
      }
    })
  );
}
