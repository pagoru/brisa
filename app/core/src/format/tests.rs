use super::*;
use std::path::PathBuf;

/// A project with these files, in a folder of its own.
fn project(test: &str, files: &[(&str, &str)]) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("brisa format {test} {}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    for (name, text) in files {
        fs::write(dir.join(name), text).unwrap();
    }
    dir
}

const ALL: On = On {
    prettier: true,
    language: true,
};

fn ask(root: &Path, name: &str, range: Option<(usize, usize)>, asked: bool) -> Answer {
    let path = root.join(name);
    format(root, path.to_str().unwrap(), "a", range, asked, ALL).unwrap()
}

fn why(answer: Answer) -> String {
    match answer {
        Answer::Missing { why } => why,
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_file_nothing_formats_says_what_is_missing_for_its_type() {
    let root = project("missing", &[]);
    assert!(why(ask(&root, "a.ts", None, true)).contains("not pinned"));
    assert!(why(ask(&root, "a.zig", None, true)).contains(".zig"));
    for (name, tool) in [("a.css", "Prettier"), ("a.md", "Prettier"), ("a.rs", "rustfmt")] {
        let why = why(ask(&root, name, Some((0, 1)), true));
        assert!(why.contains(tool) && why.contains("selection"), "{why}");
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn saving_formats_only_where_the_project_chose_how() {
    let root = project("save", &[(".editorconfig", "[*]\nindent_size = 2")]);
    for name in ["a.rs", "a.php", "a.lua", "a.md"] {
        why(ask(&root, name, None, false));
    }
    assert_eq!(ask(&root, "a.lua", None, true), Answer::Server);
    assert_eq!(ask(&root, "a.php", None, true), Answer::Server);
    fs::write(root.join(".editorconfig"), "[*.lua]\nindent_size = 2").unwrap();
    assert_eq!(ask(&root, "a.lua", None, false), Answer::Server);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_plugin_that_is_off_formats_nothing_and_leaves_the_others() {
    let root = project("off", &[]);
    let ask = |name: &str, prettier, language| {
        let path = root.join(name);
        let on = On { prettier, language };
        format(&root, path.to_str().unwrap(), "a", None, true, on).unwrap()
    };
    assert_eq!(ask("a.lua", false, true), Answer::Server);
    assert!(why(ask("a.lua", true, false)).contains("Lua, which is turned off"));
    assert!(why(ask("a.rs", true, false)).contains("Rust, which is turned off"));
    assert!(why(ask("a.md", false, false)).contains("Prettier, which is turned off"));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn php_with_its_own_formatter_is_not_given_another_style() {
    let root = project("pint", &[("pint.json", "{}")]);
    assert!(why(ask(&root, "a.php", None, true)).contains("Laravel Pint"));
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn a_formatter_that_fails_or_says_nothing_leaves_the_text() {
    let run = |script: &str| {
        let mut command = crate::spawn::command("sh");
        command.args(["-c", script]);
        through(command, "fmt", "a")
    };
    assert_eq!(run("cat"), Ok("a".into()));
    assert_eq!(run("cat >/dev/null"), Err("fmt returned no text".into()));
    assert_eq!(run("echo 'line 3' >&2; exit 1"), Err("fmt: line 3".into()));
}

/// Needs rustfmt, Node or Deno, and the network once: `cargo test real_formatters -- --ignored`.
#[test]
#[ignore]
fn real_formatters() {
    let text = |root: &Path, name: &str, before: &str| {
        let path = root.join(name);
        format(root, path.to_str().unwrap(), before, None, true, ALL)
    };
    let to = |after: &str| Ok(Answer::Text { text: after.into() });
    let root = project("real", &[("Cargo.toml", "[package]\nedition = \"2024\"")]);
    assert_eq!(text(&root, "a.rs", "async fn a( ){}\n"), to("async fn a() {}\n"));
    let broken = text(&root, "a.rs", "fn a( {\n").unwrap_err();
    assert!(broken.starts_with("rustfmt: error"), "{broken}");
    fs::write(root.join("rustfmt.toml"), "tab_spaces = 2").unwrap();
    assert_eq!(text(&root, "a.rs", "fn a(){b()}"), to("fn a() {\n  b()\n}\n"));

    prettier::download().unwrap();
    assert_eq!(text(&root, "a.md", "*  a\n*  b\n"), to("- a\n- b\n"));
    assert_eq!(text(&root, "a.json", "{\"a\":1}"), to("{ \"a\": 1 }\n"));
    assert_eq!(text(&root, "a.yaml", "a:   1"), to("a: 1\n"));
    assert!(text(&root, "a.yaml", "a: [").unwrap_err().contains("Prettier"));
    fs::remove_dir_all(root).unwrap();
}
