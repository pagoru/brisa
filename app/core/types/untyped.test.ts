import { assertEquals } from "jsr:@std/assert@1";
import ts from "typescript";
import { untypedEdit, untypedImports } from "./untyped.ts";

const offered = (code: string, libraries = ["react"], found: { name: string; source?: string }[] = []) => {
  const offset = code.indexOf("|");
  const file = ts.createSourceFile("a.tsx", code.replace("|", ""), ts.ScriptTarget.ESNext, true);
  return untypedImports(file, offset, new Set(libraries), found).map((e) => e.name);
};

Deno.test("offers React for a project that lists react", () => {
  assertEquals(offered("const App: React|.FC = null;"), ["React"]);
  assertEquals(offered("const x = [...Rea|];"), ["React"]);
  assertEquals(offered("ReactD|", ["react", "react-dom"]), ["ReactDOM"]);
  // A name from a UMD global has no import.
  assertEquals(offered("React|", ["react"], [{ name: "React" }]), ["React"]);
});

Deno.test("offers nothing when there is no need", () => {
  assertEquals(offered("React|", []), []);
  assertEquals(offered("window.React|"), []);
  assertEquals(offered('import * as React from "react";\nReact|'), []);
  assertEquals(offered("React|", ["react"], [{ name: "React", source: "react" }]), []);
});

Deno.test("adds the default import", () => {
  assertEquals(untypedEdit("a.tsx", "React", "React", "react"), [{ from: 0, to: 0, insert: 'import React from "react";\n\n' }]);
  assertEquals(untypedEdit("a.tsx", 'import { useState } from "react";\nReact', "React", "react"), [{ from: 7, to: 7, insert: "React, " }]);
  assertEquals(untypedEdit("a.tsx", "x", "x", "react"), null);
});
