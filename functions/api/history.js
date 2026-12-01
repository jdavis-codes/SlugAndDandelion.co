// GET /api/history?key=<ADMIN_KEY>&after=<id>  → the drawing history, oldest
// first, 5000 at a time. Hosts only: it needs the ADMIN_KEY secret set on the
// Cloudflare Pages project.
import { PARTY } from "../_party.js";
import { readLog } from "../_history.js";

export async function onRequestGet({ env, request }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
  const url = new URL(request.url);
  if (!env.ADMIN_KEY) return reply({ error: "No ADMIN_KEY is set on the site yet." }, 503);
  if (url.searchParams.get("key") !== env.ADMIN_KEY) return reply({ error: "Wrong key." }, 403);
  if (!env.DB) return reply({ events: [] });
  const events = await readLog(env.DB, PARTY, Number(url.searchParams.get("after")) || 0);
  return reply({ events, more: events.length === 5000 });
}
