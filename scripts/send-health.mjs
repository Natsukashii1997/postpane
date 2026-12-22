// Local diagnostic only. Read the two bounded files and emit aggregates.
// No access to handoffs, prompt text, conversation IDs or credentials.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

function range(values) {
  values.sort((a, b) => a - b);
  const pick = (p) => values[Math.ceil(p * values.length) - 1] ?? null;
  return {
    count: values.length,
    p50: pick(0.5),
    p95: pick(0.95),
    max: pick(1),
  };
}

export function summarize(events) {
  const groups = new Map();
  for (const e of events) {
    if (!Number.isSafeInteger(e?.serial) || !["send", "open"].includes(e.kind))
      continue;
    const key = e.kind + e.serial;
    const phases = groups.get(key) ?? new Map();
    if (!phases.has(e.phase)) phases.set(e.phase, e);
    groups.set(key, phases);
  }
  const result = {
    requests: 0,
    confirmed: 0,
    recovered: 0,
    unsent: 0,
    uncertain: 0,
    incomplete: 0,
    withoutWebTiming: 0,
  };
  const sends = [],
    web = [];
  for (const phases of groups.values()) {
    if (!phases.has("host-posted")) continue;
    result.requests++;
    const finals = ["confirmed", "unsent", "uncertain"].filter((p) =>
      phases.has(p),
    );
    if (finals.length !== 1) {
      result.incomplete++;
      continue;
    }
    result[finals[0]]++;
    if (!phases.has("confirmed")) continue;
    if (phases.has("recovered")) result.recovered++;
    const elapsed = phases.get("confirmed").elapsedMs;
    if (Number.isSafeInteger(elapsed) && elapsed >= 0) sends.push(elapsed);
    const [a, b, c] = ["web-writing", "web-done", "web-received"].map(
      (p) => phases.get(p)?.observedAt,
    );
    if ([a, b, c].every(Number.isSafeInteger) && 0 < a && a <= b && b <= c)
      web.push(c - b);
    else result.withoutWebTiming++;
  }
  return { ...result, confirmationMs: range(sends), webToWorkerMs: range(web) };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const dir =
    process.argv[2] ??
    join(homedir(), "Library/Application Support/app.postpane.mac/chatgpt");
  const events = [];
  let invalidRows = 0;
  for (const name of ["send-progress.previous.jsonl", "send-progress.jsonl"]) {
    let text;
    try {
      text = readFileSync(join(dir, name), "utf8");
    } catch (e) {
      if (e.code === "ENOENT") continue;
      throw e;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        invalidRows++;
      }
    }
  }
  const stats = summarize(events);
  console.log(JSON.stringify({ ...stats, invalidRows }, null, 2));
  if (!stats.requests || invalidRows) process.exitCode = 1;
}
