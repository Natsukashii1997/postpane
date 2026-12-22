import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = (name) =>
  readFileSync(
    new URL(`../.github/workflows/${name}.yml`, import.meta.url),
    "utf8",
  );
const ci = workflow("ci");
const [early, mac] = ci.split("\n  check:\n");

test("Linux checks early, check still requires the complete macOS suite", () => {
  assert.match(early, /preflight:\s+runs-on: ubuntu-latest/);
  for (const command of [
    "pnpm install --frozen-lockfile",
    "pnpm run typecheck",
    "pnpm run build",
    "pnpm run test:plugins",
    "pnpm run test:host",
  ]) {
    assert.ok(early.includes(`- run: ${command}\n`), command);
  }
  assert.match(
    mac,
    /needs: preflight\s+if: \$\{\{ !cancelled\(\) \|\| needs\.preflight\.result == 'cancelled' \}\}/,
  );
  assert.match(mac, /needs\.preflight\.result != 'success' && 'ubuntu-latest'/);
  assert.match(
    mac,
    /if: .*needs\.preflight\.result != 'success'.*\n +run: exit 1/,
  );
  assert.match(
    mac,
    /github\.run_attempt == '1' && 'macos-latest' \|\| 'macos-15-intel'/,
  );
  assert.match(mac, /node \.agent-kit\/git-hooks\/check-rules\.mjs \./);
  for (const command of [
    "bash scripts/setup-worktree.sh",
    "pnpm exec playwright install chromium",
    "node --test tests/*.test.mjs",
    "pnpm run check",
    "pnpm test",
  ]) {
    assert.ok(mac.includes(`- run: ${command}\n`), command);
  }
  assert.doesNotMatch(
    ci,
    /continue-on-error|paths-ignore|actions: write|\b(?:large|xlarge)\b/,
  );
  assert.match(ci, /permissions:\s+contents: read/);
});

const capacity = [
  {
    annotation_level: "failure",
    message:
      "The job was not acquired by Runner of type hosted even after multiple attempts",
  },
  {
    annotation_level: "notice",
    message:
      "Due to capacity constraints, jobs targeting macOS Intel runners may experience longer queue times.",
  },
];

const run = {
  id: 23,
  run_attempt: 1,
  status: "completed",
  conclusion: "failure",
  event: "push",
  head_branch: "main",
  head_sha: "a".repeat(40),
  path: ".github/workflows/ci.yml",
  head_repository: { full_name: "Natsukashii1997/postpane" },
};
const common = {
  run_id: run.id,
  run_attempt: 1,
  head_sha: run.head_sha,
  status: "completed",
};
const linux = { ...common, id: 41, name: "preflight", conclusion: "success" };
const macJob = {
  ...common,
  id: 42,
  name: "check",
  conclusion: "cancelled",
  labels: ["macos-15-intel"],
  runner_id: 0,
  runner_name: "",
  steps: [],
};

test("only a recorded capacity failure with no Mac and no steps qualifies", async () => {
  const { unassigned } = await import("../scripts/ci-capacity.mjs");
  assert.equal(unassigned(macJob, capacity), true);
  const arm = { ...macJob, labels: ["macos-latest"] };
  const armNotice = [
    capacity[0],
    { ...capacity[1], message: capacity[1].message.replace("Intel", "arm64") },
  ];
  assert.equal(unassigned(arm, armNotice), true);
  assert.equal(unassigned(arm, capacity), false);
  assert.equal(unassigned(macJob, armNotice), false);
  assert.equal(unassigned(arm, [...armNotice, capacity[1]]), false);
  assert.equal(
    unassigned(arm, [
      capacity[0],
      { ...armNotice[1], message: armNotice[1].message + " unknown" },
    ]),
    false,
  );
  for (const change of [
    { runner_id: 71 },
    { runner_name: "hosted" },
    { steps: [{ conclusion: "failure" }] },
    { steps: null },
    { labels: ["ubuntu-latest"] },
    { labels: ["macos-large"] },
    { status: "queued" },
    { conclusion: "failure" },
    { name: "other" },
  ])
    assert.equal(unassigned({ ...macJob, ...change }, capacity), false);
  for (const messages of [
    [],
    capacity.slice(0, 1),
    capacity.slice(1),
    [{ message: "cancelled by user" }],
  ]) {
    assert.equal(unassigned(macJob, messages), false);
  }
});

const { full_name: repo } = run.head_repository;
const pr = {
  ...run,
  event: "pull_request",
  head_branch: "topic",
  pull_requests: [{ number: 53, base: { sha: "b".repeat(40) } }],
};
const current = {
  state: "open",
  head: { ref: "topic", sha: run.head_sha, repo: run.head_repository },
  base: { ref: "main", sha: "b".repeat(40), repo: run.head_repository },
};
const jobList = { total_count: 2, jobs: [linux, macJob] };

function api({
  first = run,
  jobs = jobList,
  notes = capacity,
  pull = current,
  main = run.head_sha,
  final = first,
} = {}) {
  let reads = 0;
  return async (path) => {
    switch (path) {
      case "actions/runs/23":
        return reads++ === 0 ? first : final;
      case "actions/runs/23/attempts/1/jobs":
        return jobs;
      case "check-runs/42/annotations":
        return notes;
      case "pulls/53":
        return pull;
      case "git/ref/heads/main":
        return { object: { sha: main } };
      default:
        throw Error("unexpected API path: " + path);
    }
  };
}

test("one capacity retry is eligible for the latest main commit and the current same-repo PR only", async () => {
  const { mayRetry } = await import("../scripts/ci-capacity.mjs");
  assert.equal(await mayRetry(run.id, api()), true);
  assert.equal(await mayRetry(run.id, api({ first: pr })), true);
  for (const fields of [
    { conclusion: "cancelled" },
    { status: "in_progress" },
    { run_attempt: 2 },
    { id: 45 },
    { head_repository: { full_name: repo + "-fork" } },
    { head_branch: "other" },
    { event: "workflow_dispatch" },
    { path: ".github/workflows/other.yml" },
    { event: "pull_request", pull_requests: [] },
    { head_sha: "" },
  ])
    assert.equal(
      await mayRetry(run.id, api({ first: { ...run, ...fields } })),
      false,
    );
  assert.equal(await mayRetry(run.id, api({ main: "c".repeat(40) })), false);
  for (const fields of [
    { state: "closed" },
    { head: { ...current.head, sha: "new" } },
    { head: { ...current.head, ref: "other" } },
    { base: { ...current.base, ref: "other" } },
  ])
    assert.equal(
      await mayRetry(
        run.id,
        api({ first: pr, pull: { ...current, ...fields } }),
      ),
      false,
    );
});

test("a PR needs the same known base SHA as the failed run", async () => {
  const { mayRetry } = await import("../scripts/ci-capacity.mjs");
  for (const sha of ["c".repeat(40), undefined, ""]) {
    const pull = { ...current, base: { ...current.base, sha } };
    assert.equal(await mayRetry(run.id, api({ first: pr, pull })), false);
    const first = { ...pr, pull_requests: [{ number: 53, base: { sha } }] };
    assert.equal(await mayRetry(run.id, api({ first })), false);
  }
});

test("recheck the live ref after the last run lookup, no write if the target moved", async () => {
  const { recover } = await import("../scripts/ci-capacity.mjs");
  for (const [first, ref, changed] of [
    [run, "git/ref/heads/main", { object: { sha: "d".repeat(40) } }],
    [
      pr,
      "pulls/53",
      { ...current, base: { ...current.base, sha: "d".repeat(40) } },
    ],
    [
      pr,
      "pulls/53",
      { ...current, head: { ...current.head, sha: "e".repeat(40) } },
    ],
    [pr, "pulls/53", { ...current, state: "closed" }],
  ]) {
    const source = api({ first });
    const refs = [];
    let writes = 0;
    const read = async (path) => {
      if (path === "actions/runs/23" || path === ref) refs.push(path);
      if (path === ref && refs.length > 2) return changed;
      return source(path);
    };
    assert.equal(
      await recover(
        23,
        read,
        async () => {
          writes++;
        },
        async () => {},
      ),
      false,
    );
    assert.equal(writes, 0);
    assert.deepEqual(refs, ["actions/runs/23", ref, "actions/runs/23", ref]);
  }
});

test("no retry on real failures, stale evidence, partial results or another retry in flight", async () => {
  const { mayRetry } = await import("../scripts/ci-capacity.mjs");
  for (const input of [
    { notes: [] },
    { jobs: { ...jobList, total_count: 3 } },
    {
      jobs: { ...jobList, jobs: [{ ...linux, conclusion: "failure" }, macJob] },
    },
    { jobs: { ...jobList, jobs: [linux, { ...macJob, head_sha: "old" }] } },
    {
      jobs: {
        ...jobList,
        jobs: [linux, { ...macJob, steps: [{ conclusion: "failure" }] }],
      },
    },
    { jobs: { ...jobList, jobs: [linux, { ...macJob, run_attempt: 2 }] } },
    { first: pr, final: { ...pr, pull_requests: [] } },
    {
      first: pr,
      final: {
        ...pr,
        pull_requests: [{ number: 53, base: { sha: "f".repeat(40) } }],
      },
    },
    { final: { ...run, run_attempt: 2 } },
    { final: { ...run, status: "queued" } },
  ])
    assert.equal(await mayRetry(run.id, api(input)), false);
  await assert.rejects(
    mayRetry(run.id, async () => {
      throw Error("offline");
    }),
    /offline/,
  );
});

test("only the recovery job can request a rerun and it reads trusted main code", () => {
  const recovery = workflow("ci-recovery");
  assert.match(
    recovery,
    /workflow_run:\s+workflows: \[ci\]\s+types: \[completed\]/,
  );
  assert.match(recovery, /permissions: \{\}/);
  assert.match(recovery, /actions: write/);
  assert.match(recovery, /ref: \$\{\{ github\.workflow_sha \}\}/);
  assert.match(recovery, /persist-credentials: false/);
  assert.doesNotMatch(
    recovery,
    /pull_request_target|download-artifact|head_sha|contents: write|npm install/,
  );
  assert.equal(recovery.match(/uses:/g).length, 1);
});

test("recovery requests exactly one full rerun and checks GitHub accepted it", async () => {
  const { recover } = await import("../scripts/ci-capacity.mjs");
  const calls = [];
  const post = async (path) => {
    calls.push(path);
  };
  assert.equal(await recover(23, api({ notes: [] }), post), false);
  assert.deepEqual(calls, []);
  let started = false;
  const read = api();
  const currentRun = async (path) =>
    started ? { ...run, run_attempt: 2, status: "queued" } : read(path);
  assert.equal(
    await recover(23, currentRun, async (path) => {
      started = true;
      await post(path);
    }),
    true,
  );
  assert.deepEqual(calls, ["actions/runs/23/rerun"]);
  let writes = 0;
  await assert.rejects(
    recover(
      23,
      api(),
      async () => {
        writes++;
        throw Error("timeout");
      },
      async () => {},
    ),
  );
  assert.equal(writes, 1);
  await assert.rejects(
    recover(
      23,
      api(),
      async () => {
        writes++;
      },
      async () => {},
    ),
  );
  assert.equal(writes, 2);
});

test("when a write times out but GitHub advances the attempt, read back instead of resubmitting", async () => {
  const { recover } = await import("../scripts/ci-capacity.mjs");
  let sent = 0;
  let checks = 0;
  const first = api();
  const read = async (path) => {
    if (!sent) return first(path);
    assert.equal(path, "actions/runs/23");
    return { ...run, run_attempt: ++checks === 1 ? 1 : 2 };
  };
  assert.equal(
    await recover(
      23,
      read,
      async () => {
        sent++;
        throw Error("timeout");
      },
      async () => {},
    ),
    true,
  );
  assert.equal(sent, 1);
  assert.equal(checks, 2);
});

test("the live extension has its own turn and its own time limit; every file runs in exactly one suite", async () => {
  const { globSync } = await import("node:fs");
  const { SUITES } = await import("../src/tooling/test-all.mjs");
  const { runExtension } = await import("../scripts/test-extension.mjs");
  const { scripts } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url)),
  );
  assert.equal(scripts["test:extension"], "node scripts/test-extension.mjs");
  const suites = SUITES.filter(([, , args]) =>
    args[1].startsWith("test:extension"),
  );
  assert.deepEqual(
    suites.map(([, , args, limit]) => [scripts[args[1]], limit]),
    [
      ["node scripts/test-extension.mjs live", 600000],
      ["node scripts/test-extension.mjs rest", 600000],
    ],
  );
  const ran = suites.map(([, , args]) => {
    const files = [];
    const group = scripts[args[1]].split(" ").at(-1);
    for (const status of [0, 1, null])
      assert.equal(
        runExtension(() => ({ status }), group),
        status === 0 ? 0 : 1,
      );
    runExtension((_, given) => {
      // Any other option could leave tests of a file out (#763 review).
      assert.deepEqual(
        given.filter((arg) => arg.startsWith("--")),
        group === "live" ? ["--test"] : ["--test", "--test-concurrency=4"],
      );
      files.push(...given.filter((arg) => !arg.startsWith("--")));
      return { status: 0 };
    }, group);
    return files;
  });
  assert.deepEqual(ran[0], [
    "src/apps/chrome-extension/test/chromium.test.mjs",
  ]);
  assert.deepEqual(
    ran.flat().sort(),
    globSync("src/apps/chrome-extension/test/*.test.mjs").sort(),
  );
  assert.throws(() => runExtension(() => ({ status: 0 }), "typo"));
});

test("the command takes the group from its first argument", () => {
  const { status, stderr } = spawnSync(
    process.execPath,
    ["scripts/test-extension.mjs", "typo"],
    { encoding: "utf8", timeout: 20000 },
  );
  assert.equal(status, 1);
  assert.match(stderr, /Unknown extension test group: typo/);
});

test("run all extension files even on a failure, and never hide either group's failure", async () => {
  const { globSync } = await import("node:fs");
  const { runExtension } = await import("../scripts/test-extension.mjs");
  const files = globSync("src/apps/chrome-extension/test/*.test.mjs").sort();
  const chromium = "src/apps/chrome-extension/test/chromium.test.mjs";
  for (const [first, rest, expected] of [
    [0, 0, 0],
    [1, 0, 1],
    [0, 1, 1],
    [null, 0, 1],
    [0, null, 1],
  ]) {
    const batches = [];
    const result = runExtension((command, args) => {
      assert.equal(command, process.execPath);
      assert.equal(args[0], "--test");
      batches.push(args);
      return { status: batches.length === 1 ? first : rest };
    });
    assert.deepEqual(batches, [
      ["--test", chromium],
      [
        "--test",
        "--test-concurrency=4",
        ...files.filter((f) => f !== chromium),
      ],
    ]);
    assert.equal(result, expected);
  }
});
