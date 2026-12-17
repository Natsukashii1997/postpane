import assert from "node:assert/strict";
import { test } from "node:test";
import { summarize } from "../scripts/send-health.mjs";

const row = (serial, phase, elapsedMs = 0, observedAt) => ({
  serial,
  kind: "open",
  phase,
  at: serial + elapsedMs,
  elapsedMs,
  observedAt,
});

test("send health 754: distinguish missing evidence, duplicates, explicit failures and completed recovery", () => {
  const events = [
    row(1, "host-posted"),
    row(1, "retrying"),
    row(1, "recovered"),
    row(1, "confirmed", 300),
    row(1, "confirmed", 300),
    row(2, "host-posted"),
    row(2, "unsent"),
    row(3, "host-posted"),
    row(3, "uncertain"),
    row(4, "host-posted"),
    row(4, "clicking"),
    row(5, "confirmed", 12), // split by rotation, no start
    row(6, "host-posted"),
    row(6, "unsent"),
    row(6, "confirmed", 11),
    { serial: 7, phase: "host-posted", kind: "private text" },
  ];
  const stats = summarize(events);
  assert.equal(stats.requests, 5);
  assert.equal(stats.confirmed, 1);
  assert.equal(stats.recovered, 1);
  assert.equal(stats.unsent, 1);
  assert.equal(stats.uncertain, 1);
  assert.equal(stats.incomplete, 2);
  assert.equal(stats.withoutWebTiming, 1);
  assert.doesNotMatch(JSON.stringify(stats), /private text/);
});

test("send health 754: never treat worker observation as original turn delivery", () => {
  const events = [];
  for (const [id, end] of [
    [8, 600],
    [9, 7000],
    [10, 400],
  ]) {
    events.push(
      row(id, "host-posted"),
      row(id, "confirmed", 400),
      row(id, "web-writing", 450, 450),
      row(id, "web-done", 500, 500),
      row(id, "web-received", end, end),
    );
  }
  const stats = summarize(events);
  assert.equal(stats.withoutWebTiming, 1);
  assert.deepEqual(stats.webToWorkerMs, {
    count: 2,
    p50: 100,
    p95: 6500,
    max: 6500,
  });
  assert.equal(stats.confirmed, 3);
  assert.equal(stats.delivered, undefined);
});
