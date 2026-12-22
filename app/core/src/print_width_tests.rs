use super::*;

/// The width for `path` in a project with these files.
fn of(name: &str, files: &[(&str, &str)], path: &str) -> Option<u32> {
    let root =
        std::env::temp_dir().join(format!("brisa-print-width-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(root.join(".git")).unwrap();
    for (file, text) in files {
        let file = root.join(file);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    let found = width(&root, &root.join(path), &mut Configs::new());
    fs::remove_dir_all(&root).unwrap();
    found
}

#[test]
fn is_80_with_no_config() {
    assert_eq!(of("none", &[], "src/a.ts"), Some(80));
    assert_eq!(
        of("empty", &[(".prettierrc", "semi: false\n")], "a.ts"),
        Some(80)
    );
    assert_eq!(
        of("broken", &[(".prettierrc", "{ printWidth: ")], "a.ts"),
        Some(80)
    );
}

#[test]
fn reads_every_format() {
    for (i, (file, text)) in [
        (".prettierrc", "printWidth: 100\n"),
        (".prettierrc", r#"{ "printWidth": 100 }"#),
        (".prettierrc.json", r#"{ "printWidth": 100 }"#),
        (".prettierrc.yaml", "# wide\nprintWidth: 100"),
        (".prettierrc.json5", "{ // wide\n printWidth: 100, quoteProps: 'as-needed', }"),
        (".prettierrc.toml", "printWidth = 100"),
        ("package.json", r#"{ "prettier": { "printWidth": 100 } }"#),
        ("package.yaml", "prettier:\n  printWidth: 100"),
        ("prettier.config.mjs", "/** @type {import('prettier').Config} */\nexport default {\n  // printWidth: 90,\n  overrides: [{ files: '*.md', options: { printWidth: 60 } }],\n  printWidth: 100,\n};"),
        ("brisa.json", r#"{ "prettier": { "printWidth": 100, }, }"#),
        (".editorconfig", "root = true\n[*]\nmax_line_length = 100 # wide"),
    ]
    .into_iter()
    .enumerate()
    {
        assert_eq!(of(&format!("format{i}"), &[(file, text)], "src/a.ts"), Some(100), "{file}");
    }
}

#[test]
fn the_closest_config_is_the_only_one() {
    let files = [
        (".prettierrc", "printWidth: 100"),
        ("package.json", r#"{ "name": "x" }"#),
        ("lib/.prettierrc", "semi: false"),
    ];
    assert_eq!(of("closest", &files, "lib/deep/a.ts"), Some(80));
    assert_eq!(of("outer", &files, "src/a.ts"), Some(100));
}

#[test]
fn the_last_matching_override_wins() {
    let files = [(
        ".prettierrc",
        r#"{ "printWidth": 100, "overrides": [
          { "files": "*.md", "options": { "printWidth": 60 } },
          { "files": ["src/**/*.{ts,tsx}"], "excludeFiles": "**/*.test.ts", "options": { "printWidth": 120 } },
          { "files": "*.ts", "options": { "semi": false } } ] }"#,
    )];
    assert_eq!(of("md", &files, "docs/a.md"), Some(60));
    assert_eq!(of("src", &files, "src/x/a.ts"), Some(120));
    assert_eq!(of("excluded", &files, "src/x/a.test.ts"), Some(100));
    assert_eq!(of("other", &files, "a.ts"), Some(100));
}

#[test]
fn reads_a_shared_config() {
    let files = [
        ("package.json", r#"{ "prettier": "@me/style" }"#),
        (
            "node_modules/@me/style/package.json",
            r#"{ "main": "./main.cjs" }"#,
        ),
        (
            "node_modules/@me/style/main.cjs",
            "module.exports = { printWidth: 110 };",
        ),
    ];
    assert_eq!(of("shared", &files, "src/a.ts"), Some(110));
}

#[test]
fn editorconfig_fills_in_and_can_lift_the_limit() {
    let own = (
        ".editorconfig",
        "[*]\nmax_line_length = 90\n[*.md]\nmax_line_length = off\n[/a.ts]\nmax_line_length = 70",
    );
    assert_eq!(
        of("fills", &[own, (".prettierrc", "semi: false")], "src/a.ts"),
        Some(90)
    );
    assert_eq!(
        of(
            "under",
            &[own, (".prettierrc", "printWidth: 100")],
            "src/a.ts"
        ),
        Some(100)
    );
    assert_eq!(of("off", &[own], "README.md"), None);
    assert_eq!(of("top", &[own], "a.ts"), Some(70));
}

#[test]
fn any_config_file_switches_off_the_options_of_brisa_json() {
    let own = ("brisa.json", r#"{ "prettier": { "printWidth": 100 } }"#);
    assert_eq!(
        of("rc", &[own, (".prettierrc", "semi: false")], "a.ts"),
        Some(80)
    );
    assert_eq!(
        of(
            "ec",
            &[own, (".editorconfig", "[*]\nindent_size = 2")],
            "a.ts"
        ),
        Some(80)
    );
    assert_eq!(
        of(
            "ec2",
            &[own, (".editorconfig", "[*.md]\nindent_size = 2")],
            "a.ts"
        ),
        Some(100)
    );
}

/// Checked against Prettier 3.6.2, which matches both sides by name or both by path.
#[test]
fn excluded_files_match_like_the_pattern_beside_them() {
    let rc = |files: &str, excluded: &str| {
        format!(
            r#"{{ "printWidth": 100, "overrides": [{{ "files": "{files}", "excludeFiles": "{excluded}", "options": {{ "printWidth": 120 }} }}] }}"#
        )
    };
    for (i, (files, excluded, path, width)) in [
        ("*.ts", "src/old/**", "src/old/a.ts", 120),
        ("src/**", "src/old/**", "src/old/a.ts", 100),
        ("src/**", "*.test.ts", "src/a.test.ts", 120),
        ("*.ts", "*.test.ts", "src/a.test.ts", 100),
    ]
    .into_iter()
    .enumerate()
    {
        let config = rc(files, excluded);
        assert_eq!(
            of(&format!("exclude{i}"), &[(".prettierrc", &config)], path),
            Some(width),
            "{files} {excluded}"
        );
    }
}

#[test]
fn a_config_that_could_run_code_is_not_plain() {
    let plain = |name: &str, file: &str, text: &str| {
        let root = std::env::temp_dir().join(format!("brisa-plain-{name}-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join(file), text).unwrap();
        let found = plain_config(&root, &root.join("a.md"));
        fs::remove_dir_all(&root).unwrap();
        found
    };
    assert!(plain("yaml", ".prettierrc", "semi: false"));
    assert!(plain("package", "package.json", r#"{"prettier":{}}"#));
    assert!(plain("brisa", "brisa.json", r#"{"prettier":{"semi":false}}"#));
    assert!(!plain("none", "package.json", "{}"));
    assert!(!plain("script", "prettier.config.js", "export default {}"));
    assert!(!plain("shared", "package.json", r#"{"prettier":"@me/config"}"#));
    assert!(!plain("broken", ".prettierrc", "{ plugins: [ "));
    let deep = r#"{"overrides":[{"files":"*","options":{"plugins":["./x.js"]}}]}"#;
    assert!(!plain("plugins", ".prettierrc", deep));
}
