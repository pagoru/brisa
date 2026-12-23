import { Overlays } from "./overlays.ts";

Deno.test("a file opened again with other text gets a version it never had", () => {
  const overlays = new Overlays();
  overlays.write("/a.ts", "const one = 1;");
  const before = overlays.get("/a.ts")!.version;
  overlays.delete("/a.ts");
  overlays.write("/a.ts", "const another = 1;");
  if (overlays.get("/a.ts")!.version === before) throw new Error("the version was used twice");
});

Deno.test("the same text keeps its version, so nothing is checked again", () => {
  const overlays = new Overlays();
  overlays.write("/a.ts", "let a;");
  const before = overlays.get("/a.ts")!.version;
  overlays.write("/a.ts", "let a;");
  if (overlays.get("/a.ts")!.version !== before) throw new Error("the version changed");
});
