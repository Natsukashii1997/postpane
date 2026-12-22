// What the listing tools give back fits in one answer an agent can take in (#776).
import test from "node:test";
import assert from "node:assert/strict";
import { overview } from "../src/fit.ts";
import { ROOM, page, section, sessions } from "../src/pages.ts";

const size = (value) => Buffer.byteLength(JSON.stringify(value));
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
    hermesBots: [{ id: "default", jobs: [] }],
    // 34 of them came at once on 2026-12-22, 22,783 characters.
    islandEvents: {
      revision: 100,
      items: Array.from({ length: 34 }, (_, i) => ({ id: `e${i}`, text })),
    },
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
    more: 'hud_snapshot section="sessions"',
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
  assert.equal(seen.listed.hermesBots.total, 1);
  assert.ok(!("hermesBots" in seen));
  assert.deepEqual(seen.listed.islandEvents, {
    shown: 0,
    total: 34,
    more: 'hud_snapshot section="islandEvents"',
  });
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

test("a section no rule knows of leaves room for the sessions when it grows", () => {
  const seen = overview({
    ...snapshot(),
    later: Array.from({ length: 90 }, () => "字".repeat(450)),
    kept: { note: "短" },
  });
  assert.ok(size(seen) <= ROOM, String(size(seen)));
  assert.ok(!("later" in seen));
  assert.equal(seen.listed.later.more, 'hud_snapshot section="later"');
  assert.deepEqual(seen.kept, { note: "短" });
  // One is too long on its own from 12,000 bytes, however short the others.
  const one = (bytes) => overview({ one: { text: "a".repeat(bytes) } });
  assert.ok("one" in one(11_900));
  assert.deepEqual(one(12_100), {
    listed: { one: { more: 'hud_snapshot section="one"' } },
  });
  assert.ok(seen.sessions.length > 20, String(seen.sessions.length));
});

test("readings that grow together leave room for what waits", () => {
  const grown = Object.fromEntries(
    ["quotas", "accounts", "billing", "settings"].map((name, i) => [
      name,
      { text: "a".repeat(11_000 + i) },
    ]),
  );
  const seen = overview({ ...snapshot(), ...grown });
  assert.ok(size(seen) <= ROOM, String(size(seen)));
  assert.ok(seen.sessions.length > 5, String(seen.sessions.length));
  // The longest go first, and one that is no list has no count of rows.
  assert.deepEqual(
    Object.keys(grown).filter((name) => name in seen),
    ["quotas", "accounts"],
  );
  assert.deepEqual(seen.listed.settings, {
    more: 'hud_snapshot section="settings"',
  });
});

test("the longest list is shortened first, from its end, and the counts stay true", () => {
  const long = snapshot({ sessions: 50, waiting: 5, running: 0 });
  long.approvals = Array.from({ length: 400 }, (_, i) => ({
    sessionId: `s${i}`,
    title: "要定的事".repeat(5),
    createdAt: at(i),
  }));
  const seen = overview(long);
  assert.ok(size(seen) <= ROOM && size(seen) > ROOM - 400, String(size(seen)));
  assert.equal(seen.sessions.length, 5);
  assert.equal(seen.listed.approvals.total, 400);
  assert.equal(seen.listed.approvals.shown, seen.approvals.length);
  assert.equal(seen.approvals[0].sessionId, "s399");
});

test("the overview says which rows it shows and counts the rest as they are", () => {
  const seen = overview({
    sessions: [
      { id: "a", state: "unverified", updatedAt: at(1), parentId: "p" },
      { id: "b", state: "idle", updatedAt: at(2) },
      { id: "c", updatedAt: at(3) },
    ],
    handoffs: ["open", "opening", "failed", "closed"].map((status, i) => ({
      id: status,
      status,
      updatedAt: i,
    })),
    providers: [
      { id: "claude", detected: true, enabled: true },
      { id: "kimi", detected: false, enabled: true },
    ],
    islandEvents: { revision: 3, items: [] },
  });
  assert.deepEqual(
    seen.sessions.map((row) => row.id),
    ["c", "a"],
  );
  assert.equal(seen.sessions[1].parentId, "p");
  assert.deepEqual(seen.listed.sessions.states, {
    unverified: 1,
    idle: 1,
    undefined: 1,
  });
  assert.deepEqual(
    seen.handoffs.map((row) => row.id),
    ["failed", "opening", "open"],
  );
  assert.equal(seen.listed.providers.shown, 1);
  assert.equal(seen.listed.providers.total, 2);
  // Nothing in it, so nothing to point at.
  assert.deepEqual(seen.islandEvents, { revision: 3, items: [] });
  assert.ok(!("islandEvents" in seen.listed));
});

test("a row too long for a page points to its parts, each read a page at a time", () => {
  const steps = Array.from({ length: 60 }, (_, i) => ({
    kind: "ask",
    text: `${i}`.padEnd(500, "字"),
  }));
  const whole = {
    handoffs: [
      { id: "h1", title: "短" },
      { id: "h.2", title: "长", steps },
    ],
    settings: { "a.b": { list: steps }, small: 1 },
  };
  const read = (name) => {
    const found = [];
    for (let offset = 0; offset !== null;) {
      const part = section(whole, name, offset);
      assert.ok(size(part) <= ROOM, `${name} ${size(part)}`);
      assert.ok(offset === 0 || part.items.length > 0, "it goes on");
      found.push(...part.items);
      offset = part.nextOffset;
    }
    return found;
  };
  const rows = read("handoffs");
  assert.deepEqual(rows[1], {
    id: "h.2",
    title: "长",
    listed: {
      steps: {
        shown: 0,
        total: 60,
        more: 'hud_snapshot section="handoffs.h.2.steps"',
      },
    },
  });
  assert.deepEqual(read("handoffs.h.2.steps"), steps);
  assert.deepEqual(read("handoffs.1.steps"), steps);
  // A section that is no list is given field by field.
  const fields = read("settings");
  assert.equal(
    fields[0].listed.value.more,
    'hud_snapshot section="settings.a.b"',
  );
  assert.deepEqual(fields[1], { key: "small", value: 1 });
  assert.deepEqual(read("settings.a.b.list"), steps);
  assert.throws(() => section(whole, "handoffs.h9.steps", 0), /settings/);
});

test("a snapshot with nothing to leave out is given as it is", () => {
  const small = { totals: { total: 1 }, quotas: [] };
  assert.deepEqual(overview(small), small);
});

test("a section is given whole, a page at a time, until its end", () => {
  const whole = snapshot();
  for (const name of [
    "handoffs",
    "approvals",
    "sessions",
    "timeline",
    "islandEvents",
  ]) {
    const rows = whole[name].items ?? whole[name];
    const found = [];
    let offset = 0;
    for (let turns = 0; offset !== null; turns++) {
      assert.ok(turns < 50, "it ends");
      const part = section(whole, name, offset);
      assert.ok(size(part) <= ROOM, `${name} ${size(part)}`);
      assert.equal(part.total, rows.length);
      found.push(...part.items);
      offset = part.nextOffset;
    }
    assert.deepEqual(found, rows);
  }
  assert.deepEqual(section(whole, "totals", 0), {
    section: "totals",
    value: whole.totals,
  });
  assert.throws(() => section(whole, "nothing", 0), /handoffs/);
  // What a list keeps beside its rows is given too; past its end, no rows.
  assert.equal(section(whole, "islandEvents", 0).revision, 100);
  const past = section(whole, "approvals", 99);
  assert.deepEqual([past.items, past.nextOffset], [[], null]);
});

test("the projects and days a session list covers are counted, and listed apart", () => {
  const projects = Array.from(
    { length: 900 },
    (_, i) => `/private/tmp/scratchpad/project-${i}/with/a/long/path`,
  );
  const items = snapshot().sessions;
  const answer = {
    items,
    total: 183,
    nextOffset: null,
    sources: ["claude"],
    projects,
    days: [{ start: at(0) }, { start: at(1) }],
  };
  const first = sessions(answer, 0);
  assert.ok(size(first) <= ROOM, String(size(first)));
  assert.ok(first.items.length > 15, String(first.items.length));
  assert.ok(!("projects" in first) && !("days" in first));
  assert.deepEqual(first.sources, ["claude"]);
  assert.deepEqual(first.listed, {
    projects: { shown: 0, total: 900, more: 'hud_sessions list="projects"' },
    days: { shown: 0, total: 2, more: 'hud_sessions list="days"' },
  });
  const found = [];
  for (let offset = 0; offset !== null;) {
    const part = section(answer, "projects", offset);
    assert.ok(size(part) <= ROOM);
    found.push(...part.items);
    offset = part.nextOffset;
  }
  assert.deepEqual(found, projects);
  assert.deepEqual(section(answer, "days", 1).items, [{ start: at(1) }]);
  const bare = { items: [], total: 0, nextOffset: null };
  assert.deepEqual(sessions(bare, 0), bare);
});

test("a page of sessions is cut to what fits and goes on from there", () => {
  const items = snapshot().sessions;
  const answer = { items, total: 500, nextOffset: 283, sources: ["claude"] };
  const whose = () => "hud_session";
  const first = page(answer, 100, whose);
  assert.ok(size(first) <= ROOM, String(size(first)));
  // Full: the next one would not have fitted.
  assert.ok(size(first) + size(items[first.items.length]) > ROOM - 22);
  assert.ok(first.items.length > 10);
  assert.equal(first.nextOffset, 100 + first.items.length);
  assert.deepEqual(first.items, items.slice(0, first.items.length));
  assert.equal(first.total, 500);
  // One that fits is as the app gave it, its end too.
  const last = { items: items.slice(0, 3), total: 3, nextOffset: null };
  assert.deepEqual(page(last, 0, whose), last);
  // Filled to the last byte it still fits.
  for (let width = 100; width < 200; width++) {
    const rows = Array(999).fill("a".repeat(width));
    const full = page({ items: rows, nextOffset: 1 }, 99_000, whose);
    assert.ok(size(full) <= ROOM, `${width} ${size(full)}`);
    assert.ok(size(full) > ROOM - width - 25, `${width} ${size(full)}`);
  }
  // One item too long alone is given without what makes it long.
  const long = { id: "x", rows: Array(200).fill("字".repeat(400)) };
  const two = { items: [long, long], total: 9, nextOffset: 7 };
  const one = page(two, 5, whose);
  assert.deepEqual(one.items, [
    {
      id: "x",
      listed: { rows: { shown: 0, total: 200, more: "hud_session" } },
    },
  ]);
  assert.equal(one.nextOffset, 6);
  assert.equal(page({ ...two, items: [long] }, 6, whose).nextOffset, 7);
});
