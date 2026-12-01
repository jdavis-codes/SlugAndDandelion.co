(function () {
  const MIN_SLOTS = 8; // the rack never looks shorter than this

  const form = document.getElementById("rsvp-form");
  const statusEl = document.getElementById("rsvp-status");
  const listEl = document.getElementById("guest-list");
  const headcountEl = document.getElementById("headcount");
  const signatureEl = document.getElementById("signature");
  const button = form.querySelector("button");
  const fields = form.elements;

  function stampDate() {
    fields.date.value = new Date().toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit" });
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  }

  // One rack pocket. With an RSVP it holds a time card; without, it stays empty.
  function slot(number, rsvp) {
    const li = document.createElement("li");
    li.className = "slot";

    const tab = document.createElement("span");
    tab.className = "slot-number";
    tab.textContent = String(number).padStart(2, "0");
    tab.setAttribute("aria-hidden", "true");
    li.append(tab);

    if (rsvp) {
      const card = document.createElement("div");
      card.className = "timecard";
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

  function renderList(rsvps, headcount) {
    listEl.replaceChildren();
    rsvps.forEach((r, i) => listEl.append(slot(i + 1, r)));
    for (let i = rsvps.length; i < MIN_SLOTS; i++) listEl.append(slot(i + 1, null));
    headcountEl.textContent = headcount ? `(${headcount})` : "";
  }

  async function loadList() {
    try {
      const resp = await fetch("/api/rsvp", { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error);
      renderList(data.rsvps, data.headcount);
    } catch (err) {
      renderList([], 0);
    }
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
      form.reset();
      stampDate();
      signatureEl.textContent = "";
      setStatus("Your attendance has been recorded.");
      loadList();
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = false;
    }
  });

  stampDate();
  renderList([], 0);
  loadList();
})();
