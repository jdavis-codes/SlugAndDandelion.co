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

  // One rack pocket. With an RSVP it holds a time card; without, it stays empty.
  function slot(number, rsvp, entering) {
    const li = document.createElement("li");
    li.className = "slot";

    const tab = document.createElement("span");
    tab.className = "slot-number";
    tab.textContent = String(number).padStart(2, "0");
    tab.setAttribute("aria-hidden", "true");
    li.append(tab);

    if (rsvp) {
      const card = document.createElement("div");
      card.className = entering ? "timecard pre" : "timecard";
      // Each card sits a little crooked, the same way every visit.
      card.style.setProperty("--tilt", `${((number * 37) % 9 - 4) * 0.3}deg`);
      card.style.setProperty("--nudge", `${((number * 53) % 7) - 3}`);

      const name = document.createElement("span");
      name.className = "timecard-name";
      name.textContent = rsvp.guests ? `${rsvp.name} +${rsvp.guests}` : rsvp.name;
      card.append(name);

      const role = [rsvp.position, rsvp.dept].filter(Boolean).join(", ");
      if (role) {
        const roleEl = document.createElement("span");
        roleEl.className = "timecard-role";
        roleEl.textContent = role;
        card.append(roleEl);
      }
      li.append(card);
    } else {
      li.classList.add("empty");
    }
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
    const originals = form.querySelectorAll("input");
    ghost.querySelectorAll("input").forEach((input, i) => {
      input.value = originals[i].value;
      input.checked = originals[i].checked;
      input.tabIndex = -1;
    });
    return ghost;
  }

  // The paper card tips back, flies to its pocket and slides in.
  async function flyIntoPocket(ghost, target) {
    target.scrollIntoView({ block: "center", behavior: "smooth" });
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

    // Lift off: tip back in 3D.
    ghost.style.setProperty("--fly", "450ms");
    ghost.style.transform = "perspective(900px) translate3d(0, -24px, 0) rotateX(48deg) rotateZ(-5deg) skewY(0deg) scale(0.86)";
    await wait(420);

    // Fly to just above the pocket, shrinking to time card size and taking
    // on the rack's slant: sides upright, top edge sloping like the pockets.
    const to = target.getBoundingClientRect();
    const scale = to.width / from.width;
    const keep = to.height / scale;
    ghost.style.setProperty("--fly", "750ms");
    ghost.style.transform =
      `perspective(900px) translate3d(${to.left - from.left}px, ${to.top - from.top}px, 0) ` +
      `rotateX(0deg) rotateZ(0deg) skewY(${RACK_SKEW}) scale(${scale})`;
    ghost.style.clipPath = `inset(0 0 ${Math.max(0, from.height - keep)}px 0)`;
    await wait(700);

    // Hand over to the real card, which drops in behind the pocket's lip.
    ghost.style.opacity = "0";
    target.classList.remove("pre");
    await wait(480);
    ghost.remove();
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
