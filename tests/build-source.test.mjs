import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildSource,
  checkBuildResources,
  SOURCE_FILE,
} from "../src/tooling/build-source.mjs";

test("build provenance fingerprints the build-time files, independently of later Git changes", (t) => {
  const root = mkdtempSync(join(tmpdir(), "postpane-build-source-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "--template=");
  mkdirSync(join(root, "src"));
  const app = join(root, "src/app.rs");
  const readme = join(root, "src/README.md");
  writeFileSync(app, "source A");
  writeFileSync(readme, "documentation");
  const commit = () => {
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-qm",
      "build files",
    );
  };
  commit();
  const source = () =>
    Object.fromEntries(
      buildSource(root)
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
  const clean = source();
  assert.equal(clean.commit, git("rev-parse", "HEAD"));
  assert.equal(clean.dirty, "no");
  assert.equal(clean.inputs_dirty, "no");

  writeFileSync(readme, "local doc edits");
  assert.deepEqual(source(), { ...clean, dirty: "yes" });
  writeFileSync(app, "source B");
  const dirty = source();
  assert.equal(dirty.inputs_dirty, "yes");
  assert.notEqual(dirty.inputs_sha256, clean.inputs_sha256);
  commit();
  assert.deepEqual(source(), {
    ...dirty,
    commit: git("rev-parse", "HEAD"),
    dirty: "no",
    inputs_dirty: "no",
  });
  writeFileSync(join(root, "src/local.rs"), "untracked build input");
  assert.equal(source().inputs_dirty, "yes");
  assert.notEqual(source().inputs_sha256, dirty.inputs_sha256);
});

test("the generated resource directory rejects leftover or missing files", (t) => {
  const output = mkdtempSync(join(tmpdir(), "postpane-bundle-resources-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const names = ["agent-hud-engine", "agent-hud-mcp", SOURCE_FILE];
  checkBuildResources(output, names);
  assert.throws(() => checkBuildResources(output, names, true), /incomplete/);
  for (const name of names) writeFileSync(join(output, name), "generated");
  checkBuildResources(output, names, true);
  writeFileSync(join(output, "leftover"), "old resource");
  assert.throws(
    () => checkBuildResources(output, names, true),
    /Unexpected bundle resource/,
  );
});
