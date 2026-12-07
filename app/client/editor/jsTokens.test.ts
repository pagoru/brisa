import { tsxLanguage } from "@codemirror/lang-javascript";
import { jsTokens } from "./jsTokens";

const colored = (code: string) =>
  jsTokens(tsxLanguage.parser.parse(code), (from, to) => code.slice(from, to))
    .map(({ from, to, kind }) => `${code.slice(from, to)}:${kind}`);

const same = (found: string[], expected: string[]) => {
  if (found.join() !== expected.join()) throw new Error(`${found.join()} != ${expected.join()}`);
};

Deno.test("primitive types and undefined are keywords", () => {
  same(colored("let a: number | Props = undefined;"), ["number:keyword", "undefined:keyword"]);
});

Deno.test("only imports that are called look like imported functions", () => {
  same(
    colored(`import { useT, Props } from "x"; const a: Props = useT();`),
    ["useT:import", "useT:import"],
  );
});

Deno.test("only /** comments are documentation", () => {
  same(colored("/** a */ /* b */"), ["/** a */:doc"]);
});

Deno.test("arrow components and local calls are functions", () => {
  same(colored("const Card: FC = () => null; Card();"), ["Card:function", "Card:function"]);
});
