import { requestRows } from "./requestTree.ts";

const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
};
const files = ["/p/api/orders.http", "/p/src/users/admin/roles.http", "/p/src/orders/refunds.http", "/p/top.http"];
const rows = (base: string, closed: string[] = []) => requestRows(files, base, closed).map((r) => `${r.depth}:${r.type === "folder" ? `${r.name}/` : r.change.full}`);

Deno.test("request files as a folder tree", () => {
  same(rows("/p"), ["0:api/", "1:/p/api/orders.http", "0:src/", "1:orders/", "2:/p/src/orders/refunds.http", "1:users/admin/", "2:/p/src/users/admin/roles.http", "0:/p/top.http"]);
});

Deno.test("a filtered folder's tree starts inside it", () => {
  same(rows("/p/src"), ["0:orders/", "1:/p/src/orders/refunds.http", "0:users/admin/", "1:/p/src/users/admin/roles.http"]);
  same(rows("/p/tests"), []);
});

Deno.test("a folder closed elsewhere closes none of the same name", () => {
  same(rows("/p/src", ["/p/api/orders", "/p/lib/orders"]).length, 4);
  same(rows("/p/src", ["/p/src/orders"]), ["0:orders/", "0:users/admin/", "1:/p/src/users/admin/roles.http"]);
});
