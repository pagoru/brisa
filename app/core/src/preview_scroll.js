// Runs in every frame. In a Web Preview frame it reports the page's scroll to Brisa and follows the
// other screens. Positions are fractions of the page, since each screen lays out at its own height.
(() => {
  if (window === top || parent !== top) return;
  const room = () => {
    const page = document.scrollingElement || document.documentElement;
    return [page.scrollWidth - innerWidth, page.scrollHeight - innerHeight];
  };
  let followed;
  addEventListener("scroll", () => {
    // The scroll that following causes must not be sent back.
    if (followed && Math.abs(scrollX - followed[0]) < 2 && Math.abs(scrollY - followed[1]) < 2) return;
    followed = null;
    const [width, height] = room();
    parent.postMessage({ brisaScroll: [width > 0 ? scrollX / width : 0, height > 0 ? scrollY / height : 0] }, "*");
  }, { passive: true });
  addEventListener("message", (event) => {
    const to = event.source === parent && event.data && event.data.brisaFollow;
    if (!to) return;
    const [width, height] = room();
    followed = [Math.max(0, to[0] * width), Math.max(0, to[1] * height)];
    scrollTo({ left: followed[0], top: followed[1], behavior: "instant" });
  });
})();
