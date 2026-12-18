import { definitions, suggest } from "./ask.ts";
import { Engine, type Project } from "./engine.ts";
import { namesIn } from "./names.ts";
import { Unit } from "./unit.ts";

const equal = (actual: unknown, expected: unknown, of = "") => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${of}\n${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
};

function project(files: Record<string, string>): Project {
  const units = new Map(Object.entries(files).map(([path, text]) => [path, new Unit(path, text)]));
  const names = Object.entries(files).map(([path, text]) => ({ path, ...namesIn(text) }));
  return {
    unit: (path) => units.get(path),
    declaring: (name) => names.filter((it) => it.declares.includes(name)).map((it) => it.path),
    calling: (name) => names.filter((it) => it.calls.includes(name)).map((it) => it.path),
  };
}

/** What is suggested at `|`, as `label:type`. */
function at(code: string, others: Record<string, string> = {}) {
  const source = code.startsWith("<?php") ? code : `<?php\n${code}`;
  const offset = source.indexOf("|>");
  const text = source.replace("|>", "");
  const found = suggest(project({ "/a.php": text, ...others }), "/a.php", text, offset);
  return found?.options.map((it) => (it.returns ? `${it.label}:${it.returns}` : it.label)) ?? null;
}
const keys = (code: string, expected: string[] | null, others?: Record<string, string>) => equal(at(code, others), expected, code);

Deno.test("keys of literals, with the type of each", () => {
  keys(`class User {} $user = ['id' => 1, 'name' => 'Ana', 'who' => new User(), 'tags' => ['a', 'b'], 3 => 1, 'in' => ['x' => 1.5]]; $user['|>'];`,
    ["id:int", "name:string", "who:User", "tags:string[]", "in:array{x}"]);
  keys(`$a = array('old' => true, 'b' => null); echo $a['|>'];`, ["old:bool", "b:null"]);
  keys(`$a = ['in' => ['x' => 1]]; $a['in']['|>'];`, ["x:int"]);
  keys(`$b = ['k' => 1]; $a = [...$b, 'z' => 2]; $a["|>"];`, ["k:int", "z:int"]);
  keys(`const C = ['t' => 1]; C['|>'];`, ["t:int"]);
  keys(`$a = ['n' => 1]; $s = "hi {$a['|>']}";`, ["n:int"]);
});

Deno.test("the place may be unfinished", () => {
  keys(`$a = ['id' => 1]; $a[|>`, ["id:int"]);
  keys(`$a = ['id' => 1]; $a[|>]; $b = 2;`, ["id:int"]);
  keys(`$a = ['id' => 1]; $a['i|>`, ["id:int"]);
  keys(`$a = ['id' => 1]; $b = ['|>'];`, null);
  keys(`$a = ['id' => 1]; $a[|>0];`, null);
  keys(`$a = ['id' => 1]; $a['id']|>;`, null);
});

Deno.test("later assignments", () => {
  keys(`$a = []; $a['x'] = 1; $a['y']['z'] = 'a'; $a['|>'];`, ["y:array{z}", "x:int"]);
  keys(`$a['y']['z'] = 'a'; $a['y']['|>'];`, ["z:string"]);
  keys(`$a = ['old' => 1]; $a = ['new' => 1]; $a['|>'];`, ["new:int"]);
  keys(`$a = ['one' => 1]; if ($x) { $a = ['two' => 1]; } $a['|>'];`, ["two:int", "one:int"]);
  keys(`$a = ['one' => 1]; $a['|>']; $a['later'] = 1;`, ["one:int"]);
  keys(`$a = ['n' => 1]; $a = wrap($a['|>']);`, ["n:int"]);
  keys(`$a['d'] ??= 1; $a['|>'];`, ["d:int"]);
  keys(`foreach (['p', 'q'] as $k) { $a[$k] = 1; } $a['|>'];`, ["p:int", "q:int"]);
  keys(`$rows = []; foreach ($x as $y) { $rows[] = ['id' => 1]; } foreach ($rows as $row) { $row['|>']; }`, ["id:int"]);
  keys(`while ($x) { $a['|>']; $a['next'] = 1; }`, ["next:int"]);
});

Deno.test("taken apart", () => {
  keys(`['in' => $a, 'b' => [, $c]] = ['in' => ['x' => 1], 'b' => [1, ['y' => 1]]]; $a['|>'];`, ["x:int"]);
  keys(`['b' => [, $c]] = ['b' => [1, ['y' => 1]]]; $c['|>'];`, ["y:int"]);
  keys(`foreach ([['p' => ['q' => 1]]] as ['p' => $p]) { $p['|>']; }`, ["q:int"]);
  keys(`list('a' => $a) = ['a' => ['z' => 1]]; $a['|>'];`, ["z:int"]);
});

const SHOP = `<?php
namespace Shop;
class User { public int $age = 1; private $secret; protected $half; public static $all; public function name(): string { return ''; } private function hide() {} }
/** Nothing about keys here. */
function row($id) { $row = ['id' => $id, 'user' => new User()]; $row['extra'] = 1.5; return $row; }
class Store {
  const DEFAULTS = ['size' => 1];
  private $options = ['color' => 'red'];
  public static $shared = ['one' => 1];
  public function __construct(array $more, public array $open = ['door' => 1]) { $this->options['depth'] = 2; $this->more = $more; }
  public function options() { return $this->options; }
  public function all(): array { return array_map(fn($i) => row($i), range(1, 3)); }
  public function same() { return $this; }
  public static function make(): static { return new static(['given' => 1]); }
  public function more() { return $this->more; }
  public function rows() { yield ['lazy' => 1]; }
}
class Big extends Store { use Extra; public function options() { return parent::options() + ['big' => true]; } }
trait Extra { public function extra() { return ['trait' => 1]; } }
`;

Deno.test("returned values, also from another file", () => {
  const others = { "/shop.php": SHOP };
  keys(`<?php use Shop\\Store; use function Shop\\row; row(1)['|>'];`, ["extra:float", "id:int", "user:User"], others);
  keys(`<?php namespace Shop; $r = row('a'); $r['|>'];`, ["extra:float", "id:string", "user:User"], others);
  keys(`<?php use Shop\\{Store as S}; (new S([]))->options()['|>'];`, ["color:string", "depth:int"], others);
  keys(`<?php \\Shop\\Store::make()->same()->options()['|>'];`, ["color:string", "depth:int"], others);
  keys(`<?php use Shop\\Big; $b = new Big([]); $b->options()['|>'];`, ["color:string", "depth:int", "big:bool"], others);
  keys(`<?php use Shop\\Big; $b = new Big([]); $b->extra()['|>'];`, ["trait:int"], others);
  keys(`<?php use Shop\\Store; Store::DEFAULTS['|>'];`, ["size:int"], others);
  keys(`<?php use Shop\\Store; Store::$shared['|>'];`, ["one:int"], others);
  keys(`<?php use Shop\\Store; $s = Store::make(); $s->open['|>'];`, ["door:int"], others);
  keys(`<?php use Shop\\Store; $s = Store::make(); $s->more()['|>'];`, ["given:int"], others);
  keys(`<?php use Shop\\Store; foreach (Store::make()->all() as $r) { $r['|>']; }`, ["extra:float", "id:int", "user:User"], others);
  keys(`<?php use Shop\\Store; foreach (Store::make()->rows() as $r) { $r['|>']; }`, ["lazy:int"], others);
  keys(`<?php row(1)['|>'];`, null, others);
});

Deno.test("an object in an array completes its members", () => {
  const others = { "/shop.php": SHOP };
  keys(`<?php namespace Shop; $row = row(1); $row['user']->|>`, ["age:int", "name:string"], others);
  keys(`<?php namespace Shop; $row = row(1); $row['user']->na|>;`, ["age:int", "name:string"], others);
  keys(`<?php namespace Shop; $row = row(1); $row['user']?->|>\n$next = 1;`, ["age:int", "name:string"], others);
  keys(`class A { private $x; protected $y; function m() { $a = ['me' => $this]; $a['me']->|>\n } }`, ["x", "y", "m"]);
});

Deno.test("what callers pass", () => {
  keys(`function show($user) { $user['|>']; } show(['id' => 1]); show(user: ['name' => 'x']);`, ["id:int", "name:string"]);
  keys(`<?php namespace App; class V { function show(array $u) { $u['|>']; } }`, ["far:int"],
    { "/b.php": `<?php use App\\V; $v = new V(); $v->show(['far' => 1]); (new Other())->show(['no' => 1]); class Other { function show($x) {} }` });
  keys(`function all(...$rows) { foreach ($rows as $r) { $r['|>']; } } all(['a' => 1], ['b' => 1]);`, ["a:int", "b:int"]);
  keys(`function same($x) { return $x; } same(['mine' => 1])['|>']; same(['other' => 1]);`, ["mine:int"]);
  keys(`class P { function __construct($o) { $o['|>']; } } new P(['made' => 1]);`, ["made:int"]);
  keys(`function f($o = ['default' => 1]) { $o['|>']; }`, ["default:int"]);
});

Deno.test("built-in functions", () => {
  const rows = `$rows = [['id' => 1, 'in' => ['x' => 1]], ['id' => 2]];`;
  keys(`${rows} array_column($rows, '|>');`, ["id:int", "in:array{x}"]);
  keys(`${rows} array_column($rows, 'in', '|>');`, ["id:int", "in:array{x}"]);
  keys(`${rows} array_map(function ($r) { $r['|>']; }, $rows);`, ["id:int", "in:array{x}"]);
  keys(`${rows} array_map(fn($r) => ['new' => $r['id']], $rows)[0]['|>'];`, ["new:int"]);
  keys(`${rows} $f = fn($r) => ['held' => $r]; array_map($f, $rows)[0]['|>'];`, ["held:array{id, in}"]);
  keys(`function g($r) { return ['named' => $r['id']]; } ${rows} array_map('g', $rows)[0]['|>'];`, ["named:int"]);
  keys(`array_map(fn($v) => 'x', ['kept' => 1])['|>'];`, ["kept:string"]);
  keys(`array_merge(['a' => 1], ['b' => 'x'])['|>'];`, ["a:int", "b:string"]);
  keys(`${rows} array_column($rows, 'in')[0]['|>'];`, ["x:int"]);
  keys(`${rows} array_filter($rows, fn($r) => $r['|>']);`, ["id:int", "in:array{x}"]);
  keys(`${rows} current(array_filter($rows))['|>'];`, ["id:int", "in:array{x}"]);
  keys(`${rows} usort($rows, fn($a, $b) => $b['|>']);`, ["id:int", "in:array{x}"]);
  keys(`array_combine(['p', 'q'], [1, 2])['|>'];`, ["p:int", "q:int"]);
  keys(`array_fill_keys(['p'], 'x')['|>'];`, ["p:string"]);
  keys(`$id = 1; $name = ''; compact('id', 'name')['|>'];`, ["id:int", "name:string"]);
  keys(`array_reduce([1], fn($all, $n) => $all + ['sum' => $n], ['start' => 1])['|>'];`, ["start:int", "sum:int"]);
  keys(`foreach (array_keys(['one' => 1]) as $k) { if ($k === '|>') {} }`, ["one"]);
});

Deno.test("PHPDoc", () => {
  keys("/** @param array $opts {\n *   @type int $id\n *   @type array $user {\n *      @type string $name\n *   }\n *   @type bool $ok\n * } */ function f($opts) { $opts['|>']; }", ["id:int", "user:array{name}", "ok:bool"]);
  keys("/** @return array {\n * @type string $name\n * } */ function f() {} f()['|>'];", ["name:string"]);
  keys(`/** @return array{id: int, 'full name'?: string, in: array{x: User[]}, list<string>} */ function f() {} f()['|>'];`, ["id:int", "full name:string", "in:array{x}"]);
  keys(`/** @param array<string, array{id: int}> $rows */ function f($rows) { foreach ($rows as $r) { $r['|>']; } }`, ["id:int"]);
  keys(`/**\n * Text.\n * @return array ['ok' => true, 'user' => new User()]\n * @throws X */ function f() {} f()['|>'];`, ["ok:bool", "user:User"]);
  keys(`class S { static function make() { return ['sample' => 1]; } }\n/** @param $x = S::make() */ function f($x) { $x['|>']; }`, ["sample:int"]);
  keys(`class S { static function a() { return ['mine' => 1]; } /** @param array $x = self::a() */ function f($x) { $x['|>']; } }`, ["mine:int"]);
  keys(`/** @var array{a: int} $x */\n$x['|>'];`, ["a:int"]);
  keys(`/** @var list<array{\n *   a: int,\n *   b: string\n * }> */\n$x = load(); $x[0]['|>'];`, ["a:int", "b:string"]);
  keys(`class T { /** @var array{p: int} */ private $p; function m() { $this->p['|>']; } }`, ["p:int"]);
  keys(`/** @property array{magic: int} $m */ class T {} (new T)->m['|>'];`, ["magic:int"]);
  keys(`/** @return array<'on'|'off', int> */ function f() {} f()['|>'];`, ["on:int", "off:int"]);
});

Deno.test("strings a value is compared with or assigned", () => {
  keys(`function other() { $s = 'other'; } $s = 'local'; if ($s == '|>') {}`, ["local"]);
  keys(`$s = $x ? 'open' : 'closed'; if ($s === '|>') {}`, ["open", "closed"]);
  keys(`$r = ['state' => 'new']; $r['state'] = 'done'; if ('|>' == $r['state']) {}`, ["done", "new"]);
  keys(`function f($s) { if ($s === 'a') {} switch ($s) { case 'b': break; case '|>': } }`, ["a", "b"]);
  keys(`/** @param 'x'|'y' $s */ function f($s) { return match ($s) { 'x' => 1, '|>' => 2 }; }`, ["x", "y"]);
  keys(`function f($s) { $s = '|>'; } f('given');`, ["given"]);
  keys(`$a = ['k' => 1]; array_key_exists('|>', $a);`, ["k:int"]);
});

Deno.test("a key leads to where it is set", () => {
  const files = { "/b.php": `<?php function row() { $r = ['id' => 1]; $r['id'] = 2; return $r; }`, "/c.php": `<?php\n/**\n * @return array{id: int}\n */\nfunction doc() {}` };
  const lead = (code: string) => {
    const offset = code.indexOf("|>");
    const text = code.replace("|>", "");
    return definitions(project({ ...files, "/a.php": text }), "/a.php", text, offset).map((it) => [it.path, ({ ...files, "/a.php": text } as Record<string, string>)[it.path].slice(it.from, it.to), it.from]);
  };
  equal(lead(`<?php row()['i|>d'];`), [["/b.php", "id", files["/b.php"].lastIndexOf("id")], ["/b.php", "id", files["/b.php"].indexOf("id")]]);
  equal(lead(`<?php doc()['|>id'];`), [["/c.php", "id", files["/c.php"].indexOf("id: int")]]);
  equal(lead(`<?php $a['x'] = 1; $a['x|>'];`), [["/a.php", "x", 10]]);
  equal(lead(`<?php $a['x|>'] = 1;`), []);
  equal(lead(`<?php $b = 'x|>';`), []);
  equal(lead(`<?php /** @param $p = ['deep' => 1] */ function f($p) { $p['deep|>']; }`)[0].slice(1), ["deep", 24]);
});

Deno.test("code that goes around in circles ends", () => {
  keys(`function a($x) { return b($x) + ['a' => 1]; } function b($x) { return a($x) + ['b' => 1]; } a([])['|>'];`, ["b:int", "a:int"]);
  keys(`function t($n) { $n['|>']; foreach ($n['kids'] as $k) { t($k); } } t(['kids' => [['leaf' => 1]]]);`, ["leaf:int", "kids:array{leaf}[]"]);
  keys(`$a = $b; $b = $a; $a['|>'];`, null);
  keys(`class A extends B {} class B extends A {} (new A)->x['|>'];`, null);
  keys(`$a = ['x' => 1]; $a = ['up' => $a]; $a = ['up' => $a]; $a['up']['up']['|>'];`, ["x:int"]);
});

Deno.test("depth, elapsed time and step limits each stop the search", () => {
  const code = "<?php $a = ['k' => 1]; $a['k'];";
  const files = project({ "/a.php": code });
  const unit = files.unit("/a.php")!;
  for (const limit of [{ milliseconds: 0 }, { steps: 1 }, { depth: 1 }]) {
    const engine = new Engine(files, { steps: 200, depth: 40, milliseconds: 200, callers: 30, ...limit });
    engine.type(unit.all("SubscriptExpression")[0], { unit });
    equal(engine.cut, true, JSON.stringify(limit));
  }
});

Deno.test("a heavy search stops at its limits", () => {
  keys("$a = ['k' => 1]; " + "$a = $a + $a; ".repeat(9) + "$a['|>'];", ["k:int"]);
  // Each function calls every other one, twice.
  const n = 60;
  const code = `<?php\n${Array.from({ length: n }, (_, i) => `function f${i}($x) { return ['k${i}' => $x] + ${Array.from({ length: n }, (_, j) => `f${j}($x)`).join(" + ")}; }`).join("\n")}\n$z = f0([]);\n$z['k1'];`;
  const unit = new Unit("/a.php", code);
  const engine = new Engine(project({ "/a.php": code }), { steps: 20_000, depth: 40, milliseconds: 200, callers: 30 });
  const started = Date.now();
  engine.type(unit.all("SubscriptExpression").at(-1), { unit });
  const took = Date.now() - started;
  if (took > 1500) throw new Error(`took ${took} ms`);
  if (!engine.cut) throw new Error("no limit was needed");
  // Deeply nested code does not fill the stack either.
  const deep = `$a = ${"[".repeat(3000)}${"]".repeat(3000)}; $a['|>'];`;
  at(deep);
});

Deno.test("arguments taken by reference", () => {
  keys(`function test1(&$a){\n  $a['hello'] = 1;\n}\n\n$a = [];\ntest1($a);\n$a[|>]`, ["hello:int"]);
  keys(`function f(&$a) { $a['x'] = 1; } $a = ['own' => 'a']; f($a); $a['|>'];`, ["own:string", "x:int"]);
  keys(`function f($a) { $a['x'] = 1; } $a = ['own' => 1]; f($a); $a['|>'];`, ["own:int"]);
  keys(`function f(&$a) { $a['x'] = 1; } $a = ['own' => 1]; $a['|>']; f($a);`, ["own:int"]);
  keys(`function f(&$a) { $a['x'] = 1; } $a = []; f($a); $a = ['new' => 1]; $a['|>'];`, ["new:int"]);
  // Through others, with what else is passed, and only a part of the array.
  keys(`function g(&$b, $v) { $b['deep'] = $v; } function f(&$a) { g($a, ['k' => 1]); } $a = []; f($a); $a['deep']['|>'];`, ["k:int"]);
  keys(`function f(&$a) { $a['x'] = 1; } $form = []; f($form['in']); $form['in']['|>'];`, ["x:int"]);
  keys(`function f($n, &$a) { $a['x'] = 1; } f(a: $q, n: 1); $q['|>'];`, ["x:int"]);
  // Methods, constructors and closures.
  keys(`class A { function go() { $r = []; $this->fill($r); $r['|>']; } private function fill(array &$r) { $r['m'] = 1; } }`, ["m:int"]);
  keys(`class A { static function fill(&$r) { $r['s'] = 1; } } A::fill($r); $r['|>'];`, ["s:int"]);
  keys(`class A { function __construct(&$r) { $r['c'] = 1; } } new A($r); $r['|>'];`, ["c:int"]);
  keys(`$f = function (&$r) { $r['f'] = 1; }; $f($r); $r['|>'];`, ["f:int"]);
  keys(`$a = []; fill($a); $a['|>'];`, ["far:int"], { "/b.php": "<?php function fill(&$a) { $a['far'] = 1; }" });
  // Neither going around in circles nor unknown functions stop the rest.
  keys(`function f(&$a) { $a['x'] = 1; f($a); } $a = []; f($a); $a['|>'];`, ["x:int"]);
  keys(`$a = ['own' => 1]; unknown($a); sort($a); $a['|>'];`, ["own:int"]);
  keys(`function f(&$a) { $a['x'] = 1; } while ($y) { $a['|>']; f($a); }`, ["x:int"]);
});

Deno.test("foreach by reference changes the list", () => {
  keys(`$rows = [['id' => 1]]; foreach ($rows as &$row) { $row['more'] = 1; } foreach ($rows as $it) { $it['|>']; }`, ["more:int", "id:int"]);
  keys(`$rows = [['id' => 1]]; foreach ($rows as $k => &$row) { $row['more'] = 1; } $rows[0]['|>'];`, ["id:int", "more:int"]);
  keys(`$rows = [['id' => 1]]; foreach ($rows as $row) { $row['more'] = 1; } $rows[0]['|>'];`, ["id:int"]);
});

Deno.test("a key set by reference leads to its place", () => {
  const code = "<?php function f(&$a) { $a['hello'] = 1; } $a = []; f($a); $a['hello'];";
  const found = definitions(project({ "/a.php": code }), "/a.php", code, code.lastIndexOf("hello") + 1);
  equal(found.map((it) => it.from), [code.indexOf("hello")]);
});
