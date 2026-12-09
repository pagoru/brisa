import { keyEvent, modifiers } from "./input.ts";

const same = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const key = (key: string, more = {}) =>
  ({ key, code: "", keyCode: 0, repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...more });

Deno.test("modifiers are the protocol's bits", () => same(modifiers(key("a", { altKey: true, shiftKey: true })), 9));

Deno.test("only keys that type carry text", () => {
  same(keyEvent("keyDown", key("ñ")).text, "ñ");
  same(keyEvent("keyDown", key("Enter")).text, "\r");
  same(keyEvent("keyDown", key("ArrowDown")).type, "rawKeyDown");
  same(keyEvent("keyDown", key("c", { ctrlKey: true })).text ?? null, null);
  same(keyEvent("keyUp", key("a")).text ?? null, null);
});

Deno.test("AltGr types, and macOS shortcuts are commands", () => {
  const at = keyEvent("keyDown", key("@", { ctrlKey: true, altKey: true }), true);
  same([at.text, at.modifiers], ["@", 0]);
  same(keyEvent("keyDown", key("a", { metaKey: true, ctrlKey: true })).commands, ["selectAll"]);
});
