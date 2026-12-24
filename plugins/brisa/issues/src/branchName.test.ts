import { assertEquals as equal } from "jsr:@std/assert";
import { branchName, isBranchOf, isValidBranch } from "./branchName.ts";

Deno.test("a branch is named after the issue's number and title", () => {
  equal(branchName(1295, "redo the web with tailwind "), "1295-redo-the-web-with-tailwind");
  equal(branchName(7, "Fix: the \"tab\" bar — don't [hide] it (v2.1) 🐛"), "7-fix-the-tab-bar-dont-hide-it-v2-1");
  equal(branchName(7, "Produtos - create variants"), "7-produtos-create-variants");
  equal(branchName(7, "🐛"), "7");
});

Deno.test("an issue's branch is found by its whole number", () => {
  equal(isBranchOf("12-fix", 12), true);
  equal(isBranchOf("feat/12-fix", 12), true);
  equal(isBranchOf("112-fix", 12), false);
  equal(isBranchOf("12", 12), false);
});

Deno.test("names git refuses are told", () => {
  for (const name of ["a", "feat/a-1", "ñandú", "a.b"]) equal(isValidBranch(name), true, name);
  for (const name of ["", "@", "-a", "/a", "a/", "a//b", "a..b", "a b", "a~1", "a:b", ".a", "x/.a", "a.lock", "a.", "a@{b"]) equal(isValidBranch(name), false, name);
});
