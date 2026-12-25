import { assertEquals } from "jsr:@std/assert@1";
import { inlineCode } from "./inlineCode.tsx";

const read = (text: string) => inlineCode(text).map((it) => (typeof it === "string" ? it : { [it.type as string]: it.props.children }));

Deno.test("what is between backticks is code", () => {
  assertEquals(read("Start it with `ollama serve`."), ["Start it with ", { code: "ollama serve" }, "."]);
  assertEquals(read("One ` alone"), ["One ` alone"]);
});
