// The union's urgent notice (the #union dialog in index.html): it pops up
// when the page opens, until it has been closed once in this browser.
(function () {
  const dialog = document.getElementById("union");
  if (!dialog || typeof dialog.showModal !== "function") return;
  const SEEN = "union-notice-2026-12";
  try {
    if (localStorage.getItem(SEEN)) return;
  } catch {}
  dialog.addEventListener("close", () => {
    try {
      localStorage.setItem(SEEN, "1");
    } catch {}
  });
  // A tap on the dimmed page around it closes it too.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  setTimeout(() => dialog.showModal(), 600);
})();
