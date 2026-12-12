// 备环境脚本（L-34、E-13、#691）：先装依赖、再生成打包资源；不再接受共用构建目录（L-104）。
// 在临时 git 仓库里跑：pnpm 和 package-resources 都是替身，只记下自己什么时候被调、看到的构建目录。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SH = fileURLToPath(new URL("../scripts/setup-worktree.sh", import.meta.url));

function box(t) {
  const dir = mkdtempSync(join(tmpdir(), "setup-worktree-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo"), bin = join(dir, "bin"), log = join(dir, "calls.log");
  mkdirSync(join(repo, "scripts"), { recursive: true });
  mkdirSync(join(repo, "src/tooling"), { recursive: true });
  mkdirSync(bin);
  execFileSync("git", ["init", "-q", repo]);
  copyFileSync(SH, join(repo, "scripts/setup-worktree.sh"));
  writeFileSync(
    join(repo, "src/tooling/package-resources.mjs"),
    `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(log)}, "resources " + (process.env.CARGO_TARGET_DIR ?? "-") + "\\n");\n`,
  );
  writeFileSync(
    join(bin, "pnpm"),
    `#!/bin/sh\necho "pnpm $* \${CARGO_TARGET_DIR:--}" >> ${JSON.stringify(log)}\n`,
  );
  chmodSync(join(bin, "pnpm"), 0o755);
  const { CARGO_TARGET_DIR: _, ...env } = process.env;
  const run = (args, extra = {}) =>
    spawnSync("bash", ["scripts/setup-worktree.sh", ...args], {
      cwd: repo,
      encoding: "utf8",
      env: { ...env, HOME: dir, PATH: `${bin}:${process.env.PATH}`, ...extra },
    });
  const calls = () => readFileSync(log, "utf8").trim().split("\n");
  const ran = () => existsSync(log);
  return { run, calls, ran };
}

test("不给参数：用本 worktree 自己的 target，先装依赖、再生成资源", (t) => {
  const own = box(t);
  const res = own.run([]);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(own.calls(), ["pnpm install --frozen-lockfile -", "resources -"]);
});

test("给了共用构建目录参数就拒绝，什么都不跑（#691、L-104）", (t) => {
  const { run, ran } = box(t);
  for (const arg of ["/shared/target", "target-shared"]) {
    const res = run([arg]);
    assert.equal(res.status, 2);
    assert.match(res.stderr, /L-104/);
  }
  assert.equal(ran(), false);
});

test("环境里设了 CARGO_TARGET_DIR 就拒绝，什么都不跑（#691、L-104）", (t) => {
  const { run, ran } = box(t);
  const res = run([], { CARGO_TARGET_DIR: "/from/env" });
  assert.equal(res.status, 2);
  assert.match(res.stderr, /unset CARGO_TARGET_DIR/);
  assert.equal(ran(), false);
});
