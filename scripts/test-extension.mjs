// The persistent extension browser must have its own turn on a hosted Mac.
// Keep the other files parallel. test-all still enforces one 600s budget.
// Four lanes (#754): the files mostly wait on real timers (a receipt file
// used about a quarter of its wall time on CPU), and three left the hosted
// Mac about 600s for both groups.
import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function runExtension(run = spawnSync) {
  const files = globSync("src/apps/chrome-extension/test/*.test.mjs").sort();
  const live = "src/apps/chrome-extension/test/chromium.test.mjs";
  const rest = files.filter((file) => file !== live);
  if (!files.includes(live) || !rest.length)
    throw Error("Missing extension tests");

  const test = (...args) =>
    run(process.execPath, ["--test", ...args], { stdio: "inherit" }).status;
  const browser = test(live);
  const others = test("--test-concurrency=4", ...rest);
  return browser === 0 && others === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = runExtension();
