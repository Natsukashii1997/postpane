// 各工作目录共用编译中间产物（#691、L-104）：本仓库自己的 crate 不能串到别的工作目录。
// 用本仓库真实的 .cargo/config.toml 和包装脚本搭两份小工作区，B 先改、A 后编、再编 B：
// 共用中间产物又没有包装脚本时，B 编出来的是 A 的代码（L-26 重演）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CONFIG = readFileSync(join(ROOT, ".cargo/config.toml"), "utf8");
const WRAPPER = /^rustc-workspace-wrapper\s*=\s*"([^"]+)"/m.exec(CONFIG)?.[1];

test("共用中间产物时一定带着只管本仓库 crate 的包装脚本", () => {
  assert.match(CONFIG, /^build-dir\s*=\s*"\{cargo-cache-home\}\/build\/postpane"/m);
  assert.match(CONFIG, /^target-dir\s*=\s*"target"/m);
  assert.ok(WRAPPER, "缺 rustc-workspace-wrapper：各工作目录会拿到彼此的代码（L-104）");
  assert.ok(!WRAPPER.startsWith("/"), "包装脚本要写相对路径，每个工作目录才解析成不同的路径");
  assert.equal(execFileSync(join(ROOT, WRAPPER), ["echo", "转交"], { encoding: "utf8" }), "转交\n");
});

test("clippy 自带包装程序、顶掉本仓库的脚本，lint 只用本工作目录的 target/", () => {
  const lint = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.lint;
  assert.match(lint, /^CARGO_BUILD_BUILD_DIR=target cargo clippy /);
});

test("CI 把中间产物放回 target/，缓存照旧", () => {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /CARGO_BUILD_BUILD_DIR: \$\{\{ github\.workspace \}\}\/target/);
});

test("B 先改、A 后编，再编 B，B 的程序是 B 的代码", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shared-build-dir-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = join(dir, "A"), b = join(dir, "B");
  mkdirSync(join(a, ".cargo"), { recursive: true });
  mkdirSync(join(a, "w/src"), { recursive: true });
  mkdirSync(join(a, WRAPPER, ".."), { recursive: true });
  writeFileSync(join(a, ".cargo/config.toml"), CONFIG);
  copyFileSync(join(ROOT, WRAPPER), join(a, WRAPPER));
  chmodSync(join(a, WRAPPER), 0o755);
  writeFileSync(join(a, "Cargo.toml"), '[workspace]\nmembers = ["w"]\nresolver = "2"\n');
  writeFileSync(join(a, "w/Cargo.toml"), '[package]\nname = "w"\nversion = "0.1.0"\nedition = "2021"\n');
  writeFileSync(join(a, "w/src/main.rs"), 'fn main() { print!("A"); }\n');
  cpSync(a, b, { recursive: true });
  const changed = join(b, "w/src/main.rs");
  writeFileSync(changed, 'fn main() { print!("B"); }\n');
  const past = new Date(Date.now() - 3_600_000);
  utimesSync(changed, past, past); // B 的改动早于 A 的编译
  const env = { ...process.env, CARGO_BUILD_BUILD_DIR: join(dir, "shared") };
  delete env.CARGO_TARGET_DIR;
  delete env.RUSTC_WORKSPACE_WRAPPER;
  delete env.CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER;
  const run = (cwd) => {
    execFileSync("cargo", ["build", "--quiet", "--offline"], { cwd, env });
    return execFileSync(join(cwd, "target/debug/w"), { encoding: "utf8" });
  };
  assert.equal(run(a), "A");
  assert.equal(run(b), "B");
  assert.equal(run(a), "A");
  // 真的共用了一个中间产物目录（cargo 不认 build-dir 时会各自落进 target/，上面照样输出 A/B）。
  // 共用目录的内部结构随 cargo 版本变（1.99 是 debug/deps/w-<哈希>，1.100 改了），只认路径里「w」后面跟的哈希。
  assert.ok(!existsSync(join(a, "target/debug/deps")), "中间产物不该在 A 自己的 target/ 里");
  const paths = readdirSync(join(dir, "shared"), { recursive: true }).map(String);
  const hashes = new Set(
    paths.flatMap((p) => [...p.matchAll(/(?:^|[/\\])w[-/\\]([0-9a-f]{16})(?![0-9a-f])/g)].map((m) => m[1])),
  );
  assert.ok(hashes.size >= 2, `共用目录里本仓库 crate 应各一份，实际：${[...hashes]}\n${paths.join("\n")}`);
});
