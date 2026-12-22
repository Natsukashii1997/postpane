#!/usr/bin/env node
// `pnpm test`：Rust、前端、MCP、插件、Chrome 插件（两套）、注入页面的脚本依次全跑完再汇总，任何一套失败整体非零退出（L-47）。
// 原来用 `&&` 串起来，前面一套一挂后面的根本不跑，报告里容易当成「只挂了这一套」。
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { enqueue } from "./heavy-queue.mjs";

export const SUITES = [
  ["Rust", "cargo", ["test", "--workspace"], 60 * 60 * 1000],
  ["前端", "pnpm", ["run", "test:ts"], 10 * 60 * 1000],
  ["MCP", "pnpm", ["run", "test:mcp"], 10 * 60 * 1000],
  ["插件", "pnpm", ["run", "test:plugins"], 10 * 60 * 1000],
  // 分两套各算时限：合在一套里，托管 Mac 上两段加起来贴着 600 秒（#763）
  [
    "Chrome 插件（真浏览器）",
    "pnpm",
    ["run", "test:extension:live"],
    10 * 60 * 1000,
  ],
  [
    "Chrome 插件（其余）",
    "pnpm",
    ["run", "test:extension:rest"],
    10 * 60 * 1000,
  ],
  ["注入脚本", "pnpm", ["run", "test:host"], 10 * 60 * 1000],
];

/** 依次跑每一套，前面失败不影响后面；返回各套的退出码（被信号杀掉、起不来的算 1）。 */
export function runSuites(suites, run = spawnSync, stdio = "inherit") {
  return suites.map(([name, command, args, timeout = 10 * 60 * 1000]) => {
    const result = run(command, args, {
      stdio,
      shell: process.platform === "win32",
      timeout,
    });
    const timedOut = result.error?.code === "ETIMEDOUT";
    return { name, status: result.status ?? 1, timedOut };
  });
}

/** 顶掉 .cargo/config.toml 包装脚本的环境变量：设了就会跑到别的工作目录编的代码（#691、L-104）。 */
export function wrapperOverrides(env = process.env) {
  return [
    "RUSTC_WORKSPACE_WRAPPER",
    "CARGO_BUILD_RUSTC_WORKSPACE_WRAPPER",
  ].filter((name) => env[name] !== undefined);
}

export function summary(results) {
  const failed = results.filter((result) => result.status !== 0).length;
  const lines = results.map(({ name, status, timedOut }) => {
    const outcome =
      status === 0
        ? "通过"
        : timedOut
          ? "失败（超时）"
          : `失败（退出码 ${status}）`;
    return `  ${outcome}  ${name}`;
  });
  return {
    failed,
    text: `全量测试汇总：${results.length} 套，失败 ${failed} 套\n${lines.join("\n")}`,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const overrides = wrapperOverrides();
  if (overrides.length) {
    console.error(
      `环境里设了 ${overrides.join("、")}，会顶掉只管本仓库 crate 的包装脚本（L-104），先 unset 再跑。`,
    );
    process.exit(2);
  }
  // L-91：本机同一时刻只跑一份全量测试或打包，别的会话在跑就排队等
  const done = await enqueue({ pid: process.pid, what: "全量测试" });
  const { failed, text } = summary(runSuites(SUITES));
  done();
  console.log(`\n${text}`);
  process.exitCode = failed ? 1 : 0;
}
