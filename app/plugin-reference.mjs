// Reads the API of plugins out of the `ts api` and `rust api` blocks of docs/plugins, as data for the API panel
// (app/client/plugins/api/reference.json). `node app/plugin-api.mjs` writes it, together with the types.
import ts from "typescript";
import { EXAMPLES } from "./plugin-examples.mjs";

/** What each call asks for in `permissions` of plugin.json. */
const NEEDS = [
  [/^files\.(write|makeFolder|rename|copy|trash)/, '"files": "write"'],
  [/^files\.(read|current|info|list|folder|find|exists)/, '"files": "read"'],
  [/^process\.|^tasks\.run|^terminal\.open/, '"run"'],
  [/^net\./, '"net"'],
  [/^git\.(status|diff|show|log|blame|branches|onChange)/, '"git": "read"'],
  [/^git\./, '"git": "write"'],
  [/^clipboard\.read/, '"clipboard"'],
  [/^secrets\./, '"secrets"'],
  [/^settings\.set/, '"settings": "write"'],
  [/^projects\./, '"projects"'],
];

const snake = (name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** `pages` are the texts of docs/plugins by their path. */
export function reference(pages) {
  const blocks = (page, kind) => [...pages[page].matchAll(new RegExp(`^\`\`\`${kind}\\n(.*?)^\`\`\``, "gms"))].map(([, code]) => code);
  // The order of the index, and then the panels.
  const named = [...pages["api/README.md"].matchAll(/\]\(((?:\.\.\/)?[a-z-]+\.md)\)/g)].map(([, at]) => (at.startsWith("../") ? at.slice(3) : `api/${at}`));
  const order = [...new Set([...named, ...Object.keys(pages).filter((at) => /^panels\/(?!README)/.test(at))])].filter((at) => pages[at] && !at.endsWith("testing.md"));

  // Rust

  const functions = (text) =>
    [...text.matchAll(/((?:^\s*\/\/\/.*\n)*)\s*pub fn (\w+)([^;]*);/gm)].map(([, doc, name, rest]) => [name, { code: oneLine(`fn ${name}${rest}`), doc: doc.replace(/^\s*\/\/\/ ?/gm, "").trim() }]);
  const rust = new Map();
  for (const page of Object.keys(pages)) {
    for (const code of blocks(page, "rust api")) {
      for (const [, name, body] of code.matchAll(/^impl(?:<[^{]*?>)? (\w+)(?:<[^{]*?>)? \{(.*?)(?:^\}| \}$)/gms)) {
        rust.set(name, new Map([...(rust.get(name) ?? []), ...functions(body)]));
      }
    }
  }
  const rustUi = new Map(blocks("api/ui-rust.md", "rust api ui").flatMap(functions));
  const inRust = (space, name) => {
    const type = /-> (?:Result<)?(\w+)/.exec(rust.get("Brisa")?.get(snake(space))?.code ?? "")?.[1];
    return rust.get(type)?.get(snake(name));
  };

  // TypeScript

  const types = {};
  const members = new Map();
  const own = [], spaces = [], offered = [], loose = [];
  for (const page of order) {
    for (const code of blocks(page, "ts api")) {
      const file = ts.createSourceFile("a.ts", code, ts.ScriptTarget.Latest, true);
      const textOf = (node) => node.getText(file).replace(/;$/, "");
      const docOf = (node) => ts.getJSDocCommentsAndTags(node).map((it) => ts.getTextOfJSDocComment(it.comment) ?? "").join(" ").trim();
      const nameOf = (node) => (node.name ? (ts.isStringLiteral(node.name) ? node.name.text : node.name.getText(file)) : "");
      const paramsOf = (node) => {
        const from = node.parameters ? node : node.type && ts.isFunctionTypeNode(node.type) ? node.type : undefined;
        return (from?.parameters ?? []).map((it) => ({ name: `${it.dotDotDotToken ? "..." : ""}${ts.isIdentifier(it.name) ? it.name.text : "props"}`, type: it.type ? oneLine(it.type.getText(file)) : "unknown", ...((it.questionToken || it.initializer) && { optional: true }) }));
      };
      const read = (node) => ({ name: nameOf(node), code: textOf(node).replace(/^(export |declare |function |readonly )+/, ""), doc: docOf(node), params: paramsOf(node), page, value: ts.isPropertySignature(node) });
      const typeName = (node) => (node.type && ts.isTypeReferenceNode(node.type) ? node.type.typeName.getText(file) : "");
      const put = (name, list) => members.set(name, [...(members.get(name) ?? []), ...list]);
      for (const node of file.statements) {
        if (ts.isFunctionDeclaration(node)) loose.push(read(node));
        else if (ts.isInterfaceDeclaration(node)) {
          const name = node.name.text;
          for (const member of node.members) {
            if (name === "Brisa" && ts.isPropertySignature(member) && typeName(member)) spaces.push({ name: nameOf(member), type: typeName(member), page });
            else if (name === "Brisa") own.push(read(member));
            else if (name === "PluginApis") offered.push({ plugin: nameOf(member), type: typeName(member), page });
            else put(name, [read(member)]);
          }
          if (!["Brisa", "PluginApis"].includes(name)) types[name] = { code: textOf(node), doc: docOf(node) };
        } else if (ts.isTypeAliasDeclaration(node)) {
          const name = node.name.text;
          types[name] = { code: textOf(node), doc: docOf(node) };
          for (const part of ts.isIntersectionTypeNode(node.type) ? node.type.types : [node.type]) {
            if (ts.isTypeLiteralNode(part)) put(name, part.members.map(read));
            else if (ts.isTypeReferenceNode(part)) put(name, [{ from: part.typeName.getText(file) }]);
          }
        }
      }
    }
  }
  /** With what comes from the types that it extends. */
  const inside = (type) => (members.get(type) ?? []).flatMap((it) => (it.from ? inside(it.from) : [it])).filter((it) => it.name);

  /** A value for a parameter, to start from. */
  const sample = ({ type, name }) => {
    if (type.startsWith("string[]")) return `["${name}"]`;
    if (type.startsWith("string") || type === "N") return `"${name}"`;
    if (type.startsWith("number")) return "1";
    if (type.startsWith("boolean")) return "true";
    if (type.startsWith('"')) return type.split("|")[0].trim();
    if (type.includes("=>")) return `(${(/^\((.*?)\)\s*=>/.exec(type)?.[1] ?? "").split(",").map((it) => it.split(":")[0].replace("?", "").trim()).filter(Boolean).join(", ")}) => {}`;
    return `{ /* ${type.length > 30 ? name : type} */ }`;
  };
  const entry = (group, id, it, path, inRustToo, kind) => {
    const calls = !it.value || it.params.length > 0;
    const args = it.params.filter((param) => !param.optional).map((param) => sample({ ...param, name: param.name.replace("...", "") }));
    const needs = NEEDS.find(([name]) => name.test(id))?.[1];
    return {
      id, name: it.name, kind: kind ?? (calls ? "call" : "value"), code: it.code, page: it.page,
      ...(it.doc && { doc: it.doc }), ...(it.params.length && { params: it.params }), ...(needs && { needs }),
      ...(inRustToo && { rust: inRustToo.code }), ...(inRustToo?.doc && { rustDoc: inRustToo.doc }),
      example: EXAMPLES[id] ?? `${/\): Promise</.test(it.code) ? "await " : ""}${path}${calls ? `(${args.join(", ")})` : ""}`,
    };
  };
  const brisaInRust = rust.get("Brisa");
  const groups = [
    { id: "basics", label: "Basics", entries: [
      ...own.map((it) => entry("basics", it.name, it, `brisa.${it.name}`, brisaInRust?.get(snake(it.name)))),
      ...loose.filter((it) => it.page === "api/basics.md").map((it) => entry("basics", `basics.${it.name}`, it, it.name, undefined, "helper")),
    ] },
    ...order.flatMap((page) => [
      ...spaces.filter((it) => it.page === page).map(({ name, type }) => ({ id: name, label: `brisa.${name}`, entries: inside(type).map((it) => entry(name, `${name}.${it.name}`, it, `brisa.${name}.${it.name}`, inRust(name, it.name))) })),
      ...(page === "api/ui.md" ? [{ id: "ui", label: "Components", entries: loose.filter((it) => it.page === page).map((it) => entry("ui", `ui.${it.name}`, it, it.name, rustUi.get(snake(it.name).replace(/^_/, "")), /^[A-Z]/.test(it.name) ? "component" : "helper")) }] : []),
      ...(page === "api/hooks.md" ? [{ id: "points", label: "What can be hooked", entries: inside("HookPoints").map((it) => ({ ...entry("points", `hooks:${it.name}`, it, "", undefined, "hook"), example: `brisa.hooks.before("${it.name}", (...input) => brisa.log(input))` })) }] : []),
      ...(page === "api/events.md" ? [{ id: "eventtypes", label: "Events", entries: inside("EventTypes").map((it) => ({ ...entry("eventtypes", `events:${it.name}`, it, "", undefined, "event"), example: `brisa.events.on("${it.name}", (data) => brisa.log(data))` })) }] : []),
    ]),
    ...offered.map(({ plugin, type }) => ({ id: `from:${plugin}`, label: `From ${plugin}`, entries: inside(type).map((it) => entry(`from:${plugin}`, `${plugin}:${it.name}`, it, `brisa.plugins.use("${plugin}").${it.name}`)) })),
  ].filter(({ entries }) => entries.length);
  return { groups, types };
}
