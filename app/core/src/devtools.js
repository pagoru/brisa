// Runs in every frame before the page's own scripts. Chrome's Devtools page is made for Chrome, but the system's web view
// (WebKit on Linux and macOS) draws it: this fills in what it misses there. See docs/preview-devtools.md.
(() => {
  if (location.hostname !== "127.0.0.1" || !location.pathname.startsWith("/devtools/")) return;

  // WebKit has none. Without it the Styles pane fails on the first selection and stays on its spinner.
  window.requestIdleCallback ??= (run) => setTimeout(() => run({ didTimeout: false, timeRemaining: () => 10 }), 1);
  window.cancelIdleCallback ??= clearTimeout;

  // The Elements tree has `height: 100%` in a flex item. WebKit takes that as the height of the whole tree, so there is
  // nothing to scroll and the tree snaps back to the top.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("#main-content > #elements-content { position: absolute; inset: 0; height: auto; }");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
})();
