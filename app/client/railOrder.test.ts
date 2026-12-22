import { assertEquals } from "jsr:@std/assert";
import { addEntry, DIVIDER, FILL, hiddenNames, moveEntry, railItems, railOrder, railText, removeEntry, SPACE } from "./railOrder.ts";

const all = ["a", "b", "c"];
const order = (text: string) => railText(railOrder(text, all));

Deno.test("keeps separators, drops unknown names and repeats, appends missing cards", () => {
  assertEquals(order("b | x b a - ~ background"), "b | a - c ~ background");
  assertEquals(order("a - b | c background"), "a - b | c background");
});

Deno.test("an order from before keeps Background Tasks at the bottom, below its line", () => {
  assertEquals(order("b | a |"), "b | a | c ~ - background");
  assertEquals(order(""), "a b c ~ - background");
});

Deno.test("a new card goes above what is kept at the bottom, or to the end", () => {
  assertEquals(order("a ~ b - background"), "a c ~ b - background");
  assertEquals(order("background a b"), "background a b c");
});

Deno.test("chat starts above the line of Background Tasks, and stays where it was moved", () => {
  const chat = (text: string) => railText(railOrder(text, [...all, "chat"]));
  assertEquals(chat(""), "a b c ~ chat - background");
  assertEquals(chat("b a ~ - background"), "b a c ~ chat - background");
  assertEquals(chat("a b c ~ background"), "a b c ~ chat background");
  assertEquals(chat("chat a b c ~ - background"), "chat a b c ~ - background");
  assertEquals(chat("background a b c"), "background a b c chat");
});

Deno.test("reads its own text back", () => {
  const text = "~ c - background | a ~ b";
  assertEquals(order(text), text);
});

Deno.test("the rail leaves out hidden buttons and separators with nothing below", () => {
  const hidden = hiddenNames(" b  background ");
  const items = (text: string) => railText(railItems(text.split(" "), (name) => !hidden.has(name)));
  assertEquals(items("a - b | c ~ - background"), "a - | c");
  assertEquals(items("~ b - background"), "");
  assertEquals(hiddenNames("").size, 0);
});

Deno.test("moves an entry before another", () => {
  assertEquals(moveEntry(["a", "b", "c"], 0, 2), ["b", "a", "c"]);
  assertEquals(moveEntry(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assertEquals(moveEntry(["a", "b", "c"], 0, 3), ["b", "c", "a"]);
});

Deno.test("adds and removes separators", () => {
  assertEquals(addEntry(["a", "b"], 1, SPACE), ["a", "|", "b"]);
  assertEquals(addEntry(["a", "b"], 0, DIVIDER), ["-", "a", "b"]);
  assertEquals(addEntry(["a", "b"], 2, FILL), ["a", "b", "~"]);
  assertEquals(removeEntry(["a", "|", "b"], 1), ["a", "b"]);
});
