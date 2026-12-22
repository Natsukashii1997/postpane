#!/usr/bin/env node
// `pnpm test`：Rust、前端、MCP、插件、Chrome 插件（两套）、注入页面的脚本依次全跑完再汇总，任何一套失败整体非零退出（L-47）。
// 原来用 `&&` 串起来，前面一套一挂后面的根本不跑，报告里容易当成「只挂了这一套」。
import { spawn, spawnSync } from "node:child_process";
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

/** `pid` 和它起的所有下级进程。 */
function tree(pid) {
  const { status, stdout } = spawnSync("ps", ["-Ao", "pid=,ppid="], {
    encoding: "utf8",
  });
  if (status !== 0)
    console.error("列不出进程，只能结束这一套的外层，它起的下级可能还在跑。");
  const rows = (stdout ?? "")
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found = [pid];
  for (const parent of found)
    for (const [child, of] of rows)
      if (of === parent && !found.includes(child)) found.push(child);
  return found;
}

function signal(pid, name) {
  try {
    process.kill(pid, name);
    return true;
  } catch {
    return false; // 已经退了
  }
}

/** 结束 `pid` 和它的下级，都退了才返回；给 2 秒自己收尾，还在的强制结束。 */
async function endTree(pid) {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"]);
    return;
  }
  let pids = tree(pid);
  for (const one of pids) signal(one, "SIGTERM");
  const forceAt = Date.now() + 2000;
  const giveUpAt = forceAt + 10_000;
  let forced = false;
  while (pids.some((one) => signal(one, 0)) && Date.now() < giveUpAt) {
    if (!forced && Date.now() >= forceAt) {
      forced = true;
      // 收尾的 2 秒里它可能又起了新的：名单重取一次，已经退了的不再管
      const left = pids.filter((one) => signal(one, 0));
      pids = [...new Set(left.flatMap(tree))];
      for (const one of pids) signal(one, "SIGKILL");
    }
    await new Promise((wake) => setTimeout(wake, 50));
  }
}

/** 跑一套；到了时限连同下级进程一起结束，不留着和后一套抢机器（#763）。 */
function runSuite([name, command, args, timeout = 10 * 60 * 1000], stdio) {
  return new Promise((done) => {
    let timedOut = false;
    let ended;
    const child = spawn(command, args, {
      stdio,
      shell: process.platform === "win32",
    });
    const timer = setTimeout(() => {
      timedOut = true;
      ended = endTree(child.pid);
    }, timeout);
    const finish = async (status) => {
      clearTimeout(timer);
      await ended;
      done({ name, status: timedOut ? 1 : (status ?? 1), timedOut });
    };
    child.on("error", () => finish(1));
    child.on("exit", finish);
  });
}

/** 依次跑每一套，前面失败不影响后面；返回各套的退出码（被信号杀掉、起不来的算 1）。 */
export async function runSuites(suites, stdio = "inherit") {
  const results = [];
  for (const suite of suites) results.push(await runSuite(suite, stdio));
  return results;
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
  const { failed, text } = summary(await runSuites(SUITES));
  done();
  console.log(`\n${text}`);
  process.exitCode = failed ? 1 : 0;
}
