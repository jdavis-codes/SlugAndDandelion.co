// Signing a host's device up for web push notices (the /hosts/ page uses this).
//   GET    /api/push   → { publicKey }   the site's push key, or null if web push is not set up
//   POST   /api/push   { key, subscription, label? }   sign this device up (key: the ADMIN_KEY secret)
//   DELETE /api/push   { key, endpoint }               sign it off again

import { pushReady, removeSubscription, saveSubscription } from "../_webpush.js";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function onRequestGet({ env }) {
  return json({ publicKey: pushReady(env) ? env.VAPID_PUBLIC_KEY.trim() : null });
}

// Reads the request and checks it is from a host. Returns [body] or [null, refusal].
async function fromHost(env, request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return [null, json({ error: "Expected JSON." }, 400)];
  }
  if (!env.ADMIN_KEY) return [null, json({ error: "ADMIN_KEY is not set on this deployment." }, 503)];
  if (body?.key !== env.ADMIN_KEY) return [null, json({ error: "Wrong key." }, 403)];
  if (!env.DB) return [null, json({ error: "No database is set up yet (bind a D1 database as DB)." }, 503)];
  return [body];
}

export async function onRequestPost({ env, request }) {
  const [body, refusal] = await fromHost(env, request);
  if (refusal) return refusal;
  if (!pushReady(env)) return json({ error: "Web push is not set up yet (VAPID keys are missing)." }, 503);
  if (!(await saveSubscription(env.DB, body.subscription, body.label))) return json({ error: "That is not a push subscription." }, 400);
  return json({ ok: true }, 201);
}

export async function onRequestDelete({ env, request }) {
  const [body, refusal] = await fromHost(env, request);
  if (refusal) return refusal;
  await removeSubscription(env.DB, body.endpoint);
  return json({ ok: true });
}
