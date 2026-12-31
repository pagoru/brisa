import { isDelete, isOpen, onClicked, type Row, setOpen, treeMove } from "./treeKeys";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

const dir = (path: string, open = false): Row => ({ path, dir: true, open });
const file = (path: string): Row => ({ path, dir: false, open: false });
// /p/src2 is not inside /p/src, though its name starts the same.
const rows = [dir("/p/empty", true), dir("/p/src", true), dir("/p/src/ui"), file("/p/src/a.ts"), dir("/p/src2"), file("/p/z.md")];
const press = (selected: string, key: string, shift = false) => treeMove(rows, selected, key, shift);

Deno.test("up, down, home and end move between the rows on screen", () => {
  same(press("/p/src", "ArrowDown"), { select: "/p/src/ui" });
  same(press("/p/src2", "ArrowUp"), { select: "/p/src/a.ts" });
  same(press("/p/src/a.ts", "Home"), { select: "/p/empty" });
  same(press("/p/src/a.ts", "End"), { select: "/p/z.md" });
  same([press("/p/empty", "ArrowUp"), press("/p/z.md", "ArrowDown")], [null, null]);
});

Deno.test("right opens a folder, then goes into it", () => {
  same(press("/p/src/ui", "ArrowRight"), { open: "/p/src/ui" });
  same(press("/p/src", "ArrowRight"), { select: "/p/src/ui" });
  same([press("/p/empty", "ArrowRight"), press("/p/z.md", "ArrowRight")], [null, null]);
});

Deno.test("left closes a folder, else goes to the one it is in", () => {
  same(press("/p/src", "ArrowLeft"), { close: "/p/src" });
  same(press("/p/src/a.ts", "ArrowLeft"), { select: "/p/src" });
  same(press("/p/src/ui", "ArrowLeft"), { select: "/p/src" });
  same([press("/p/src2", "ArrowLeft"), press("/p/z.md", "ArrowLeft")], [null, null]);
});

Deno.test("enter opens a file, and opens or closes a folder", () => {
  same(press("/p/z.md", "Enter"), { file: "/p/z.md" });
  same(press("/p/src2", "Enter"), { open: "/p/src2" });
  same(press("/p/src", "Enter"), { close: "/p/src" });
});

Deno.test("shift extends the selection up and down only", () => {
  same(press("/p/src", "ArrowDown", true), { select: "/p/src/ui", range: true });
  same([press("/p/src", "Enter", true), press("/p/src", "Home", true)], [undefined, undefined]);
});

Deno.test("a selection that is not on screen starts from its folder, or the first row", () => {
  same(press("/p/src2/deep/b.ts", "ArrowDown"), { select: "/p/z.md" });
  same([press("", "ArrowDown"), press("/gone", "ArrowUp")], [{ select: "/p/empty" }, { select: "/p/empty" }]);
  same([press("", "Enter"), treeMove([], "", "ArrowDown")], [null, null]);
});

Deno.test("the project folder is a row like the others: left goes to it and closes it", () => {
  const all = [dir("/p", true), ...rows];
  same(treeMove(all, "/p/z.md", "ArrowLeft"), { select: "/p" });
  same(treeMove(all, "/p", "ArrowLeft"), { close: "/p" });
  same(treeMove([dir("/p")], "/p", "ArrowRight"), { open: "/p" });
  // Out of sight inside it, a selected file stands for it.
  same(treeMove([dir("/p")], "/p/src/a.ts", "ArrowRight"), { open: "/p" });
});

Deno.test("the first row is open until it is closed, and the other folders the other way round", () => {
  const expanded = new Set<string>();
  same([isOpen(expanded, "/p", "/p"), isOpen(expanded, "/p", "/p/src")], [true, false]);
  setOpen(expanded, "/p", "/p/src", true);
  setOpen(expanded, "/p", "/p", false);
  same([isOpen(expanded, "/p", "/p"), isOpen(expanded, "/p", "/p/src")], [false, true]);
  setOpen(expanded, "/p", "/p", true);
  setOpen(expanded, "/p", "/p/src", false);
  same([...expanded], []);
});

Deno.test("other keys are left alone", () => same([press("/p/src", "a"), press("/p/src", "Tab")], [undefined, undefined]));

Deno.test("keys for a clicked file, not for the text of its editor", () => {
  const key = (name: string, ...mods: string[]) =>
    ({ key: name, metaKey: mods.includes("meta"), ctrlKey: mods.includes("ctrl"), shiftKey: mods.includes("shift"), altKey: mods.includes("alt") });
  same([key("Delete"), key("Backspace", "meta")].map(isDelete), [true, true]);
  same([key("Backspace"), key("Delete", "shift"), key("Delete", "ctrl")].map(isDelete), [false, false, false]);
  same([key("Delete"), key("c", "ctrl"), key("V", "ctrl")].map((e) => onClicked(e, false)), [true, true, true]);
  same([key("Backspace"), key("z", "ctrl"), key("a"), key("c", "meta"), key("c", "ctrl", "shift")].map((e) => onClicked(e, false)), [false, false, false, false, false]);
  same([key("c", "meta"), key("c", "ctrl")].map((e) => onClicked(e, true)), [true, false]);
});
