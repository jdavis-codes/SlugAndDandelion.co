import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("login-btn");

let toastersScore = 0;
let poppersScore = 0;

let displayToastersScore = 99;
let displayPoppersScore = 99;
let isAnimatingToScore = false;

let isLoaded = false;
let updateDebounceTimer = null;
let isDirty = false;
let dirtyResetTimer = null;

let eventTimer = null;

function handleEventAndMode(mode, event, triggeredAt) {
  document.body.classList.remove("rave-active", "gay-active");
  if (eventTimer) {
    clearTimeout(eventTimer);
    eventTimer = null;
  }

  // Remove any previous mode-{name} class
  document.body.className = document.body.className.replace(/\bmode-\S+/g, "");
  const cleanMode = String(mode || "NORMAL").trim().toUpperCase();
  document.body.classList.add(`mode-${cleanMode.toLowerCase()}`);

  if (event && triggeredAt) {
    const cleanEvent = String(event).trim().toUpperCase();
    const triggerTime = new Date(triggeredAt).getTime();
    const elapsed = Date.now() - triggerTime;
    const duration = 6000; // 6s transient
    const remaining = duration - elapsed;

    if (remaining > 0) {
      document.body.classList.add(`${cleanEvent.toLowerCase()}-active`);
      eventTimer = setTimeout(() => {
        document.body.classList.remove(`${cleanEvent.toLowerCase()}-active`);
      }, remaining);
    }
  }
}

function getConfig() {
  const cfg = window.SD_CONFIG || globalThis.SD_CONFIG || {};
  return {
    supabaseUrl: String(cfg.supabaseUrl || "").trim(),
    supabaseAnonKey: String(cfg.supabaseAnonKey || "").trim()
  };
}

function updateDisplayOfTeam(prefix, val) {
  const minusEl = document.getElementById(`${prefix}-on-minus`);
  const tensEl = document.getElementById(`${prefix}-on-tens`);
  const onesEl = document.getElementById(`${prefix}-on-ones`);

  const num = Math.max(-99, Math.min(99, Number(val) || 0));
  const absNum = Math.abs(num);
  const tensStr = Math.floor(absNum / 10).toString();
  const onesStr = (absNum % 10).toString();

  if (minusEl) minusEl.textContent = num < 0 ? "-" : "";
  if (tensEl) tensEl.textContent = tensStr;
  if (onesEl) onesEl.textContent = onesStr;
}

function updateDisplay() {
  updateDisplayOfTeam("toasters", isAnimatingToScore ? displayToastersScore : toastersScore);
  updateDisplayOfTeam("poppers", isAnimatingToScore ? displayPoppersScore : poppersScore);
}

function animateScoresDown(targetToasters, targetPoppers) {
  isAnimatingToScore = true;
  displayToastersScore = 99;
  displayPoppersScore = 99;
  updateDisplay();

  const totalSteps = 25; // number of steps for the countdown animation
  let currentStep = 0;

  function nextTick() {
    if (currentStep >= totalSteps) {
      isAnimatingToScore = false;
      updateDisplay();
      return;
    }

    currentStep++;
    // Quad easing out: f(t) = t * (2 - t)
    const progress = currentStep / totalSteps;
    const easedProgress = progress * (2 - progress);

    displayToastersScore = Math.round(99 - (99 - targetToasters) * easedProgress);
    displayPoppersScore = Math.round(99 - (99 - targetPoppers) * easedProgress);
    updateDisplay();

    // Quad easing in for delay: slower frames near the end of the countdown
    const minDelay = 5;
    const maxDelay = 100;
    const delay = minDelay + (maxDelay - minDelay) * (progress * progress);

    setTimeout(nextTick, delay);
  }

  setTimeout(nextTick, 25);
}

const cfg = getConfig();
const supabase = cfg.supabaseUrl && cfg.supabaseAnonKey
  ? createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
  : null;

if (supabase) {
  // If there's no saved password, show the login input immediately without a flash
  if (!sessionStorage.getItem("sd_referee_password")) {
    document.body.classList.add("unauthenticated");
  }

  // Load scores & modes in parallel
  Promise.all([
    supabase.from("game_scores").select("toasters_score,poppers_score").eq("id", 1).maybeSingle(),
    supabase.from("game_modes").select("current_mode,active_event,event_triggered_at").eq("id", 1).maybeSingle()
  ]).then(([{ data: scoreData }, { data: modeData }]) => {
    isLoaded = true;
    if (scoreData && !isDirty) {
      toastersScore = scoreData.toasters_score ?? 0;
      poppersScore = scoreData.poppers_score ?? 0;
      animateScoresDown(toastersScore, poppersScore);
    }
    if (modeData) {
      handleEventAndMode(modeData.current_mode, modeData.active_event, modeData.event_triggered_at);
    }

    const savedPassword = sessionStorage.getItem("sd_referee_password");
    if (savedPassword) {
      if (scoreData) {
        passwordInput.value = savedPassword;
        verifyPassword(savedPassword);
      } else {
        document.body.classList.add("unauthenticated");
        sessionStorage.removeItem("sd_referee_password");
      }
    }
  });

  // Listen to scores changes
  supabase
    .channel("game_scores_realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_scores" },
      (payload) => {
        const row = payload.new;
        if (row && !isDirty) {
          toastersScore = row.toasters_score ?? 0;
          poppersScore = row.poppers_score ?? 0;
          updateDisplay();
        }
      }
    )
    .subscribe();

  // Listen to modes changes separately
  supabase
    .channel("game_modes_realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_modes" },
      (payload) => {
        const row = payload.new;
        if (row) {
          handleEventAndMode(row.current_mode, row.active_event, row.event_triggered_at);
        }
      }
    )
    .subscribe();
}

async function verifyPassword(password) {
  if (!supabase || !password) {
    document.body.classList.add("unauthenticated");
    console.warn("[Referee] Missing Supabase client or password.");
    return;
  }
  
  if (!isLoaded) {
    const [{ data: scoreData }, { data: modeData }] = await Promise.all([
      supabase.from("game_scores").select("toasters_score,poppers_score").eq("id", 1).maybeSingle(),
      supabase.from("game_modes").select("current_mode,active_event,event_triggered_at").eq("id", 1).maybeSingle()
    ]);
    isLoaded = true;
    if (scoreData && !isDirty) {
      toastersScore = scoreData.toasters_score ?? 0;
      poppersScore = scoreData.poppers_score ?? 0;
      animateScoresDown(toastersScore, poppersScore);
    }
    if (modeData) {
      handleEventAndMode(modeData.current_mode, modeData.active_event, modeData.event_triggered_at);
    }
  }

  const { error } = await supabase.rpc("update_game_score", {
    p_toasters: toastersScore,
    p_poppers: poppersScore,
    p_password: password
  });

  if (!error) {
    console.info("[Referee] Password verified.");
    document.body.classList.remove("unauthenticated");
    document.body.classList.add("authenticated");
    sessionStorage.setItem("sd_referee_password", password);
    if (passwordInput) passwordInput.value = password;
  } else {
    console.error("[Referee] Password verify failed:", error);
    document.body.classList.remove("authenticated");
    document.body.classList.add("unauthenticated");
    sessionStorage.removeItem("sd_referee_password");
  }
}

async function sendScoreUpdateRemote() {
  if (!supabase) return;

  const password = passwordInput ? passwordInput.value : "";
  const { error } = await supabase.rpc("update_game_score", {
    p_toasters: toastersScore,
    p_poppers: poppersScore,
    p_password: password
  });

  if (error) {
    console.error("[Referee] update_game_score failed:", error);
  } else {
    console.info("[Referee] update_game_score ok", { toastersScore, poppersScore });
  }

  if (dirtyResetTimer) clearTimeout(dirtyResetTimer);
  dirtyResetTimer = setTimeout(() => {
    isDirty = false;
  }, 1000); // 1-second decay ensuring post-write events settle before unlocking reads
}

async function sendScoreUpdate(newToasters, newPoppers) {
  toastersScore = Math.max(-99, Math.min(99, newToasters));
  poppersScore = Math.max(-99, Math.min(99, newPoppers));
  updateDisplay();

  isDirty = true;
  if (dirtyResetTimer) clearTimeout(dirtyResetTimer);

  if (updateDebounceTimer) clearTimeout(updateDebounceTimer);
  updateDebounceTimer = setTimeout(sendScoreUpdateRemote, 350);
}

async function sendModeOrEventUpdate(mode, event) {
  if (!supabase) return;
  const password = passwordInput ? passwordInput.value : "";
  console.info("[Referee] set_game_mode request", { mode, event, hasPassword: !!password });

  const { error } = await supabase.rpc("set_game_mode", {
    p_mode: mode,
    p_event: event,
    p_password: password
  });

  if (error) {
    console.error("[Referee] set_game_mode failed:", error);
    return;
  }

  console.info("[Referee] set_game_mode ok", { mode, event });

  const { data: modeData, error: readBackError } = await supabase
    .from("game_modes")
    .select("current_mode,active_event,event_triggered_at,updated_at")
    .eq("id", 1)
    .maybeSingle();

  if (readBackError) {
    console.error("[Referee] game_modes readback failed:", readBackError);
  } else {
    console.info("[Referee] game_modes readback", modeData);
  }
}

document.getElementById("toasters-plus")?.addEventListener("click", () => sendScoreUpdate(toastersScore + 1, poppersScore));
document.getElementById("toasters-minus")?.addEventListener("click", () => sendScoreUpdate(toastersScore - 1, poppersScore));
document.getElementById("poppers-plus")?.addEventListener("click", () => sendScoreUpdate(toastersScore, poppersScore + 1));
document.getElementById("poppers-minus")?.addEventListener("click", () => sendScoreUpdate(toastersScore, poppersScore - 1));

document.getElementById("mode-normal")?.addEventListener("click", () => sendModeOrEventUpdate("NORMAL", null));
document.getElementById("mode-rave")?.addEventListener("click", () => sendModeOrEventUpdate("RAVE", null));
document.getElementById("event-gay")?.addEventListener("click", () => sendModeOrEventUpdate(null, "GAY"));
document.getElementById("event-fireworks")?.addEventListener("click", () => sendModeOrEventUpdate(null, "FIREWORKS"));

loginBtn?.addEventListener("click", () => {
  verifyPassword(passwordInput ? passwordInput.value : "");
});

passwordInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    verifyPassword(passwordInput.value);
  }
});

updateDisplay();
