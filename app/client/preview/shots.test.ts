import { sameShape, shots } from "./shots.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};

Deno.test("a size change waits for the screenshot being taken, and only the latest one runs", async () => {
  const log: string[] = [];
  let taken = (_: string) => {};
  const it = shots(() => new Promise<string>((done) => (taken = done)));
  it.resize(() => log.push("first"));
  same(log, ["first"]);

  const shot = it.shoot();
  it.resize(() => log.push("stale"));
  it.resize(() => log.push("latest"));
  same(log, ["first"]);
  same(await it.shoot().catch(() => "refused"), "refused");

  taken("picture");
  same(await shot, "picture");
  same(log, ["first", "latest"]);
});

Deno.test("a failed screenshot still lets the size change through", async () => {
  const log: string[] = [];
  const it = shots(() => Promise.reject(new Error("no")));
  const shot = it.shoot().catch(() => log.push("failed"));
  it.resize(() => log.push("resized"));
  await shot;
  same(log, ["resized", "failed"]);
});

Deno.test("a picture of another shape is told apart, a rounded or scaled one is not", () => {
  const canvas = { width: 2400, height: 900 };
  same(sameShape({ width: 1000, height: 900 }, canvas), false);
  same(sameShape({ width: 2400, height: 900 }, canvas), true);
  same(sameShape({ width: 1200, height: 450 }, canvas), true);
  same(sameShape({ width: 2399, height: 900 }, canvas), true);
});

Deno.test("two screenshots are never taken at once", async () => {
  const log: string[] = [];
  const take = (name: string) => async () => {
    log.push(`${name} starts`);
    await new Promise((done) => setTimeout(done, 5));
    log.push(`${name} ends`);
    return name;
  };
  const it = shots(take("whole"), (part: string) => take(part)());
  same(await Promise.all([it.shootPart("part"), it.shoot()]), ["part", "whole"]);
  same(log, ["part starts", "part ends", "whole starts", "whole ends"]);
});
