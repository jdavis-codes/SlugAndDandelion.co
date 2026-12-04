(function () {
  // Where each of the photo's 24 pockets sits, measured from assets/rack.webp
  // (292px wide): [x offset, y of the slot's top edge, slant of the pocket's
  // lip (dy/dx), vertical scale]. The photo is in perspective, so these drift
  // from the top pocket to the bottom one.
  const POCKETS = [[-8.242, 60.1048, 0.077, 1.0588],
    [-7.396, 105.8354, 0.0893, 1.0515],
    [-6.586, 151.3443, 0.1008, 1.0445],
    [-5.815, 196.6305, 0.1117, 1.0376],
    [-5.083, 241.6938, 0.1219, 1.0309],
    [-4.387, 286.534, 0.1316, 1.0245],
    [-3.731, 331.1513, 0.1408, 1.0182],
    [-3.11, 375.5462, 0.1496, 1.0121],
    [-2.53, 419.7194, 0.158, 1.0062],
    [-1.985, 463.6718, 0.166, 1.0006],
    [-1.48, 507.4045, 0.1738, 0.9951],
    [-1.011, 550.9188, 0.1814, 0.9898],
    [-0.582, 594.2162, 0.1888, 0.9847],
    [-0.189, 637.2983, 0.1961, 0.9799],
    [0.164, 680.1668, 0.2033, 0.9752],
    [0.481, 722.8236, 0.2106, 0.9707],
    [0.758, 765.2704, 0.2179, 0.9664],
    [1.0, 807.5094, 0.2254, 0.9623],
    [1.201, 849.5423, 0.233, 0.9585],
    [1.367, 891.3713, 0.2409, 0.9548],
    [1.493, 932.9982, 0.249, 0.9513],
    [1.582, 974.4251, 0.2575, 0.948],
    [1.632, 1015.6537, 0.2664, 0.9449],
    [1.646, 1056.6859, 0.2758, 0.9421]];
  const PHOTO_WIDTH = 292;
  const LIP = 20.7; // how far below a slot's top edge the pocket's lip is
  const LEAN = 0.13; // cards lean with the rack: sideways drift per unit of height
  // Spare pockets (past 24 RSVPs) go in mid-rack: the photo is split along
  // the top edge of pocket 12 and copies of that pocket fill the gap.
  // at: pockets above the split; top/slope: the split line; pitch: height of
  // one spare; drift: how far the rack wanders sideways per unit of height.
  const SPARE = { at: 11, top: 551.102, slope: 0.1814, pitch: 44.5, drift: 0.01 };
  const MIN_SLOTS = POCKETS.length; // the whole photo is always shown

  const form = document.getElementById("rsvp-form");
  const statusEl = document.getElementById("rsvp-status");
  const listEl = document.getElementById("guest-list");
  const headcountEl = document.getElementById("headcount");
  const signatureEl = document.getElementById("signature");
  const button = form.querySelector("button");
  const rackEl = document.querySelector(".rack-inner");
  const upperEl = document.getElementById("rack-upper");
  const lowerEl = document.getElementById("rack-lower");
  const extrasEl = document.getElementById("rack-extras");
  const attendanceEl = document.querySelector(".attendance");
  const filedEl = document.getElementById("filed");
  const fields = form.elements;

  function stampDate() {
    fields.date.value = new Date().toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit" });
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  }

  // CSS for shearing a flat box onto the photo at (x, y) source pixels.
  function place(x, y, slope, lean, scale) {
    return `translate(calc(${x} * var(--u)), calc(${y} * var(--u))) matrix(1, ${slope}, ${lean}, ${scale}, 0, 0)`;
  }

  // The geometry of row `row` (0 = top) when the rack holds `spares` spare pockets.
  function frameFor(row, spares) {
    // Rows above the split are untouched; spares repeat the pocket at the
    // split, each one lower; everything after is pushed down past them.
    const pushed = row < SPARE.at ? 0 : Math.min(row - SPARE.at, spares);
    const [x, y, slope, scale] = POCKETS[row - pushed];
    const down = pushed * SPARE.pitch;
    // shift: how far the photo itself is moved for this row (by spares above it).
    return { x: x - LEAN * scale * LIP + down * SPARE.drift, y: y + down, slope, scale, lean: LEAN, shift: [down * SPARE.drift, down] };
  }

  // Split the photo and fill the gap with spare pockets, only past 24 RSVPs.
  function drawSpares(spares) {
    const down = spares * SPARE.pitch;
    const left = `calc(${SPARE.top} * var(--u))`;
    const right = `calc(${SPARE.top + SPARE.slope * PHOTO_WIDTH} * var(--u))`;
    extrasEl.replaceChildren();
    rackEl.style.setProperty("--extra", down);
    upperEl.style.clipPath = spares ? `polygon(0 0, 100% 0, 100% ${right}, 0 ${left})` : "";
    lowerEl.hidden = !spares;
    lowerEl.style.clipPath = `polygon(0 ${left}, 100% ${right}, 100% 100%, 0 100%)`;
    lowerEl.style.transform = `translate(calc(${down * SPARE.drift} * var(--u)), calc(${down} * var(--u)))`;
    for (let i = 0; i < spares; i++) {
      const tile = el("div", "rack-tile");
      tile.style.transform = place(i * SPARE.pitch * SPARE.drift, SPARE.top + i * SPARE.pitch, SPARE.slope, 0, 1);
      extrasEl.append(tile);
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // A card's crayon scribble (see js/crayons.js): strokes in card units,
  // drawn as an SVG over the card so it travels and clips with it.
  function parseDoodle(text) {
    try {
      const strokes = JSON.parse(text || "[]");
      return Array.isArray(strokes)
        ? strokes.filter((s) => /^#[0-9a-f]{6}$/i.test(s?.c) && Array.isArray(s.p) && s.p.every(Number.isFinite))
        : [];
    } catch (err) {
      return [];
    }
  }

  const SVG = "http://www.w3.org/2000/svg";
  function paintDoodle(card) {
    let svg = card.querySelector(".doodle");
    if (!svg) {
      svg = document.createElementNS(SVG, "svg");
      svg.setAttribute("class", "doodle");
      svg.setAttribute("viewBox", "0 0 197 207");
      svg.setAttribute("preserveAspectRatio", "none");
      card.append(svg);
    }
    svg.replaceChildren(
      ...card.rsvp.strokes.map((stroke) => {
        const line = document.createElementNS(SVG, "polyline");
        // A single dab still needs two points to show up.
        line.setAttribute("points", (stroke.p.length < 4 ? [...stroke.p, ...stroke.p] : stroke.p).join(" "));
        line.setAttribute("stroke", stroke.c);
        return line;
      })
    );
  }

  // What js/crayons.js needs from the rack.
  window.SDRack = {
    // Where a point on screen falls on a card, in card units (or null if off it).
    point(card, clientX, clientY) {
      const li = card.closest(".slot");
      const box = rackEl.getBoundingClientRect();
      const u = rackEl.clientWidth / PHOTO_WIDTH;
      const at = intoSlot(li.frame, (clientX - box.left) / u - li.frame.x, (clientY - box.top) / u - li.frame.y);
      // The card's own box, plus however far it is currently popped out.
      const lift = parseFloat(getComputedStyle(card).translate.split(" ")[1]) || 0;
      const x = at.x - card.offsetLeft / u;
      const y = at.y - (card.offsetTop + lift) / u - 3; // 3: the coloured top edge
      return x >= 0 && x <= 197 && y >= 0 && y <= 207 ? { x, y } : null;
    },
    paint: paintDoodle,
    async save(card) {
      const { id, strokes } = card.rsvp;
      await fetch("/api/rsvp", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id, key: myCards.get(id), doodle: strokes }),
      }).catch(() => {});
    },
  };
  const crayonOut = () => document.body.classList.contains("crayon-held");
  // With a crayon you only work on your own card; with the eraser you can
  // still flick through everyone's (but not while rubbing).
  const noBrowsing = () =>
    document.body.classList.contains("scribbling") || (crayonOut() && !document.body.classList.contains("eraser-held"));

  // When an RSVP was filed, as a time clock would stamp it: "DEC 01" and
  // "8:03P", in party time (Salem, MA). The server keeps UTC.
  const CLOCK = { timeZone: "America/New_York" };
  function punched(createdAt) {
    const when = createdAt && new Date(`${createdAt.replace(" ", "T")}Z`);
    if (!when || Number.isNaN(when.getTime())) return null;
    const part = (options) => new Intl.DateTimeFormat("en-US", { ...CLOCK, ...options }).formatToParts(when);
    const get = (parts, type) => parts.find((p) => p.type === type)?.value ?? "";
    const d = part({ month: "short", day: "2-digit" });
    const t = part({ hour: "numeric", minute: "2-digit", hour12: true });
    return {
      day: `${get(d, "month").toUpperCase()} ${get(d, "day")}`,
      time: `${get(t, "hour")}:${get(t, "minute")}${get(t, "dayPeriod").charAt(0).toUpperCase()}`,
    };
  }

  // One rack pocket. With an RSVP it holds a time card; without, it stays empty.
  function slot(number, rsvp, entering, frame) {
    const li = el("li", "slot");
    li.frame = frame;
    li.style.transform = place(frame.x, frame.y, frame.slope, frame.lean * frame.scale, frame.scale);
    li.dataset.slot = number;
    const tab = el("span", "slot-number", String(number).padStart(2, "0"));
    tab.setAttribute("aria-hidden", "true");
    if (!rsvp) {
      li.append(tab);
      li.classList.add("empty");
      return li;
    }

    const card = el("div", entering ? "timecard pre" : "timecard");
    // Each card sits a little off-centre, the same way every visit.
    card.style.setProperty("--nudge", `${((number * 53) % 7) - 3}`);
    card.tabIndex = 0;
    card.dataset.id = rsvp.id;
    if (myCards.has(rsvp.id)) {
      card.classList.add("mine");
      card.title = "Drag to move your card";
      card.addEventListener("pointerdown", (event) => startDrag(event, card, rsvp));
    }

    const head = el("div", "timecard-head");
    head.append(el("span", "timecard-name", rsvp.guests ? `${rsvp.name} +${rsvp.guests}` : rsvp.name));
    const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
    if (role) head.append(el("span", "timecard-role", role));

    const memo = el("div", "timecard-memo");
    memo.append(el("span", "memo-text", rsvp.boss_message || "Nothing to report."));

    const stamp = punched(rsvp.created_at);
    if (stamp) {
      const ink = el("span", "timecard-stamp");
      ink.append(el("span", "", stamp.day), el("span", "", stamp.time));
      ink.setAttribute("aria-label", `Filed ${stamp.day} ${stamp.time}`);
      card.append(ink);
    }
    card.append(head, memo);
    if (myCards.has(rsvp.id)) {
      // Popped up, your own card offers to be edited (see startEditing).
      const editButton = el("button", "card-edit", "Edit");
      editButton.type = "button";
      editButton.addEventListener("pointerdown", (event) => event.stopPropagation()); // not a drag
      editButton.addEventListener("click", (event) => {
        event.stopPropagation(); // nor a tap on the rack
        startEditing(rsvp.id);
      });
      card.append(editButton);
    }
    card.rsvp = rsvp;
    if (!Array.isArray(rsvp.strokes)) rsvp.strokes = parseDoodle(rsvp.doodle);
    paintDoodle(card);
    // Keyboard users pop a card by tabbing to it. A tap also focuses the
    // card, but taps pop cards through the rack's click handler, so focus
    // from a tap must not pop it too (the click would then knock it back).
    card.addEventListener("focus", () => {
      if (card.matches(":focus-visible")) popOut(card);
    });
    card.addEventListener("blur", () => {
      if (popped === card && card.matches(".out") && !card.matches(":hover")) popOut(null);
    });

    // The card goes behind a copy of the pocket's front, cut from the rack
    // photo, so whatever part of it is in the pocket is hidden. (Safari will
    // not draw text inside a clipped element, so the card itself is never
    // clipped; only this copy of the photo is.)
    const well = el("div", "well");
    well.append(card);
    li.append(well, pocketFront(frame), tab);
    return li;
  }

  // The rack photo, lined up with the photo behind it, showing only the part
  // in front of and below this pocket's lip.
  function pocketFront(frame) {
    const front = el("div", "pocket-front");
    const photo = el("div");
    // Undo this slot's shear and position, so the photo lands where it is in the rack.
    const lean = frame.lean * frame.scale;
    const det = frame.scale - frame.slope * lean;
    const [dx, dy] = frame.shift;
    photo.style.transform =
      `matrix(${frame.scale / det}, ${-frame.slope / det}, ${-lean / det}, ${1 / det}, 0, 0) ` +
      `translate(calc(${dx - frame.x} * var(--u)), calc(${dy - frame.y} * var(--u)))`;
    front.append(photo);
    return front;
  }

  // enteringId: the RSVP whose card is about to be filed by the animation.
  function renderList(rsvps, headcount, enteringId = null) {
    shown = { rsvps, headcount };
    // Each RSVP sits in the pocket the server gave it (slot, counted from 1).
    const bySlot = new Map(rsvps.map((r) => [r.slot, r]));
    const rows = Math.max(MIN_SLOTS, ...bySlot.keys());
    const spares = rows - POCKETS.length;
    popOut(null, true);
    drawSpares(spares);
    listEl.replaceChildren();
    for (let i = 0; i < rows; i++) {
      const rsvp = bySlot.get(i + 1) || null;
      listEl.append(slot(i + 1, rsvp, rsvp && rsvp.id === enteringId, frameFor(i, spares)));
    }
    if (headcountEl) headcountEl.textContent = headcount ? `(${headcount})` : "";
  }

  async function fetchList() {
    const resp = await fetch("/api/rsvp", { cache: "no-store" });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error);
    return data;
  }

  async function loadList() {
    try {
      const data = await fetchList();
      renderList(data.rsvps, data.headcount);
    } catch (err) {
      renderList([], 0);
    }
  }

  // ── Popping cards up out of the rack ──────────────────────────────────────
  // Run the pointer (or a finger) down the rack and each card juts straight up
  // out of its pocket in turn.

  let popped = null;
  let lastPointerType = "mouse";

  const sfx = (name, options) => window.SDSound && window.SDSound.play(name, options);

  function popOut(card, quiet) {
    if (card === popped) return;
    if (popped) {
      popped.classList.remove("out");
      if (!quiet) sfx("slide", { volume: 0.35 });
    }
    popped = card && !card.classList.contains("pre") ? card : null;
    if (popped) {
      popped.classList.add("out");
      sfx("pop", { volume: 0.5 });
    }
  }

  // Turn a distance on screen into the same distance inside a slot's sheared box.
  function intoSlot(frame, dx, dy) {
    const lean = frame.lean * frame.scale;
    const det = frame.scale - lean * frame.slope;
    return { x: (frame.scale * dx - lean * dy) / det, y: (dy - frame.slope * dx) / det };
  }

  // Which pocket row a point on screen falls in, going by rows so that a
  // popped card never blocks the way to the cards it covers.
  function slotAt(clientX, clientY) {
    const box = rackEl.getBoundingClientRect();
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const x = (clientX - box.left) / u;
    const y = (clientY - box.top) / u;
    for (const li of listEl.children) {
      const at = intoSlot(li.frame, x - li.frame.x, y - li.frame.y);
      if (at.y >= -13 && at.y < 32) return at.x > 0 && at.x < PHOTO_WIDTH ? li : null;
    }
    return null;
  }

  // The pocket whose mouth (its front lip) is nearest a point on screen,
  // if any is within about a pocket's height of it.
  function pocketNearest(clientX, clientY) {
    const box = rackEl.getBoundingClientRect();
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const x = (clientX - box.left) / u;
    const y = (clientY - box.top) / u;
    let best = null;
    let nearest = 40;
    for (const li of listEl.children) {
      const at = intoSlot(li.frame, x - li.frame.x, y - li.frame.y);
      if (at.x < 0 || at.x > PHOTO_WIDTH) continue;
      const lip = at.x < PHOTO_WIDTH * 0.308 ? 0.5 : 20.7;
      const distance = Math.abs(at.y - lip);
      if (distance < nearest) {
        nearest = distance;
        best = li;
      }
    }
    return best;
  }

  function cardAt(event) {
    const li = slotAt(event.clientX, event.clientY);
    if (li) return li.querySelector(".timecard");
    // Above or below the rows: keep a popped card up while the pointer is on it.
    return popped && popped.contains(event.target) ? popped : null;
  }

  // Hovering pops a card up only once the pointer has settled on it for a
  // moment, so sweeping across the rack doesn't flick every card in passing.
  const SETTLE = 160; // milliseconds
  let pending = null;
  let pendingCard;
  function popSoon(card) {
    if (card === popped) {
      clearTimeout(pending);
      pending = null;
      return;
    }
    if (pending && card === pendingCard) return;
    clearTimeout(pending);
    pendingCard = card;
    pending = setTimeout(() => {
      pending = null;
      if (!drag && !noBrowsing()) popOut(pendingCard);
    }, SETTLE);
  }
  rackEl.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" && !drag && !noBrowsing()) popSoon(cardAt(event));
  });
  rackEl.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") popSoon(null);
  });
  // Touch has no hover: tap a card to pop it, tap it again (or elsewhere) to drop it.
  rackEl.addEventListener("click", (event) => {
    if (justDragged || noBrowsing()) return;
    const card = cardAt(event);
    popOut(lastPointerType !== "mouse" && card === popped ? null : card);
  });
  document.addEventListener("pointerdown", (event) => {
    lastPointerType = event.pointerType;
    if (!rackEl.contains(event.target)) popOut(null);
  });

  // ── Moving your own card ───────────────────────────────────────────────────
  // Cards filed from this browser can be dragged to any empty pocket. The
  // server checks the private key it handed out when the card was filed.

  const STORE = "sd-holiday-2026-cards";
  let myCards = new Map(); // id → edit key
  try {
    myCards = new Map(JSON.parse(localStorage.getItem(STORE) || "[]"));
  } catch (err) {
    // No storage (private window): cards just can't be moved later.
  }
  function rememberCard(id, key) {
    myCards.set(id, key);
    try {
      localStorage.setItem(STORE, JSON.stringify([...myCards]));
    } catch (err) {}
  }

  let shown = { rsvps: [], headcount: 0 };
  let drag = null;
  let justDragged = false;

  // Whether a point on screen is on the part of a card you can see: above its
  // pocket's lip (which steps down past the number tab), wherever the card is.
  function onVisiblePart(card, clientX, clientY) {
    const li = card.closest(".slot");
    const box = rackEl.getBoundingClientRect();
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const at = intoSlot(li.frame, (clientX - box.left) / u - li.frame.x, (clientY - box.top) / u - li.frame.y);
    const lift = parseFloat(getComputedStyle(card).translate.split(" ")[1]) || 0;
    const top = (card.offsetTop + lift) / u;
    const left = card.offsetLeft / u;
    const lip = at.x < PHOTO_WIDTH * 0.308 ? 0.5 : 20.7;
    return at.x >= left && at.x <= left + card.offsetWidth / u && at.y >= top && at.y <= lip;
  }

  function startDrag(event, card, rsvp) {
    if (drag || crayonOut() || (event.pointerType === "mouse" && event.button !== 0)) return;
    // Only the strip that shows; the rest of the card is down in the pocket.
    if (!onVisiblePart(card, event.clientX, event.clientY)) return;
    drag = { card, rsvp, x: event.clientX, y: event.clientY, moved: false, float: null, over: null };
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragEnd);
    window.addEventListener("pointercancel", onDragEnd);
  }

  function onDragMove(event) {
    if (!drag) return;
    if (!drag.moved) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      // Lift the card out of the rack. Inside its pocket it is masked, so an
      // exact copy (same slant, colour and message) follows the pointer,
      // held at the spot where it was grabbed.
      drag.moved = true;
      sfx("pick");
      const box = drag.card.getBoundingClientRect();
      const frame = drag.card.closest(".slot").frame;
      const float = drag.card.cloneNode(true);
      float.classList.remove("out");
      float.classList.add("drag-card");
      float.removeAttribute("tabindex");
      float.style.width = `${drag.card.offsetWidth}px`;
      float.style.height = `${drag.card.offsetHeight}px`;
      float.style.transform = `matrix(1, ${frame.slope}, ${frame.lean * frame.scale}, ${frame.scale}, 0, 0)`;
      float.style.setProperty("--u", `${rackEl.clientWidth / PHOTO_WIDTH}px`);
      drag.frame = frame;
      drag.grabX = drag.x - box.left;
      drag.grabY = drag.y - box.top;
      document.body.append(float);
      drag.float = float;
      popOut(null, true);
      drag.card.classList.add("lifted");
      document.body.classList.add("dragging");
      window.getSelection()?.removeAllRanges();
    }
    event.preventDefault();
    drag.float.style.left = `${event.clientX - drag.grabX}px`;
    drag.float.style.top = `${event.clientY - drag.grabY}px`;
    // A card goes in bottom first, so the pocket it drops into is the one
    // whose mouth is nearest the bottom edge of the card being carried.
    const { frame } = drag;
    const w = drag.float.offsetWidth;
    const h = drag.float.offsetHeight;
    const left = event.clientX - drag.grabX;
    const top = event.clientY - drag.grabY;
    const li = pocketNearest(left + w / 2 + frame.lean * frame.scale * h, top + frame.slope * (w / 2) + frame.scale * h);
    let free = li && (!li.querySelector(".timecard") || li.contains(drag.card)) ? li : null;
    if (free) {
      // Only once the card is high enough that the pocket's number tab is
      // fully in view below it: the card's bottom left corner above the tab.
      const box = rackEl.getBoundingClientRect();
      const u = rackEl.clientWidth / PHOTO_WIDTH;
      const corner = intoSlot(
        free.frame,
        (left + frame.lean * frame.scale * h - box.left) / u - free.frame.x,
        (top + frame.scale * h - box.top) / u - free.frame.y
      );
      if (corner.y > 11) free = null; // the tab starts 13 down the pocket
    }
    if (free !== drag.over) {
      if (drag.over) drag.over.classList.remove("target");
      if (free) free.classList.add("target");
      drag.over = free;
    }
  }

  async function onDragEnd() {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragEnd);
    window.removeEventListener("pointercancel", onDragEnd);
    const { card, rsvp, moved, float, over } = drag;
    drag = null;
    if (!moved) return;
    justDragged = true;
    setTimeout(() => (justDragged = false), 0);
    float.remove();
    document.body.classList.remove("dragging");
    if (over) over.classList.remove("target");
    const to = over ? Number(over.dataset.slot) : rsvp.slot;
    if (to === rsvp.slot) {
      card.classList.remove("lifted");
      dropIn(card);
      return;
    }

    // Put it in the new pocket straight away, then tell the server.
    const from = rsvp.slot;
    rsvp.slot = to;
    renderList(shown.rsvps, shown.headcount);
    dropIn(listEl.querySelector(`.timecard[data-id="${rsvp.id}"]`));
    try {
      const resp = await fetch("/api/rsvp", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: rsvp.id, key: myCards.get(rsvp.id), slot: to }),
      });
      if (!resp.ok) throw new Error();
    } catch (err) {
      // Someone got there first (or we're offline): put it back and refresh.
      rsvp.slot = from;
      loadList();
    }
  }

  // Slide a card down into its pocket from just above it.
  function dropIn(card) {
    if (card) sfx("slide");
    if (!card || reducedMotion()) return;
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    card.style.transition = "none";
    card.style.translate = `0 ${-(card.offsetHeight - 8 * u)}px`;
    card.getBoundingClientRect();
    card.style.transition = "translate 700ms cubic-bezier(0.16, 1, 0.3, 1)";
    card.style.translate = "";
    setTimeout(() => (card.style.transition = ""), 720);
  }

  // ── Filing animation ──────────────────────────────────────────────────────

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // A look-alike of the filled-in form that can fly around the page.
  function makeGhost() {
    const ghost = form.cloneNode(true);
    ghost.className = "card card-ghost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.removeAttribute("id");
    ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    const originals = form.querySelectorAll("input, textarea");
    ghost.querySelectorAll("input, textarea").forEach((input, i) => {
      input.value = originals[i].value;
      input.checked = originals[i].checked;
      input.tabIndex = -1;
    });
    return ghost;
  }

  // The paper card tips back and dissolves while its time card, full length
  // the whole way, swings over to the rack and slides down into the pocket.
  // ── Filing: punch in at the clock, then into the rack ─────────────────────
  // A copy of the card ("flyer") does the travelling, moved by a 2D matrix in
  // main's coordinates so it scrolls with the page. Each stop is worked out
  // from where things really are: in the clock it stands in the card slot,
  // its bottom edge along the slot and its sides upright, as in the photo's
  // angle; at the rack it takes on its pocket's own slant and lean exactly,
  // so the real card can take over without a jump.

  const mainEl = document.querySelector("main");
  const clockEl = document.querySelector(".clock");
  const clockParts = [...document.querySelectorAll(".clock-body, .clock-front")];
  // The clock photo (450 x 350): the card slot is in its lower front, along
  // the top edge of the drawer front, which runs from (140, 254.6) rising
  // 0.1345 per pixel to the right (measured along the slot in the photo); a
  // card stands in it from x 145, 190 wide.
  const PUNCH = { width: 450, slotX: 140, slotY: 254.6, rise: 0.1345, cardX: 145, cardW: 190 };

  const css = (m) => `matrix(${m.a}, ${m.b}, ${m.c}, ${m.d}, ${m.e}, ${m.f})`;
  const lerp = (p, q, t) => new DOMMatrix(["a", "b", "c", "d", "e", "f"].map((k) => p[k] + (q[k] - p[k]) * t));
  // A matrix part way from p to q, turned `deg` about the card's middle.
  const between = (p, q, t, deg, w, h) => lerp(p, q, t).translate(w / 2, h / 2).rotate(deg).translate(-w / 2, -h / 2);

  // In the clock's slot, `down` photo pixels below resting on it (negative: above).
  function clockPose(w, h, down) {
    const box = clockEl.getBoundingClientRect();
    const main = mainEl.getBoundingClientRect();
    const k = box.width / PUNCH.width;
    const s = (PUNCH.cardW * k) / w;
    const x = box.left + PUNCH.cardX * k - main.left;
    const y = box.top + (PUNCH.slotY - (PUNCH.cardX - PUNCH.slotX) * PUNCH.rise + down) * k - main.top;
    return new DOMMatrix([s, -s * PUNCH.rise, 0, s, x, y - s * h]);
  }

  // Exactly where the real card is, `lift` pixels up its pocket.
  function pocketPose(card, lift) {
    const frame = card.closest(".slot").frame;
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const rack = rackEl.getBoundingClientRect();
    const main = mainEl.getBoundingClientRect();
    return new DOMMatrix()
      .translate(rack.left + frame.x * u - main.left, rack.top + frame.y * u - main.top)
      .multiply(new DOMMatrix([1, frame.slope, frame.lean * frame.scale, frame.scale, 0, 0]))
      .translate(card.offsetLeft, card.offsetTop + lift);
  }

  // Into the time clock and back up, punched. `card` is the time card to
  // copy, w x h its size. Returns what the rest of the trip needs.
  async function punchIn(ghost, card, w, h, onPunch) {
    clockEl.scrollIntoView({ block: "center", behavior: "smooth" });
    await wait(550);

    const from = form.getBoundingClientRect();
    Object.assign(ghost.style, {
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
    });
    document.body.append(ghost);
    form.style.visibility = "hidden";
    await nextFrame();

    // Lift off: the paper card tips back and swings sideways in 3D.
    ghost.style.setProperty("--fly", "450ms");
    ghost.style.transform = "perspective(900px) translate3d(0, -24px, 0) rotateX(46deg) rotateY(-16deg) rotateZ(-5deg) scale(0.86)";
    await wait(360);

    // The time card appears where the paper card is, as wide as it.
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const flyer = card.cloneNode(true);
    flyer.classList.remove("pre", "out");
    flyer.classList.add("flyer", "unstamped");
    flyer.removeAttribute("tabindex");
    flyer.setAttribute("aria-hidden", "true");
    Object.assign(flyer.style, { left: "0", top: "0", translate: "none", transition: "none", width: `${w}px`, height: `${h}px` });
    flyer.style.setProperty("--u", `${u}px`);
    const main = mainEl.getBoundingClientRect();
    const paper = new DOMMatrix([from.width / w, 0, 0, from.width / w, from.left - main.left, from.top - 24 - main.top]);
    flyer.style.transform = css(paper);
    mainEl.append(flyer);

    const go = (frames, duration, easing) => {
      const run = flyer.animate(frames.map((m, i) => (m.transform ? m : { transform: css(m) })), { duration, easing, fill: "forwards" });
      return run.finished;
    };

    ghost.style.setProperty("--fly", "700ms");
    ghost.style.transform = "perspective(900px) translate3d(0, 30px, 0) rotateX(62deg) rotateY(-26deg) rotateZ(-8deg) scale(0.72)";
    ghost.style.opacity = "0";

    // Over to the clock: shrinking to the slot's width and settling upright,
    // just above the slot in front of the clock.
    const hover = clockPose(w, h, -26);
    await go(
      [
        { transform: css(paper), opacity: 0 },
        { transform: css(between(paper, hover, 0.45, -9, w, h)), opacity: 1, offset: 0.35 },
        { transform: css(hover), opacity: 1 },
      ],
      900,
      "cubic-bezier(0.3, 0.7, 0.3, 1)"
    );

    // Down into the slot, the clock's front hiding what goes in. Clunk.
    flyer.classList.remove("over");
    const inside = clockPose(w, h, 78); // as deep as the clock is tall below the slot
    await go([hover, inside], 420, "cubic-bezier(0.55, 0, 0.9, 0.5)");
    sfx("punch");
    flyer.classList.remove("unstamped");
    onPunch?.(flyer);
    for (const part of clockParts) {
      part.animate(
        [{ translate: "0 0" }, { translate: "0 3px" }, { translate: "-1px 1px" }, { translate: "0 0" }],
        { duration: 240, easing: "ease-out" }
      );
    }
    await wait(300);

    // Back up out of the slot, stamped.
    await go([inside, hover], 380, "cubic-bezier(0.2, 0.8, 0.3, 1)");
    return { flyer, hover, go, u };
  }

  async function flyIntoPocket(ghost, target) {
    const w = target.offsetWidth;
    const h = target.offsetHeight;
    const { flyer, hover, go, u } = await punchIn(ghost, target, w, h);

    // Over to its pocket, the page following along, to hover just above it.
    flyer.classList.add("over");
    target.closest(".slot").scrollIntoView({ block: "center", behavior: "smooth" });
    const above = -(h - 8 * u);
    const atPocket = pocketPose(target, above);
    await go(
      [
        { transform: css(hover) },
        { transform: css(between(hover, atPocket, 0.5, 7, w, h)), offset: 0.5 },
        { transform: css(atPocket) },
      ],
      950,
      "cubic-bezier(0.45, 0, 0.25, 1)"
    );

    // The real card takes over, exactly where the copy is, and slides in.
    target.style.transition = "none";
    target.style.translate = `0 ${above}px`;
    target.classList.remove("pre");
    flyer.remove();
    ghost.remove();
    target.getBoundingClientRect();
    await nextFrame();
    sfx("slide");
    target.style.transition = "translate 700ms cubic-bezier(0.16, 1, 0.3, 1)";
    target.style.translate = "";
    await wait(730);
    target.style.transition = "";
  }

  // Calling out: the time card is punched at the clock like any other, but
  // comes back up stamped NEXT TIME! XOXO, gets a kiss, and goes nowhere near
  // the rack.
  async function declineAtClock(ghost, rsvp) {
    const u = rackEl.clientWidth / PHOTO_WIDTH;
    const w = 197 * u; // a time card's size (see .timecard in styles.css)
    const h = 210 * u;
    const card = el("div", "timecard");
    const stamp = punched(rsvp.created_at);
    if (stamp) {
      const ink = el("span", "timecard-stamp");
      ink.append(el("span", "", stamp.day), el("span", "", stamp.time));
      card.append(ink);
    }
    const head = el("div", "timecard-head");
    head.append(el("span", "timecard-name", rsvp.name));
    const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
    if (role) head.append(el("span", "timecard-role", role));
    const memo = el("div", "timecard-memo");
    memo.append(el("span", "memo-text", rsvp.boss_message || "Nothing to report."));
    const regrets = el("div", "regrets");
    regrets.append(el("span", "", "Next time!"), el("span", "", "XOXO"));
    card.append(head, memo, regrets, el("div", "kiss"));

    // The clock stamps it NEXT TIME! as well as the time.
    const { flyer, hover, go } = await punchIn(ghost, card, w, h, (f) => f.classList.add("declined"));

    // Up out of the clock to the middle of the screen, big enough to read.
    flyer.classList.add("over");
    const main = mainEl.getBoundingClientRect();
    const k = Math.min(main.width - 48, 300) / w;
    const at = (lift) => new DOMMatrix().translate(main.width / 2, innerHeight / 2 - main.top - lift).rotate(-4).scale(k).translate(-w / 2, -h / 2);
    sfx("slide", { volume: 0.5 });
    await go([{ transform: css(hover) }, { transform: css(at(0)) }], 650, "cubic-bezier(0.2, 0.9, 0.3, 1.1)");

    // Then a kiss, with a little bounce.
    await wait(450);
    flyer.classList.add("kissed");
    sfx("pop");
    await wait(2300); // long enough to read it

    // And away.
    await go([{ transform: css(at(0)), opacity: 1 }, { transform: css(at(60)), opacity: 0 }], 500, "ease-in");
    flyer.remove();
    ghost.remove();
    form.style.visibility = "";
  }

  // The form is done with: tuck it away and bring the rack up to the top.
  async function raiseRack(animate) {
    const before = attendanceEl.getBoundingClientRect().top;
    form.hidden = true;
    form.style.visibility = "";
    filedEl.hidden = false;
    window.scrollTo({ top: attendanceEl.getBoundingClientRect().top + window.scrollY - 20, behavior: "instant" });
    if (!animate) return;
    const after = attendanceEl.getBoundingClientRect().top;
    attendanceEl.style.transform = `translateY(${before - after}px)`;
    await nextFrame();
    attendanceEl.classList.add("rising");
    attendanceEl.style.transform = "";
    await wait(850);
    attendanceEl.classList.remove("rising");
  }

  async function fileCard(filed) {
    const animate = !reducedMotion();
    const ghost = animate ? makeGhost() : null;
    form.reset();
    stampDate();
    signatureEl.textContent = "";
    setStatus("");

    let target = null;
    try {
      const data = await fetchList();
      renderList(data.rsvps, data.headcount, animate ? filed.id : null);
      target = listEl.querySelector(".timecard.pre");
    } catch (err) {
      // The RSVP is saved; the rack just couldn't refresh.
    }
    if (target) await flyIntoPocket(ghost, target);
    await raiseRack(animate);
  }

  // "1 guest", "2 guests".
  const guestsWord = form.querySelector(".guests-word");
  const sayGuests = () => (guestsWord.textContent = fields.guests.value === "1" ? "guest" : "guests");
  fields.guests.addEventListener("change", sayGuests);
  form.addEventListener("reset", () => setTimeout(sayGuests));

  fields.name.addEventListener("input", () => {
    signatureEl.textContent = fields.name.value;
  });

  // What's on the card, as the API wants it.
  const cardFields = () => ({
    name: fields.name.value.trim(),
    guests: Number(fields.guests.value) || 0,
    position: fields.position.value,
    dept: fields.dept.value,
    fav_color: fields.fav_color.value,
    birthday: fields.birthday.value,
    message: fields.message.value,
    boss_message: fields.boss_message.value,
    email: fields.email.value,
    phone: fields.phone.value,
  });

  // "Regretfully decline": the card is stamped NEXT TIME! XOXO and tucked
  // back in the envelope. It goes to the hosts, but not into the rack.
  const declineButton = document.getElementById("decline");
  declineButton.addEventListener("click", async () => {
    if (!fields.name.value.trim()) {
      setStatus("Name is required for our records.", true);
      fields.name.focus();
      return;
    }
    button.disabled = declineButton.disabled = true;
    setStatus("");
    try {
      const resp = await fetch("/api/rsvp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...cardFields(), declined: true }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || "Something went wrong.");
      if (reducedMotion()) {
        // No flight: the paper card itself is stamped and kissed.
        form.classList.add("declined");
        form.querySelector(".regrets").scrollIntoView({ block: "center", behavior: "instant" });
        sfx("punch");
        await wait(2600);
        form.classList.remove("declined");
      } else {
        await declineAtClock(makeGhost(), { ...cardFields(), created_at: new Date().toISOString().slice(0, 19).replace("T", " ") });
      }
      form.reset();
      stampDate();
      signatureEl.textContent = "";
      form.hidden = true;
      filedEl.hidden = false;
      filedEl.querySelector(".visually-hidden").textContent = "Your regrets have been recorded.";
      if (!reducedMotion()) document.querySelector(".sleeve").scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = declineButton.disabled = false;
    }
  });

  // ── Editing a card you filed ───────────────────────────────────────────────
  // "Edit" on your own card puts it back in the form, where Sign & RSVP
  // becomes Save. Only this browser can, with the card's private key.
  let editing = null; // { id, key, tucked } while editing
  const cancelEditButton = document.getElementById("cancel-edit");

  async function startEditing(id) {
    const key = myCards.get(id);
    let card;
    try {
      const resp = await fetch(`/api/rsvp?id=${id}&card_key=${encodeURIComponent(key)}`, { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error);
      card = data.card;
    } catch (err) {
      return; // (not ours after all, or offline: nothing to edit)
    }
    popOut(null);
    editing = { id, key, tucked: form.hidden };
    for (const [name, value] of Object.entries(card)) if (fields[name]) fields[name].value = value ?? "";
    fields.guests.value = String(card.guests || 0);
    sayGuests();
    signatureEl.textContent = card.name;
    button.textContent = "Save";
    declineButton.hidden = true;
    cancelEditButton.hidden = false;
    setStatus("Editing your card.");
    filedEl.hidden = true;
    form.hidden = false;
    document.querySelector(".sleeve").scrollIntoView({ block: "start", behavior: reducedMotion() ? "instant" : "smooth" });
    fields.name.focus({ preventScroll: true });
  }

  function stopEditing() {
    const was = editing;
    editing = null;
    button.textContent = "Sign & RSVP";
    declineButton.hidden = false;
    cancelEditButton.hidden = true;
    form.reset();
    stampDate();
    signatureEl.textContent = "";
    setStatus("");
    return was;
  }

  cancelEditButton.addEventListener("click", () => {
    const was = stopEditing();
    if (was.tucked) {
      form.hidden = true;
      filedEl.hidden = false;
    }
  });

  async function saveEdit() {
    button.disabled = true;
    setStatus("Saving…");
    try {
      const resp = await fetch("/api/rsvp", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: editing.id, key: editing.key, card: cardFields() }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || "Something went wrong.");
      const { id } = stopEditing();
      sfx("punch");
      // Back in the envelope, and the card, changed, pops up in its pocket.
      form.hidden = true;
      filedEl.hidden = false;
      await loadList();
      const card = listEl.querySelector(`.timecard[data-id="${id}"]`);
      if (card) {
        card.closest(".slot").scrollIntoView({ block: "center", behavior: reducedMotion() ? "instant" : "smooth" });
        await wait(reducedMotion() ? 0 : 500);
        popOut(card);
      }
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = false;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    filedEl.querySelector(".visually-hidden").textContent = "Your attendance has been recorded.";
    const name = fields.name.value.trim();
    if (!name) {
      setStatus("Name is required for our records.", true);
      fields.name.focus();
      return;
    }
    const email = fields.email.value.trim();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) {
      setStatus("That email doesn't look right.", true);
      fields.email.focus();
      return;
    }
    if (editing) return saveEdit();
    button.disabled = true;
    setStatus("Filing…");
    try {
      const resp = await fetch("/api/rsvp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cardFields()),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || "Something went wrong.");
      if (data.id && data.key) rememberCard(data.id, data.key);
      if (reducedMotion()) sfx("punch"); // otherwise it sounds as the clock stamps it
      await fileCard(data);
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = false;
    }
  });

  // "File another card": a fresh card slides in from the top of the screen
  // while the rack makes room below it.
  // "Fill new RSVP": pull the card back down out of the envelope.
  const drawer = document.querySelector(".card-drawer");
  const sleeve = document.querySelector(".sleeve");
  document.getElementById("file-another").addEventListener("click", async () => {
    const peek = filedEl.offsetHeight;
    filedEl.hidden = true;
    form.hidden = false;
    window.scrollTo({ top: sleeve.getBoundingClientRect().top + window.scrollY - 12, behavior: "instant" });
    if (!reducedMotion()) {
      // Start with just its foot showing below the envelope, as it was.
      const full = form.offsetHeight;
      drawer.classList.add("pulling");
      drawer.style.height = `${peek}px`;
      form.style.transform = `translateY(${peek - full}px)`;
      await nextFrame();
      const ease = "1100ms cubic-bezier(0.35, 0.55, 0.2, 1)";
      drawer.style.transition = `height ${ease}`;
      form.style.transition = `transform ${ease}`;
      sfx("pop");
      drawer.style.height = `${full}px`;
      form.style.transform = "";
      await wait(1120);
      drawer.classList.remove("pulling");
      for (const el of [drawer, form]) el.style.transition = el.style.height = el.style.transform = "";
    }
    fields.name.focus({ preventScroll: true });
  });

  stampDate();
  renderList([], 0);
  loadList();
})();
