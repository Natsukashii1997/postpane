use super::*;

fn run(repo: &Path, args: &[&str]) -> String {
    git(repo, args).unwrap_or_else(|| panic!("git {args:?} failed"))
}

fn commit(repo: &Path, message: &str) -> String {
    run(repo, &["add", "."]);
    run(
        repo,
        &[
            "-c",
            "user.name=PostPane Test",
            "-c",
            "user.email=postpane@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            message,
        ],
    );
    run(repo, &["rev-parse", "HEAD"])
}

#[test]
fn only_a_matching_bundle_can_prove_the_installed_build() {
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    let repo = home.join("repo");
    fs::create_dir_all(repo.join("src")).unwrap();
    run(&repo, &["init", "-q", "--template=", "-b", "main"]);
    let source = repo.join("src/app.txt");
    fs::write(&source, "original").unwrap();
    let previous = commit(&repo, "previous build inputs");
    fs::write(&source, "new main").unwrap();
    let head = commit(&repo, "new build inputs");
    run(&repo, &["remote", "add", "origin", repo.to_str().unwrap()]);
    let install = home.join("Library/Application Support/postpane/install");
    fs::create_dir_all(&install).unwrap();
    let record = install.join("installed.txt");
    let manifest = |commit: &str, dirty: &str, input: &str| {
        format!(
            "commit={commit}\ndirty={dirty}\ninputs_dirty={input}\ninputs_sha256={}\n",
            "a".repeat(64)
        )
    };
    let keep = |source: &str| {
        fs::write(&record, format!("{source}worktree={}\n", repo.display())).unwrap();
    };
    let clean = manifest(&head, "no", "no");
    let old = manifest(&previous, "no", "no");
    keep(&clean);
    assert!(matches!(installed(home, Some(&clean)), Installed::Current));
    assert!(matches!(
        installed(home, None),
        Installed::UnverifiedBuild(_)
    ));
    assert!(matches!(
        installed(home, Some(&old)),
        Installed::UnverifiedBuild(_)
    ));
    keep(&old);
    assert!(matches!(installed(home, Some(&old)), Installed::Behind(1)));

    // Only the bundle can say whether the uncommitted files were build inputs.
    let dirty = manifest(&head, "yes", "yes");
    keep(&dirty);
    assert!(matches!(
        installed(home, Some(&dirty)),
        Installed::UnverifiedBuild(_)
    ));
    let docs = manifest(&head, "yes", "no");
    keep(&docs);
    assert!(matches!(installed(home, Some(&docs)), Installed::Current));
    fs::rename(&repo, home.join("removed-worktree")).unwrap();
    keep(&dirty);
    assert!(matches!(
        installed(home, Some(&dirty)),
        Installed::UnverifiedBuild(_)
    ));
}

#[test]
fn installation_comparison_uses_the_build_inputs() {
    let temp = tempfile::tempdir().unwrap();
    let repo = temp.path();
    run(repo, &["init", "-q", "--template="]);
    fs::create_dir(repo.join("src")).unwrap();
    let code = repo.join("src/app.txt");
    fs::write(&code, "old code").unwrap();
    let base = commit(repo, "base");
    fs::write(&code, "fixed code").unwrap();
    let installed = commit(repo, "build commit");
    run(repo, &["switch", "--detach", &base]);
    fs::write(&code, "fixed code").unwrap();
    let squashed = commit(repo, "squash on main");
    assert_ne!(installed, squashed);
    assert!(matches!(
        behind(repo, &installed, &squashed),
        Installed::Current
    ));
    assert!(matches!(
        behind(repo, &base, &squashed),
        Installed::Behind(1)
    ));
    assert!(matches!(
        behind(repo, &installed, &base),
        Installed::Different
    ));

    let host = repo.join("src/crates/host");
    fs::create_dir_all(host.join("src/tests")).unwrap();
    fs::write(host.join("README.md"), "a note").unwrap();
    let docs = commit(repo, "standalone documentation");
    assert!(matches!(
        behind(repo, &squashed, &docs),
        Installed::NonBuildInputs(1)
    ));
    fs::write(host.join("src/tests/read_again.rs"), "test").unwrap();
    fs::write(host.join("src/another_tests.rs"), "another test").unwrap();
    fs::write(repo.join("src/app.test.ts"), "test").unwrap();
    fs::create_dir_all(repo.join(".github/workflows")).unwrap();
    fs::write(repo.join(".github/workflows/check.yml"), "workflow").unwrap();
    let non_build = commit(repo, "standalone tests and workflow configuration");
    assert!(matches!(
        behind(repo, &squashed, &non_build),
        Installed::NonBuildInputs(2)
    ));

    fs::write(repo.join("Cargo.lock"), "# changed build input").unwrap();
    let updated = commit(repo, "dependency change");
    assert!(matches!(
        behind(repo, &non_build, &updated),
        Installed::Behind(1)
    ));
    fs::write(repo.join("src/customize-agent-hud.md"), "embedded help").unwrap();
    let embedded = commit(repo, "embedded text change");
    assert!(matches!(
        behind(repo, &updated, &embedded),
        Installed::Behind(1)
    ));

    run(repo, &["switch", "--detach", &base]);
    fs::write(repo.join("src/branch.txt"), "installed branch only").unwrap();
    let branch = commit(repo, "other build inputs on the installed branch");
    assert!(matches!(
        behind(repo, &branch, &squashed),
        Installed::Diverged
    ));
}
