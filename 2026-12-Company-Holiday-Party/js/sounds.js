// Sound effects, all synthesised with Web Audio: no recordings to load.
//   SDSound.play(name, { volume })   one-shot: punch, slide, pop, pick, flap, clack
//   SDSound.loop(name)               a held sound: scribble, rub; returns
//                                    { level(0..1), stop() } so it can follow
//                                    how fast the pointer is moving.
// Browsers only allow sound after a tap or click, so the first sound may be
// silent. A button in the corner mutes everything, remembered per browser.
(function () {
  const STORE = "sd-holiday-2026-muted";
  let muted = false;
  try {
    muted = localStorage.getItem(STORE) === "1";
  } catch (err) {}

  let ctx = null;
  let noise = null; // two seconds of white noise, shared by every sound
  function audio() {
    if (!ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return null;
      ctx = new Context();
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  // Unlock audio on the first touch or click (iOS needs it started in one).
  const unlock = () => {
    if (!muted) audio();
  };
  window.addEventListener("pointerdown", unlock, { capture: true });
  window.addEventListener("keydown", unlock, { capture: true });

  // A burst of filtered noise: the basis of every paper and wax sound.
  function hiss(at, { length, type = "bandpass", from, to = from, q = 1, gain }) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + length);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.03, length / 4));
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(amp).connect(ctx.destination);
    source.start(at, Math.random() * 1.5);
    source.stop(at + length + 0.05);
  }

  // A short pitched knock: wood, plastic or a clock's hammer.
  function knock(at, { freq, drop = 0.5, length, gain, type = "sine" }) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(freq * drop, at + length);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, at);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(amp).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }

  const SOUNDS = {
    // A time clock stamping the card: clunk, clack.
    punch(t, v) {
      knock(t, { freq: 140, drop: 0.4, length: 0.16, gain: 0.5 * v });
      hiss(t, { length: 0.05, type: "highpass", from: 2500, gain: 0.35 * v });
      knock(t + 0.11, { freq: 900, drop: 0.6, length: 0.05, gain: 0.18 * v, type: "square" });
      hiss(t + 0.11, { length: 0.06, from: 3200, q: 2, gain: 0.25 * v });
    },
    // A card sliding into its pocket: paper on plastic, falling away.
    slide(t, v) {
      hiss(t, { length: 0.32, from: 3800, to: 1400, q: 0.9, gain: 0.22 * v });
      knock(t + 0.26, { freq: 220, drop: 0.6, length: 0.06, gain: 0.08 * v });
    },
    // A card sliding up and out: rising.
    pop(t, v) {
      hiss(t, { length: 0.22, from: 1600, to: 3600, q: 0.9, gain: 0.14 * v });
    },
    // Lifting a card or putting a pad down.
    pick(t, v) {
      hiss(t, { length: 0.08, from: 2600, q: 1.5, gain: 0.16 * v });
    },
    // A cardboard flap swinging open and landing.
    flap(t, v) {
      hiss(t, { length: 0.18, from: 500, to: 900, q: 0.8, gain: 0.2 * v });
      knock(t + 0.14, { freq: 120, drop: 0.5, length: 0.09, gain: 0.25 * v });
    },
    // A crayon taken out of the box: wax on card, a light tick.
    clack(t, v) {
      knock(t, { freq: 1400, drop: 0.7, length: 0.04, gain: 0.12 * v, type: "triangle" });
      hiss(t, { length: 0.05, from: 4000, q: 3, gain: 0.08 * v });
    },
  };

  function play(name, { volume = 1 } = {}) {
    if (muted || !SOUNDS[name]) return;
    const c = audio();
    if (!c) return;
    SOUNDS[name](c.currentTime + 0.01, volume);
  }

  // Held sounds: noise through a filter, louder the faster the pointer moves.
  const LOOPS = {
    scribble: { from: 3400, q: 1.4, gain: 0.16, wobble: 600 }, // wax on paper
    rub: { from: 1100, q: 4, gain: 0.2, wobble: 350 }, // sponge squeak
  };
  function loop(name) {
    const spec = LOOPS[name];
    const c = !muted && spec && audio();
    if (!c) return { level() {}, stop() {} };
    const source = c.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = spec.q;
    filter.frequency.value = spec.from;
    const amp = c.createGain();
    amp.gain.value = 0.0001;
    source.connect(filter).connect(amp).connect(c.destination);
    source.start(0, Math.random() * 1.5);
    return {
      level(x) {
        const now = c.currentTime;
        const k = Math.max(0, Math.min(1, x));
        amp.gain.setTargetAtTime(0.0001 + spec.gain * k, now, 0.03);
        filter.frequency.setTargetAtTime(spec.from + (Math.random() - 0.5) * spec.wobble, now, 0.05);
      },
      stop() {
        amp.gain.setTargetAtTime(0.0001, c.currentTime, 0.04);
        source.stop(c.currentTime + 0.3);
      },
    };
  }

  // The mute button.
  const button = document.getElementById("sound-toggle");
  const show = () => {
    button.setAttribute("aria-pressed", String(!muted));
    button.setAttribute("aria-label", muted ? "Sound is off" : "Sound is on");
    button.classList.toggle("off", muted);
  };
  button.addEventListener("click", () => {
    muted = !muted;
    try {
      localStorage.setItem(STORE, muted ? "1" : "0");
    } catch (err) {}
    show();
    play("clack");
  });
  show();

  window.SDSound = { play, loop };
})();
