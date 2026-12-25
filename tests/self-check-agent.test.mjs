// self-check-agent.sh 装的每日自检任务。全在临时目录里跑：HOME 是临时的，launchctl 是替身，驿窗是只记参数的假程序，
// 不碰本机正在用的任务和应用。
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sandbox } from "./install-stubs.mjs";

const SH = fileURLToPath(
  new URL("../scripts/self-check-agent.sh", import.meta.url),
);
const LABEL = "app.postpane.self-check";

// $STUB_LAUNCHD 记任务的状态：没有这个文件是没装，loaded 是装着，数字是卸载中、还会被 print 看见几次。
// 和真的一样，bootout 返回时还没卸完，这时 bootstrap 报 5（G-18）
const LAUNCHCTL = `#!/bin/bash
now=$(cat "$STUB_LAUNCHD" 2>/dev/null)
case "$1" in
  bootstrap) [ -z "$now" ] || { echo "Bootstrap failed: 5: Input/output error" >&2; exit 5; }; echo loaded > "$STUB_LAUNCHD" ;;
  bootout) [ "$now" = loaded ] || exit 3; echo 2 > "$STUB_LAUNCHD" ;;
  print) case "$now" in
    loaded) ;;
    "") exit 113 ;;
    1) rm "$STUB_LAUNCHD" ;;
    *) echo $((now - 1)) > "$STUB_LAUNCHD" ;;
  esac ;;
esac
`;

/** 装一次，读回写给 launchd 的任务。 */
function installed() {
  const box = sandbox();
  const launchctl = join(box.bin, "launchctl");
  writeFileSync(launchctl, LAUNCHCTL);
  chmodSync(launchctl, 0o755);
  const state = join(box.dir, "launchd");
  const env = { ...box.env, STUB_LAUNCHD: state };
  const resolved = execFileSync("bash", ["-c", "command -v launchctl"], {
    env,
    encoding: "utf8",
  }).trim();
  assert.equal(resolved, launchctl, "替身没生效，会动到本机真的任务，停");
  const program = join(box.app, "Contents/MacOS/PostPane");
  mkdirSync(dirname(program), { recursive: true });
  writeFileSync(
    program,
    `#!/bin/sh\nprintf '%s\\n' "$@" > "${box.dir}/args.txt"\nexit "\${STUB_EXIT:-0}"\n`,
  );
  chmodSync(program, 0o755);
  const install = () =>
    spawnSync("bash", [SH, "install"], { env, encoding: "utf8" });
  const res = install();
  assert.equal(res.status, 0, res.stdout + res.stderr);
  const plist = join(box.env.HOME, `Library/LaunchAgents/${LABEL}.plist`);
  const job = JSON.parse(
    execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", plist], {
      encoding: "utf8",
    }),
  );
  // 下面会真的跑任务里的命令：指向的不是临时目录里的假程序就停，不把真驿窗拉起来
  assert.ok(job.ProgramArguments.includes(program), "任务指向的不是假驿窗");
  return { box, install, job, state };
}

// launchd 给它起的程序记一条启动规则：系统自带的按签名身份记，自签的驿窗只能按哈希记，换一次包就对不上，
// 第一次启动被系统结束，屏幕上弹「PostPane 意外退出」（L-129）。
test("launchd 起的是系统自带的程序，不是换包时会变的驿窗", () => {
  const { box, job } = installed();
  const [program] = job.ProgramArguments;
  assert.ok(
    !program.startsWith(box.app),
    `launchd 直接起了会被换掉的包：${program}`,
  );
  const { stderr } = spawnSync("/usr/bin/codesign", ["-dv", program], {
    encoding: "utf8",
  });
  assert.match(stderr, /^Platform identifier=/m, `不是系统自带的：${stderr}`);
});

test("照任务里的命令跑一遍：驿窗只收到 --self-check，退出码原样带回", () => {
  const { box, job } = installed();
  const [program, ...args] = job.ProgramArguments;
  for (const code of [0, 7]) {
    const ran = spawnSync(program, args, {
      env: { ...box.env, STUB_EXIT: String(code) },
    });
    assert.equal(ran.status, code);
    assert.equal(
      readFileSync(join(box.dir, "args.txt"), "utf8"),
      "--self-check\n",
    );
  }
});

test("每 5 分钟一次、装上时不马上跑、输出写进自检日志", () => {
  const { box, job } = installed();
  const { ProgramArguments: _, ...rest } = job;
  const log = join(
    box.env.HOME,
    "Library/Application Support/app.postpane.mac/logs/self-check.log",
  );
  assert.deepEqual(rest, {
    Label: LABEL,
    StartInterval: 300,
    RunAtLoad: false,
    ProcessType: "Background",
    StandardOutPath: log,
    StandardErrorPath: log,
  });
});

test("重装：等旧任务卸完再装回，不撞上「Bootstrap failed: 5」（G-18）", () => {
  const { install, state } = installed();
  const again = install();
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.equal(readFileSync(state, "utf8"), "loaded\n");
});
