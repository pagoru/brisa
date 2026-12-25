import { assertEquals } from "jsr:@std/assert";
import { FakeTime } from "jsr:@std/testing/time";
import { inUse, onUse, REST_MS, touched } from "./inUse.ts";

Deno.test("a burst of moves is one use, which ends a while after the last one", () => {
  const time = new FakeTime();
  const said: boolean[] = [];
  const off = onUse((used) => said.push(used));
  try {
    for (let i = 0; i < 10; i++) {
      touched();
      time.tick(REST_MS - 100);
    }
    assertEquals([inUse(), said], [true, [true]]);
    time.tick(100);
    assertEquals([inUse(), said], [false, [true, false]]);
    touched();
    assertEquals([inUse(), said], [true, [true, false, true]]);
    time.tick(REST_MS);
    assertEquals(inUse(), false);
  } finally {
    off();
    time.restore();
  }
});
