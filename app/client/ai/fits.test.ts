import { worthShowing } from "./ghost.ts";

/** `¦` is the cursor. The answers are those of qwen2.5-coder:7b. */
const shows = (file: string, answer: string, expected: string, markdown = false) => {
  const [prefix, suffix] = file.split("¦");
  const shown = worthShowing(answer, { prefix, suffix, markdown });
  if (shown !== expected) throw new Error(`${JSON.stringify(shown)} is not ${JSON.stringify(expected)}`);
};

Deno.test("does not close again what is closed below", () => {
  shows("function sort(list) {\n  ¦\n}\n\nexport const a = 1;\n", "list.sort();\n  return list;\n}", "list.sort();\n  return list;");
  shows("function f(x) {\n  if (x > 1) {\n    ¦\n  }\n  return x;\n}\n", "return f(x - 1) + x; // Again\n  }\n  return x;\n}", "return f(x - 1) + x; // Again");
  shows("class A {\n  pop() {\n    ¦\n  }\n  size() {}\n}\n", "return this.i.pop();\n  }\n  peek() {\n    return 1;", "return this.i.pop();");
  shows("const el = items.map((i) => ({\n  id: i.id,\n  ¦\n}));\n", "name: i.name,\n})); // map over items", "name: i.name,");
  shows("fn max(a: i32) -> i32 {\n    ¦\n}\n", "if a > b {\n        a\n    } else {\n        b\n    }\n}", "if a > b {\n        a\n    } else {\n        b\n    }");
  // The end of the block is further down than what the model reads.
  shows("function f() {\n  ¦\n  const b = 2;\n", "const a = 1;\n}", "const a = 1;");
});

Deno.test("closes what nothing closes yet", () => {
  shows("function isOdd(n) {\n  ¦", "return n % 2 !== 0;\n}", "return n % 2 !== 0;\n}");
  shows("function f(x) {\n  if (x) {\n    ¦\n  return x;\n}\n", "x++;\n  }\n}", "x++;\n  }");
  shows("function f(x) {\n  ¦\n\nconst a = 1;\n", "return x;\n}", "return x;\n}");
  shows("if (a) {\n  log(¦\n}\n", "a);", "a);");
});

Deno.test("stays inside a call and a string", () => {
  shows("const names = users.map(¦)\nlog(names);\n", "user => user.name);\nlog(names);", "user => user.name");
  shows("const names = users.filter(¦);\n", "user => user.age > 30).map(user => user.name);", "user => user.age > 30");
  shows('import { readFile } from "¦";\n', 'fs/promises";\nimport { join } from "path";', "fs/promises");
  shows('const url = "https://¦";\n', 'example.com/(a)";', "example.com/(a)");
  shows("call(¦)", "{\n  a: 1,\n}", "{\n  a: 1,\n}");
});

Deno.test("does not repeat the lines below", () => {
  shows("const a = 1;¦\nconst b = 2;\n", "\nconst b = 2; // SyntaxError\nconst c = 3;", "");
  shows("function add(a, b)\n  ¦\nend\n", "return a + b\nend", "return a + b");
  shows("for f in *.txt; do\n  ¦\ndone\n", 'echo "$f"\ndone\n```', 'echo "$f"');
  shows("const a = 1;\n¦\nconst c = 3;\n", "const b = 2;\nconst c = 3;\nconst d = 4;", "const b = 2;");
  shows("if a:\n    ¦\nend = 1\n", "b()\n    end = 1", "b()\n    end = 1");
});

Deno.test("brackets in quotes, comments and shell cases are not brackets", () => {
  shows("function f() {\n  ¦\n}\n", "log('}'); // }\n  log(`)`);\n}", "log('}'); // }\n  log(`)`);");
  shows("case $1 in\n  ¦\nesac\n", "a) echo 1;;\n  b) echo 2;;\nesac", "a) echo 1;;\n  b) echo 2;;");
});

Deno.test("Markdown files can get a code block", () => {
  shows("Run this:\n\n¦\n\n## Use\n", "```sh\nnpm i\n```", "```sh\nnpm i\n```", true);
});

Deno.test("the marks of the model are not text", () => {
  shows("const a = {\n  ¦\n};\n", 'border: "none",<|cursor|>', 'border: "none",');
});
