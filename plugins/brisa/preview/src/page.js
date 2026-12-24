// Runs in the pages of the Chrome preview, in a world of its own that the page cannot see. Headless
// Chrome draws no cursor and no dropdown lists, so the card is told about them.
(() => {
  const send = (message) => globalThis.brisaSend?.(JSON.stringify(message));
  let cursor;
  let select;

  // A file path with an optional line and column, as in Vite's error overlay and its stack traces.
  const PATH = /(?<![\w:/.\\-])(?:file:\/\/)?(\/[^\s:()'"<>`]*[^\s:()'"<>`.,;])(?::(\d+))?(?::(\d+))?/g;

  // The path under the pointer, also inside shadow roots such as the overlay's.
  const pathAt = (event) => {
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return;
    const text = target.textContent ?? "";
    if (text.length > 4000) return;
    const matches = [...text.matchAll(PATH)];
    if (!matches.length) return;
    let pick = matches[0];
    if (matches.length > 1) {
      const root = target.getRootNode();
      const at = document.caretPositionFromPoint?.(event.clientX, event.clientY, { shadowRoots: root instanceof ShadowRoot ? [root] : [] });
      const node = at?.offsetNode;
      if (!node || !target.contains(node) || node.nodeType !== Node.TEXT_NODE) return;
      // The offset is in the text node, so it is mapped to the element's text.
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let before = 0;
      for (let n = walker.nextNode(); n && n !== node; n = walker.nextNode()) before += n.length;
      const offset = before + at.offset;
      pick = matches.find((m) => offset >= m.index && offset <= m.index + m[0].length);
      if (!pick) return;
    }
    return { path: pick[1], line: pick[2] ? Number(pick[2]) : undefined, column: pick[3] ? Number(pick[3]) : undefined };
  };

  const linkOf = (event) => {
    const target = event.composedPath()[0];
    const a = target instanceof Element ? target.closest("a[href]") : null;
    return a && a.href ? a : null;
  };

  // A new-tab link or Ctrl/Cmd+click opens in the system browser. A plain click stays here.
  addEventListener("click", (event) => {
    if (event.button !== 0) return;
    const a = linkOf(event);
    if (a && (event.ctrlKey || event.metaKey || (a.target === "_blank" && !event.defaultPrevented))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      send({ external: a.href });
      return;
    }
    if (a && a.target && a.target !== "_self" && a.target !== "_blank") a.target = "_self";
    if (String(getSelection())) return;
    const found = pathAt(event);
    if (found) send({ open: found });
  }, true);

  let hovered = "";
  addEventListener("mousemove", (event) => {
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return;
    const href = linkOf(event)?.href ?? "";
    if (href !== hovered) send({ link: hovered = href });
    let next = getComputedStyle(target).cursor;
    if (next === "auto") {
      next = target.closest("a[href]") ? "pointer" : target.matches("input, textarea, [contenteditable]") ? "text" : "default";
    }
    if (next !== cursor) send({ cursor: cursor = next });
  }, true);

  addEventListener("mousedown", (event) => {
    const target = event.composedPath()[0];
    const list = target instanceof Element && target.closest("select");
    // `base-select` lists are part of the page, so Chrome draws those itself.
    if (!list || list.disabled || list.multiple || list.size > 1 || getComputedStyle(list).appearance === "base-select") return;
    if (event.button !== 0) return;
    event.preventDefault();
    list.focus();
    select = list;
    const box = list.getBoundingClientRect();
    send({
      select: {
        left: box.left,
        top: box.bottom,
        width: box.width,
        selected: list.selectedIndex,
        options: [...list.options].map((it) => ({ label: it.label, disabled: it.disabled })),
      },
    });
  }, true);

  globalThis.brisaPick = (index) => {
    if (!select || select.selectedIndex === index) return;
    select.selectedIndex = index;
    select.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };

  // Positions are fractions of the page, since each screen lays out at its own height.
  addEventListener("scroll", () => {
    if (window !== top) return;
    const page = document.scrollingElement || document.documentElement;
    const width = page.scrollWidth - innerWidth;
    const height = page.scrollHeight - innerHeight;
    send({ scroll: [width > 0 ? scrollX / width : 0, height > 0 ? scrollY / height : 0] });
  }, { passive: true });
})();
