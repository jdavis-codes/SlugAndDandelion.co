import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const passwordInput = document.getElementById("password");
const toastersOn = document.getElementById("toasters-on");
const poppersOn = document.getElementById("poppers-on");

let toastersScore = 0;
let poppersScore = 0;

function getConfig() {
  const cfg = window.SD_CONFIG || globalThis.SD_CONFIG || {};
  return {
    supabaseUrl: String(cfg.supabaseUrl || "").trim(),
    supabaseAnonKey: String(cfg.supabaseAnonKey || "").trim()
  };
}

function formatScore(val) {
  const num = Math.max(-99, Math.min(99, Number(val) || 0));
  if (num < 0) {
    return `-${Math.abs(num).toString().padStart(2, "0")}`;
  }
  return num.toString().padStart(2, "0");
}

function updateDisplay() {
  if (toastersOn) toastersOn.textContent = formatScore(toastersScore);
  if (poppersOn) poppersOn.textContent = formatScore(poppersScore);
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

updateDisplay();
