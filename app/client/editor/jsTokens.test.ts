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

Deno.test("imports are left to the type service", () => {
  same(colored(`import { useT } from "x"; useT();`), []);
});

Deno.test("only /** comments are documentation", () => {
  same(colored("/** a */ /* b */"), ["/** a */:doc"]);
});

Deno.test("arrow components and local calls are functions", () => {
  same(colored("const Card: FC = () => null; Card();"), ["Card:function", "Card:function"]);
});

Deno.test("type parameters are colored where they are declared and used", () => {
  same(colored("type A<T> = T; type B = T;"), ["T:typeParameter", "T:typeParameter"]);
});

Deno.test("a constant typed as a function, decorators and doc tags", () => {
  same(colored("declare const f: (a: A) => void;"), ["f:function"]);
  same(colored("@Injectable() class A {}"), ["@Injectable:meta"]);
  same(colored("/** @param a */"), ["/** @param a */:doc", "@param:docTag"]);
});

Deno.test("addresses in comments are links, without the final period", () => {
  same(colored("// see https://example.com/issues/1."), ["https://example.com/issues/1:url"]);
});
