// What the listing tools give back fits in one answer an agent can take in (#776).
import test from "node:test";
import assert from "node:assert/strict";
import { ROOM, overview, page, section } from "../src/fit.ts";

const size = (value) => JSON.stringify(value).length;
const at = (n) => new Date(1_797_000_000_000 + n * 60_000).toISOString();

/** A snapshot shaped like the one read on 2026-12-22: 183 sessions, 11 closed handoffs, 36 approvals. */
function snapshot({ sessions = 183, waiting = 35, running = 6 } = {}) {
  const text = "这一轮说的话".repeat(40);
  return {
    generatedAt: at(9999),
    totals: { total: 77 },
    quotas: [{ id: "claude", remaining: null }],
    providers: [
      { id: "claude", detected: true, enabled: true },
      { id: "cursor", detected: true, enabled: false },
      { id: "kimi", detected: false, enabled: true },
    ],
    capabilities: [{ id: "x", status: "implemented" }],
    timeline: [{ timestamp: at(0), tokens: 1 }],
    sessions: Array.from({ length: sessions }, (_, i) => ({
      id: `session-${i}-${"0".repeat(28)}`,
      title: `会话 ${i}`,
      source: "claude",
      project: "~/work/postpane",
      parentId: null,
      state:
        i < waiting ? "waiting" : i < waiting + running ? "running" : "idle",
      updatedAt: at(i),
      tokens: 1000 + i,
      logPath: "/long/path".repeat(12),
      liveFacts: { message: text, prompt: text, requests: [] },
    })),
    handoffs: Array.from({ length: 11 }, (_, i) => ({
      id: `h${i}`,
      title: `接力 ${i}`,
      status: i === 3 ? "open" : "closed",
      phase: i === 3 ? "working" : "ended",
      halt: null,
      updatedAt: 1_797_000_000_000 + i,
      steps: Array.from({ length: 20 }, () => ({ kind: "ask", text })),
    })),
    approvals: Array.from({ length: 36 }, (_, i) => ({
      id: `ask-${i}-${"a".repeat(80)}`,
      sessionId: `session-${i}`,
      source: "claude",
      kind: "question",
      toolName: "AskUserQuestion",
      title: `要定的事 ${i}`,
      createdAt: at(i),
      plan: null,
      questions: [{ question: text, options: [] }],
    })),
  };
}

test("a real-sized snapshot fits, keeping what runs and waits and saying what was left out", () => {
  const whole = snapshot();
  assert.ok(size(whole) > 2 * ROOM, "the sample is too long whole");
  const seen = overview(whole);
  assert.ok(size(seen) <= ROOM, String(size(seen)));
  // Running first, then waiting, the newest of each first; none idle.
  assert.deepEqual(
    seen.sessions.slice(0, 7).map((row) => row.title),
    [40, 39, 38, 37, 36, 35, 34].map((i) => `会话 ${i}`),
  );
  assert.ok(seen.sessions.every((row) => row.state !== "idle"));
  assert.ok(!("liveFacts" in seen.sessions[0]));
  assert.deepEqual(seen.listed.sessions, {
    shown: seen.sessions.length,
    total: 183,
    states: { waiting: 35, running: 6, idle: 142 },
    more: 'hud_sessions, scope="active" for those running or waiting',
  });
  // Only the handoff still open, its steps counted, not given.
  assert.deepEqual(
    seen.handoffs.map((row) => [row.id, row.stepCount, "steps" in row]),
    [["h3", 20, false]],
  );
  assert.deepEqual(seen.listed.handoffs, {
    shown: 1,
    total: 11,
    states: { closed: 10, open: 1 },
    more: 'hud_snapshot section="handoffs"',
  });
  assert.equal(seen.approvals[0].title, "要定的事 35");
  assert.equal(seen.listed.approvals.total, 36);
  assert.deepEqual(
    seen.providers.map((row) => row.id),
    ["claude"],
  );
  assert.equal(seen.listed.providers.total, 3);
  assert.ok(!("capabilities" in seen) && !("timeline" in seen));
  assert.equal(seen.listed.capabilities.more, "hud_capabilities");
  assert.equal(seen.listed.timeline.more, 'hud_snapshot section="timeline"');
  // What is not known stays there as not known.
  assert.deepEqual(seen.quotas, whole.quotas);
  assert.deepEqual(seen.totals, whole.totals);
});

test("ten times as much going on still fits, and the counts tell the whole", () => {
  const seen = overview(snapshot({ sessions: 1800, waiting: 900 }));
  assert.ok(size(seen) <= ROOM, String(size(seen)));
  assert.ok(seen.sessions.length > 0);
  assert.equal(seen.listed.sessions.shown, seen.sessions.length);
  assert.equal(seen.listed.sessions.states.waiting, 900);
});

test("a snapshot with nothing to leave out is given as it is", () => {
  const small = { totals: { total: 1 }, quotas: [] };
  assert.deepEqual(overview(small), small);
});

test("a section is given whole, a page at a time, until its end", () => {
  const whole = snapshot();
  for (const name of ["handoffs", "approvals", "sessions", "timeline"]) {
    const found = [];
    let offset = 0;
    for (let turns = 0; offset !== null; turns++) {
      assert.ok(turns < 50, "it ends");
      const part = section(whole, name, offset);
      assert.ok(size(part) <= ROOM, `${name} ${size(part)}`);
      assert.equal(part.total, whole[name].length);
      found.push(...part.items);
      offset = part.nextOffset;
    }
    assert.deepEqual(found, whole[name]);
  }
  assert.deepEqual(section(whole, "totals", 0), {
    section: "totals",
    value: whole.totals,
  });
  assert.throws(() => section(whole, "nothing", 0), /handoffs/);
});

test("a page of sessions is cut to what fits and goes on from there", () => {
  const items = snapshot().sessions;
  const answer = { items, total: 500, nextOffset: 283, sources: ["claude"] };
  const first = page(answer, 100);
  assert.ok(size(first) <= ROOM, String(size(first)));
  assert.ok(first.items.length > 10);
  assert.equal(first.nextOffset, 100 + first.items.length);
  assert.deepEqual(first.items, items.slice(0, first.items.length));
  assert.equal(first.total, 500);
  // One that fits is as the app gave it, its end too.
  const last = { items: items.slice(0, 3), total: 3, nextOffset: null };
  assert.deepEqual(page(last, 0), last);
  // One item too long alone is still given, so paging always goes on.
  const long = { id: "x", rows: Array(200).fill("字".repeat(400)) };
  const one = page({ items: [long, long], total: 2, nextOffset: null }, 0);
  assert.deepEqual([one.items.length, one.nextOffset], [1, 1]);
});
