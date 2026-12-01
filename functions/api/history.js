// GET /api/history?after=<id>  → the drawing history, oldest first, 5000 at a time.
import { PARTY } from "../_party.js";
import { readLog } from "../_history.js";

export async function onRequestGet({ env, request }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (!env.DB) return new Response(JSON.stringify({ events: [] }), { headers });
  const after = Number(new URL(request.url).searchParams.get("after")) || 0;
  const events = await readLog(env.DB, PARTY, after);
  return new Response(JSON.stringify({ events, more: events.length === 5000 }), { headers });
}
