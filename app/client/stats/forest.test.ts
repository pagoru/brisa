import { layout } from "./forest";

Deno.test("places every file once, without folders on top of each other", () => {
  const paths = ["a", "src/b", "src/c", "src/deep/d", "docs/e"];
  const { files, folders } = layout(paths, paths.keys());
  if (files.size !== paths.length) throw new Error("missing files");
  const spots = new Set([...files.values()].map((f) => `${f.x.toFixed(1)},${f.y.toFixed(1)}`));
  if (spots.size !== paths.length) throw new Error("files share a spot");
  const [docs, src] = ["docs/", "src/"].map((path) => folders.find((f) => f.path === path)!);
  if (Math.hypot(docs.middle.x - src.middle.x, docs.middle.y - src.middle.y) < docs.radius + src.radius) throw new Error("folders overlap");
});
