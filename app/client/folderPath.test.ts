import { folderPath, folderPaths } from "./folderPath.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("folders lose the slash at the end, except the top one", () => {
  equal(["/a/b/", "/a/b", "/a b//", "/"].map(folderPath), ["/a/b", "/a/b", "/a b", "/"]);
  equal(["C:\\code\\", "C:/code/", "C:\\", "\\\\pc\\share\\"].map(folderPath), ["C:\\code", "C:/code", "C:\\", "\\\\pc\\share"]);
  equal([folderPath(""), folderPath("/odd\\")], ["", "/odd\\"]);
  equal(folderPaths(["/a/", "/b", "/a"]), ["/a", "/b"]);
});
