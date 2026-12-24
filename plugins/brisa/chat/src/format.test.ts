import { day, inside, limit, refused, span } from "./format";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};

Deno.test("the limit fills again as time passes", () => {
  const now = 1_000_000;
  const chat = { limit: 6, used: [now + 45_000, now + 15_000], next: now };
  const all = limit(chat, false, now);
  same([all.left, all.text], [4, "4 of 6 sends left, next in 15 s"]);
  same(all.bars, [1, 1, 1, 1, 0.75, 0.25]);
  same(limit(chat, false, now + 20_000).text, "5 of 6 sends left, next in 25 s");
  same(limit(chat, false, now + 50_000), { left: 6, text: "6 of 6 sends left", bars: [1, 1, 1, 1, 1, 1] });
});

Deno.test("what waits says when it goes out", () => {
  const used = [10, 20, 30, 40, 50, 60, 60].map((s) => s * 1000);
  const all = limit({ limit: 6, used, next: 20_000 }, true, 0);
  same([all.left, all.text, all.bars.length], [0, "Goes out in 20 s", 6]);
});

Deno.test("GitHub usernames", () => {
  const chat = { invited: ["marta-dev"], members: [{ login: "Theo" }] } as never;
  same(["", "ana", "a--b", "-a", "a b", "theo", "Marta-Dev"].map((login) => refused(login, chat) && "no"), ["", "", "no", "no", "no", "no", "no"]);
});

Deno.test("a file that somebody else names stays inside the project", () => {
  const at = (path: string) => inside("/p", { path, from: 1, to: 1, code: "" });
  same([at("src/a.ts"), at("../a"), at("/etc/passwd"), at("C:\\a"), at("src/../../a"), at("")], ["/p/src/a.ts", undefined, undefined, undefined, undefined, undefined]);
});

Deno.test("times", () => {
  same([span(30), span(150), span(7300), span(86_400), span(200_000)], ["less than a minute", "2 min", "2 h", "1 day", "2 days"]);
  const now = new Date(2026, 11, 22, 0, 30).getTime();
  same([day(now / 1000 - 60, now), day(now / 1000 - 3600, now), day(now / 1000 - 3 * 86_400, now)], ["Today", "Yesterday", "Saturday, December 19"]);
});
