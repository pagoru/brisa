import { assertEquals } from "jsr:@std/assert";
import { addSpace, moveEntry, railOrder, railText, removeEntry } from "./railOrder.ts";

const all = ["a", "b", "c"];

Deno.test("keeps spaces, drops unknown names and repeats, appends missing cards", () => {
  assertEquals(railOrder("b | x b a |", all), ["b", "|", "a", "|", "c"]);
  assertEquals(railOrder("", all), all);
});

Deno.test("moves an entry before another", () => {
  assertEquals(moveEntry(["a", "b", "c"], 0, 2), ["b", "a", "c"]);
  assertEquals(moveEntry(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assertEquals(moveEntry(["a", "b", "c"], 0, 3), ["b", "c", "a"]);
});

Deno.test("adds and removes a space", () => {
  assertEquals(railText(addSpace(["a", "b"], 1)), "a | b");
  assertEquals(removeEntry(["a", "|", "b"], 1), ["a", "b"]);
});
