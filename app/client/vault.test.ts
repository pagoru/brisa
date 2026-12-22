import { refused, withVault } from "./vault.ts";

const equal = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
};
const closed = { kind: "vault", exists: true };

Deno.test("what needed the secrets runs again once they are open", async () => {
  let open = false;
  const asked: boolean[] = [];
  const run = () => open ? Promise.resolve("done") : Promise.reject(closed);
  equal(await withVault(run, (exists) => (asked.push(exists), open = true, Promise.resolve(true))), "done");
  equal(asked, [true]);
});

Deno.test("closing the popup cancels, and other failures do not ask", async () => {
  const fails = (e: unknown, unlock: () => Promise<boolean>) => withVault(() => Promise.reject(e), unlock).then(() => "no failure", (e) => e);
  equal(await fails(closed, () => Promise.resolve(false)), { kind: "cancelled" });
  equal(await fails({ kind: "lost" }, () => { throw new Error("asked"); }), { kind: "lost" });
});

Deno.test("a new password is typed twice", () => {
  equal([refused("", ""), refused("a", "b"), refused("a", "a")], ["Type a password.", "The passwords are not the same.", ""]);
});
