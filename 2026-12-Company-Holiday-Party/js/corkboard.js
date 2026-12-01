// The office corkboard. Anyone can pin up a photo: the page shrinks it (a
// full copy, at most 2400px, for looking at up close, and a small one for the
// board), sends both to /api/corkboard (stored in R2) and pushes a pin into
// it. Drag a photo to pull its pin out and pin it somewhere else; tap it to
// see it up close, where whoever pinned it up can also take it down. Where
// everything hangs is shared with everyone, and checked again now and then.
(function () {
  const board = document.getElementById("cork");
  if (!board) return;
  const fileInput = document.getElementById("cork-file");
  const addButton = document.getElementById("cork-add");
  const status = document.getElementById("cork-status");
  const viewer = document.getElementById("cork-viewer");
  const viewerImg = viewer.querySelector("img");
  const takedown = document.getElementById("cork-takedown");
  const API = "/api/corkboard";
  const STORE = "sd-cork-tokens"; // the photos you pinned up: id → token
  const LONG_SIDE = 30; // a print's longer side, in hundredths of the board
  const FULL = 2400; // px: the copy you see up close
  const THUMB = 720; // px: the copy pinned on the board (sharp on 2x screens)
  const MAX_ANGLE = 0.12; // radians: how crooked a fresh pin leaves a photo
  const sound = (name, volume) => window.SDSound && window.SDSound.play(name, { volume });

  const photos = new Map(); // id (or a temporary key while sending) → { data, el }
  let held = null; // the photo being dragged
  let viewing = null; // the photo up close

  let tokens = new Map();
  try {
    tokens = new Map(JSON.parse(localStorage.getItem(STORE) || "[]"));
  } catch (err) {}
  function saveTokens() {
    try {
      localStorage.setItem(STORE, JSON.stringify([...tokens]));
    } catch (err) {}
  }

  function say(text, isError) {
    status.textContent = text || "";
    status.classList.toggle("error", Boolean(isError));
  }

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const crooked = () => Math.round((Math.random() * 2 - 1) * MAX_ANGLE * 1000) / 1000;
  const topZ = () => Math.max(0, ...[...photos.values()].map((p) => p.data.z || 0));

  // ── Drawing the board ────────────────────────────────────────────────────

  function place(photo) {
    const { el, data } = photo;
    el.style.setProperty("--x", data.x);
    el.style.setProperty("--y", data.y);
    el.style.setProperty("--angle", `${data.angle}rad`);
    el.style.setProperty("--w", data.w >= data.h ? LONG_SIDE : (LONG_SIDE * data.w) / data.h);
    el.style.zIndex = 10 + data.z;
    el.querySelector(".pin").dataset.pin = data.pin;
  }

  function create(data, src) {
    const el = document.createElement("figure");
    el.className = "cork-photo";
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", "A photo pinned to the board. Press Enter to look closer, arrow keys to move it.");
    const img = new Image(data.w, data.h);
    img.alt = "";
    img.decoding = "async";
    img.loading = "lazy";
    img.src = src || `${API}/${data.key}-thumb`;
    const pin = document.createElement("span");
    pin.className = "pin";
    el.append(img, pin);
    const photo = { data, el };
    place(photo);
    board.append(el);
    hookUp(photo);
    return photo;
  }

  function remove(id) {
    const photo = photos.get(id);
    if (!photo) return;
    photo.el.remove();
    photos.delete(id);
  }

  // Bring the board up to date with everyone else's.
  let loading = null;
  function refresh() {
    if (loading) return loading;
    loading = fetch(API, { cache: "no-store" })
      .then((r) => r.json().then((body) => ({ ok: r.ok, status: r.status, body })))
      .then(({ ok, status: code, body }) => {
        if (!ok) {
          if (code === 503) {
            addButton.classList.add("busy");
            say("The corkboard isn't up yet. Check back soon.");
          }
          return;
        }
        const seen = new Set();
        for (const data of body.photos || []) {
          seen.add(data.id);
          const photo = photos.get(data.id);
          if (!photo) photos.set(data.id, create(data));
          else if (photo !== held) {
            photo.data = data;
            place(photo);
          }
        }
        for (const [id, photo] of photos) {
          if (typeof id === "number" && !seen.has(id) && photo !== held) remove(id);
        }
        // Forget tokens for photos somebody else (the hosts) took down.
        let changed = false;
        for (const id of tokens.keys()) {
          if (!seen.has(id)) changed = tokens.delete(id);
        }
        if (changed) saveTokens();
      })
      .catch(() => {})
      .finally(() => (loading = null));
    return loading;
  }
  refresh();
  setInterval(() => {
    if (!document.hidden && !held) refresh();
  }, 45000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !held) refresh();
  });

  // ── Moving photos ────────────────────────────────────────────────────────

  function save(photo) {
    const { data } = photo;
    if (typeof data.id !== "number") return; // still sending: it goes where it lands
    fetch(API, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: data.id, x: data.x, y: data.y, angle: data.angle }),
    })
      .then((r) => r.json().then((body) => ({ ok: r.ok, status: r.status, body })))
      .then(({ ok, status: code, body }) => {
        if (ok) {
          photo.data.z = body.z;
          place(photo);
        } else if (code === 404) {
          remove(data.id);
          say("Somebody took that one down.");
        }
      })
      .catch(() => {});
  }

  // Pin it in again where it is, a little crooked.
  function repin(photo) {
    photo.data.angle = crooked();
    photo.data.z = topZ() + 1;
    place(photo);
    sound("tack");
    save(photo);
  }

  function hookUp(photo) {
    const { el } = photo;
    let press = null;

    el.addEventListener("pointerdown", (event) => {
      if (event.button > 0 || document.body.classList.contains("crayon-held")) return;
      const box = board.getBoundingClientRect();
      press = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        box,
        // where the pin is, relative to the pointer
        dx: photo.data.x * box.width - (event.clientX - box.left),
        dy: photo.data.y * box.height - (event.clientY - box.top),
        moved: false,
      };
      el.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    el.addEventListener("pointermove", (event) => {
      if (!press || press.id !== event.pointerId) return;
      if (!press.moved) {
        if (Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < 5) return;
        press.moved = true;
        held = photo;
        el.classList.add("held");
        sound("untack");
      }
      const { box } = press;
      photo.data.x = clamp((event.clientX - box.left + press.dx) / box.width, 0.04, 0.96);
      photo.data.y = clamp((event.clientY - box.top + press.dy) / box.height, 0.03, 0.94);
      photo.data.x = Math.round(photo.data.x * 10000) / 10000;
      photo.data.y = Math.round(photo.data.y * 10000) / 10000;
      place(photo);
    });

    const drop = (event) => {
      if (!press || press.id !== event.pointerId) return;
      const moved = press.moved;
      press = null;
      if (!moved) {
        if (event.type === "pointerup") look(photo);
        return;
      }
      held = null;
      el.classList.remove("held");
      repin(photo);
    };
    el.addEventListener("pointerup", drop);
    el.addEventListener("pointercancel", drop);

    // From the keyboard: Enter to look, arrows to move.
    let nudged = null;
    el.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        look(photo);
        return;
      }
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!step) return;
      event.preventDefault();
      photo.data.x = clamp(photo.data.x + step[0] * 0.02, 0.04, 0.96);
      photo.data.y = clamp(photo.data.y + step[1] * 0.02, 0.03, 0.94);
      place(photo);
      clearTimeout(nudged);
      nudged = setTimeout(() => repin(photo), 500);
    });
  }

  // ── Up close ─────────────────────────────────────────────────────────────

  function look(photo) {
    if (typeof photo.data.id !== "number") return;
    viewing = photo;
    viewerImg.src = `${API}/${photo.data.key}`;
    viewerImg.width = photo.data.w;
    viewerImg.height = photo.data.h;
    takedown.hidden = !tokens.has(photo.data.id);
    takedown.disabled = false;
    sound("untack", 0.6);
    viewer.showModal();
  }

  function close() {
    if (viewer.open) viewer.close();
  }
  document.getElementById("cork-close").addEventListener("click", close);
  viewer.addEventListener("click", (event) => {
    if (event.target === viewer) close(); // the backdrop
  });
  viewer.addEventListener("close", () => {
    if (viewing && photos.has(viewing.data.id)) sound("tack", 0.6);
    viewing = null;
    viewerImg.removeAttribute("src");
  });

  takedown.addEventListener("click", () => {
    const photo = viewing;
    if (!photo) return;
    const id = photo.data.id;
    takedown.disabled = true;
    fetch(API, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, token: tokens.get(id) }),
    })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!ok) throw new Error(body.error || "Couldn't take it down.");
        tokens.delete(id);
        saveTokens();
        viewing = null;
        close();
        remove(id);
        sound("untack");
        say("Taken down.");
      })
      .catch((err) => {
        takedown.disabled = false;
        say(err.message || "Couldn't take it down.", true);
      });
  });

  // ── Pinning up a new one ─────────────────────────────────────────────────

  // Decode with an <img>: it turns phone photos the right way up and, in
  // Safari, reads HEIC.
  function decode(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Couldn't read that photo. Try a JPEG or PNG."));
      };
      img.src = url;
    });
  }

  function shrink(img, max, quality) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const encode = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    // WebP where the browser can write it (Safari can't, and hands back PNG).
    return encode("image/webp").then((blob) =>
      blob && blob.type === "image/webp" ? blob : encode("image/jpeg")
    ).then((blob) => {
      if (!blob) throw new Error("Couldn't read that photo.");
      return { blob, width: canvas.width, height: canvas.height };
    });
  }

  let sending = 0;
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    addButton.classList.add("busy");
    say("Finding a pin…");
    let temp = null;
    try {
      const { img, url } = await decode(file);
      const [full, thumb] = await Promise.all([shrink(img, FULL, 0.88), shrink(img, THUMB, 0.82)]);
      URL.revokeObjectURL(url);
      if (full.width / full.height > 4 || full.height / full.width > 4) {
        throw new Error("That photo is too long and thin to pin up.");
      }

      // Up it goes straight away, somewhere in the middle, while it sends.
      const data = {
        id: `sending-${++sending}`,
        w: full.width,
        h: full.height,
        x: Math.round((0.25 + Math.random() * 0.5) * 10000) / 10000,
        y: Math.round((0.25 + Math.random() * 0.45) * 10000) / 10000,
        angle: 0,
        pin: "red",
        z: topZ() + 1,
      };
      const preview = URL.createObjectURL(thumb.blob);
      temp = create(data, preview);
      temp.el.classList.add("sending");
      photos.set(data.id, temp);

      const form = new FormData();
      form.append("photo", full.blob, "photo");
      form.append("thumb", thumb.blob, "thumb");
      form.append("w", String(full.width));
      form.append("h", String(full.height));
      form.append("x", String(data.x));
      form.append("y", String(data.y));
      const response = await fetch(API, { method: "POST", body: form });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Couldn't pin that up. Try again?");

      // It may have been dragged while sending: keep it where it is now.
      photos.delete(data.id);
      const moved = temp.data.x !== body.photo.x || temp.data.y !== body.photo.y;
      temp.data = { ...body.photo, x: temp.data.x, y: temp.data.y };
      photos.set(body.photo.id, temp);
      tokens.set(body.photo.id, body.token);
      saveTokens();
      temp.el.classList.remove("sending");
      place(temp);
      sound("tack");
      if (moved) save(temp);
      say("Pinned up! Drag it to move it, or tap it to look closer.");
    } catch (err) {
      if (temp) remove(temp.data.id);
      say(err.message || "Couldn't pin that up. Try again?", true);
    } finally {
      addButton.classList.remove("busy");
    }
  });
})();
