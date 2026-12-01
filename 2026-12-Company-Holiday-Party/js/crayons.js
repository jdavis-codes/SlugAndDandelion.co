// The secret box of crayons.
// A box peeks out at the bottom of the page. Open it and the box spins up from
// the bottom of the screen with two rows of crayons in it; pick one and
// scribble on the wall (kept in this browser) or on your own time card (saved,
// so everyone sees it). Box and crayons are three.js models wrapped in photos
// of the real things.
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
  const VERSION = new URL(document.currentScript.src).searchParams.get("v");
  const asset = (path) => new URL(`assets/${path}${VERSION ? `?v=${VERSION}` : ""}`, document.baseURI).href;

  const box = document.getElementById("crayon-box");
  const ui = document.getElementById("crayon-ui");
  const wall = document.getElementById("wall-scribbles");
  const ctx = wall.getContext("2d");

  let open = false;
  let held = -1; // which crayon is in hand
  let hover = -1; // which one the pointer is over in the tray
  let stroke = null; // the line being drawn right now
  const pointer = { x: 0, y: 0, type: "mouse", moved: 0 };

  // ── Scribbles on the wall ──────────────────────────────────────────────────
  // Strokes are stored in page coordinates (x from the page's centre line) and
  // redrawn onto a screen-sized canvas as the page scrolls.

  const WALL_STORE = "sd-holiday-2026-wall";
  let wallStrokes = [];
  try {
    wallStrokes = JSON.parse(localStorage.getItem(WALL_STORE) || "[]");
  } catch (err) {}
  function saveWall() {
    try {
      localStorage.setItem(WALL_STORE, JSON.stringify(wallStrokes.slice(-400)));
    } catch (err) {}
  }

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

  let scale = 1;
  function sizeWall() {
    scale = Math.min(window.devicePixelRatio || 1, 2);
    wall.width = Math.round(window.innerWidth * scale);
    wall.height = Math.round(window.innerHeight * scale);
    drawWall();
  }

  function drawWall() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dx = document.documentElement.clientWidth / 2;
    const dy = -window.scrollY;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = "source-over";
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = 7;
    for (const s of wallStrokes) {
      if (s.b < -dy - 20 || s.t > -dy + height + 20) continue; // off screen
      ctx.strokeStyle = s.c;
      ctx.beginPath();
      ctx.moveTo(s.p[0] + dx, s.p[1] + dy);
      for (let i = 2; i < s.p.length; i += 2) ctx.lineTo(s.p[i] + dx, s.p[i + 1] + dy);
      if (s.p.length < 4) ctx.lineTo(s.p[0] + dx + 0.1, s.p[1] + dy);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = grain;
    ctx.translate(dx % 128, dy % 128); // keep the grain stuck to the wall
    ctx.fillRect(-128, -128, width + 256, height + 256);
  }

  let wallQueued = false;
  function queueWall() {
    if (wallQueued) return;
    wallQueued = true;
    requestAnimationFrame(() => {
      wallQueued = false;
      drawWall();
    });
  }
  window.addEventListener("scroll", queueWall, { passive: true });
  window.addEventListener("resize", sizeWall);
  sizeWall();

  // ── Drawing ───────────────────────────────────────────────────────────────

  function wallPoint(event) {
    return [Math.round(event.clientX - document.documentElement.clientWidth / 2), Math.round(event.clientY + window.scrollY)];
  }

  document.addEventListener("pointerdown", (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.type = event.pointerType;
    if (held < 0 || event.button > 0 || stroke) return;
    const target = event.target;
    if (target.closest("#crayon-ui, #crayon-box")) return;

    const card = target.closest(".timecard.mine");
    if (card) {
      // On your own card: strokes are in the card's own units and saved with it.
      const at = window.SDRack.point(card, event.clientX, event.clientY);
      const strokes = card.rsvp.strokes;
      if (!at || strokes.length >= 80 || JSON.stringify(strokes).length > 7000) return;
      stroke = { card, c: COLORS[held], p: [Math.round(at.x), Math.round(at.y)] };
      strokes.push(stroke);
      window.SDRack.paint(card);
    } else if (!target.closest(".sleeve, .card, .timecard, a, button, input, textarea, label")) {
      const p = wallPoint(event);
      stroke = { c: COLORS[held], p, t: p[1], b: p[1] };
      wallStrokes.push(stroke);
      queueWall();
    } else {
      return;
    }
    event.preventDefault();
  });

  document.addEventListener("pointermove", (event) => {
    pointer.moved += Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.type = event.pointerType;
    if (!stroke) return;
    const p = stroke.p;
    if (stroke.card) {
      const at = window.SDRack.point(stroke.card, event.clientX, event.clientY);
      if (!at || p.length >= 600) return;
      if (Math.hypot(at.x - p[p.length - 2], at.y - p[p.length - 1]) < 2) return;
      p.push(Math.round(at.x), Math.round(at.y));
      window.SDRack.paint(stroke.card);
    } else {
      const [x, y] = wallPoint(event);
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) < 3) return;
      p.push(x, y);
      stroke.t = Math.min(stroke.t, y);
      stroke.b = Math.max(stroke.b, y);
      queueWall();
    }
  });

  function endStroke() {
    if (!stroke) return;
    if (stroke.card) {
      const card = stroke.card;
      delete stroke.card; // only colour and points are saved
      window.SDRack.save(card);
    } else {
      saveWall();
    }
    stroke = null;
  }
  document.addEventListener("pointerup", endStroke);
  document.addEventListener("pointercancel", endStroke);

  document.getElementById("crayon-wash").addEventListener("click", () => {
    wallStrokes = [];
    saveWall();
    drawWall();
    for (const card of document.querySelectorAll(".timecard.mine")) {
      if (!card.rsvp.strokes.length) continue;
      card.rsvp.strokes.length = 0;
      window.SDRack.paint(card);
      window.SDRack.save(card);
    }
  });

  // ── The box and its crayons (three.js) ────────────────────────────────────
  // The scene is measured in screen pixels, y up. The box sits at the bottom
  // of the screen, tipped towards the viewer so you can see into it; crayons
  // stand in two tiers inside. A crayon's position is where its tip is.

  const TIP = 0.42; // how far the box is tipped towards the viewer (radians)
  const LENGTH = 19.45; // a crayon's length, in radii

  let three = null; // { renderer, scene, camera, crayons, box } once loaded
  let running = false;
  let last = 0;
  let openedAt = 0;
  const boxState = { y: -400, vy: 0, spin: 0 };

  function pick(index) {
    held = index;
    document.body.classList.toggle("crayon-held", held >= 0);
  }

  function setOpen(next) {
    open = next;
    openedAt = performance.now();
    if (open) boxState.spin = -Math.PI * 2; // one showy turn on the way up
    document.body.classList.toggle("crayon-open", open);
    ui.hidden = !open;
    if (!open) pick(-1);
    if (three && !running) {
      running = true;
      last = performance.now();
      requestAnimationFrame(frame);
    }
  }

  box.addEventListener("click", async () => {
    if (!three) {
      box.disabled = true;
      try {
        three = await build();
      } catch (err) {
        return; // no WebGL: the box just stays shut
      } finally {
        box.disabled = false;
      }
    }
    setOpen(!open);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) setOpen(false);
  });

  // The box's size for this screen, and where things sit inside it.
  function layout() {
    const width = Math.min(window.innerWidth - 12, 470);
    const gap = (width - 12) / (PER_ROW + 0.5);
    const radius = gap * 0.45;
    const height = width / 2.56; // the front panel photo's shape
    const depth = gap * 2.2;
    const step = gap * 1.1; // the back tier stands this much higher
    return { width, height, depth, gap, radius, step, centre: window.innerWidth / 2, rest: -height * 0.36 };
  }

  // Where crayon i's tip is on screen when it stands in the box, `raise` pixels up.
  function slotOf(i, l, raise) {
    const back = i >= PER_ROW;
    const x = -l.width / 2 + 6 + l.gap * ((i % PER_ROW) + 0.5 + (back ? 0.5 : 0));
    const y = 4 + LENGTH * l.radius + (back ? l.step : 0) + raise;
    const z = back ? -l.depth / 4 : l.depth / 4;
    return {
      x: l.centre + x,
      y: boxState.y + y * Math.cos(TIP) - z * Math.sin(TIP),
      z: y * Math.sin(TIP) + z * Math.cos(TIP),
    };
  }

  // Which crayon a point on screen is over (-1: none, -2: the box itself).
  function crayonAt(clientX, clientY) {
    const l = layout();
    const y = window.innerHeight - clientY;
    const frontEdge = boxState.y + l.height * Math.cos(TIP) - (l.depth / 2) * Math.sin(TIP);
    if (y < frontEdge) return Math.abs(clientX - l.centre) < l.width / 2 ? -2 : -1;
    const frontTip = slotOf(0, l, 0).y;
    const back = y > frontTip + l.step * 0.45;
    const column = Math.floor((clientX - l.centre + l.width / 2 - 6) / l.gap - (back ? 0.5 : 0));
    if (column < 0 || column >= PER_ROW) return -1;
    return column + (back ? PER_ROW : 0);
  }

  ui.addEventListener("pointermove", (event) => {
    hover = event.pointerType === "mouse" ? crayonAt(event.clientX, event.clientY) : -1;
  });
  ui.addEventListener("pointerleave", () => (hover = -1));
  ui.addEventListener("click", (event) => {
    if (event.target !== ui) return;
    const index = crayonAt(event.clientX, event.clientY);
    if (index === -2) setOpen(false); // click the box to put everything away
    else if (index >= 0) pick(index === held ? -1 : index); // click a crayon again to put it back
  });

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

    const loader = new THREE.TextureLoader();
    const photo = async (name) => {
      const texture = await loader.loadAsync(asset(name));
      texture.colorSpace = THREE.SRGBColorSpace;
      return texture;
    };
    const [labels, front, back] = await Promise.all([
      photo("crayons.webp"),
      photo("crayon-box-front.webp"),
      photo("crayon-box-back.webp"),
    ]);

    // The box: unit panels, sized every frame by frame() so it fits the screen.
    const boxGroup = new THREE.Group();
    const card = (map, color) => new THREE.MeshStandardMaterial({ map, color, roughness: 0.9, side: map ? THREE.FrontSide : THREE.DoubleSide });
    const cream = card(null, 0xefe6cf);
    const yellow = card(null, 0xf2ae14);
    const panel = (material) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      boxGroup.add(mesh);
      return mesh;
    };
    const lidHinge = new THREE.Group();
    boxGroup.add(lidHinge);
    const lid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cream);
    lidHinge.add(lid);
    const boxParts = {
      group: boxGroup,
      front: panel(card(front)),
      frontInside: panel(cream),
      back: panel(card(back)),
      backInside: panel(cream),
      left: panel(yellow),
      right: panel(yellow),
      lidHinge,
      lid,
    };
    scene.add(boxGroup);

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
      part(0.2, 0.84, 1.45, 0, wax); // the cone: about as tall as it is wide
      part(0.94, 0.94, 0.3, -1.45, wax); // a slight lip where the cone meets the body
      part(0.94, 0.94, 0.7, -18.75, wax); // flat end
      // The label photo shows about a third of the way round a crayon, so it
      // is wrapped round three times, one copy facing the viewer.
      for (let copy = 0; copy < 3; copy++) {
        const third = (Math.PI * 2) / 3;
        const geometry = new THREE.CylinderGeometry(1, 1, 17, 8, 1, true, (copy - 0.5) * third, third);
        const uv = geometry.attributes.uv;
        for (let n = 0; n < uv.count; n++) uv.setX(n, (i + 0.03 + 0.94 * uv.getX(n)) / COLORS.length);
        const label = new THREE.Mesh(geometry, paper);
        label.position.y = -1.75 - 8.5;
        spin.add(label);
      }

      const group = new THREE.Group();
      group.add(spin);
      scene.add(group);
      return { group, spin, x: window.innerWidth / 2, y: -100, vx: 0, vy: 0, tilt: 0, lean: TIP };
    });

    const resize = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      camera.right = window.innerWidth;
      camera.top = window.innerHeight;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", resize);
    resize();
    return { renderer, scene, camera, crayons, box: boxParts };
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const l = layout();
    const height = window.innerHeight;
    const inHand = (i) => i === held && (stroke || (pointer.type === "mouse" && pointer.moved > 4));
    let moving = open;

    // The box springs up from below the screen, turning once as it comes.
    const boxTarget = open ? l.rest : -l.height * 2.2;
    boxState.vy = (boxState.vy + (boxTarget - boxState.y) * 150 * dt) * Math.exp(-12 * dt);
    boxState.y += boxState.vy * dt;
    boxState.spin *= Math.exp(-5.5 * dt);
    if (Math.abs(boxState.y - boxTarget) > 0.5) moving = true;

    const b = three.box;
    b.group.position.set(l.centre, boxState.y, 0);
    b.group.rotation.set(TIP, boxState.spin, 0);
    const place = (mesh, x, y, z, turn, w, h) => {
      mesh.position.set(x, y, z);
      mesh.rotation.y = turn;
      mesh.scale.set(w, h, 1);
    };
    place(b.front, 0, l.height / 2, l.depth / 2, 0, l.width, l.height);
    place(b.frontInside, 0, l.height / 2, l.depth / 2 - 0.5, 0, l.width, l.height);
    place(b.back, 0, l.height / 2, -l.depth / 2, Math.PI, l.width, l.height);
    place(b.backInside, 0, l.height / 2, -l.depth / 2 + 0.5, 0, l.width, l.height);
    place(b.left, -l.width / 2, l.height / 2, 0, Math.PI / 2, l.depth, l.height);
    place(b.right, l.width / 2, l.height / 2, 0, Math.PI / 2, l.depth, l.height);
    // The lid is flipped open behind the crayons.
    b.lidHinge.position.set(0, l.height, -l.depth / 2);
    b.lidHinge.rotation.x = -0.75;
    place(b.lid, 0, l.height * 0.21, 0, 0, l.width, l.height * 0.42);
    ui.style.height = `${Math.round(slotOf(PER_ROW, l, 0).y - boxState.y + l.rest + 44)}px`;

    const settled = open && now - openedAt > 480; // crayons wait for the box to land
    three.crayons.forEach((crayon, i) => {
      // Where this crayon wants its tip, and how it wants to lean.
      const raise = i === held ? 30 : i === hover ? 18 : 0;
      let target = slotOf(i, l, raise);
      let tilt = 0;
      let lean = TIP;
      let stiffness = 170;
      let damping = 13;
      if (!settled || now - openedAt < 480 + (i % PER_ROW) * 22 + (i >= PER_ROW ? 180 : 0)) {
        target = { x: target.x, y: -60, z: target.z }; // put away, below the screen
      } else if (inHand(i)) {
        target = { x: pointer.x, y: height - pointer.y, z: 1500 };
        tilt = 0.6;
        lean = -0.45;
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

      crayon.group.position.set(crayon.x, crayon.y, target.z);
      crayon.group.rotation.set(crayon.lean, 0, crayon.tilt);
      crayon.group.scale.setScalar(l.radius);
      if (Math.abs(crayon.y - target.y) > 0.5 || Math.abs(crayon.vy) > 2) moving = true;
    });

    three.renderer.render(three.scene, three.camera);
    if (moving || Math.abs(boxState.spin) > 0.01) requestAnimationFrame(frame);
    else running = false;
  }
})();
