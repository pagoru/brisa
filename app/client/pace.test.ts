/** What moves all the time must change a few times a second, or the web view redraws the whole window at the screen's rate. Spinners are the exception, by choice. */
import { assertEquals } from "jsr:@std/assert";
import { onClock, TICK } from "./pace.ts";

function* stylesheets(folder: URL): Generator<URL> {
  for (const entry of Deno.readDirSync(folder)) {
    if (entry.isDirectory) yield* stylesheets(new URL(`${entry.name}/`, folder));
    else if (entry.name.endsWith(".css")) yield new URL(entry.name, folder);
  }
}

Deno.test("endless animations move in steps, or at the pace of the spinners", () => {
  const smooth = [...stylesheets(new URL("./", import.meta.url))].flatMap((file) =>
    [...Deno.readTextFileSync(file).matchAll(/animation:[^;]*\binfinite\b[^;]*/g)]
      .map(([rule]) => rule)
      .filter((rule) => !rule.includes("steps(") && !rule.includes("var(--spinner-pace)"))
      .map((rule) => `${file.pathname.split("/").pop()}: ${rule}`)
  );
  assertEquals(smooth, []);
});

Deno.test("animations start on one clock, at most half a tick away", () => {
  for (const start of [0, 41, 42, 1234.5, 99999]) {
    const ticks = onClock(start) / TICK;
    assertEquals(Math.abs(ticks - Math.round(ticks)) < 1e-6, true);
    assertEquals(Math.abs(onClock(start) - start) <= TICK / 2, true);
  }
});
