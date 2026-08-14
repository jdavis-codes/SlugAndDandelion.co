import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("login-btn");

let toastersScore = 0;
let poppersScore = 0;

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
  updateDisplayOfTeam("toasters", toastersScore);
  updateDisplayOfTeam("poppers", poppersScore);
}

const cfg = getConfig();
const supabase = cfg.supabaseUrl && cfg.supabaseAnonKey
  ? createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
  : null;

if (supabase) {
  supabase
    .from("game_scores")
    .select("toasters_score,poppers_score")
    .eq("id", 1)
    .maybeSingle()
    .then(({ data }) => {
      if (data) {
        toastersScore = data.toasters_score ?? 0;
        poppersScore = data.poppers_score ?? 0;
        updateDisplay();
      }
    });

  supabase
    .channel("game_scores_realtime")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "game_scores" },
      (payload) => {
        const row = payload.new;
        if (row) {
          toastersScore = row.toasters_score ?? 0;
          poppersScore = row.poppers_score ?? 0;
          updateDisplay();
        }
      }
    )
    .subscribe();
}

async function verifyPassword(password) {
  if (!supabase) return;
  const { error } = await supabase.rpc("update_game_score", {
    p_toasters: toastersScore,
    p_poppers: poppersScore,
    p_password: password
  });

  if (!error) {
    document.body.classList.add("authenticated");
    sessionStorage.setItem("sd_referee_password", password);
    if (passwordInput) passwordInput.value = password;
  } else {
    document.body.classList.remove("authenticated");
    sessionStorage.removeItem("sd_referee_password");
  }
}

async function sendScoreUpdate(newToasters, newPoppers) {
  toastersScore = Math.max(-99, Math.min(99, newToasters));
  poppersScore = Math.max(-99, Math.min(99, newPoppers));
  updateDisplay();

  if (!supabase) return;

  const password = passwordInput ? passwordInput.value : "";
  await supabase.rpc("update_game_score", {
    p_toasters: toastersScore,
    p_poppers: poppersScore,
    p_password: password
  });
}

document.getElementById("toasters-plus")?.addEventListener("click", () => sendScoreUpdate(toastersScore + 1, poppersScore));
document.getElementById("toasters-minus")?.addEventListener("click", () => sendScoreUpdate(toastersScore - 1, poppersScore));
document.getElementById("poppers-plus")?.addEventListener("click", () => sendScoreUpdate(toastersScore, poppersScore + 1));
document.getElementById("poppers-minus")?.addEventListener("click", () => sendScoreUpdate(toastersScore, poppersScore - 1));

loginBtn?.addEventListener("click", () => {
  verifyPassword(passwordInput ? passwordInput.value : "");
});

passwordInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    verifyPassword(passwordInput.value);
  }
});

const savedPassword = sessionStorage.getItem("sd_referee_password");
if (savedPassword) {
  passwordInput.value = savedPassword;
  verifyPassword(savedPassword);
}

updateDisplay();
