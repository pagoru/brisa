import { Places } from "./navigation.ts";

const equal = (actual: unknown, expected: unknown) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
  }
};

const at = (path: string, line: number, column = 1) => ({ path, line, column });

Deno.test("near moves update the place, jumps and other files add one", () => {
  const places = new Places();
  places.visit(at("a.ts", 1));
  places.visit(at("a.ts", 5));
  places.visit(at("a.ts", 9, 3));
  equal(places.state.list, [at("a.ts", 9, 3)]);
  places.visit(at("a.ts", 80));
  places.visit(at("b.ts", 80));
  equal(places.state.list, [at("a.ts", 9, 3), at("a.ts", 80), at("b.ts", 80)]);
});

Deno.test("back and forward walk the places like a browser", () => {
  const places = new Places();
  places.visit(at("a.ts", 1));
  places.visit(at("b.ts", 1));
  places.visit(at("c.ts", 1));
  equal(places.back(), at("b.ts", 1));
  // Arriving there is not a new visit.
  places.visit(at("b.ts", 1));
  equal(places.back(), at("a.ts", 1));
  equal(places.back(), undefined);
  equal(places.forward(), at("b.ts", 1));
  equal(places.forward(), at("c.ts", 1));
  equal(places.forward(), undefined);
});

Deno.test("a jump after going back drops the forward places", () => {
  const places = new Places();
  places.visit(at("a.ts", 1));
  places.visit(at("b.ts", 1));
  places.visit(at("c.ts", 1));
  places.back();
  places.visit(at("b.ts", 1));
  places.visit(at("d.ts", 1));
  equal(places.state.list, [at("a.ts", 1), at("b.ts", 1), at("d.ts", 1)]);
  equal(places.forward(), undefined);
  equal(places.back(), at("b.ts", 1));
});

Deno.test("only the last hundred places are kept", () => {
  const places = new Places();
  for (let i = 0; i < 150; i++) places.visit(at(`${i}.ts`, 1));
  equal(places.state.list.length, 100);
  equal(places.state.list[0], at("50.ts", 1));
  equal(places.state.index, 99);
});
