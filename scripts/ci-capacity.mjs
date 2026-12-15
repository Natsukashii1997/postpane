// GitHub 有时把整次运行记为 failure，没分到机器的 job 却记为 cancelled。
// 两条官方说明缺一则保留原结果。这里不从测试输出或 PR 正文判定原因。
export function unassigned(job, annotations) {
  return (
    job.name === "check" &&
    job.status === "completed" &&
    job.conclusion === "cancelled" &&
    job.labels?.length === 1 &&
    ["macos-15-intel", "macos-latest"].includes(job.labels[0]) &&
    job.runner_id === 0 &&
    job.runner_name === "" &&
    Array.isArray(job.steps) &&
    job.steps.length === 0 &&
    Array.isArray(annotations) &&
    annotations.some(
      (a) =>
        a.annotation_level === "failure" &&
        a.message ===
          "The job was not acquired by Runner of type hosted even after multiple attempts",
    ) &&
    annotations.some(
      (a) =>
        a.annotation_level === "notice" &&
        a.message.startsWith(
          "Due to capacity constraints, jobs targeting macOS ",
        ),
    )
  );
}

export const repository = "Natsukashii1997/postpane";

function initialFailure(run, id) {
  return (
    run.id === id &&
    run.run_attempt === 1 &&
    run.status === "completed" &&
    run.conclusion === "failure" &&
    run.path === ".github/workflows/ci.yml" &&
    run.head_repository?.full_name === repository &&
    /^[a-f0-9]{40}$/.test(run.head_sha)
  );
}

async function isCurrent(run, read) {
  if (run.event === "push" && run.head_branch === "main") {
    const ref = await read("git/ref/heads/main");
    return ref.object?.sha === run.head_sha;
  }
  if (run.event !== "pull_request" || run.pull_requests?.length !== 1)
    return false;
  const number = run.pull_requests[0].number;
  if (!Number.isSafeInteger(number) || number < 1) return false;
  const pr = await read(`pulls/${number}`);
  return (
    pr.state === "open" &&
    pr.base?.repo?.full_name === repository &&
    pr.base.ref === "main" &&
    pr.head?.repo?.full_name === repository &&
    pr.head.ref === run.head_branch &&
    pr.head.sha === run.head_sha
  );
}

// 只读原始 attempt 的记录。观察到尝试号、分支或任务集合变化就停。
export async function mayRetry(id, read) {
  if (!Number.isSafeInteger(id) || id < 1) return false;
  const path = `actions/runs/${id}`;
  const run = await read(path);
  if (!initialFailure(run, id)) return false;
  const { total_count, jobs } = await read(`${path}/attempts/1/jobs`);
  if (
    total_count !== 2 ||
    jobs?.length !== 2 ||
    !jobs.every(
      (job) =>
        job.run_id === id &&
        job.run_attempt === 1 &&
        job.head_sha === run.head_sha &&
        job.status === "completed",
    )
  )
    return false;
  if (
    !jobs.some(
      (job) => job.name === "preflight" && job.conclusion === "success",
    )
  )
    return false;
  const mac = jobs.find((job) => job.name === "check");
  if (
    !Number.isSafeInteger(mac?.id) ||
    mac.id < 1 ||
    mac.conclusion !== "cancelled"
  )
    return false;
  if (!unassigned(mac, await read(`check-runs/${mac.id}/annotations`)))
    return false;
  if (!(await isCurrent(run, read))) return false;
  const latest = await read(path);
  return initialFailure(latest, id) && latest.head_sha === run.head_sha;
}
