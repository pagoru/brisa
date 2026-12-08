import { addScreen, clampSide, dimensions, fit, isThemeSplit, replaceScreen, screensFrom, shared, themeSplit, type Screen } from "./screens.ts";

const same = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};
const sizes = (screens: Screen[]) => screens.map((s) => s.size);

Deno.test("reads a layout saved with one size", () => {
  same(screensFrom({}), [{ id: 0, size: "fill" }]);
  same(dimensions(screensFrom({ size: "phone", turned: true })[0]), [852, 393]);
});

Deno.test("adds the kind of screen that is missing", () => {
  const two = addScreen(screensFrom({}));
  same(sizes(two), ["desktop", "phone"]);
  same(sizes(addScreen(screensFrom({ size: "phone" }))), ["phone", "desktop"]);
  const three = addScreen(two);
  same(sizes(three), ["desktop", "phone", "tablet"]);
  same(three.map((s) => s.id), [0, 1, 2]);
  same(addScreen(addScreen(three)).length, 4);
});

Deno.test("keeps custom sizes in range", () => {
  same(dimensions({ id: 0, size: "custom", width: 500, height: 700, turned: true }), [700, 500]);
  same([clampSide(5), clampSide(99999), clampSide(NaN), clampSide(320.4)], [100, 4000, 100, 320]);
});

Deno.test("scales all screens alike", () => {
  same(fit([[400, 800], [1200, 800]], { width: 820, height: 800 }, { width: 20, height: 0 }), 0.5);
  same(fit([[400, 800]], { width: 2000, height: 2000 }), 1);
  same(fit([[0, 0]], { width: 2000, height: 2000 }), 1);
});

Deno.test("splits one screen into light and dark", () => {
  const split = themeSplit(screensFrom({}));
  same(split, [{ id: 0, size: "fill", theme: "light" }, { id: 1, size: "fill", theme: "dark" }]);
  same([isThemeSplit(split), isThemeSplit(screensFrom({})), shared(split) ?? null], [true, false, null]);
  const sized = replaceScreen(split, { ...split[1], size: "phone" });
  same(sized.map((s) => [s.id, s.size, s.theme]), [[0, "phone", "light"], [1, "phone", "dark"]]);
  same(isThemeSplit(sized), true);
});

Deno.test("an added screen takes the theme the others share", () => {
  same(addScreen([{ id: 0, size: "phone", theme: "dark" }])[1].theme, "dark");
  same(addScreen(themeSplit(screensFrom({ size: "phone" })))[2].theme ?? null, null);
});
