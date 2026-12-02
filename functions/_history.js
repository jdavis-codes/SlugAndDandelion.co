// An append-only log of every crayon stroke and every erase, wall and cards,
// so the drawing can be played back over time (see /history, replay.html).
// Each entry: { at: ms since epoch, kind, data } where kind is
//   "draw"   data { id, c, p }                a new wall stroke
//   "erase"  data { remove: [ids], add: [{ id, c, p }] }   wall strokes cut by the eraser
//   "remove" data { ids }                     wall strokes deleted outright
//   "card"   data { card, doodle }            a card's whole scribble after a change

let ready;
async function table(d1) {
  ready ??= d1
    .batch([
      d1.prepare(`create table if not exists scribble_log (
        id    integer primary key autoincrement,
        party text    not null,
        at    integer not null,
        kind  text    not null,
        data  text    not null
      )`),
      d1.prepare("create index if not exists scribble_log_party_idx on scribble_log (party, id)"),
    ])
    .catch((err) => {
      ready = undefined;
      throw err;
    });
  await ready;
}

export async function logEvent(d1, party, kind, data) {
  try {
    await table(d1);
    await d1
      .prepare("insert into scribble_log (party, at, kind, data) values (?, ?, ?, ?)")
      .bind(party, Date.now(), kind, JSON.stringify(data))
      .run();
  } catch (err) {
    // History is a nice-to-have: never fail a drawing because of it.
  }
}

export async function readLog(d1, party, after = 0) {
  await table(d1);
  const { results } = await d1
    .prepare("select id, at, kind, data from scribble_log where party = ? and id > ? order by id limit 5000")
    .bind(party, after)
    .all();
  return results.map((r) => ({ id: r.id, at: r.at, kind: r.kind, data: JSON.parse(r.data) }));
}
