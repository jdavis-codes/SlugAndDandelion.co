// Sluggy's facts, for the slug that crawls along the bottom of Slug Central.
//   GET /api/sluggy   → { facts: ["…", …] }
//
// They live in the D1 table sluggy_facts, which carries over from month to
// month. Edit them in the Cloudflare dashboard (D1 → the database →
// sluggy_facts), or with SQL in its console:
//   insert into sluggy_facts (fact) values ('Slugs have four noses.');
//   update sluggy_facts set fact = '…' where id = 3;
//   delete from sluggy_facts where id = 3;
// The table is made, with the first party's facts in it, the first time it
// is asked for. Emptying it leaves Sluggy with nothing to say.

const FIRST_FACTS = [
  "Paper was invented in China around 105 CE.",
  "Most paper can be recycled 5 to 7 times before fibers get too short.",
  "The first paper mills in North America appeared in the late 1600s.",
  "Cardboard is made from layers of paper fiber for extra strength.",
  "Glossy paper uses a clay coating to make images look sharper.",
  "Acid-free paper lasts much longer for archives and books.",
  "A standard office ream usually means 500 sheets.",
  "Paper weight in gsm means grams per square meter.",
  "Early books were often handwritten on parchment, not paper.",
  "Modern tissue paper is engineered for softness and absorbency.",
];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

let ready;
async function table(d1) {
  ready ??= (async () => {
    const exists = await d1.prepare("select 1 from sqlite_master where type = 'table' and name = 'sluggy_facts'").first();
    if (exists) return;
    await d1.batch([
      d1.prepare(`create table if not exists sluggy_facts (
        id       integer primary key autoincrement,
        fact     text not null,
        added_at text not null default (datetime('now'))
      )`),
      // Only when the table is new: one emptied on purpose stays empty.
      ...FIRST_FACTS.map((fact) => d1.prepare("insert into sluggy_facts (fact) values (?)").bind(fact)),
    ]);
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  await ready;
}

export async function onRequestGet({ env }) {
  if (!env.DB) return json({ facts: FIRST_FACTS });
  await table(env.DB);
  const { results } = await env.DB.prepare("select fact from sluggy_facts order by id").all();
  return json({ facts: results.map((r) => String(r.fact).trim()).filter(Boolean) });
}
