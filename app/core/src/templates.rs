//! Starter files for new projects: a hello world and the root config that runs it.
//! To add a language, add a `Template` here and a line in docs/project-templates.md.
use std::{fs, path::Path};

type Result<T> = std::result::Result<T, String>;

pub struct Template {
    pub id: &'static str,
    pub label: &'static str,
    /// One line for the language list.
    pub desc: &'static str,
    /// What runs it, as typed in a terminal (Shift+F10 runs the same task).
    pub run: &'static str,
    /// Path (relative to the project) and content.
    pub files: &'static [(&'static str, &'static str)],
}

pub const DEFAULT: &str = "deno";

pub const TEMPLATES: &[Template] = &[
    Template {
        id: "deno",
        desc: "TypeScript · deno.json task",
        run: "deno task start",
        label: "Deno (TypeScript)",
        files: &[
            ("main.ts", "console.log(\"Hello, world!\");\n"),
            ("deno.json", "{\n  \"tasks\": {\n    \"start\": \"deno run main.ts\"\n  }\n}\n"),
        ],
    },
    Template {
        id: "node-js",
        desc: "JavaScript · package.json script",
        run: "npm start",
        label: "Node.js (JavaScript)",
        files: &[
            ("index.js", "console.log(\"Hello, world!\");\n"),
            (
                "package.json",
                "{\n  \"name\": \"hello\",\n  \"private\": true,\n  \"scripts\": {\n    \"start\": \"node index.js\"\n  }\n}\n",
            ),
        ],
    },
    Template {
        id: "node-ts",
        desc: "TypeScript · package.json script (Node 22.18+)",
        run: "npm start",
        label: "Node.js (TypeScript)",
        files: &[
            ("index.ts", "const name: string = \"world\";\nconsole.log(`Hello, ${name}!`);\n"),
            (
                "package.json",
                "{\n  \"name\": \"hello\",\n  \"private\": true,\n  \"type\": \"module\",\n  \"scripts\": {\n    \"start\": \"node index.ts\"\n  }\n}\n",
            ),
        ],
    },
    Template {
        id: "rust",
        desc: "Cargo.toml · src/main.rs",
        run: "cargo run",
        label: "Rust",
        files: &[
            (
                "Cargo.toml",
                "[package]\nname = \"hello\"\nversion = \"0.1.0\"\nedition = \"2021\"\n",
            ),
            ("src/main.rs", "fn main() {\n    println!(\"Hello, world!\");\n}\n"),
            (".gitignore", "/target\n"),
        ],
    },
    Template {
        id: "php",
        desc: "composer.json script",
        run: "composer run start",
        label: "PHP",
        files: &[
            ("index.php", "<?php\n\necho \"Hello, world!\\n\";\n"),
            (
                "composer.json",
                "{\n  \"name\": \"local/hello\",\n  \"scripts\": {\n    \"start\": \"php index.php\"\n  }\n}\n",
            ),
            (".gitignore", "/vendor\n"),
        ],
    },
    Template {
        id: "lua",
        desc: "main.lua · .luarc.json",
        run: "lua main.lua",
        label: "Lua",
        files: &[
            ("main.lua", "print(\"Hello, world!\")\n"),
            (".luarc.json", "{\n  \"$schema\": \"https://raw.githubusercontent.com/LuaLS/vscode-lua/master/setting/schema.json\"\n}\n"),
        ],
    },
];

#[derive(serde::Serialize)]
pub struct Choice {
    id: &'static str,
    label: &'static str,
    desc: &'static str,
    run: &'static str,
    files: Vec<File>,
}

#[derive(serde::Serialize)]
pub struct File {
    path: &'static str,
    content: &'static str,
}

#[tauri::command]
pub fn template_list() -> Vec<Choice> {
    TEMPLATES
        .iter()
        .map(|t| Choice {
            id: t.id,
            label: t.label,
            desc: t.desc,
            run: t.run,
            files: t.files.iter().map(|(path, content)| File { path, content }).collect(),
        })
        .collect()
}

/// Writes a template into `root`. `empty` (or no id) writes nothing.
pub fn write(root: &Path, id: &str) -> Result<()> {
    if id == "empty" {
        return Ok(());
    }
    let template = TEMPLATES
        .iter()
        .find(|t| t.id == id)
        .ok_or_else(|| format!("Unknown template: {id}"))?;
    for (name, content) in template.files {
        let path = root.join(name);
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        fs::write(path, content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_files_and_nothing_for_empty() {
        let base = std::env::temp_dir().join(format!("brisa-tpl-{}", std::process::id()));
        for t in TEMPLATES {
            let dir = base.join(t.id);
            fs::create_dir_all(&dir).unwrap();
            write(&dir, t.id).unwrap();
            assert!(t.files.iter().all(|(n, _)| dir.join(n).is_file()));
        }
        let empty = base.join("empty");
        fs::create_dir_all(&empty).unwrap();
        write(&empty, "empty").unwrap();
        assert!(fs::read_dir(&empty).unwrap().next().is_none());
        assert!(write(&empty, "nope").is_err());
        fs::remove_dir_all(base).unwrap();
    }
}
