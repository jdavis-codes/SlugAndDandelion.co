// The employee of the month plaques hang on nails at their top centre. Drag
// one and it tips round its nail, following the pointer, but the further you
// pull the less extra it tips (easing towards about 20°), the way a picture
// does when you nudge it crooked. How each hangs is saved for everyone
// (/api/plaques).
(function () {
  const plaques = [...document.querySelectorAll(".plaque[data-name]")];
  if (!plaques.length) return;
  const MAX = 0.35; // radians: as far as one will tip

  // Pulling further tips it less and less: angle = MAX · (1 − e^(−pull/MAX)).
  const ease = (pull) => Math.sign(pull) * MAX * (1 - Math.exp(-Math.abs(pull) / MAX));
  const unease = (angle) => -Math.sign(angle) * MAX * Math.log(1 - Math.min(0.999, Math.abs(angle) / MAX));

  const tilt = new Map(plaques.map((el) => [el, 0]));
  const show = (el) => (el.style.rotate = `${tilt.get(el)}rad`);

  let drag = null;
  fetch("/api/plaques", { cache: "no-store" })
    .then((r) => r.json())
    .then((data) => {
      for (const el of plaques) {
        const saved = data.plaques && data.plaques[el.dataset.name];
        if (saved && !(drag && drag.el === el)) {
          tilt.set(el, saved.angle);
          show(el);
        }
      }
    })
    .catch(() => {});

  // The nail, on screen: the middle of the plaque's top edge. (Layout
  // offsets ignore the tilt, which turns the plaque about exactly this point.)
  function nail(el) {
    const page = el.offsetParent.getBoundingClientRect();
    return { x: page.left + el.offsetLeft + el.offsetWidth / 2, y: page.top + el.offsetTop };
  }
  const bearing = (from, x, y) => Math.atan2(x - from.x, y - from.y); // 0 = straight down

  for (const el of plaques) {
    el.addEventListener("pointerdown", (event) => {
      if (event.button > 0 || document.body.classList.contains("crayon-held")) return;
      const pin = nail(el);
      drag = { el, pin, start: bearing(pin, event.clientX, event.clientY), base: unease(tilt.get(el)) };
      el.setPointerCapture(event.pointerId);
      el.classList.add("held");
      event.preventDefault();
    });
    el.addEventListener("pointermove", (event) => {
      if (!drag || drag.el !== el) return;
      // How far round the nail the pointer has gone since grabbing.
      let turned = drag.start - bearing(drag.pin, event.clientX, event.clientY);
      turned = Math.atan2(Math.sin(turned), Math.cos(turned));
      tilt.set(el, ease(drag.base + turned));
      show(el);
    });
    const drop = () => {
      if (!drag || drag.el !== el) return;
      drag = null;
      el.classList.remove("held");
      fetch("/api/plaques", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: el.dataset.name, angle: tilt.get(el) }),
      }).catch(() => {});
    };
    el.addEventListener("pointerup", drop);
    el.addEventListener("pointercancel", drop);
  }
})();
