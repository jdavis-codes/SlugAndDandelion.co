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
// /api/notify-test?key=ADMIN_KEY sends a test on every channel.

import { sendTelegram } from "./_telegram.js";
import { sendWebPush } from "./_webpush.js";

// message: { title, body?, fields?, url?, tag? }
//   title    the first line: all a locked phone may show, so put what matters there
//   body     a plain line or two under it
//   fields   [[label, value], …], one per line; Telegram shows the labels in
//            bold, phones as "Label: value". Empty values are left out.
//   url      where a tapped notification goes
//   tag      notices with the same tag replace one another on a device
// Returns { delivered, telegram: […], push: […] }; delivered is true if it
// reached anyone at all. Never throws.
export async function notifyHosts(env, d1, message) {
  const fields = (message.fields || []).filter(([, value]) => value != null && String(value).trim() !== "");
  const plain = [message.body, ...fields.map(([label, value]) => `${label}: ${value}`)].filter(Boolean).join("\n");
  // Telegram's HTML: the title in bold, a blank line, then the bold-labelled fields.
  const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = [
    `<b>${esc(message.title)}</b>`,
    ...(message.body ? [esc(message.body)] : []),
    ...(fields.length ? ["", ...fields.map(([label, value]) => `<b>${esc(label)}:</b> ${esc(value)}`)] : []),
  ].join("\n");
  const text = [message.title, plain].filter(Boolean).join("\n");
  const [telegram, push] = await Promise.all([
    sendTelegram(env, { html, text }),
    sendWebPush(d1, { ...message, body: plain }),
  ]);
  return { delivered: [...telegram, ...push].some((r) => r.ok), telegram, push };
}
