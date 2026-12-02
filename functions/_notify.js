// Notices to the hosts' phones. Nothing here knows about RSVPs or about this
// month's party, so it carries over as is: to be told about something else,
// call notifyHosts from the function that handles it.
//
//   await notifyHosts(env, env.DB, { title: "New guestbook entry", body: "…", url: "/" });
//
// It goes out on every channel that is set up, and each is off until it is:
//   Telegram   a bot messages a chat or group          (_telegram.js)
//   Web push   notifications on the hosts' own devices  (_webpush.js, /hosts/)
// To add a channel, write its send function (returning [{ to, ok, status,
// detail }], never throwing) and add it to the list below.
//
// /hosts/ (or /api/notify-test?key=ADMIN_KEY) sends a test on every channel.

import { sendTelegram } from "./_telegram.js";
import { sendWebPush } from "./_webpush.js";

// message: { title, body?, url?, tag? }. url is where a tapped notification
// goes; notices with the same tag replace one another on a device.
// options (for tests): { only: "telegram" | "push", device: a push endpoint }.
// Returns { delivered, telegram: […], push: […] }; delivered is true if it
// reached anyone at all. Never throws.
export async function notifyHosts(env, d1, message, { only, device } = {}) {
  const text = [message.title, message.body].filter(Boolean).join("\n");
  const [telegram, push] = await Promise.all([
    only && only !== "telegram" ? [] : sendTelegram(env, text),
    only && only !== "push" ? [] : sendWebPush(d1, message, device),
  ]);
  return { delivered: [...telegram, ...push].some((r) => r.ok), telegram, push };
}
