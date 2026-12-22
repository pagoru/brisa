import { assertEquals } from "jsr:@std/assert@1";
import { cachedText, forgetText, keepText } from "./fileCache";

Deno.test("the files used longest ago leave first", () => {
  keepText("a", "12345", 12);
  keepText("b", "12345", 12);
  assertEquals(cachedText("a"), "12345");
  keepText("c", "12345", 12);
  assertEquals([cachedText("a"), cachedText("b"), cachedText("c")], ["12345", undefined, "12345"]);
  keepText("a", "1", 6);
  assertEquals([cachedText("a"), cachedText("c")], ["1", "12345"]);
  forgetText("a");
  forgetText("c");
});

Deno.test("a limit of 0 keeps nothing", () => {
  keepText("a", "text", 0);
  assertEquals(cachedText("a"), undefined);
});
