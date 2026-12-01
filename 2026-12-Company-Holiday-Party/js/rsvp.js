(function () {
  const MIN_ROWS = 7; // the paper card has seven lines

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

  function row(number, employee, role) {
    const tr = document.createElement("tr");
    for (const [text, cls] of [[number, "num"], [employee, ""], [role, ""]]) {
      const td = document.createElement("td");
      td.textContent = text;
      if (cls) td.className = cls;
      tr.append(td);
    }
    return tr;
  }

  function renderList(rsvps, headcount) {
    listEl.replaceChildren();
    rsvps.forEach((r, i) => {
      const employee = r.guests ? `${r.name} +${r.guests}` : r.name;
      const role = [r.position, r.dept].filter(Boolean).join(", ");
      listEl.append(row(i + 1, employee, role));
    });
    for (let i = rsvps.length; i < MIN_ROWS; i++) listEl.append(row(i + 1, "", ""));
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
