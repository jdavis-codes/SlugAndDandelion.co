// The secret box of crayons.
// A box peeks out at the bottom of the page. Open it and a box of crayons
// sits at the bottom of the screen, two tiers of them; pick one and
// scribble on the wall or on your own time card. Both are saved, so everyone
// sees them. In the opposite corner hides a box of magic erasers; the pad
// rubs out scribbles wherever it passes: anyone's on the wall, only your own on cards. Box and crayons are three.js models wrapped in photos of the
// real things.
(function () {
  // Thirty-two crayons from the 96 box, in the order they sit in
  // assets/crayons.webp: the first sixteen are the front row, the rest the back.
  const COLORS = [
    "#232323", "#95918c", "#f4f4f0", "#a5694f", "#ee204d", "#ff5349", "#ffa343", "#ffcf48",
    "#fcd975", "#ffff66", "#f0e891", "#c5e384", "#1cac78", "#158078", "#80daeb", "#1dacd6",
    "#1f75fe", "#1974d2", "#1a4876", "#7366bd", "#926eae", "#7851a9", "#8e4585", "#e6a8d7",
    "#f664af", "#ffaacc", "#fc6c85", "#ff1dce", "#ff6e4a", "#ffa474", "#ceff1d", "#76ff7a",
  ];
  const PER_ROW = 16;
  const ERASER = COLORS.length; // "holding" this index means the magic eraser
  const VERSION = new URL(document.currentScript.src).searchParams.get("v");
  const asset = (path) => new URL(`assets/${path}${VERSION ? `?v=${VERSION}` : ""}`, document.baseURI).href;

  const box = document.getElementById("crayon-box");
  const eraserBox = document.getElementById("eraser-box");
  const eraserUi = document.getElementById("eraser-ui");
  const ui = document.getElementById("crayon-ui");
  const wall = document.getElementById("wall-scribbles");
  // The page scrolls inside body, and .page holds everything that scrolls.
  const scroller = document.scrollingElement || document.documentElement;
  const pageEl = document.querySelector(".page");
  const pageHeight = () => pageEl.offsetHeight;
  const ctx = wall.getContext("2d");

  let open = false;
  let held = -1; // which crayon is in hand
  let hover = -1; // which one the pointer is over in the tray
  let stroke = null; // the line being drawn right now
  let strokeSound = null; // its scratching or squeaking, while it lasts
  let lastMove = 0;
  const pointer = { x: 0, y: 0, type: "mouse", moved: 0 };

  // ── Scribbles on the wall ──────────────────────────────────────────────────
  // Strokes are stored in page coordinates (x from the page's centre line),
  // shared through /api/scribbles, and redrawn onto a screen-sized canvas as
  // the page scrolls.

  let wallStrokes = []; // { id, c, p: [x, y, …], t, b } — t and b: top and bottom
  const extent = (stroke) => {
    const ys = stroke.p.filter((_, i) => i % 2);
    stroke.t = Math.min(...ys);
    stroke.b = Math.max(...ys);
    return stroke;
  };

  async function loadWall() {
    if (stroke || document.hidden) return;
    try {
      const resp = await fetch("/api/scribbles", { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok || stroke) return;
      // Keep anything of ours that hasn't reached the server yet.
      const unsent = wallStrokes.filter((s) => !s.id);
      wallStrokes = data.strokes
        .filter((s) => !erased.has(s.id))
        .map((s) => extent({ id: s.id, c: s.c, p: JSON.parse(s.p) }))
        .concat(unsent);
      queueWall();
    } catch (err) {}
  }
  const erased = new Set(); // ids rubbed out here, in case a refresh races the delete
  setInterval(loadWall, 30000); // pick up other people's scribbles now and then

  // Paper tooth: random gaps knocked out of the wax so it looks like crayon.
  const grain = (() => {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 128;
    const g = tile.getContext("2d");
    const data = g.createImageData(128, 128);
    for (let i = 3; i < data.data.length; i += 4) data.data[i] = Math.random() < 0.45 ? Math.random() * 190 : 0;
    g.putImageData(data, 0, 0);
    return ctx.createPattern(tile, "repeat");
  })();

  // The wall canvas covers the whole page and scrolls with it, so the
  // browser moves it itself; it is only redrawn when the drawings change.
  let scale = 1;
  function sizeWall() {
    const width = document.documentElement.clientWidth;
    const height = pageHeight();
    // Keep within the canvas size phones allow (about 16 million pixels).
    scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(15e6 / Math.max(1, width * height)));
    wall.style.height = `${height}px`;
    wall.width = Math.round(width * scale);
    wall.height = Math.round(height * scale);
    drawWall();
  }

  // Redraw a horizontal band of the page (all of it if none is given).
  function drawWall(band) {
    const width = document.documentElement.clientWidth;
    const top = band ? Math.max(0, band.top) : 0;
    const bottom = band ? band.bottom : wall.height / scale;
    const dx = width / 2;
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.beginPath();
    ctx.rect(0, top, width, bottom - top);
    ctx.clip();
    ctx.clearRect(0, top, width, bottom - top);
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = 7;
    for (const s of wallStrokes) {
      if (s.b < top - 10 || s.t > bottom + 10) continue;
      ctx.strokeStyle = s.c;
      ctx.beginPath();
      ctx.moveTo(s.p[0] + dx, s.p[1]);
      for (let i = 2; i < s.p.length; i += 2) ctx.lineTo(s.p[i] + dx, s.p[i + 1]);
      if (s.p.length < 4) ctx.lineTo(s.p[0] + dx + 0.1, s.p[1]);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = grain;
    ctx.translate(dx % 128, 0); // keep the grain stuck to the wall
    ctx.fillRect(-128, top - 128, width + 256, bottom - top + 256);
    ctx.restore();
  }

  // Redraw soon: the band around one stroke, or everything.
  let wallQueued = null;
  function queueWall(stroke) {
    const band = stroke ? { top: stroke.t - 12, bottom: stroke.b + 12 } : null;
    if (wallQueued) {
      wallQueued.band = wallQueued.band && band
        ? { top: Math.min(wallQueued.band.top, band.top), bottom: Math.max(wallQueued.band.bottom, band.bottom) }
        : null;
      return;
    }
    wallQueued = { band };
    requestAnimationFrame(() => {
      const { band } = wallQueued;
      wallQueued = null;
      drawWall(band);
    });
  }
  window.addEventListener("resize", sizeWall);
  new ResizeObserver(sizeWall).observe(pageEl);
  sizeWall();
  loadWall();

  // ── Drawing ───────────────────────────────────────────────────────────────

  function wallPoint(event) {
    return [Math.round(event.clientX - document.documentElement.clientWidth / 2), Math.round(event.clientY + scroller.scrollTop)];
  }

  document.addEventListener("pointerdown", (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.type = event.pointerType;
    if (held < 0 || event.button > 0 || stroke) return;
    const target = event.target;
    if (target.closest("#crayon-ui, #crayon-box, #eraser-ui, #eraser-box")) return; // tapping the boxes

    if (held === ERASER) {
      if (target.closest(".sleeve, .card, a, button, input, textarea, label")) return;
      stroke = { erase: true, ids: [], cards: new Set() };
      rub(event);
    } else {
      const card = target.closest(".timecard.mine");
      if (card) {
        // On your own card: strokes are in the card's own units and saved with it.
        const at = window.SDRack.point(card, event.clientX, event.clientY);
        const strokes = card.rsvp.strokes;
        if (!at || strokes.length >= 80 || JSON.stringify(strokes).length > 7000) return;
        stroke = { card, c: COLORS[held], p: [Math.round(at.x), Math.round(at.y)] };
        strokes.push(stroke);
        window.SDRack.paint(card);
      } else if (!target.closest(".sleeve, .card, .timecard, .plaque, a, button, input, textarea, label")) {
        const p = wallPoint(event);
        stroke = { c: COLORS[held], p, t: p[1], b: p[1] };
        wallStrokes.push(stroke);
        queueWall(stroke);
      } else {
        return;
      }
    }
    document.body.classList.add("scribbling");
    strokeSound = window.SDSound ? window.SDSound.loop(stroke.erase ? "rub" : "scribble") : null;
    lastMove = performance.now();
    event.preventDefault();
  });

  // The magic eraser is a brush: whatever part of a scribble the pad passes
  // over comes off, whoever drew it, and the rest of the stroke stays.
  const RUB = 34; // the pad's reach, in pixels (at its smallest)
  let padSize = 1; // how much bigger than that the pad in hand is drawn

  // What is left of a stroke's points once everything within `reach` of
  // (x, y) is gone: a list of point runs, or null if nothing was touched.
  function cut(p, x, y, reach) {
    const runs = [];
    let run = [];
    let touched = false;
    for (let i = 0; i < p.length; i += 2) {
      if (Math.hypot(p[i] - x, p[i + 1] - y) < reach) {
        touched = true;
        if (run.length >= 4) runs.push(run);
        run = [];
      } else {
        run.push(p[i], p[i + 1]);
      }
    }
    if (!touched) return null;
    if (run.length >= 4) runs.push(run);
    return runs;
  }

  function rub(event) {
    // The pad is held by its corner, so it rubs a little in from the
    // pointer, under the pad itself, turning as the pad swings.
    const roll = sponge.pad ? sponge.pad.roll : 0;
    const clientX = event.clientX + 9 * padSize * (Math.cos(roll) + Math.sin(roll));
    const clientY = event.clientY + 9 * padSize * (Math.cos(roll) - Math.sin(roll));
    const [x, y] = wallPoint({ clientX, clientY });
    let changed = false;
    const next = [];
    for (const s of wallStrokes) {
      const runs = s.b < y - RUB * padSize || s.t > y + RUB * padSize ? null : cut(s.p, x, y, RUB * padSize);
      if (!runs) {
        next.push(s);
        continue;
      }
      changed = true;
      if (s.id) {
        stroke.ids.push(s.id);
        erased.add(s.id);
      }
      // The pieces are new strokes that the server hasn't seen yet.
      for (const p of runs) next.push(extent({ c: s.c, p, piece: true }));
    }
    if (changed) {
      wallStrokes = next;
      queueWall({ t: y - RUB * padSize, b: y + RUB * padSize });
    }

    // On cards, only your own: other people's are theirs (the hosts tidy up).
    const card = document.elementFromPoint(clientX, clientY)?.closest(".timecard.mine");
    const at = card && window.SDRack.point(card, clientX, clientY);
    if (at) {
      const strokes = card.rsvp.strokes;
      const reach = RUB * padSize / (card.offsetWidth / 197); // the same reach in card units
      let touched = false;
      const left = strokes.flatMap((s) => {
        const runs = cut(s.p, at.x, at.y, reach);
        if (!runs) return [s];
        touched = true;
        return runs.map((p) => ({ c: s.c, p }));
      });
      if (touched) {
        strokes.splice(0, strokes.length, ...left);
        window.SDRack.paint(card);
        stroke.cards.add(card);
      }
    }
  }

  document.addEventListener("pointermove", (event) => {
    const step = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
    pointer.moved += step;
    if (stroke && strokeSound) {
      // Louder the faster it moves, as wax or sponge drags harder.
      const now = performance.now();
      strokeSound.level(step / Math.max(8, now - lastMove) / 0.9);
      lastMove = now;
    }
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.type = event.pointerType;
    if (!stroke) return;
    if (stroke.erase) return rub(event);
    const p = stroke.p;
    if (stroke.card) {
      const at = window.SDRack.point(stroke.card, event.clientX, event.clientY);
      if (!at || p.length >= 600) return;
      if (Math.hypot(at.x - p[p.length - 2], at.y - p[p.length - 1]) < 2) return;
      p.push(Math.round(at.x), Math.round(at.y));
      window.SDRack.paint(stroke.card);
    } else {
      const [x, y] = wallPoint(event);
      if (p.length >= 800 || Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < 3) return;
      p.push(x, y);
      stroke.t = Math.min(stroke.t, y);
      stroke.b = Math.max(stroke.b, y);
      queueWall({ t: y - 40, b: y + 40 }); // just around the newest bit
    }
  });

  function endStroke() {
    if (!stroke) return;
    const done = stroke;
    if (strokeSound) strokeSound.stop();
    strokeSound = null;
    stroke = null;
    document.body.classList.remove("scribbling");
    const send = (method, body) =>
      fetch("/api/scribbles", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (done.erase) {
      // Swap the strokes that were rubbed for the pieces left of them.
      const pieces = wallStrokes.filter((s) => s.piece).slice(0, 600);
      for (const s of pieces) delete s.piece;
      if (done.ids.length || pieces.length) {
        send("PUT", { remove: done.ids.slice(0, 300), add: pieces.map((s) => ({ c: s.c, p: s.p })) })
          .then((resp) => (resp.ok ? resp.json() : Promise.reject()))
          .then((data) => pieces.forEach((s, i) => (s.id = data.ids[i])))
          .catch(loadWall);
      }
      for (const card of done.cards) window.SDRack.save(card);
    } else if (done.card) {
      const card = done.card;
      delete done.card; // only colour and points are saved
      window.SDRack.save(card);
    } else {
      // Save it to the wall for everyone; if that fails it was only ever ours.
      send("POST", { c: done.c, p: done.p })
        .then((resp) => (resp.ok ? resp.json() : Promise.reject()))
        .then((data) => (done.id = data.id))
        .catch(() => {
          wallStrokes = wallStrokes.filter((s) => s !== done);
          queueWall(done);
        });
    }
  }
  document.addEventListener("pointerup", endStroke);
  document.addEventListener("pointercancel", endStroke);

  // ── The box and its crayons (three.js) ────────────────────────────────────
  // The scene is measured in screen pixels, y up, with no perspective. The box
  // sits at the bottom of the screen, seen from above and a little to one side
  // so you can look into it; crayons stand in two tiers inside. A crayon's
  // position is where its tip is.

  const TIP = 0.62; // how far the box is tipped towards the viewer (radians)
  const YAW = -0.3; // and how far it is turned to the side (its right side towards you)
  const LENGTH = 19.75; // a crayon's length, in radii

  let three = null; // { renderer, scene, camera, crayons, box } once loaded
  let running = false;
  let last = 0;
  // The same box is its own hiding place: shut, tilted and sunk below the
  // bottom of the page so only a corner shows. Clicking that corner brings it
  // up to the bottom of the screen, turns it to the angled view and swings
  // the lid back. `progress` runs 0 (hidden) to 1 (open); `view` is the pose.
  const RISE = 3400; // milliseconds to come up and open: unhurried
  const SINK = 1500; // and to go back
  const LID_SHUT = 0;
  const LID_OPEN = -1.75; // thrown right back
  const HIDDEN_ROLL = 0.35;
  let progress = 0;
  const view = { x: 0, y: 0, roll: HIDDEN_ROLL, tip: 0.12, yaw: 0, lid: LID_SHUT, opening: true };

  const sfx = (name, options) => window.SDSound && window.SDSound.play(name, options);
  // Sounds timed to the boxes opening and closing; cleared if that changes.
  const timers = { crayons: [], sponge: [] };
  function cue(which, plan) {
    timers[which].forEach(clearTimeout);
    timers[which] = plan.map(([ms, name, volume]) => setTimeout(() => sfx(name, { volume }), ms));
  }

  function pick(index) {
    if (index !== held) {
      // A soft paper sound for the eraser pad, a waxy tick for a crayon.
      if (index === ERASER || (index < 0 && held === ERASER)) sfx("pick");
      else sfx("clack", { volume: index >= 0 ? 1 : 0.6 });
    }
    held = index;
    document.body.classList.toggle("crayon-held", held >= 0);
    document.body.classList.toggle("eraser-held", held === ERASER);
  }

  function wake() {
    if (!three || running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // Opening the crayons brings your own card into view, centred in the space
  // above the box, so there is something to draw on straight away.
  function showMyCard() {
    const card = document.querySelector(".timecard.mine");
    if (!card) return;
    const pocket = card.closest(".slot");
    const u = document.querySelector(".rack-inner").clientWidth / 292;
    const boxTop = window.innerHeight - openHeight();
    // With a crayon in hand your card stands popped up: from 149 above its
    // pocket's top edge down to the pocket's mouth, about 20 below it.
    const middle = pocket.getBoundingClientRect().top - 64 * u;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollBy({ top: middle - boxTop / 2, behavior: still ? "auto" : "smooth" });
  }

  // How tall the crayon box stands at the bottom of the screen once open
  // (the same sum frame() uses to size its click area).
  function openHeight() {
    const l = layout();
    const was = { ...view };
    Object.assign(view, { x: l.centre, y: l.rest, roll: 0, tip: TIP, yaw: YAW });
    const height = slotOf(PER_ROW, l, 0).y + (l.depth + (l.back - l.height)) * 0.75 + 20;
    Object.assign(view, was);
    return height;
  }

  function setOpen(next) {
    open = next;
    if (open) showMyCard();
    // The lid swings back late in the rise and lands (see RISE); closing, it
    // shuts first.
    cue("crayons", open ? [[2950, "flap", 1]] : [[450, "flap", 0.8]]);
    document.body.classList.toggle("crayon-open", open);
    if (!open) {
      ui.hidden = true;
      if (held !== ERASER) pick(-1);
    }
    wake();
  }

  // The box of magic erasers hides in the other corner and works the same
  // way: click the corner and it comes up, its four top flaps open one after
  // another (the back one, the two sides, then the front), and a pad slides up.
  const SPONGE = { width: 150, height: 135, depth: 56, pad: [72, 132, 30], tip: 0.5, yaw: 0.35, roll: -0.35 };
  const SPONGE_OPEN = 3400; // milliseconds to come up and open
  const SPONGE_SHUT = 2200; // and to go away again
  let spongeOpen = false;
  let spongeProgress = 0;
  const sponge = { x: 0, y: 0, lift: 0, pad: null }; // where the box is; pad: its pose when in hand

  function setSpongeOpen(next) {
    spongeOpen = next;
    // One thump per flap landing: the back, the two sides together, the front
    // (see the flap timings in frame()); closing, the reverse.
    cue(
      "sponge",
      spongeOpen
        ? [[1770, "flap", 0.9], [2240, "flap", 1], [2650, "flap", 0.9]]
        : [[650, "flap", 0.7], [1000, "flap", 0.8], [1250, "flap", 0.7]]
    );
    document.body.classList.toggle("eraser-open", spongeOpen);
    if (!spongeOpen) {
      eraserUi.hidden = true;
      if (held === ERASER) pick(-1);
    }
    wake();
  }

  box.addEventListener("click", () => three && setOpen(!open));
  eraserBox.addEventListener("click", () => three && setSpongeOpen(!spongeOpen));
  // Click the pad (or anywhere around the top of the box) to take it or put
  // it back; only a click low on the front of the box puts the box away.
  // Tap the pad standing in the box (or its spot, if it's in hand) to take
  // it or put it back; tap anywhere else on the box to put the box away.
  eraserUi.addEventListener("click", (event) => {
    const r = sponge.padSpot;
    const onPad = r && Math.abs(event.clientX - r.x) < r.w / 2 + 6 && event.clientY > r.top - 6 && event.clientY < r.bottom;
    if (onPad) pick(held === ERASER ? -1 : ERASER);
    else setSpongeOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (open) setOpen(false);
    if (spongeOpen) setSpongeOpen(false);
  });
  // While hidden the box is stuck to the bottom of the page, so it scrolls.
  // Put away, the boxes are drawn on a canvas parked at the bottom of the
  // page, which the browser scrolls itself; only once one is opened does the
  // canvas fix to the screen and follow along in script.
  const isParked = () => !open && !spongeOpen && progress === 0 && spongeProgress === 0;
  new ResizeObserver(wake).observe(pageEl);
  window.addEventListener("resize", wake);
  // The page doesn't wait for the crayons: they load once it has settled.
  window.addEventListener("load", () => {
    setTimeout(async () => {
      try {
        three = await build();
        wake();
      } catch (err) {
        box.hidden = true; // no WebGL, no crayons
      }
    }, 300);
  });

  // The window's height with the browser's toolbars showing (CSS 100svh).
  const svh = Object.assign(document.createElement("div"), { ariaHidden: "true" });
  svh.style.cssText = "position:fixed;left:0;top:0;width:0;height:100svh;visibility:hidden;pointer-events:none";
  document.body.append(svh);
  const smallHeight = () => svh.offsetHeight || window.innerHeight;

  // Room beside the page for the boxes to sit in the bottom corners: wide
  // screens, and phones turned sideways. From 600px the crayon box fits
  // between the rack's cards and the screen's edge at its smallest (200px),
  // so a half-width desktop window gets the desktop layout too.
  const DESKTOP = 600;
  const sideBySide = () => window.innerWidth >= DESKTOP || window.innerWidth > window.innerHeight * 1.25;

  // The box's size for this screen, and where things sit inside it.
  function layout() {
    // Never so big that it fills a short (sideways phone) screen. Measured
    // against the window with the browser's toolbars showing, so the box
    // doesn't grow and shrink as Safari's toolbars come and go.
    // Upright phones too now: the two boxes share the bottom edge, the eraser
    // carton (smaller) at the left and the crayons in the right corner.
    const wide = true;
    // Turned, the box reaches out sideways by half its width (foreshortened)
    // plus half its depth (seen side on); its depth is about 0.176 of its width.
    const reach = (w) => (w / 2) * Math.cos(YAW) + 0.088 * w * Math.abs(Math.sin(YAW));
    let width = Math.min(window.innerWidth - 28, 580, smallHeight() * 1.05);
    if (!sideBySide()) {
      // On upright phones it narrows to make room for the eraser box beside
      // it as it comes out; put away it is its usual size, so it peeks out
      // as it always did.
      const k = Math.min(1, progress / 0.4);
      width += (Math.min(width, window.innerWidth - 84) - width) * k * k * (3 - 2 * k);
    }
    if (sideBySide()) {
      // Beside the page it stands in the corner, its far right corner at the
      // screen's edge, and no wider than leaves the cards in the rack clear.
      const rack = document.querySelector(".rack-inner").getBoundingClientRect();
      const cards = rack.left + (rack.width * 226) / 292; // where the cards end
      width = Math.max(200, Math.min(width, (window.innerWidth - cards - 4) / (2 * reach(1))));
    }
    // Sixteen crayons a row in three compartments (5, 6, 5) with dividers between.
    const gap = (width - 12) / (PER_ROW + 1);
    const radius = gap * 0.45;
    const height = width / 2.56; // the front panel photo's shape
    const back = width / 1.74; // how tall the box is with its lid shut
    const depth = gap * 3;
    const step = gap * 0.6; // the back tier stands this much higher
    // With room beside the page the crayons come out in the bottom right
    // corner; on upright phones, in the middle of the bottom edge.
    const centre = wide ? window.innerWidth - reach(width) : window.innerWidth / 2;
    const l = { width, height, back, depth, gap, radius, step, centre, rest: -height * 0.1 }; // (high enough that "Big Box of Crayons" shows)
    l.pageBelow = isParked() ? 0 : pageHeight() - scroller.scrollTop - window.innerHeight;
    // Hidden: sunk below the bottom of the page at the right, rolled so that
    // its top right corner is the only thing poking up.
    const cornerUp = (width / 2) * Math.sin(HIDDEN_ROLL) + back * Math.cos(HIDDEN_ROLL);
    const cornerAcross = (width / 2) * Math.cos(HIDDEN_ROLL) - back * Math.sin(HIDDEN_ROLL);
    l.hidden = { x: window.innerWidth - 64 - cornerAcross, y: (sideBySide() ? 88 : 50) - cornerUp - l.pageBelow }; // (beside the page, "Different Brilliant Colors" peeks out; upright phones, just the corner)
    return l;
  }

  // Where a point inside the box (x across, y up, z towards the viewer) is on screen.
  function project(x, y, z, l) {
    const x1 = x * Math.cos(view.yaw) + z * Math.sin(view.yaw);
    const z1 = -x * Math.sin(view.yaw) + z * Math.cos(view.yaw);
    const y1 = y * Math.cos(view.tip) - z1 * Math.sin(view.tip);
    return {
      x: view.x + x1 * Math.cos(view.roll) - y1 * Math.sin(view.roll),
      y: view.y + x1 * Math.sin(view.roll) + y1 * Math.cos(view.roll),
      z: y * Math.sin(view.tip) + z1 * Math.cos(view.tip),
    };
  }

  // How far across the box column `column` is; compartments are 5, 6 and 5 wide.
  const acrossOf = (column, l) => -l.width / 2 + 6 + l.gap * (column + (column < 5 ? 0 : column < 11 ? 0.5 : 1));

  // Where crayon i's tip is on screen when it stands in the box, `raise` pixels up.
  function slotOf(i, l, raise) {
    const back = i >= PER_ROW;
    return project(
      acrossOf((i % PER_ROW) + 0.5, l),
      // Seated low enough that the lid swings clear of the tips.
      LENGTH * l.radius - l.gap * 1.5 + (back ? l.step : 0) + raise,
      back ? -l.depth / 4 : l.depth / 4,
      l
    );
  }

  // What a point on screen is over: a crayon, -1 for nothing or -2 for the box.
  function crayonAt(clientX, clientY) {
    if (view.opening) return -1;
    const l = layout();
    const y = window.innerHeight - clientY;
    let best = -1;
    let nearest = l.gap * 0.9;
    for (let i = 0; i < COLORS.length; i++) {
      const tip = slotOf(i, l, 0);
      // Aim for the cone and the top of the label, where the crayon shows.
      const distance = Math.hypot((clientX - tip.x) * 1.6, y - (tip.y - l.radius * 2));
      // The front tier hides the lower part of the back one, so it wins ties.
      if (distance < nearest - (i < PER_ROW ? 0 : 2)) {
        nearest = distance;
        best = i;
      }
    }
    if (best >= 0) return best;
    const rim = project(0, l.height, l.depth / 2, l);
    return y < rim.y + 8 && Math.abs(clientX - rim.x) < l.width / 2 ? -2 : -1;
  }

  ui.addEventListener("pointermove", (event) => {
    hover = event.pointerType === "mouse" ? crayonAt(event.clientX, event.clientY) : -1;
  });
  ui.addEventListener("pointerleave", () => (hover = -1));
  ui.addEventListener("click", (event) => {
    if (event.target !== ui) return;
    // The eraser box's corner can peek out in front of the crayons: it wins.
    if (!spongeOpen && within(eraserBox, event)) return setSpongeOpen(true);
    const index = crayonAt(event.clientX, event.clientY);
    if (index === -2) setOpen(false); // click the box to put everything away
    else if (index >= 0) pick(index === held ? -1 : index); // click a crayon again to put it back
  });
  const within = (element, event) => {
    const r = element.getBoundingClientRect();
    return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
  };

  async function build() {
    const THREE = await import(asset("vendor/three.module.min.js"));
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.domElement.id = "crayon-scene";
    document.body.append(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-0.5, 0.6, 1);
    scene.add(sun);
    const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -3000, 3000);
    // Everything is turned sideways first, then tipped, then rolled on screen.
    const posed = (object) => {
      object.rotation.order = "ZXY";
      return object;
    };

    const loader = new THREE.TextureLoader();
    const photo = async (name) => {
      const texture = await loader.loadAsync(asset(name));
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const [labels, front, back, lidFront, lidBack, lidInside, eraserFront] = await Promise.all([
      photo("crayons.webp"),
      photo("crayon-box-front.webp"),
      photo("crayon-box-back.webp"),
      photo("crayon-box-lid.webp"),
      photo("crayon-box-lid-back.webp"),
      photo("crayon-box-lid-inside.webp"),
      photo("eraser-box.webp"),
    ]);

    // The box: unit panels, sized every frame by frame() so it fits the screen.
    // Printed or yellow card outside; inside, white card with years of crayon
    // marks on it; brown card dividers.
    const boxGroup = posed(new THREE.Group());
    const card = (map, color, side) => new THREE.MeshStandardMaterial({ map, color, roughness: 0.9, side });
    const inside = card(lidInside, 0xffffff, THREE.DoubleSide);
    // Under the lid the crayon marks run the other way along its length.
    const lidMarks = lidInside.clone();
    lidMarks.repeat.x = -1;
    lidMarks.offset.x = 1;
    lidMarks.needsUpdate = true;
    const flippedInside = card(lidMarks, 0xffffff, THREE.DoubleSide);
    const yellow = card(null, 0xf2ae14, THREE.FrontSide);
    const brown = card(null, 0x8d7558, THREE.DoubleSide);
    const panel = (material, parent = boxGroup) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      parent.add(mesh);
      return mesh;
    };
    const lidHinge = new THREE.Group();
    boxGroup.add(lidHinge);
    const boxParts = {
      group: boxGroup,
      front: panel(card(front, 0xffffff, THREE.FrontSide)),
      frontInside: panel(inside),
      back: panel(card(back, 0xffffff, THREE.FrontSide)),
      backInside: panel(inside),
      left: panel(yellow),
      leftInside: panel(inside),
      right: panel(yellow),
      rightInside: panel(inside),
      tierDivider: panel(brown),
      dividers: [panel(brown), panel(brown)],
      // The lid is a cap hinged on the top edge of the back panel: a back
      // wall, a top, a front lip and two ears.
      lidHinge,
      lidBack: panel(card(lidBack, 0xffffff, THREE.FrontSide), lidHinge),
      lidBackInside: panel(inside, lidHinge),
      lidTop: panel(yellow, lidHinge),
      lidTopInside: panel(flippedInside, lidHinge),
      lidLip: panel(card(lidFront, 0xffffff, THREE.FrontSide), lidHinge),
      lidLipInside: panel(inside, lidHinge),
      lidEars: [panel(yellow, lidHinge), panel(yellow, lidHinge)],
      lidEarsInside: [panel(inside, lidHinge), panel(inside, lidHinge)],
    };
    scene.add(boxGroup);

    // The magic erasers: a printed carton with four top flaps, and one plain
    // white sponge pad. The carton's origin is the middle of its base.
    const S = SPONGE;
    const blue = card(null, 0x1b5fb4, THREE.FrontSide);
    const board = card(null, 0xd8d1c2, THREE.FrontSide);
    const none = new THREE.MeshBasicMaterial({ visible: false });
    const eraserCarton = posed(new THREE.Group());
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(S.width, S.height, S.depth),
      [blue, blue, none, blue, card(eraserFront, 0xffffff, THREE.FrontSide), blue] // no top: it is open
    );
    walls.position.y = S.height / 2;
    // The plain board inside, seen through the opening.
    const lining = new THREE.Mesh(
      new THREE.BoxGeometry(S.width - 2, S.height - 2, S.depth - 2),
      [board, board, none, board, board, board].map((m) => (m === none ? m : card(null, 0xd8d1c2, THREE.BackSide)))
    );
    lining.position.y = S.height / 2;
    eraserCarton.add(walls, lining);
    // A flap is hinged along one top edge and, shut, lies over the opening:
    // printed on top, plain board underneath. The back flap is the lid and
    // spans the whole opening; the front one reaches halfway; the side dust
    // flaps reach halfway too and taper, their ends cut at an angle.
    const blueTop = card(null, 0x1b5fb4, THREE.FrontSide);
    const boardUnder = card(null, 0xd8d1c2, THREE.BackSide);
    const flap = (hingeX, hingeZ, stack, outline) => {
      const hinge = new THREE.Group();
      hinge.position.set(hingeX, S.height + stack, hingeZ);
      hinge.userData.stack = stack; // lifted a hair so shut flaps don't fight; dropped once open
      // outline: corners as [x, z] from the hinge, flat in the opening.
      const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
      const geometry = new THREE.ShapeGeometry(shape);
      for (const material of [blueTop, boardUnder]) {
        const face = new THREE.Mesh(geometry, material);
        face.rotation.x = -Math.PI / 2; // lie flat, top side up
        hinge.add(face);
      }
      eraserCarton.add(hinge);
      return hinge;
    };
    const W = S.width / 2;
    const half = S.depth / 2;
    const taper = half * 0.5; // how much each angled end cuts back
    // Stacked as a closed carton is: the back flap on top, then the sides, then the front.
    const flaps = {
      back: flap(0, -half, 2.4, [[-W, 0], [W, 0], [W, S.depth], [-W, S.depth]]),
      left: flap(-W, 0, 1.4, [[0, -half], [0, half], [half, half - taper], [half, -half + taper]]),
      right: flap(W, 0, 1.4, [[0, -half], [0, half], [-half, half - taper], [-half, -half + taper]]),
      front: flap(0, half, 0.4, [[-W, 0], [W, 0], [W, -half], [-W, -half]]),
    };
    const eraser = posed(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }))
    );
    // A yellow outline marks whatever is in hand (the same yellow as a
    // pocket's number when a card is dragged over it): the shape again, a
    // little bigger and turned inside out, so only its rim shows round it.
    const halo = new THREE.MeshBasicMaterial({ color: 0xffd84d, side: THREE.BackSide });
    const padHalo = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), halo.clone()); // (its own: clipped with the eraser)
    padHalo.visible = false;
    eraser.add(padHalo);
    scene.add(eraserCarton, eraser);
    boxParts.eraserCarton = eraserCarton;
    boxParts.eraserFlaps = flaps;
    boxParts.eraser = eraser;

    const paper = new THREE.MeshStandardMaterial({ map: labels, roughness: 0.85 });

    // One crayon, built with its tip at the origin and its body hanging down,
    // one unit = its radius.
    const crayons = COLORS.map((color, i) => {
      const wax = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.85), roughness: 0.45 });
      const spin = new THREE.Group();
      const part = (top, bottom, length, y, material) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 20), material);
        mesh.position.y = y - length / 2;
        spin.add(mesh);
        return mesh;
      };
      part(0.2, 0.84, 1.75, 0, wax); // the cone
      part(0.94, 0.94, 0.3, -1.75, wax); // a slight lip where the cone meets the body
      part(0.94, 0.94, 0.7, -19.05, wax); // flat end
      // The label photo shows about a third of the way round a crayon, so it
      // is wrapped round three times, one copy facing the viewer.
      for (let copy = 0; copy < 3; copy++) {
        const third = (Math.PI * 2) / 3;
        const geometry = new THREE.CylinderGeometry(1, 1, 17, 8, 1, true, (copy - 0.5) * third, third);
        const uv = geometry.attributes.uv;
        for (let n = 0; n < uv.count; n++) uv.setX(n, (i + 0.03 + 0.94 * uv.getX(n)) / COLORS.length);
        const label = new THREE.Mesh(geometry, paper);
        label.position.y = -2.05 - 8.5;
        spin.add(label);
      }

      const group = posed(new THREE.Group());
      group.add(spin);
      const ring = new THREE.Group(); // its outline, shown while it is in hand
      const rim = 0.45; // in crayon radii
      for (const [top, bottom, length, y] of [[0.2 + rim, 0.84 + rim, 1.75 + rim, rim], [0.94 + rim, 0.94 + rim, 18.0 + rim, -1.75]]) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 20), halo);
        mesh.position.y = y - length / 2;
        ring.add(mesh);
      }
      ring.visible = false;
      group.add(ring);
      scene.add(group);
      return { group, spin, ring, x: 0, y: 0, z: 0, vx: 0, vy: 0, tilt: 0, lean: TIP, yaw: YAW };
    });

    window.addEventListener("resize", () => (fitted = null));
    // A box that is put away is cut off at the bottom of the page, so below
    // the page's end (behind iOS's toolbar) only an opened box shows.
    renderer.localClippingEnabled = true;
    const clips = { crayons: new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6), sponge: new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6) };
    const clipAll = (root, plane) =>
      root.traverse((o) => [].concat(o.material || []).forEach((m) => (m.clippingPlanes = [plane])));
    clipAll(boxGroup, clips.crayons);
    crayons.forEach((c) => clipAll(c.group, clips.crayons));
    clipAll(eraserCarton, clips.sponge);
    clipAll(eraser, clips.sponge);

    boxParts.padHalo = padHalo;
    return { THREE, renderer, scene, camera, crayons, box: boxParts, clips };
  }

  // Size and place the 3D canvas: fixed to the window while a box is out,
  // parked at the foot of the page while both are put away. Scene y = 0 is
  // the window's bottom edge.
  let fitted = null;
  function fitCanvas(parked) {
    const { renderer, camera } = three;
    const canvas = renderer.domElement;
    const key = `${parked} ${window.innerWidth} ${window.innerHeight}`;
    if (fitted !== key) {
      fitted = key;
      canvas.classList.toggle("parked", parked);
      canvas.style.height = `${window.innerHeight}px`;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      camera.left = 0;
      camera.right = window.innerWidth;
      camera.top = window.innerHeight;
      camera.bottom = 0;
      camera.updateProjectionMatrix();
    }
    // (The page's own height: the parked canvas must not count itself.)
    canvas.style.top = parked ? `${pageHeight() - window.innerHeight}px` : "0";
    featherPage(parked);
  }

  // iOS Safari shows the page on down behind its toolbar but cuts fixed
  // things (an open box) off above it. So while a box is out, the page fades
  // away over the bottom of the window, softly enough that it doesn't matter
  // if the fade trails a scroll by a frame.
  const FEATHER = 180;
  // (Not on sideways phones: there the bottom toolbar goes away and the boxes
  // sit off to the side, so there's nothing to hide.)
  let feathered = false;
  function featherPage(parked) {
    // The fade slides in from below the window as a box comes out, and back
    // down out of sight as the boxes go away. Until it would actually show
    // (and once it's out of sight again) there's no mask on the page at all.
    const out = Math.max(progress, spongeProgress);
    const eased = out * out * (3 - 2 * out);
    const drop = (1 - eased) * (FEATHER + 20); // how far below the window it is
    // Only upright phones need it: elsewhere nothing covers the page's foot.
    if (parked || sideBySide() || drop >= FEATHER) {
      if (feathered) pageEl.style.webkitMaskImage = pageEl.style.maskImage = "";
      feathered = false;
      return;
    }
    const cut = window.innerHeight - pageEl.getBoundingClientRect().top + drop;
    const mask = `linear-gradient(to bottom, #000 0, #000 ${cut - FEATHER}px, transparent ${cut}px)`;
    pageEl.style.webkitMaskImage = pageEl.style.maskImage = mask;
    feathered = true;
  }
  window.addEventListener("scroll", () => feathered && featherPage(isParked()), { passive: true });

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const parked = isParked();
    fitCanvas(parked);
    const l = layout();
    const height = window.innerHeight;
    const inHand = (i) => i === held && (stroke || (pointer.type === "mouse" && pointer.moved > 4));
    // Up from its hiding place, round to the angled view, lid back; or the reverse.
    progress = Math.min(1, Math.max(0, progress + (open ? dt * 1000 / RISE : -dt * 1000 / SINK)));
    const smooth = (from, to) => {
      const k = Math.min(1, Math.max(0, (progress - from) / (to - from)));
      return k * k * (3 - 2 * k);
    };
    const up = smooth(0, 0.34);
    const turned = smooth(0.26, 0.7);
    view.opening = progress < 1;
    view.x = l.hidden.x + (l.centre - l.hidden.x) * up;
    view.y = l.hidden.y + (l.rest - l.hidden.y) * up;
    view.roll = HIDDEN_ROLL * (1 - up);
    view.tip = 0.12 + (TIP - 0.12) * turned;
    view.yaw = YAW * turned;
    view.lid = LID_SHUT + (LID_OPEN - LID_SHUT) * smooth(0.5, 1);
    if (open && !view.opening) ui.hidden = false;
    const b = three.box;
    b.group.position.set(view.x, view.y, 0);
    b.group.rotation.set(view.tip, view.yaw, view.roll);
    // Put a unit panel at (x, y, z), turned `turn` about the vertical, w wide and h tall.
    const place = (mesh, x, y, z, turn, w, h) => {
      mesh.position.set(x, y, z);
      mesh.rotation.set(0, turn, 0);
      mesh.scale.set(w, h, 1);
    };
    const { width: w, height: h, depth: d } = l;
    place(b.front, 0, h / 2, d / 2, 0, w, h);
    place(b.frontInside, 0, h / 2, d / 2 - 0.6, 0, w, h);
    place(b.back, 0, h / 2, -d / 2, Math.PI, w, h);
    place(b.backInside, 0, h / 2, -d / 2 + 0.6, 0, w, h);
    place(b.left, -w / 2, h / 2, 0, -Math.PI / 2, d, h);
    place(b.leftInside, -w / 2 + 0.6, h / 2, 0, Math.PI / 2, d, h);
    place(b.right, w / 2, h / 2, 0, Math.PI / 2, d, h);
    place(b.rightInside, w / 2 - 0.6, h / 2, 0, Math.PI / 2, d, h);
    // Dividers: one between the tiers, two splitting the box into compartments.
    const tierHeight = h * 0.86 + l.step;
    place(b.tierDivider, 0, tierHeight / 2, 0, 0, w, tierHeight);
    [5.25, 11.75].forEach((column, n) => place(b.dividers[n], acrossOf(column - (n ? 0.5 : 0), l), (h * 0.94) / 2, 0, Math.PI / 2, d, h * 0.94));
    // The lid, hinged along the top edge of the back panel, below the crayon
    // tips. Shut, its walls stand on the box's and its top covers the crayons.
    const lip = l.back - h;
    b.lidHinge.position.set(0, h, -d / 2);
    b.lidHinge.rotation.x = view.lid;
    place(b.lidBack, 0, lip / 2, 0, Math.PI, w, lip);
    place(b.lidBackInside, 0, lip / 2, 0.6, 0, w, lip);
    place(b.lidTop, 0, lip, d / 2, 0, w, d);
    b.lidTop.rotation.x = -Math.PI / 2;
    place(b.lidTopInside, 0, lip - 0.6, d / 2, 0, w, d);
    b.lidTopInside.rotation.x = Math.PI / 2;
    place(b.lidLip, 0, lip / 2, d, 0, w, lip);
    place(b.lidLipInside, 0, lip / 2, d - 0.6, 0, w, lip);
    b.lidEars.forEach((ear, n) => place(ear, (n ? 1 : -1) * (w / 2), lip / 2, d / 2, (n ? 1 : -1) * (Math.PI / 2), d, lip));
    b.lidEarsInside.forEach((ear, n) => place(ear, (n ? 1 : -1) * (w / 2 - 0.6), lip / 2, d / 2, Math.PI / 2, d, lip));
    ui.style.height = `${Math.round(slotOf(PER_ROW, l, 0).y + (d + lip) * 0.75 + 20)}px`;
    // Only as wide as the box, so the wall either side stays free to draw on.
    ui.style.left = `${Math.max(0, Math.round(l.centre - w / 2 - 24))}px`;
    ui.style.width = `${Math.round(Math.min(window.innerWidth, w + 48))}px`;

    // The box of erasers: up from the other corner, then the pad slides out.
    spongeProgress = Math.min(1, Math.max(0, spongeProgress + (spongeOpen ? dt * 1000 / SPONGE_OPEN : -dt * 1000 / SPONGE_SHUT)));
    const ease = (from, to) => {
      const k = Math.min(1, Math.max(0, (spongeProgress - from) / (to - from)));
      return k * k * (3 - 2 * k);
    };
    // On big screens the box comes out as much bigger as the crayon box does.
    // (On desktop half as big again, so it holds its own beside the crayons.)
    // On upright phones it is smaller beside the crayons once out, but its
    // usual size put away, so it peeks out as it always did.
    const big = sideBySide()
      ? Math.max(1, l.width / 362) * (window.innerWidth >= DESKTOP ? 1.3 : 1)
      : 1 + (0.8 - 1) * ease(0, 0.4);
    const S = { ...SPONGE, width: SPONGE.width * big, height: SPONGE.height * big, depth: SPONGE.depth * big };
    const rise = ease(0, 0.4);
    const hiddenRoll = S.roll;
    // Hidden: only its top left corner pokes up at the bottom left of the page.
    const hidden = {
      x: 58 + (S.width / 2) * Math.cos(hiddenRoll) + S.height * Math.sin(hiddenRoll),
      y: (sideBySide() ? 82 : 48) + (S.width / 2) * Math.sin(hiddenRoll) - S.height * Math.cos(hiddenRoll) - l.pageBelow,
    };
    // Out: at the bottom left of the screen, above the crayon box if that is
    // out too (on phones; on wide screens the crayons are off to the right).
    const floor = 0; // side by side with the crayons, on every screen
    sponge.lift += (floor - sponge.lift) * (1 - Math.exp(-6 * dt));
    // Beside the page it tucks into the corner, its left flap off the edge;
    // on upright phones it keeps room for that flap.
    // (On upright phones its left side goes a little off the edge, for room.)
    const rest = { x: S.width / 2 + S.depth / 4 + 6 - (sideBySide() ? 0 : S.width * 0.2), y: sponge.lift - S.height * 0.3 };
    sponge.x = hidden.x + (rest.x - hidden.x) * rise;
    sponge.y = hidden.y + (rest.y - hidden.y) * rise;
    const roll = hiddenRoll * (1 - rise);
    const tip = S.tip * rise;
    const yaw = S.yaw * rise;
    b.eraserCarton.position.set(sponge.x, sponge.y, 1100);
    b.eraserCarton.rotation.set(tip, yaw, roll);
    b.eraserCarton.scale.setScalar(big);
    // The flaps open one after another, each swinging up and over until it
    // lies out flat (just past, as card does), like a box opened out into its net.
    const flat = Math.PI + 0.18;
    const f = b.eraserFlaps;
    f.back.rotation.x = -flat * ease(0.38, 0.56);
    const sides = ease(0.5, 0.7);
    f.left.rotation.z = flat * sides;
    f.right.rotation.z = -flat * sides;
    f.front.rotation.x = 2.0 * ease(0.64, 0.82); // only part way, so Mr. Clean's face shows
    // Shut, flaps are stacked a hair above the box so they don't flicker into
    // each other; as each opens it drops onto the box's edge so no gap shows.
    for (const hinge of Object.values(f)) {
      const opened = Math.min(1, (Math.abs(hinge.rotation.x) + Math.abs(hinge.rotation.z)) / 0.3);
      hinge.position.y = SPONGE.height + hinge.userData.stack * (1 - opened); // (the carton's own units)
    }
    if (spongeOpen && spongeProgress === 1) {
      eraserUi.hidden = false;
      eraserUi.style.bottom = `${Math.max(0, Math.round(sponge.lift))}px`;
      eraserUi.style.width = `${Math.round(230 * big)}px`;
      eraserUi.style.height = `${Math.round(196 * big)}px`;
    }

    // The pad: standing in the box with its top showing, or flat under the
    // pointer when it is in hand, twisting back and forth as it scrubs.
    const out = S.height * (0.47 + 0.47 * ease(0.8, 1)); // how far up the box its middle is
    const inBox = {
      x: sponge.x - out * Math.cos(tip) * Math.sin(roll),
      y: sponge.y + out * Math.cos(tip) * Math.cos(roll),
      z: 1100 + out * Math.sin(tip),
      tip,
      yaw,
      roll,
    };
    // In hand, the pad is held near its top left corner (15px in each way)
    // and scrubbing swings it back and forth about that grip. The pose below
    // is of the grip; the pad's middle is worked out from it.
    const { Vector3, Euler } = three.THREE;

    // In hand on a big screen the pad is drawn 2.5 times its size (and rubs
    // that much wider); in the box it matches the box.
    const padWant = held === ERASER && big > 1 ? Math.max(2.5, big) : big;
    padSize += (padWant - padSize) * (1 - Math.exp(-10 * dt));
    const [padW, padH, padD] = SPONGE.pad.map((n) => n * padSize);
    const GRIP = 15 * padSize; // how far in from the corner it is held
    const corner = new Vector3(padW / 2 - GRIP, -(padH / 2 - GRIP), -padD / 2); // from the grip to the middle
    const middleFrom = (pose) => corner.clone().applyEuler(new Euler(pose.tip, pose.yaw, pose.roll, "ZXY"));
    // Scrubbing is never quite regular: the pace and the size of the swing
    // wander, every so often picking new ones, and the pad bobs a little.
    const wig = (sponge.wiggle ??= { phase: 0, speed: 14, pace: 14, size: 0.45, swing: 0.45, next: 0 });
    let scrub = 0;
    let bob = 0;
    if (stroke && stroke.erase) {
      if (now > wig.next) {
        wig.pace = 9 + Math.random() * 12; // radians a second
        wig.swing = 0.3 + Math.random() * 0.3;
        wig.next = now + 250 + Math.random() * 500;
      }
      const settle = 1 - Math.exp(-5 * dt);
      wig.speed += (wig.pace - wig.speed) * settle;
      wig.size += (wig.swing - wig.size) * settle;
      wig.phase += wig.speed * dt;
      scrub = wig.size * Math.sin(wig.phase) + 0.08 * Math.sin(wig.phase * 2.7 + 1.3);
      bob = 2.5 * Math.sin(wig.phase * 0.5 + 0.8) + 1.2 * Math.sin(wig.phase * 1.9);
    }
    let want;
    if (held === ERASER && inHand(ERASER)) {
      want = { x: pointer.x, y: height - pointer.y + bob, z: 1900, tip: 0.3, yaw: 0, roll: -0.15 + scrub };
    } else {
      const toMiddle = middleFrom(inBox);
      want = { ...inBox, x: inBox.x - toMiddle.x, y: inBox.y - toMiddle.y, z: inBox.z - toMiddle.z };
    }
    const pad = (sponge.pad ??= { ...want });
    const follow = held === ERASER ? 1 - Math.exp(-22 * dt) : 1;
    for (const key of Object.keys(want)) pad[key] += (want[key] - pad[key]) * (key === "z" ? 1 : follow);
    if (stroke && stroke.erase) Object.assign(pad, { x: want.x, y: want.y }); // the corner stays where it rubs
    const toMiddle = middleFrom(pad);
    b.eraser.position.set(pad.x + toMiddle.x, pad.y + toMiddle.y, pad.z + toMiddle.z);
    b.eraser.rotation.set(pad.tip, pad.yaw, pad.roll);
    b.eraser.scale.set(padW, padH, padD);
    // The part of the pad you can see standing up out of the box, on screen,
    // for tapping it: across its width, from its top down to where the box's
    // front edge crosses it.
    {
      const { Vector3: V, Box3 } = three.THREE;
      b.eraser.updateMatrixWorld(true);
      b.eraserCarton.updateMatrixWorld(true);
      const padBox = new Box3().setFromObject(b.eraser);
      const mid = (padBox.min.x + padBox.max.x) / 2;
      // How high a line between two points is where it crosses the pad's middle.
      const heightAt = (p, q) => p.y + (q.y - p.y) * Math.min(1, Math.max(0, (mid - p.x) / (q.x - p.x || 1)));
      // In front of the pad: the box's front wall, and above it the half-open
      // front flap; whichever reaches higher is what hides the pad.
      const W = SPONGE.width / 2;
      const wall = heightAt(
        b.eraserCarton.localToWorld(new V(-W, SPONGE.height, SPONGE.depth / 2)),
        b.eraserCarton.localToWorld(new V(W, SPONGE.height, SPONGE.depth / 2))
      );
      const flapTip = heightAt(
        b.eraserFlaps.front.localToWorld(new V(-W, 0, -SPONGE.depth / 2)),
        b.eraserFlaps.front.localToWorld(new V(W, 0, -SPONGE.depth / 2))
      );
      sponge.padSpot = {
        x: mid,
        w: padBox.max.x - padBox.min.x,
        top: window.innerHeight - padBox.max.y,
        bottom: window.innerHeight - Math.max(wall, flapTip),
      };
    }
    // Its outline, while it is in hand: 4px all round.
    b.padHalo.visible = held === ERASER;
    b.padHalo.scale.set(1 + 8 / padW, 1 + 8 / padH, 1 + 8 / padD);
    eraserUi.dataset.pad = [sponge.padSpot.top, sponge.padSpot.bottom, sponge.padSpot.x - sponge.padSpot.w / 2, sponge.padSpot.w].map(Math.round).join(",");

    three.crayons.forEach((crayon, i) => {
      // Where this crayon wants its tip, and how it wants to lean.
      const raise = i === held ? 40 : i === hover ? 18 : 0;
      crayon.ring.visible = i === held;
      let target = slotOf(i, l, raise);
      let tilt = 0;
      let lean = view.tip;
      let yaw = view.yaw;
      if (view.opening) {
        // Crayons ride along inside the box while it turns.
        Object.assign(crayon, { x: target.x, y: target.y, vx: 0, vy: 0, tilt: view.roll, lean, yaw });
      }
      let stiffness = 170;
      let damping = 13;
      if (inHand(i)) {
        target = { x: pointer.x, y: height - pointer.y, z: 1500 };
        tilt = 0.6;
        lean = -0.45;
        yaw = 0;
        stiffness = 900;
        damping = 40;
      }

      if (stroke && i === held) {
        // While drawing the tip must be exactly on the line.
        crayon.vx = (target.x - crayon.x) / dt;
        crayon.x = target.x;
        crayon.y = target.y;
        crayon.vy = 0;
      } else {
        crayon.vx = (crayon.vx + (target.x - crayon.x) * stiffness * dt) * Math.exp(-damping * dt);
        crayon.vy = (crayon.vy + (target.y - crayon.y) * stiffness * dt) * Math.exp(-damping * dt);
        crayon.x += crayon.vx * dt;
        crayon.y += crayon.vy * dt;
      }
      // Swing with sideways movement, like something held loosely.
      const swing = inHand(i) ? Math.max(-0.5, Math.min(0.5, -crayon.vx * 0.0006)) : 0;
      const ease = 1 - Math.exp(-12 * dt);
      crayon.tilt += (tilt + swing - crayon.tilt) * ease;
      crayon.lean += (lean - crayon.lean) * ease;
      crayon.yaw += (yaw - crayon.yaw) * ease;

      crayon.group.position.set(crayon.x, crayon.y, target.z);
      crayon.group.rotation.set(crayon.lean, crayon.yaw, crayon.tilt);
      crayon.group.scale.setScalar(l.radius);
    });

    // Keep y >= the page's bottom edge for any box that is fully put away.
    three.clips.crayons.constant = progress === 0 && !open ? l.pageBelow : 1e6;
    three.clips.sponge.constant = spongeProgress === 0 && !spongeOpen ? l.pageBelow : 1e6;
    three.renderer.render(three.scene, three.camera);
    // Keep going while it is out or on its way; hidden, one frame per scroll will do.
    // (One more frame once everything is put away, to draw it parked.)
    if (!parked) requestAnimationFrame(frame);
    else running = false;
  }
})();
