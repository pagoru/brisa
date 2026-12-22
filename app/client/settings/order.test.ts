import { deepStrictEqual as assertEquals } from "node:assert";
import { sorted } from "./order";

Deno.test("sorts by name without regard to case, and leaves the list alone", () => {
  const list = ["Views", "AI", "git", "Appearance", "GitHub", "Files"];
  assertEquals(sorted(list, (it) => it), ["AI", "Appearance", "Files", "git", "GitHub", "Views"]);
  assertEquals(list[0], "Views");
});

Deno.test("what has no name comes first", () => {
  assertEquals(sorted(["Glow", "", "Glass"], (it) => it), ["", "Glass", "Glow"]);
});
