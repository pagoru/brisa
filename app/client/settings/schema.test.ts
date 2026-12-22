import { categories, definition, keys, pageOf } from "./schema.ts";

const pages = categories.map((it) => it.id as string);

Deno.test("every listed setting shows on a page of Settings", () => {
  // Free text has no control: the rail order is changed by dragging.
  const lost = keys.filter((key) => definition(key).type !== "text" && !pages.includes(pageOf(key)));
  if (lost.length > 0) throw new Error(`On no page: ${lost.join(", ")}`);
});

Deno.test("no page of settings is empty", () => {
  const empty = pages.filter((id) => !keys.some((key) => pageOf(key) === id));
  if (empty.length > 0) throw new Error(`Empty: ${empty.join(", ")}`);
});
