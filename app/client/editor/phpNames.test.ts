import { parser } from "@lezer/php";
import { phpNames } from "./phpNames";

const named = (code: string) =>
  phpNames(parser.parse(code), (from, to) => code.slice(from, to)).map(({ from, to, roles }) => `${code.slice(from, to)}:${roles.join("+")}`);
const same = (code: string, ...expected: string[]) => {
  const found = named(`<?php ${code}`);
  if (found.join(" ") !== expected.join(" ")) throw new Error(`${found.join(" ")} != ${expected.join(" ")}`);
};

Deno.test("a parameter is one where it is used too, only inside its function", () => {
  same("function f($p) { $q = $p; } $p = 1;", "$p:parameter");
  same("function f($p) { return fn($x) => $x + $p; }", "$x:parameter", "$p:parameter");
  same("function f($p) { return function ($x) { return $x . $p; }; }", "$x:parameter");
});

Deno.test("the types of the file are told apart, also before they are declared", () => {
  same("$s = new Late(); abstract class Late {} new Other();", "Late:className+abstractClass", "Late:className+abstractClass");
  same("interface A extends B {} class C extends D implements E { use F; }",
    "A:className+interface", "B:className+interface", "C:className", "E:className+interface", "F:className+interface+trait");
  same("$x instanceof Other;", "Other:className");
  same("trait T {} class C implements App\\Shape {}", "T:className+interface+trait", "C:className", "Shape:className+interface");
  same("enum Suit { case Hearts; } $s = Suit::Hearts; $x = Other::Hearts;",
    "Suit:className+enum", "Hearts:staticField+enumMember", "Suit:className+enum", "Hearts:staticField+enumMember");
});

Deno.test("members, primitives and self", () => {
  same("class C { static int $n = 0; private $o; static function make() { self::$n++; $this->go(); $this->x; return Other::make(); } }",
    "C:className", "int:keyword+primitive", "$n:staticField", "make:method+staticMethod", "self:keyword", "$n:staticField", "go:method", "make:method+staticMethod");
});
