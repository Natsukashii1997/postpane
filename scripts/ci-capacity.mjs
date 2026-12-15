// GitHub 有时把整次运行记为 failure，没分到机器的 job 却记为 cancelled。
// 两条官方说明缺一则保留原结果。这里不从测试输出或 PR 正文判定原因。
export function unassigned(job, annotations) {
  if (!Array.isArray(annotations)) return false;
  const notices = annotations.filter(
    (a) =>
      a?.annotation_level === "notice" &&
      a.message?.startsWith(
        "Due to capacity constraints, jobs targeting macOS ",
      ),
  );
  const label = job.labels?.[0];
  const arch =
    label === "macos-latest"
      ? "arm64"
      : label === "macos-15-intel"
        ? "Intel"
        : null;
  return (
    job.name === "check" &&
    job.status === "completed" &&
    job.conclusion === "cancelled" &&
    Array.isArray(job.labels) &&
    job.labels.length === 1 &&
    arch !== null &&
    job.runner_id === 0 &&
    job.runner_name === "" &&
    Array.isArray(job.steps) &&
    job.steps.length === 0 &&
    annotations.some(
      (a) =>
        a?.annotation_level === "failure" &&
        a.message ===
          "The job was not acquired by Runner of type hosted even after multiple attempts",
    ) &&
    notices.length === 1 &&
    notices[0].message ===
      `Due to capacity constraints, jobs targeting macOS ${arch} runners may experience longer queue times.`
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
  const { number, base } = run.pull_requests[0];
  if (
    !Number.isSafeInteger(number) ||
    number < 1 ||
    !/^[a-f0-9]{40}$/.test(base?.sha)
  )
    return false;
  const pr = await read(`pulls/${number}`);
  return (
    pr.state === "open" &&
    pr.base?.repo?.full_name === repository &&
    pr.base.ref === "main" &&
    pr.base.sha === base.sha &&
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
  // Compare with the original target (including the original PR base)
  // again as the last read before requesting a rerun.
  return (
    initialFailure(latest, id) &&
    latest.head_sha === run.head_sha &&
    latest.event === run.event &&
    latest.head_branch === run.head_branch &&
    (run.event !== "pull_request" ||
      (latest.pull_requests?.length === 1 &&
        latest.pull_requests[0]?.number === run.pull_requests[0].number &&
        latest.pull_requests[0].base?.sha === run.pull_requests[0].base.sha)) &&
    (await isCurrent(run, read))
  );
}

// 整次重跑，Linux 和 Mac 都从头执行。写请求超时也只回读，不再发第二次。
export async function recover(
  id,
  read,
  request,
  wait = () => new Promise((resolve) => setTimeout(resolve, 3000)),
) {
  if (!(await mayRetry(id, read))) return false;
  const path = `actions/runs/${id}`;
  let uncertain;
  try {
    await request(`${path}/rerun`);
  } catch (error) {
    uncertain = error;
  }
  for (let i = 0; i < 6; i++) {
    if (i) await wait();
    const result = await read(path);
    if (result.id === id && result.run_attempt === 2) return true;
  }
  throw uncertain ?? Error("GitHub 未确认第二次检查，不再重试");
}

export async function runRecovery(id) {
  const { GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  if (GITHUB_REPOSITORY !== repository || !GH_TOKEN)
    throw Error("仅供本仓恢复任务使用");
  const api = async (path, method = "GET") => {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/${path}`,
      {
        method,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          Authorization: `Bearer ${GH_TOKEN}`,
          Accept: "application/vnd.github+json",
        },
      },
    );
    if (!response.ok)
      throw Error(`GitHub ${method} 请求失败，HTTP ${response.status}`);
    if (method === "GET") return response.json();
  };
  const started = await recover(id, api, (path) => api(path, "POST"));
  console.log(
    `ci #${id}：${started ? "已确认第二次检查" : "不符合容量故障恢复条件，保留原结果"}`,
  );
}
