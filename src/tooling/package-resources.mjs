import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  copyFileSync,
  chmodSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { ancestry, enqueue, tauriBuild } from "./heavy-queue.mjs";
import {
  buildSource,
  checkBuildResources,
  SOURCE_FILE,
} from "./build-source.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const triple = process.env.TAURI_ENV_TARGET_TRIPLE;
const platform = triple?.includes("windows")
  ? "windows"
  : triple?.includes("apple")
    ? "darwin"
    : triple?.includes("linux")
      ? "linux"
      : process.platform === "win32"
        ? "windows"
        : process.platform;
const arch = triple?.startsWith("aarch64")
  ? "arm64"
  : triple?.startsWith("x86_64")
    ? "x64"
    : process.arch;
const extension = platform === "windows" ? ".exe" : "";
const engine = `agent-hud-engine${extension}`;
const mcp = `agent-hud-mcp${extension}`;
const postpaneResources = join(root, "src/apps/desktop/src-tauri/resources");
// A product built on this repository passes its own folder with --out.
const out = process.argv.indexOf("--out");
const output =
  out > 0 && process.argv[out + 1]
    ? resolve(process.argv[out + 1])
    : postpaneResources;
const resources = [engine, mcp, SOURCE_FILE];
const source = join(output, SOURCE_FILE);

function run(exe, args) {
  const result = spawnSync(exe, args, { cwd: root, stdio: "inherit" });
  if (result.status !== 0)
    throw Error(`${exe} failed (${result.status}): ${result.error ?? ""}`);
}

if (process.argv.includes("--verify-source")) {
  checkBuildResources(output, resources, true);
  if (readFileSync(source, "utf8") !== buildSource(root))
    throw Error(
      "PostPane build inputs changed during the build. Rebuild before packaging.",
    );
} else {
  // Keep the build slot through bundling, or release it after a standalone setup.
  const chain = ancestry();
  const build = tauriBuild(chain);
  const done = await enqueue(
    { pid: build ?? process.pid, what: build ? "打包" : "编打包用的程序" },
    { chain },
  );
  mkdirSync(output, { recursive: true });
  if (output === postpaneResources) {
    checkBuildResources(output, resources);
    const manifest = buildSource(root);
    if (!existsSync(source) || readFileSync(source, "utf8") !== manifest)
      writeFileSync(source, manifest);
  }
  const debug = process.env.TAURI_ENV_DEBUG === "true";
  const targetDirectory = process.env.CARGO_TARGET_DIR
    ? resolve(root, process.env.CARGO_TARGET_DIR)
    : join(root, "target");
  run("cargo", [
    "build",
    "-p",
    "agent-hud-engine",
    ...(debug ? [] : ["--release"]),
    ...(triple ? ["--target", triple] : []),
  ]);
  copyFileSync(
    join(
      targetDirectory,
      ...(triple ? [triple] : []),
      debug ? "debug" : "release",
      engine,
    ),
    join(output, engine),
  );
  run(process.env.BUN_EXECUTABLE ?? "bun", [
    "build",
    "--compile",
    `--target=bun-${platform}-${arch}`,
    "src/apps/mcp/src/index.ts",
    "--outfile",
    join(output, mcp),
  ]);
  if (platform !== "windows") {
    chmodSync(join(output, engine), 0o755);
    chmodSync(join(output, mcp), 0o755);
  }
  // Bun's compiled relay needs to be re-signed before macOS can launch it.
  if (platform === "darwin")
    run("codesign", ["--force", "--sign", "-", join(output, mcp)]);
  if (!build) done();
}
