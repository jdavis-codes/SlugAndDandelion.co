// Hosts only: checks the notices without filing an RSVP.
//   GET /api/notify-test?key=ADMIN_KEY  → sends a test on every channel and
//                                         reports which are set up and what
//                                         each answered. If it reached anyone,
//                                         also sends the next batch of RSVPs
//                                         still waiting for their notice
//                                         (again until pending is 0).
//     &chat=<Telegram chat id>            → instead, a sample RSVP notice to
//                                         that one chat only (nothing else
//                                         is sent), to see the layout

import { PARTY } from "../_party.js";
import { notifyHosts } from "../_notify.js";
import { describe, sendPendingRsvps } from "../_rsvp_notices.js";
import { listSubscriptions } from "../_webpush.js";
import { db } from "./rsvp.js";

export async function onRequestGet({ env, request }) {
  const params = new URL(request.url).searchParams;
  const key = params.get("key");
  const chat = params.get("chat");
  const admin = Boolean(env.ADMIN_KEY) && key === env.ADMIN_KEY;
  let body = { error: env.ADMIN_KEY ? "Wrong key." : "ADMIN_KEY is not set on this deployment." };
  if (admin && chat) {
    // A made-up RSVP in the real layout, to one chat.
    const sample = describe(
      { name: "Test Guest", guests: 2, position: "Notification Tester", dept: "Quality Assurance", message: "Bringing a pie", email: "test@example.com", phone: "555 0100", created_at: new Date().toISOString().slice(0, 19).replace("T", " ") },
      12
    );
    const test = await notifyHosts({ ...env, TELEGRAM_CHAT_ID: chat }, null, { ...sample, title: `TEST · ${sample.title}` });
    body = { telegram: { results: test.telegram } };
  } else if (admin) {
    const d1 = await db(env);
    const devices = d1 ? await listSubscriptions(d1) : []; // (before the test: it forgets dead ones)
    const message = { title: "Test notice", body: `It works. (${new Date().toISOString().slice(11, 19)} UTC)`, url: "/hosts/", tag: `test-${Date.now()}` };
    const test = await notifyHosts(env, d1, message);
    body = {
      telegram: { TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN ? "set" : "missing", TELEGRAM_CHAT_ID: env.TELEGRAM_CHAT_ID ? "set" : "missing", results: test.telegram },
      push: { devices: devices.map((d) => d.label || new URL(d.endpoint).hostname), results: test.push },
    };
    if (d1) body.rsvps = test.delivered ? await sendPendingRsvps(env, d1, PARTY) : { sent: 0, pending: "not checked: the test reached nobody" };
  }
  return new Response(JSON.stringify(body, null, 2), {
    status: admin ? 200 : 403,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
