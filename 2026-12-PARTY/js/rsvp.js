(function () {
  const form = document.getElementById("rsvp-form");
  const statusEl = document.getElementById("rsvp-status");
  const listEl = document.getElementById("guest-list");
  const headcountEl = document.getElementById("headcount");
  const button = form.querySelector("button");

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle("error", Boolean(isError));
  }

  function renderList(data) {
    listEl.replaceChildren();
    if (!data.rsvps.length) {
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "Nobody yet — be the first.";
      listEl.append(li);
      headcountEl.textContent = "";
      return;
    }
    for (const r of data.rsvps) {
      const li = document.createElement("li");
      li.textContent = r.guests ? `${r.name} +${r.guests}` : r.name;
      listEl.append(li);
    }
    headcountEl.textContent = `(${data.headcount})`;
  }

  async function loadList() {
    try {
      const resp = await fetch("/api/rsvp", { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error);
      renderList(data);
    } catch (err) {
      listEl.replaceChildren();
      const li = document.createElement("li");
      li.className = "muted";
      li.textContent = "Couldn't load the guest list.";
      listEl.append(li);
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) {
      setStatus("Please enter your name.", true);
      form.elements.name.focus();
      return;
    }
    button.disabled = true;
    setStatus("Sending…");
    try {
      const resp = await fetch("/api/rsvp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          guests: Number(form.elements.guests.value),
          message: form.elements.message.value,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(data.error || "Something went wrong.");
      form.reset();
      setStatus("You're on the list. See you there!");
      loadList();
    } catch (err) {
      setStatus(err.message || "Something went wrong. Try again?", true);
    } finally {
      button.disabled = false;
    }
  });

  loadList();
})();
