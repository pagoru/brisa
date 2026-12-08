// Runs in every frame. In a Web Preview frame it makes the page see the theme chosen for its screen.
// WebKit has no way to set `prefers-color-scheme` for one frame, so this rewrites what asks for it:
// media queries in style sheets and attributes, `matchMedia`, and the page's `color-scheme`.
(() => {
  if (window === top || parent !== top) return;
  // The frame's name carries the theme, so it is known before the page runs anything.
  let theme = /^brisa-theme:(light|dark)$/.exec(window.name)?.[1] ?? "system";

  // A forced feature becomes a width test that is always or never true. Its odd number says which
  // feature it was, so the original text can be had back from the rewritten one alone.
  const FEATURES = ["(prefers-color-scheme: light)", "(prefers-color-scheme: dark)", "(prefers-color-scheme)"];
  const rewrite = (text) => {
    const original = text.replace(/\((?:min|max)-width:\s*3100([123])px\)/g, (_, n) => FEATURES[n - 1]);
    if (theme === "system") return original;
    return original.replace(/\(\s*prefers-color-scheme\s*(?::\s*(light|dark)\s*)?\)/gi, (_, asked) => {
      const value = asked?.toLowerCase();
      const n = value === "light" ? 1 : value === "dark" ? 2 : 3;
      return `(${!value || value === theme ? "max" : "min"}-width: 3100${n}px)`;
    });
  };

  // `matchMedia`, for pages that choose their theme in script.
  const real = window.matchMedia.bind(window);
  const watched = new Set();
  window.matchMedia = (query) => {
    const asked = real(query);
    if (!/prefers-color-scheme/i.test(asked.media)) return asked;
    const list = new EventTarget();
    const matches = () => real(rewrite(asked.media)).matches;
    let last = matches();
    let onchange = null;
    const check = () => {
      if (matches() === last) return;
      last = !last;
      const event = new MediaQueryListEvent("change", { media: asked.media, matches: last });
      onchange?.call(list, event);
      list.dispatchEvent(event);
    };
    const watch = () => {
      if (!watched.has(check)) last = matches();
      watched.add(check);
    };
    const add = list.addEventListener.bind(list);
    return Object.defineProperties(list, {
      media: { value: asked.media },
      matches: { get: matches },
      onchange: { get: () => onchange, set: (listener) => ((onchange = listener), watch()) },
      addEventListener: { value: (type, listener, options) => (watch(), add(type, listener, options)) },
      addListener: { value: (listener) => (watch(), add("change", listener)) },
      removeListener: { value: (listener) => list.removeEventListener("change", listener) },
    });
  };
  const tell = () => watched.forEach((check) => check());

  const shadows = new Set();
  const media = (list) => {
    const want = rewrite(list.mediaText);
    if (want !== list.mediaText) list.mediaText = want;
  };
  const walk = (holder) => {
    let rules;
    try {
      rules = holder.cssRules;
    } catch {
      return; // A style sheet of another origin cannot be read.
    }
    for (const rule of rules ?? []) {
      if (rule.media) media(rule.media);
      if (rule.styleSheet) walk(rule.styleSheet);
      if (rule.cssRules) walk(rule);
    }
  };

  // Only a theme the page says it supports is set, as in a browser: others stay as they are.
  let set; // [what the root had, what we gave it]
  const scheme = () => {
    const root = document.documentElement;
    if (!root) return;
    if (set && root.style.colorScheme === set[1]) root.style.colorScheme = set[0];
    set = undefined;
    if (theme === "system") return;
    let supported = getComputedStyle(root).colorScheme;
    if (!supported || supported === "normal") supported = document.querySelector('meta[name="color-scheme"]')?.content ?? "";
    if (!supported.split(/\s+/).includes(theme)) return;
    set = [root.style.colorScheme, theme];
    root.style.colorScheme = theme;
  };

  const apply = () => {
    for (const element of document.querySelectorAll("link[media], style[media], source[media]")) {
      const want = rewrite(element.getAttribute("media"));
      if (want !== element.getAttribute("media")) element.setAttribute("media", want);
    }
    for (const tree of [document, ...shadows]) {
      for (const sheet of [...tree.styleSheets, ...(tree.adoptedStyleSheets ?? [])]) walk(sheet);
    }
    scheme();
  };

  // Nothing is watched or rewritten until a theme is forced.
  let forced = false;
  let queued = false;
  const later = () => {
    if (!forced || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      apply();
    });
  };
  const styling = (node) => /^(STYLE|LINK|META|SOURCE)$/.test(node.nodeName) || !!node.querySelector?.("style, link, source");
  const observer = new MutationObserver((changes) => {
    if (changes.some((change) => change.target.nodeName === "STYLE" || [...change.addedNodes].some(styling))) later();
  });
  const watchTree = (tree) => observer.observe(tree, { childList: true, subtree: true });
  const force = () => {
    if (forced || theme === "system") return;
    forced = true;
    watchTree(document);
    shadows.forEach(watchTree);
    // A <link>'s rules can be read once it has loaded.
    document.addEventListener("load", (event) => event.target.nodeName === "LINK" && later(), true);
    addEventListener("DOMContentLoaded", later);
    addEventListener("load", later);
  };

  // Styles made in script leave no trace in the page.
  for (const name of ["insertRule", "replace", "replaceSync"]) {
    const original = CSSStyleSheet.prototype[name];
    if (!original) continue;
    CSSStyleSheet.prototype[name] = function (...args) {
      const result = original.apply(this, args);
      if (name === "replace") result.then(later, () => {});
      else later();
      return result;
    };
  }
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (options) {
    const shadow = attach.call(this, options);
    shadows.add(shadow);
    if (forced) watchTree(shadow);
    later();
    return shadow;
  };

  real("(prefers-color-scheme: dark)").addEventListener("change", tell);
  addEventListener("resize", tell);
  addEventListener("message", (event) => {
    const next = event.source === parent && event.data && event.data.brisaTheme;
    if (!next || next === theme) return;
    theme = next;
    force();
    if (forced) apply();
    tell();
  });
  force();
  later();
  // After a link inside the frame, its name still holds the theme it was made with.
  parent.postMessage({ brisaHello: true }, "*");
})();
