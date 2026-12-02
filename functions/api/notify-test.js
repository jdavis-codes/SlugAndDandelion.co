// Hosts only: checks the RSVP notice without filing an RSVP.
//   GET /api/notify-test?key=ADMIN_KEY  → sends a test message to each chat and
//                                         reports which variables are set and
//                                         what Telegram answered. If it got
//                                         through, also sends the next batch of
//                                         RSVPs still waiting for their message
//                                         (reload until pending is 0).

import { PARTY } from "../_party.js";
import { sendPending, sendTelegram } from "../_notify.js";
import { db } from "./rsvp.js";

export async function onRequestGet({ env, request }) {
  const key = new URL(request.url).searchParams.get("key");
  const admin = Boolean(env.ADMIN_KEY) && key === env.ADMIN_KEY;
  let body = { error: env.ADMIN_KEY ? "Wrong key." : "ADMIN_KEY is not set on this deployment." };
  if (admin) {
    const results = await sendTelegram(env, "Test from the RSVP notifier. It works.");
    body = {
      TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN ? "set" : "missing",
      TELEGRAM_CHAT_ID: env.TELEGRAM_CHAT_ID ? "set" : "missing",
      results,
    };
    const d1 = await db(env);
    if (d1) body.rsvps = await sendPending(results.some((r) => r.ok) ? env : {}, d1, PARTY);
  }
  return new Response(JSON.stringify(body, null, 2), {
    status: admin ? 200 : 403,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
