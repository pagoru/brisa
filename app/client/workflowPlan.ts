/** The jobs and steps a workflow file lists, so a run can show what is still to come. */
import { parser } from "@lezer/yaml";

type Node = ReturnType<typeof parser.parse>["topNode"];
type Value = string | Value[] | { [key: string]: Value } | undefined;

/** `id` is what `act` calls the step: its own `id`, or else its place in the list. */
export type PlannedJob = { id: string; name: string; steps: { id: string; name: string }[] };

function children(node: Node) {
  const found: Node[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) found.push(child);
  return found;
}

/** Only what names need: maps, lists and text. */
function value(node: Node, text: string): Value {
  const source = () => text.slice(node.from, node.to);
  switch (node.name) {
    case "Literal":
      return source();
    case "QuotedLiteral":
      return source().slice(1, -1);
    case "BlockLiteral": {
      const content = node.getChild("BlockLiteralContent");
      return content ? text.slice(content.from, content.to).trim() : "";
    }
    case "BlockSequence":
    case "FlowSequence":
      return children(node).filter((c) => c.name === "Item").map((item) => {
        const inner = children(item).find((c) => c.name !== "Comment");
        return inner && value(inner, text);
      });
    case "BlockMapping":
    case "FlowMapping":
      return Object.fromEntries(
        children(node).filter((c) => c.name === "Pair").map((pair) => {
          const [key, ...rest] = children(pair);
          const found = rest.find((c) => c.name !== ":" && c.name !== "Comment");
          const name = key.firstChild ? value(key.firstChild, text) : "";
          return [String(name), found && value(found, text)];
        }),
      );
    case "Stream":
    case "Document": {
      const inner = children(node).find((c) => c.name !== "Comment" && c.name !== "DirectiveEnd");
      return inner && value(inner, text);
    }
  }
}

const map = (v: Value) => (typeof v === "object" && !Array.isArray(v) ? v : {});
const word = (v: Value) => (typeof v === "string" && v ? v : undefined);

export function plannedJobs(text: string): PlannedJob[] {
  const jobs = map(map(value(parser.parse(text).topNode, text)).jobs);
  return Object.entries(jobs).flatMap(([id, body]) => {
    const job = map(body);
    // A job that calls another workflow has no steps of its own.
    if (!Array.isArray(job.steps)) return [];
    const steps = job.steps.map((item, i) => {
      const step = map(item);
      const own = word(step.id) ?? String(i);
      return { id: own, name: word(step.name) ?? word(step.uses) ?? word(step.run) ?? own };
    });
    return [{ id, name: word(job.name) ?? id, steps }];
  });
}
