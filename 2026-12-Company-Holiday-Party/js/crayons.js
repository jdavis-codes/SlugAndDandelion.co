// The secret box of crayons.
// A box peeks out at the bottom of the page. Open it and sixteen crayons stand
// up along the bottom of the screen; pick one and scribble on the wall (kept
// in this browser) or on your own time card (saved, so everyone sees it).
// The crayons are three.js models wrapped in photos of real crayon labels.
(function () {
  // The 1993 "Name the New Colors" crayons, #1 to #16, in the order they sit
  // in assets/crayons.webp.
  const COLORS = [
    "#17806d", "#1fcecb", "#dd4492", "#fc89ac", "#ffbd88", "#deaa88", "#87a96b", "#a8e4a0",
    "#9d81ba", "#dbd7d2", "#2b6cc4", "#45cea2", "#e3256b", "#cda4de", "#ef98aa", "#1ca9c9",
  ];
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

  // ── The crayons themselves (three.js) ─────────────────────────────────────
  // The scene is measured in screen pixels, y up, so a crayon's position is
  // just where its tip is on screen.

  let three = null; // { THREE, renderer, scene, camera, crayons } once loaded
  let running = false;
  let last = 0;

  function pick(index) {
    held = index;
    document.body.classList.toggle("crayon-held", held >= 0);
  }

  function setOpen(next) {
    open = next;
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
  document.getElementById("crayon-close").addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) setOpen(false);
  });

  // Where the tray's crayons stand: to the right of the little box.
  function tray() {
    const width = window.innerWidth;
    const gap = Math.min(34, (width - 84) / COLORS.length);
    return { gap, left: Math.max(76, (width - gap * COLORS.length) / 2), radius: gap * 0.44 };
  }
  function trayIndex(clientX) {
    const { gap, left } = tray();
    const index = Math.floor((clientX - left) / gap);
    return index >= 0 && index < COLORS.length ? index : -1;
  }

  ui.addEventListener("pointermove", (event) => {
    hover = event.pointerType === "mouse" ? trayIndex(event.clientX) : -1;
  });
  ui.addEventListener("pointerleave", () => (hover = -1));
  ui.addEventListener("click", (event) => {
    if (event.target !== ui) return;
    const index = trayIndex(event.clientX);
    if (index >= 0) pick(index === held ? -1 : index); // click it again to put it back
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
    const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -2000, 2000);

    const labels = await new THREE.TextureLoader().loadAsync(asset("crayons.webp"));
    labels.colorSpace = THREE.SRGBColorSpace;
    const paper = new THREE.MeshStandardMaterial({ map: labels, roughness: 0.85 });

    // One crayon, built with its tip at the origin and its body hanging down,
    // one unit = its radius.
    const crayons = COLORS.map((color, i) => {
      const wax = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), roughness: 0.45 });
      const spin = new THREE.Group();
      const part = (top, bottom, length, y, material) => {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 24), material);
        mesh.position.y = y - length / 2;
        spin.add(mesh);
        return mesh;
      };
      part(0.22, 0.6, 1.7, 0, wax); // point
      part(0.6, 0.94, 0.35, -1.7, wax); // shoulder
      part(0.94, 0.94, 0.8, -2.05, wax); // bare wax above the label
      const label = part(1, 1, 17, -2.85, paper);
      part(0.94, 0.94, 0.7, -19.85, wax); // flat end
      // The label photo shows one side of the crayon: it covers the front half
      // and is mirrored round the back.
      const uv = label.geometry.attributes.uv;
      for (let n = 0; n < uv.count; n++) uv.setX(n, (i + 0.02 + 0.96 * (1 - Math.abs(2 * uv.getX(n) - 1))) / COLORS.length);
      spin.rotation.y = -Math.PI / 2; // the photographed side faces the viewer

      const group = new THREE.Group();
      group.add(spin);
      scene.add(group);
      return { group, spin, x: 0, y: -60, vx: 0, vy: 0, tilt: 0, lean: 0, born: 0 };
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
    return { renderer, scene, camera, crayons };
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const { gap, left, radius } = tray();
    const height = window.innerHeight;
    const inHand = (i) => i === held && (stroke || (pointer.type === "mouse" && pointer.moved > 4));
    let moving = open;

    three.crayons.forEach((crayon, i) => {
      // Where this crayon wants its tip, and how it wants to lean.
      let x = left + (i + 0.5) * gap;
      let y = -70; // put away, below the screen
      let tilt = 0;
      let lean = 0;
      let z = 0;
      let stiffness = 170;
      let damping = 13;
      if (open) {
        y = i === held ? 94 : i === hover ? 82 : 58;
        if (i === hover && i !== held) tilt = Math.sin(now / 70) * 0.07; // wiggle: pick me
        if (inHand(i)) {
          x = pointer.x;
          y = height - pointer.y;
          tilt = 0.6;
          lean = -0.45;
          z = 400;
          stiffness = 900;
          damping = 40;
        }
      }
      if (open && !crayon.born) crayon.born = now + i * 28; // pop up one after another
      if (!open) crayon.born = 0;
      if (open && now < crayon.born) y = -70;

      if (stroke && i === held) {
        // While drawing the tip must be exactly on the line.
        crayon.vx = (x - crayon.x) / dt;
        crayon.x = x;
        crayon.y = y;
        crayon.vy = 0;
        crayon.spin.rotation.y += dt * 2; // crayons roll as you draw
      } else {
        crayon.vx = (crayon.vx + (x - crayon.x) * stiffness * dt) * Math.exp(-damping * dt);
        crayon.vy = (crayon.vy + (y - crayon.y) * stiffness * dt) * Math.exp(-damping * dt);
        crayon.x += crayon.vx * dt;
        crayon.y += crayon.vy * dt;
      }
      // Swing with sideways movement, like something held loosely.
      const swing = inHand(i) ? Math.max(-0.5, Math.min(0.5, -crayon.vx * 0.0006)) : 0;
      const ease = 1 - Math.exp(-12 * dt);
      crayon.tilt += (tilt + swing - crayon.tilt) * ease;
      crayon.lean += (lean - crayon.lean) * ease;

      crayon.group.position.set(crayon.x, crayon.y, z);
      crayon.group.rotation.set(crayon.lean, 0, crayon.tilt);
      crayon.group.scale.setScalar(radius);
      if (Math.abs(crayon.y - y) > 0.5 || Math.abs(crayon.vy) > 2) moving = true;
    });

    three.renderer.render(three.scene, three.camera);
    if (moving) requestAnimationFrame(frame);
    else running = false;
  }
})();
