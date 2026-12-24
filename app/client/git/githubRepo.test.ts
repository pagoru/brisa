import { assertEquals } from "jsr:@std/assert";
import { githubRepo } from "./githubRepo.ts";

Deno.test("only an origin on GitHub has GitHub issues", () => {
  assertEquals(githubRepo("git@github.com:a/b.git"), "a/b");
  assertEquals(githubRepo("https://github.com/a/b"), "a/b");
  assertEquals(githubRepo("https://gitlab.com/a/b.git"), "");
  assertEquals(githubRepo(null), "");
});
