//! The pure parts of the registry lookup: which names a source file exports, and adding an import to
//! `deno.json` without touching the rest of the file.

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

/// A name a module exports, with the line that declares it and the doc comment above it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Export {
    pub name: String,
    pub kind: String,
    pub signature: String,
    pub doc: String,
}

/// What a module re-exports from other files, to follow.
#[derive(Debug, Default, PartialEq)]
pub struct Scan {
    pub exports: Vec<Export>,
    /// `export * from "./x.ts"`.
    pub stars: Vec<String>,
    /// `export { a, b as c } from "./x.ts"`: the exported names, and the file they come from.
    pub named: Vec<(Vec<String>, String)>,
}

fn declaration() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^export\s+(?:declare\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(function\*?|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)").unwrap()
    })
}

fn clause() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?s)^export\s+(?:type\s+)?\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?"#)
            .unwrap()
    })
}

fn star() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"^export\s+\*\s+from\s*["']([^"']+)["']"#).unwrap())
}

/// The names in `{ a, b as c, type d }`, as they are exported.
fn names(list: &str) -> Vec<String> {
    list.split(',')
        .filter_map(|part| {
            let part = part.trim().trim_start_matches("type ").trim();
            let name = part.rsplit(" as ").next()?.trim();
            (!name.is_empty()).then(|| name.to_string())
        })
        .collect()
}

/// The `/** ... */` block that ends just above `line`, without its stars.
fn doc_above(lines: &[&str], line: usize) -> String {
    let mut end = line;
    while end > 0 && lines[end - 1].trim().is_empty() {
        end -= 1;
    }
    if end == 0 || !lines[end - 1].trim_end().ends_with("*/") {
        return String::new();
    }
    let mut start = end - 1;
    while start > 0 && !lines[start].trim_start().starts_with("/**") {
        start -= 1;
    }
    let block: Vec<&str> = lines[start..end].iter().map(|l| l.trim()).collect();
    block
        .iter()
        .map(|l| {
            l.trim_start_matches("/**")
                .trim_end_matches("*/")
                .trim_start_matches('*')
                .trim()
        })
        .take_while(|l| !l.starts_with("@"))
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// A declaration's first line, cut where the body begins.
fn signature(line: &str) -> String {
    let line = line.trim().trim_end_matches('{').trim_end();
    let line = line
        .strip_prefix("export ")
        .unwrap_or(line)
        .trim_start_matches("declare ")
        .trim();
    line.chars().take(200).collect()
}

/// The exports of one TypeScript or JavaScript file. A scan of its lines, not a parse: enough to say
/// that a package exports a name and to show how it is declared.
pub fn scan(source: &str) -> Scan {
    let lines: Vec<&str> = source.lines().collect();
    let mut out = Scan::default();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        if !line.starts_with("export") {
            i += 1;
            continue;
        }
        if let Some(c) = star().captures(line) {
            out.stars.push(c[1].to_string());
        } else if let Some(c) = declaration().captures(line) {
            out.exports.push(Export {
                name: c[2].to_string(),
                kind: c[1].trim_end_matches('*').to_string(),
                signature: signature(line),
                doc: doc_above(&lines, i),
            });
        } else if line.contains('{') && !line.contains("export default") {
            // The braces may span lines.
            let mut text = line.to_string();
            let mut j = i;
            while !text.contains('}') && j + 1 < lines.len() && j - i < 200 {
                j += 1;
                text.push('\n');
                text.push_str(lines[j]);
            }
            if let Some(c) = clause().captures(&text) {
                let listed = names(&c[1]);
                match c.get(2) {
                    Some(from) => out.named.push((listed, from.as_str().to_string())),
                    None => out.exports.extend(listed.into_iter().map(|name| Export {
                        name,
                        kind: "export".into(),
                        signature: String::new(),
                        doc: String::new(),
                    })),
                }
            }
            i = j;
        }
        i += 1;
    }
    out
}

/// Where a relative specifier such as `./parse_args.ts` points, from the file `base` (`/mod.ts`).
pub fn resolve(base: &str, relative: &str) -> Option<String> {
    if !relative.starts_with('.') {
        return None;
    }
    let mut parts: Vec<&str> = base.split('/').collect();
    parts.pop();
    for piece in relative.split('/') {
        match piece {
            "." | "" => {}
            ".." => {
                parts.pop()?;
            }
            other => parts.push(other),
        }
    }
    Some(parts.join("/"))
}

/// The indent of the first indented line, two spaces if there is none.
fn indent_of(text: &str) -> String {
    text.lines()
        .find(|l| l.starts_with(' ') || l.starts_with('\t'))
        .map(|l| l.chars().take_while(|c| *c == ' ' || *c == '\t').collect())
        .unwrap_or_else(|| "  ".into())
}

/// The offsets of the `{` and `}` of the value of top-level `key`, skipping strings and comments.
fn object_of(text: &str, key: &str) -> Option<(usize, usize)> {
    let b = text.as_bytes();
    let (mut i, mut depth, mut found_key) = (0, 0i32, false);
    let mut open = None;
    while i < b.len() {
        match b[i] {
            b'"' => {
                let start = i + 1;
                i += 1;
                while i < b.len() && b[i] != b'"' {
                    if b[i] == b'\\' {
                        i += 1;
                    }
                    i += 1;
                }
                if depth == 1 && open.is_none() && &text[start..i.min(text.len())] == key {
                    found_key = true;
                }
            }
            b'/' if b.get(i + 1) == Some(&b'/') => {
                while i < b.len() && b[i] != b'\n' {
                    i += 1;
                }
            }
            b'/' if b.get(i + 1) == Some(&b'*') => {
                i += 2;
                while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') {
                    i += 1;
                }
                i += 1;
            }
            b'{' | b'[' => {
                depth += 1;
                if found_key && depth == 2 && b[i] == b'{' && open.is_none() {
                    open = Some(i);
                }
            }
            b'}' | b']' => {
                if let Some(o) = open
                    && depth == 2
                {
                    return Some((o, i));
                }
                depth -= 1;
            }
            b':' if depth == 1 && !found_key => {}
            _ => {}
        }
        i += 1;
    }
    None
}

/// Adds `"name": "value"` to the `imports` of a `deno.json` (or `deno.jsonc`), keeping everything else as it
/// was. Returns `None` when `name` is already there.
pub fn add_import(text: &str, name: &str, value: &str) -> Result<Option<String>, String> {
    let entry = |pad: &str| format!("{pad}\"{name}\": \"{value}\"");
    let unit = indent_of(text);
    if let Some((open, close)) = object_of(text, "imports") {
        let inner = &text[open + 1..close];
        if inner.contains(&format!("\"{name}\"")) {
            return Ok(None);
        }
        let body = inner.trim_end();
        let has_items = !body.trim().is_empty();
        let pad = format!("{unit}{unit}");
        let closing = &inner[body.len()..];
        let tail = if closing.contains('\n') {
            closing.to_string()
        } else {
            format!("\n{unit}")
        };
        let mut out = text[..open + 1].to_string();
        out.push_str(body);
        if has_items && !body.ends_with(',') {
            out.push(',');
        }
        out.push('\n');
        out.push_str(&entry(&pad));
        out.push_str(&tail);
        out.push_str(&text[close..]);
        return Ok(Some(out));
    }
    let start = text.find('{').ok_or("deno.json is not an object")?;
    let end = text.rfind('}').ok_or("deno.json is not an object")?;
    let inner = &text[start + 1..end];
    let body = inner.trim_end();
    let comma = if body.trim().is_empty() || body.ends_with(',') {
        ""
    } else {
        ","
    };
    let block = format!(
        "{unit}\"imports\": {{\n{}\n{unit}}}",
        entry(&format!("{unit}{unit}"))
    );
    Ok(Some(format!(
        "{}{}{}\n{}{}\n{}",
        &text[..start + 1],
        body,
        comma,
        block,
        "",
        &text[end..]
    )))
}

/// The `import` line for `name` from `specifier`, and where to put it: after the last import, or at the top.
pub fn import_edit(
    content: &str,
    name: &str,
    specifier: &str,
    default: bool,
) -> Option<(usize, String)> {
    let quoted = format!("\"{specifier}\"");
    let statement = if default {
        format!("import {name} from {quoted};")
    } else {
        format!("import {{ {name} }} from {quoted};")
    };
    let mut after = 0;
    let mut at = 0;
    for line in content.split_inclusive('\n') {
        at += line.len();
        let t = line.trim_start();
        if t.starts_with("import ") && (t.contains(" from ") || t.trim_end().ends_with(';')) {
            if t.contains(&quoted) || t.contains(&format!("'{specifier}'")) {
                if t.contains(name) {
                    return None;
                }
            }
            after = at;
        }
    }
    let text = if after == 0 {
        format!("{statement}\n")
    } else if content[..after].ends_with('\n') {
        format!("{statement}\n")
    } else {
        format!("\n{statement}")
    };
    Some((after, text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_declarations_with_docs() {
        let s = scan(
            "/**\n * Parses the arguments.\n * @param args x\n */\nexport function parseArgs<T>(args: string[]): T {\n}\nexport type Args = {};\nexport const x = 1;\n",
        );
        assert_eq!(s.exports.len(), 3);
        assert_eq!(s.exports[0].name, "parseArgs");
        assert_eq!(s.exports[0].doc, "Parses the arguments.");
        assert_eq!(
            s.exports[0].signature,
            "function parseArgs<T>(args: string[]): T"
        );
    }

    #[test]
    fn scans_reexports_and_lists() {
        let s = scan(
            "export * from \"./parse_args.ts\";\nexport { a, b as c } from './x.ts';\nexport {\n  d,\n  type E,\n};\n",
        );
        assert_eq!(s.stars, vec!["./parse_args.ts"]);
        assert_eq!(
            s.named,
            vec![(vec!["a".to_string(), "c".to_string()], "./x.ts".to_string())]
        );
        let names: Vec<_> = s.exports.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["d", "E"]);
    }

    #[test]
    fn resolves_relative_paths() {
        assert_eq!(resolve("/mod.ts", "./a.ts").unwrap(), "/a.ts");
        assert_eq!(resolve("/x/mod.ts", "../a.ts").unwrap(), "/a.ts");
        assert!(resolve("/mod.ts", "npm:foo").is_none());
    }

    #[test]
    fn adds_to_existing_imports() {
        let t = "{\n  \"imports\": {\n    \"a\": \"jsr:a@1\"\n  },\n  \"tasks\": {}\n}\n";
        let out = add_import(t, "@std/cli", "jsr:@std/cli@^1.0.9")
            .unwrap()
            .unwrap();
        assert_eq!(
            out,
            "{\n  \"imports\": {\n    \"a\": \"jsr:a@1\",\n    \"@std/cli\": \"jsr:@std/cli@^1.0.9\"\n  },\n  \"tasks\": {}\n}\n"
        );
        serde_json::from_str::<serde_json::Value>(&out).unwrap();
    }

    #[test]
    fn adds_imports_to_empty_and_missing() {
        let out = add_import("{\n  \"tasks\": {}\n}\n", "x", "jsr:x@1")
            .unwrap()
            .unwrap();
        assert_eq!(
            out,
            "{\n  \"tasks\": {},\n  \"imports\": {\n    \"x\": \"jsr:x@1\"\n  }\n}\n"
        );
        serde_json::from_str::<serde_json::Value>(&out).unwrap();
        let out = add_import("{}", "x", "jsr:x@1").unwrap().unwrap();
        serde_json::from_str::<serde_json::Value>(&out).unwrap();
        let out = add_import("{\n  \"imports\": {}\n}\n", "x", "jsr:x@1")
            .unwrap()
            .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&out).unwrap()["imports"]["x"],
            "jsr:x@1"
        );
    }

    #[test]
    fn leaves_a_present_name_alone() {
        assert!(
            add_import("{ \"imports\": { \"x\": \"jsr:x@1\" } }", "x", "jsr:x@2")
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn ignores_imports_inside_strings_and_comments() {
        let t = "{\n  // \"imports\": {\n  \"tasks\": { \"imports\": \"no\" }\n}\n";
        let out = add_import(t, "x", "jsr:x@1").unwrap().unwrap();
        assert!(out.contains("\"imports\": {\n    \"x\""));
    }

    #[test]
    fn places_the_import_after_the_last_one() {
        let (at, text) = import_edit(
            "import a from \"a\";\nimport b from \"b\";\n\nlet x;\n",
            "parseArgs",
            "@std/cli",
            false,
        )
        .unwrap();
        assert_eq!(at, 38);
        assert_eq!(text, "import { parseArgs } from \"@std/cli\";\n");
        let (at, text) = import_edit("let x;\n", "y", "yargs", true).unwrap();
        assert_eq!((at, text.as_str()), (0, "import y from \"yargs\";\n"));
        assert!(
            import_edit(
                "import { parseArgs } from \"@std/cli\";\n",
                "parseArgs",
                "@std/cli",
                false
            )
            .is_none()
        );
    }
}
