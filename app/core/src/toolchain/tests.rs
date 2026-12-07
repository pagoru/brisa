use super::*;

#[test]
fn reads_jsonc_pins_and_lets_the_closest_file_win() {
    let root = std::env::temp_dir().join(format!("brisa toolchain {}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    let sub = root.join("web");
    fs::create_dir_all(root.join(".git")).unwrap();
    fs::create_dir_all(&sub).unwrap();
    let text = "{\n // pins\n \"toolchain\": { \"deno\": \"2.9.6\", /* old */ \"node\": \"v22.11.0\", },\n \"env\": { \"A\": \"//,}\" },\n}";
    fs::write(root.join(FILE), text).unwrap();
    fs::write(sub.join(FILE), r#"{"toolchain":{"node":"20.1.0"}}"#).unwrap();
    let versions = |dir: &Path| {
        let pins = pins(dir).unwrap();
        pins.into_iter().map(|p| p.version).collect::<Vec<_>>()
    };
    assert_eq!(versions(&root), ["2.9.6", "22.11.0"]);
    assert_eq!(versions(&sub), ["2.9.6", "20.1.0"]);

    fs::write(sub.join(FILE), "{ nope").unwrap();
    assert!(pins(&sub).is_err());
    // A broken file blocks the runtimes instead of falling back to the global ones.
    assert_eq!(environment(&sub).paths.len(), 2);
    fs::remove_dir_all(&root).unwrap();
}

#[test]
fn takes_only_exact_versions() {
    assert!(exact("2.9.6") && exact("23.0.0-rc.1"));
    for bad in ["2.9", "^2.9.0", "latest", "1.2.3/..", "../1.2.3", "1.2.3-"] {
        assert!(!exact(bad), "{bad}");
    }
}

#[test]
fn finds_the_checksum_of_a_file() {
    let a = "a".repeat(64);
    let b = "B".repeat(64);
    let list = format!("{a}  node-x.tar.gz\n{b}  node-y.tar.gz\n");
    assert_eq!(
        install::checksum(&list, "node-y.tar.gz"),
        Some(b.to_lowercase())
    );
    assert_eq!(
        install::checksum(&format!("Hash : {b}"), "deno.zip"),
        Some(b.to_lowercase())
    );
}

#[cfg(unix)]
#[test]
fn pinned_folders_stay_first_after_the_shell_startup_files() {
    let home = std::env::temp_dir().join(format!("brisa shell {}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    fs::create_dir_all(&home).unwrap();
    fs::write(home.join(".zshrc"), "export PATH=/global:$PATH\n").unwrap();
    fs::write(home.join(".bash_profile"), "export PATH=/global:$PATH\n").unwrap();
    let pinned = std::borrow::Cow::from("/pinned bin");
    for program in ["/bin/zsh", "/bin/bash"] {
        if !Path::new(program).exists() {
            continue;
        }
        let built = shell::unix(program, Some(&pinned));
        let mut command = Command::new(program);
        command.args(built.get_argv().iter().skip(1));
        if program.ends_with("zsh") {
            command.arg("-i");
        }
        command.args(["-c", "echo \"first=${PATH%%:*}\""]);
        for name in ["ZDOTDIR", "BRISA_PATH"] {
            if let Some(value) = built.get_env(name) {
                command.env(name, value);
            }
        }
        command.env("HOME", &home).env("BRISA_ZDOTDIR", &home);
        let out = String::from_utf8_lossy(&command.output().unwrap().stdout).into_owned();
        // bash runs no `-c` through its rc file when not interactive.
        if program.ends_with("zsh") {
            assert!(out.contains("first=/pinned bin"), "{out}");
        }
    }
    fs::remove_dir_all(&home).unwrap();
}

/// Needs the network: `cargo test -- --ignored`.
#[test]
#[ignore]
fn downloads_and_runs_every_tool() {
    for (tool, version) in [
        (Tool::Deno, "2.9.6"),
        (Tool::Node, "22.11.0"),
        (Tool::Typescript, "5.9.3"),
        (Tool::Prettier, "3.6.2"),
    ] {
        let pin = Pin {
            tool,
            version: version.into(),
        };
        install::install(&pin).unwrap();
        let mut command = Command::new(bin(&pin).join(tool.commands()[0]));
        let node = Pin {
            tool: Tool::Node,
            version: "22.11.0".into(),
        };
        command.env("BRISA_JS", bin(&node).join("node"));
        let out = command.arg("--version").output().unwrap();
        let out = String::from_utf8_lossy(&out.stdout).into_owned();
        assert!(out.contains(version), "{tool:?}: {out}");
    }
}
