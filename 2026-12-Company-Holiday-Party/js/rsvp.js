(function () {
  const RACK_SKEW = "8.8deg"; // matches .rack-inner in styles.css
  const MIN_SLOTS = 8; // the rack never looks shorter than this

  const form = document.getElementById("rsvp-form");
  const statusEl = document.getElementById("rsvp-status");
  const listEl = document.getElementById("guest-list");
  const headcountEl = document.getElementById("headcount");
  const signatureEl = document.getElementById("signature");
  const button = form.querySelector("button");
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

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // One rack pocket. With an RSVP it holds a time card; without, it stays empty.
  function slot(number, rsvp, entering) {
    const li = el("li", "slot");
    const tab = el("span", "slot-number", String(number).padStart(2, "0"));
    tab.setAttribute("aria-hidden", "true");
    li.append(tab);
    if (!rsvp) {
      li.classList.add("empty");
      return li;
    }

    const card = el("div", entering ? "timecard pre" : "timecard");
    // Each card sits a little crooked, the same way every visit.
    card.style.setProperty("--tilt", `${((number * 37) % 9 - 4) * 0.3}deg`);
    card.style.setProperty("--nudge", `${((number * 53) % 7) - 3}`);
    card.tabIndex = 0;

    const head = el("div", "timecard-head");
    head.append(el("span", "timecard-name", rsvp.guests ? `${rsvp.name} +${rsvp.guests}` : rsvp.name));
    const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
    if (role) head.append(el("span", "timecard-role", role));

    const memo = el("div", "timecard-memo");
    memo.append(el("span", "memo-label", "Message to the boss"));
    memo.append(el("span", "memo-text", rsvp.boss_message || "Nothing to report."));

    card.append(head, memo);
    card.addEventListener("focus", () => popOut(card));
    card.addEventListener("blur", () => popOut(null));

    // The well is the mask that hides whatever part of the card is in the pocket.
    const well = el("div", "well");
    well.append(card);
    li.append(well);
    return li;
  }

  // enteringIndex: the RSVP whose card is about to be filed by the animation.
  function renderList(rsvps, headcount, enteringIndex = -1) {
    listEl.replaceChildren();
    rsvps.forEach((r, i) => listEl.append(slot(i + 1, r, i === enteringIndex)));
    for (let i = rsvps.length; i < MIN_SLOTS; i++) listEl.append(slot(i + 1, null));
    headcountEl.textContent = headcount ? `(${headcount})` : "";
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

  const rackEl = document.querySelector(".rack-inner");
  const SLOPE = Math.tan((parseFloat(RACK_SKEW) * Math.PI) / 180);
  let popped = null;
  let lastPointerType = "mouse";

  function popOut(card) {
    if (card === popped) return;
    if (popped) popped.classList.remove("out");
    popped = card && !card.classList.contains("pre") ? card : null;
    if (popped) popped.classList.add("out");
  }

  // Which pocket's card the pointer is over, going by rows so that a popped
  // card never blocks the way to the cards it covers.
  function cardAt(event) {
    const box = rackEl.getBoundingClientRect();
    const u = rackEl.clientWidth / 276;
    const x = event.clientX - box.left;
    const y = event.clientY - box.top - x * SLOPE - 60 * u; // undo the skew; skip the top cap
    const li = listEl.children[Math.floor((y + 13 * u) / (45 * u))];
    const card = li && li.querySelector(".timecard");
    if (card) return card;
    // Above or below the rows: keep a popped card up while the pointer is on it.
    return popped && popped.contains(event.target) ? popped : null;
  }

  rackEl.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse") popOut(cardAt(event));
  });
  rackEl.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") popOut(null);
  });
  // Touch has no hover: tap a card to pop it, tap it again (or elsewhere) to drop it.
  rackEl.addEventListener("click", (event) => {
    const card = cardAt(event);
    popOut(lastPointerType !== "mouse" && card === popped ? null : card);
  });
  document.addEventListener("pointerdown", (event) => {
    lastPointerType = event.pointerType;
    if (!rackEl.contains(event.target)) popOut(null);
  });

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
  async function flyIntoPocket(ghost, target) {
    target.closest(".slot").scrollIntoView({ block: "center", behavior: "smooth" });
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

    // Lift off: tip back and swing sideways in 3D.
    ghost.style.setProperty("--fly", "450ms");
    ghost.style.transform = "perspective(900px) translate3d(0, -24px, 0) rotateX(46deg) rotateY(-16deg) rotateZ(-5deg) scale(0.86)";
    await wait(360);

    // The time card starts where the paper card is, as big as it and turned
    // the same way. (The rack is skewed, so sideways travel also shifts things
    // vertically; the scale grows from the card's centre.)
    const u = rackEl.clientWidth / 276;
    const rest = target.getBoundingClientRect();
    const grow = from.width / target.offsetWidth;
    const dx = from.left - rest.left;
    const dy = from.top - 24 - rest.top;
    const tx = dx + ((grow - 1) * target.offsetWidth) / 2;
    const ty = dy - dx * SLOPE + ((grow - 1) * target.offsetHeight) / 2;
    const pose = (x, y, turn, size) => `perspective(800px) translate3d(${x}px, ${y}px, 0) ${turn} scale(${size})`;
    target.style.transition = "none";
    target.style.transform = pose(tx, ty, "rotateX(42deg) rotateY(-30deg) rotateZ(-7deg)", grow);
    await nextFrame();

    // Swing round to hover just above the pocket, flat against the rack.
    const above = -(target.offsetHeight - 8 * u);
    target.style.transition = "transform 850ms cubic-bezier(0.16, 1, 0.3, 1), opacity 260ms ease-out";
    target.style.transform = pose(0, above, "rotateX(0deg) rotateY(0deg) rotateZ(0deg)", 1);
    target.classList.remove("pre");
    ghost.style.setProperty("--fly", "700ms");
    ghost.style.transform = "perspective(900px) translate3d(0, 30px, 0) rotateX(62deg) rotateY(-26deg) rotateZ(-8deg) scale(0.72)";
    ghost.style.opacity = "0";
    await wait(760);

    // Slide down into the pocket; the well's mask hides what goes in.
    target.style.transition = "transform 700ms cubic-bezier(0.16, 1, 0.3, 1)";
    target.style.transform = pose(0, 0, "rotateX(0deg) rotateY(0deg) rotateZ(var(--tilt, 0deg))", 1);
    await wait(730);

    ghost.remove();
    target.style.transition = "none";
    target.style.transform = "";
    target.getBoundingClientRect();
    target.style.transition = "";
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

  async function fileCard(name) {
    const animate = !reducedMotion();
    const ghost = animate ? makeGhost() : null;
    form.reset();
    stampDate();
    signatureEl.textContent = "";
    setStatus("");

    let target = null;
    try {
      const data = await fetchList();
      const mine = data.rsvps.map((r) => r.name).lastIndexOf(name);
      renderList(data.rsvps, data.headcount, animate ? mine : -1);
      target = listEl.querySelector(".timecard.pre");
    } catch (err) {
      // The RSVP is saved; the rack just couldn't refresh.
    }
    if (target) await flyIntoPocket(ghost, target);
    await raiseRack(animate);
  }

  fields.name.addEventListener("input", () => {
    signatureEl.textContent = fields.name.value;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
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
    button.disabled = true;
    setStatus("Filing…");
    try {
      const resp = await fetch("/api/rsvp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          guests: fields.plus_one.checked ? 1 : 0,
          position: fields.position.value,
          dept: fields.dept.value,
          fav_color: fields.fav_color.value,
          birthday: fields.birthday.value,
          message: fields.message.value,
          boss_message: fields.boss_message.value,
          email: fields.email.value,
          phone: fields.phone.value,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || "Something went wrong.");
      await fileCard(name);
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = false;
    }
  });

  // "File another card": a fresh card slides in from the top of the screen
  // while the rack makes room below it.
  document.getElementById("file-another").addEventListener("click", async () => {
    const animate = !reducedMotion();
    const rackBefore = attendanceEl.getBoundingClientRect().top;
    filedEl.hidden = true;
    form.hidden = false;
    window.scrollTo({ top: form.getBoundingClientRect().top + window.scrollY - 12, behavior: "instant" });
    if (animate) {
      const rackAfter = attendanceEl.getBoundingClientRect().top;
      form.style.transform = `translateY(${-form.getBoundingClientRect().bottom - 20}px)`;
      attendanceEl.style.transform = `translateY(${rackBefore - rackAfter}px)`;
      await nextFrame();
      form.classList.add("sliding");
      attendanceEl.classList.add("sliding");
      form.style.transform = "";
      attendanceEl.style.transform = "";
      await wait(750);
      form.classList.remove("sliding");
      attendanceEl.classList.remove("sliding");
    }
    fields.name.focus({ preventScroll: true });
  });

  stampDate();
  renderList([], 0);
  loadList();
})();
