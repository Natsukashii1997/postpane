// Only a newly loaded home page. An injection into an existing tab cannot
// tell whether its owner has already worked in the editor.
(() => {
  if (
    location.href !== "https://chatgpt.com/" ||
    performance.getEntriesByType("navigation")[0]?.type !== "navigate"
  )
    return;
  const start = new AbortController();
  const cancel = () => start.abort();
  globalThis.PostPaneHome = start;
  for (const name of [
    "pointerdown",
    "mousedown",
    "pointerup",
    "keyup",
    "contextmenu",
    "keydown",
    "wheel",
    "click",
    "paste",
    "drop",
    "cut",
    "beforeinput",
    "input",
    "compositionstart",
    "touchstart",
  ]) {
    window.addEventListener(
      name,
      (e) => {
        if (e.isTrusted) cancel();
      },
      { capture: true, passive: true, signal: start.signal },
    );
  }
  for (const name of ["pagehide", "popstate", "hashchange"])
    window.addEventListener(name, cancel, { signal: start.signal });
  window.navigation?.addEventListener("navigate", cancel, {
    signal: start.signal,
  });
  setTimeout(cancel, 15000);
})();
