// Sluggy, from the first office party (archive/2026-03-…/js/sluggy.js),
// crawling back and forth along the bottom of Slug Central. Tap him and he
// stops to type out a fact. His facts are the D1 table sluggy_facts (see
// functions/api/sluggy.js), fetched when the app opens or comes back to the
// front, so edits show up without a deploy.
(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let facts = [];
  const loadFacts = () =>
    fetch("/api/sluggy", { cache: "no-store" })
      .then((resp) => (resp.ok ? resp.json() : null))
      .then((data) => Array.isArray(data?.facts) && (facts = data.facts))
      .catch(() => {});
  loadFacts();
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && loadFacts());

  const make = (cls, tag = "div") => document.body.appendChild(Object.assign(document.createElement(tag), { className: cls }));
  const slug = make("sluggy");
  slug.setAttribute("aria-hidden", "true");
  const hitbox = make("sluggy-hitbox", "button");
  hitbox.type = "button";
  hitbox.setAttribute("aria-label", "Sluggy: tap for a fact");
  const bubble = make("sluggy-bubble");
  bubble.setAttribute("aria-live", "polite");

  const WIDTH = 88; // (his height comes from the drawing's shape)
  let x = 18;
  let direction = 1;
  let angle = 0; // through his stretch-and-scrunch
  let paused = false;
  let stopping = 0; // > 0 while he slows to a stop: his speed, falling
  let pop = 0; // the squish when tapped, fading
  let lastFact = -1;
  let typing = null;
  let resume = null;

  function pickFact() {
    if (facts.length < 2) return facts[0];
    let i;
    do i = Math.floor(Math.random() * facts.length);
    while (i === lastFact);
    lastFact = i;
    return facts[i];
  }

  function placeBubble() {
    const width = bubble.offsetWidth || 260;
    const middle = x + WIDTH / 2;
    const left = Math.min(Math.max(8, middle - width / 2), innerWidth - width - 8);
    bubble.style.left = `${left}px`;
    bubble.style.setProperty("--tail", `${Math.min(Math.max(14, middle - left), width - 14)}px`);
  }

  function talk() {
    paused = true;
    stopping = 0;
    const text = pickFact();
    if (!text) return setTimeout(walkOn, 600); // nothing to say: a squish, and on he goes
    bubble.textContent = "";
    bubble.classList.add("show");
    let shown = 0;
    clearInterval(typing);
    clearTimeout(resume);
    typing = setInterval(() => {
      bubble.textContent = text.slice(0, ++shown);
      placeBubble();
      if (shown >= text.length) {
        clearInterval(typing);
        resume = setTimeout(walkOn, 3000 + text.length * 30); // long enough to read
      }
    }, 25);
    placeBubble();
  }

  function walkOn() {
    paused = false;
    stopping = 0;
    bubble.classList.remove("show");
    clearInterval(typing);
    clearTimeout(resume);
  }

  hitbox.addEventListener("click", () => {
    if (paused) return walkOn();
    if (!stopping) {
      stopping = 0.1;
      pop = 1;
    }
  });

  function frame() {
    if (!paused) {
      let pace = 1;
      if (stopping) {
        stopping *= 0.95;
        pace = stopping;
        if (stopping < 0.02) {
          pace = 0;
          talk();
        }
      }
      pop *= 0.95;
      angle += 0.03 * pace;
      // He moves while stretching out flat, and scrunches up in between.
      const stretch = Math.cos(angle);
      x += (stretch > 0 ? stretch * 0.44 * pace : 0) * direction;
      const maxX = Math.max(0, innerWidth - WIDTH - 6);
      if (x <= 0) (x = 0), (direction = 1);
      else if (x >= maxX) (x = maxX), (direction = -1);
      const tall = 0.9 - 0.2 * Math.sin(angle);
      slug.style.transform = `translate3d(${x}px, 0, 0) scale(${direction * (1 + pop * 0.3)}, ${tall * (1 - pop * 0.2)})`;
      hitbox.style.transform = `translate3d(${x}px, 0, 0)`;
    } else placeBubble();
    requestAnimationFrame(frame);
  }
  addEventListener("resize", placeBubble);
  requestAnimationFrame(frame);
})();
