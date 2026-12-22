// `pnpm test` 每套都跑完再汇总（L-47）：原来 `&&` 串联，前面一套挂了后面的不跑，容易当成「只挂了这一套」。
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SUITES, runSuites, summary, wrapperOverrides } from "../src/tooling/test-all.mjs";

test("pnpm test 走汇总脚本，原来 && 串的五套加上注入脚本（#419），Chrome 插件分两套（#763）", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(pkg.scripts.test, "node src/tooling/test-all.mjs");
  assert.deepEqual(
    SUITES.map(([, command, args]) => [command, ...args].join(" ")),
    [
      "cargo test --workspace",
      "pnpm run test:ts",
      "pnpm run test:mcp",
      "pnpm run test:plugins",
      "pnpm run test:extension:live",
      "pnpm run test:extension:rest",
      "pnpm run test:host",
    ],
  );
  for (const [, command, args] of SUITES)
    if (command === "pnpm") assert.ok(pkg.scripts[args[1]], args[1]);
});

test("前面一套失败，后面的照跑；汇总写清哪套挂了，整体算失败", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "test-all-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ran = join(dir, "ran");
  const results = await runSuites(
    [
      ["甲", process.execPath, ["-e", "process.exit(3)"]],
      [
        "乙",
        process.execPath,
        ["-e", `require("fs").writeFileSync(${JSON.stringify(ran)}, "")`],
      ],
    ],
    "ignore",
  );
  assert.deepEqual(results, [
    { name: "甲", status: 3, timedOut: false },
    { name: "乙", status: 0, timedOut: false },
  ]);
  assert.ok(existsSync(ran), "第一套失败后第二套也跑了");
  const { failed, text } = summary(results);
  assert.equal(failed, 1);
  assert.match(text, /失败（退出码 3）\s+甲/);
  assert.match(text, /通过\s+乙/);
  assert.equal(summary([{ name: "丙", status: 0, timedOut: false }]).failed, 0);
});

test("一套测试超时后记失败并继续运行后续套，汇总写明超时", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "test-all-timeout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ran = join(dir, "ran");
  const results = await runSuites(
    [
      ["卡住的一套", process.execPath, ["-e", "setInterval(() => {}, 1000)"], 50],
      ["后续一套", process.execPath, ["-e", `require("fs").writeFileSync(${JSON.stringify(ran)}, "")`], 1000],
    ],
    "ignore",
  );
  assert.deepEqual(results, [
    { name: "卡住的一套", status: 1, timedOut: true },
    { name: "后续一套", status: 0, timedOut: false },
  ]);
  assert.ok(existsSync(ran), "超时后后续套也跑了");
  const { failed, text } = summary(results);
  assert.equal(failed, 1);
  assert.match(text, /失败（超时）\s+卡住的一套/);
  assert.match(text, /通过\s+后续一套/);
});

test("超时的一套连同它起的下级进程都退了，才轮到后一套（#763 审查）", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "test-all-tree-"));
  const pid = join(dir, "pid");
  // 时限留足 8 秒给它起来（G-30）；下级进程收到 SIGTERM 也不走，和 `pnpm run` 被杀后还在跑的测试一样
  const inner = `process.on("SIGTERM", () => {});
    require("fs").writeFileSync(${JSON.stringify(pid)}, String(process.pid));
    setInterval(() => {}, 1000);`;
  const outer = `require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(inner)}], { stdio: "ignore" });
    setInterval(() => {}, 1000);`;
  t.after(() => {
    try {
      process.kill(Number(readFileSync(pid, "utf8")), "SIGKILL");
    } catch {
      // 已经退了
    }
    rmSync(dir, { recursive: true, force: true });
  });
  const after = `let alive = true;
    try { process.kill(Number(require("fs").readFileSync(${JSON.stringify(pid)}, "utf8")), 0); }
    catch (error) { alive = error.code !== "ESRCH"; }
    process.exit(alive ? 7 : 0);`;
  const results = await runSuites(
    [
      ["带下级的一套", process.execPath, ["-e", outer], 8000],
      ["后续一套", process.execPath, ["-e", after]],
    ],
    "ignore",
  );
  assert.deepEqual(results, [
    { name: "带下级的一套", status: 1, timedOut: true },
    { name: "后续一套", status: 0, timedOut: false },
  ]);
});

test("被信号杀掉的一套记失败；超时后自己以 0 退出的也记失败（#764 审查 P2-01）", async () => {
  const killed = `process.kill(process.pid, "SIGKILL"); setInterval(() => {}, 1000);`;
  // 时限留足 8 秒给它装好信号处理（G-30）
  const polite = `process.on("SIGTERM", () => process.exit(0)); setInterval(() => {}, 1000);`;
  assert.deepEqual(
    await runSuites(
      [
        ["被杀的一套", process.execPath, ["-e", killed]],
        ["超时后退 0 的一套", process.execPath, ["-e", polite], 8000],
      ],
      "ignore",
    ),
    [
      { name: "被杀的一套", status: 1, timedOut: false },
      { name: "超时后退 0 的一套", status: 1, timedOut: true },
    ],
  );
});

test("一套的命令起不来记失败，后面的照跑", async () => {
  assert.deepEqual(
    await runSuites(
      [
        ["没有的命令", "postpane-no-such-command", []],
        ["后续一套", process.execPath, ["-e", ""]],
      ],
      "ignore",
    ),
    [
      { name: "没有的命令", status: 1, timedOut: false },
      { name: "后续一套", status: 0, timedOut: false },
    ],
  );
});

test("顶掉包装脚本的两个环境变量都认得出来（#691、L-104）", () => {
  assert.deepEqual(wrapperOverrides({}), []);
  assert.deepEqual(wrapperOverrides({ RUSTC_WORKSPACE_WRAPPER: "clippy-driver" }), ["RUSTC_WORKSPACE_WRAPPER"]);
  assert.deepEqual(
    wrapperOverrides({ CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER: "" }),
    ["CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER"],
  );
});
