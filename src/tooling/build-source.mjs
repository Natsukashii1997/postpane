import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const SOURCE_FILE = "postpane-build.txt";
const inputs = readFileSync(
  new URL("./postpane-build-inputs.txt", import.meta.url),
  "utf8",
)
  .trim()
  .split(/\r?\n/);

export function buildSource(root) {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const files = git(
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    ...inputs,
  );
  const paths = new TextDecoder("utf-8", { fatal: true })
    .decode(files)
    .split("\0")
    .filter(Boolean);
  const fingerprint = createHash("sha256");
  for (const path of [...new Set(paths)].sort()) {
    const file = join(root, path);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    const kind = !stat
      ? "missing"
      : stat.isFile()
        ? stat.mode & 0o111
          ? "executable"
          : "file"
        : "unsupported";
    if (kind === "unsupported") throw Error(`Unsupported build input: ${path}`);
    fingerprint.update(path).update("\0").update(kind).update("\0");
    if (stat)
      fingerprint.update(
        createHash("sha256").update(readFileSync(file)).digest(),
      );
  }
  const commit = git("rev-parse", "HEAD").toString().trim();
  const diff = (...paths) =>
    git("diff", "--name-only", "--no-ext-diff", "-z", commit, "--", ...paths)
      .length > 0;
  const untracked =
    git("ls-files", "-z", "--others", "--exclude-standard", "--", ...inputs)
      .length > 0;
  // Vite can read ignored local overrides. Mark those builds as unverified without reading their contents.
  const localEnv = [
    ".env",
    ".env.local",
    ".env.production",
    ".env.production.local",
  ].some((name) => existsSync(join(root, "src/apps/desktop", name)));
  const yesNo = (value) => (value ? "yes" : "no");
  return [
    `commit=${commit}`,
    `dirty=${yesNo(diff())}`,
    `inputs_dirty=${yesNo(diff(...inputs) || untracked || localEnv)}`,
    `inputs_sha256=${fingerprint.digest("hex")}`,
    "",
  ].join("\n");
}

// The entire generated directory is bundled. Reject stray files and symlinks before writing or packaging.
export function checkBuildResources(output, expected, complete = false) {
  if (!lstatSync(output).isDirectory())
    throw Error(`Not a bundle resource directory: ${output}`);
  const files = readdirSync(output, { withFileTypes: true });
  for (const file of files) {
    if (!file.isFile() || !expected.includes(file.name))
      throw Error(`Unexpected bundle resource: ${join(output, file.name)}`);
  }
  if (complete && files.length !== expected.length)
    throw Error(`Bundle resources are incomplete: ${output}`);
}
