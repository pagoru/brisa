// Runs in the pages of the Chrome preview, in a world of its own that the page cannot see. Headless
// Chrome draws no cursor and no dropdown lists, so the card is told about them.
(() => {
  const send = (message) => globalThis.brisaSend?.(JSON.stringify(message));
  let cursor;
  let select;

  addEventListener("mousemove", (event) => {
    const target = event.composedPath()[0];
    if (!(target instanceof Element)) return;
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
