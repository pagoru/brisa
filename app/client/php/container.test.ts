import { inContainer, phpVersion, placed } from "./container.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

Deno.test("a Composer task runs in its container, in the same folder", () => {
  const command = "composer run-script test";
  equal(inContainer(command, { container: "app-1", dir: "/var/it's", version: null }), `docker exec -it -w '/var/it'\\''s' 'app-1' ${command}`);
  equal(inContainer(command, { container: "app-1", dir: null, version: null }), `docker exec -it 'app-1' ${command}`);
  equal(inContainer(command, { container: null, dir: null, version: null }), command);
});

Deno.test("other tasks never ask Docker", async () => equal(await placed("/p", "/p", "npm run dev"), "npm run dev"));

Deno.test("reads PHP's version", () => {
  equal(phpVersion("PHP 8.3.6 (cli) (built: Apr 15 2024)"), "8.3.6");
  equal([phpVersion("sh: php: not found"), phpVersion(null)], ["", ""]);
});
