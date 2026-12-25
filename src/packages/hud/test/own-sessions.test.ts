// The sidebar shows the person's own sessions (#796): those Core marks
// `offSidebar` stay in the snapshot for whoever needs every session.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sidebarSnapshot } from "../src/own-sessions.ts";
import { liveSessions } from "../src/panel/agent-board.ts";
import { runningForMark } from "../src/panel/running-rows.ts";
import { restingAgents } from "../src/resting-agents.ts";
import { peekWork } from "../src/workspace.ts";
import { NOW } from "./scenes/build.ts";
import { scene } from "./scenes/scenes.ts";

const ids = (rows: { session: { id: string } }[]) =>
  rows.map((row) => row.session.id);

test("脚本跑的、旧会话段、没有主会话的子代理不上侧栏，自己的一条不少", () => {
  const { snapshot } = scene("not-yours");
  const shown = sidebarSnapshot(snapshot);
  assert.deepEqual(
    shown.sessions.map((session) => session.id),
    ["c-run", "x-run"],
  );
  assert.equal(snapshot.sessions.length, 7, "the snapshot keeps every session");
  assert.deepEqual(ids(liveSessions(shown.sessions, shown.approvals)).sort(), [
    "c-run",
    "x-run",
  ]);
  assert.deepEqual(ids(runningForMark(shown, "claude")), ["c-run"]);
  assert.deepEqual(ids(runningForMark(shown, "antigravity")), []);
  const work = peekWork(shown, "claude");
  assert.equal(work?.running, 1);
  assert.equal(work?.waiting, 0);
});

test("只有脚本在用的一家，不因为脚本跑过就在侧栏占一格", () => {
  const { snapshot } = scene("not-yours");
  const bare = { ...snapshot, quotas: [], billing: [], providers: [] };
  assert.deepEqual(
    restingAgents(sidebarSnapshot(bare), "logos", NOW).order.sort(),
    ["claude", "codex"],
  );
});

test("没有要去掉的就是原来那份；同一份快照每次给同一份结果", () => {
  const { snapshot } = scene("all-running");
  assert.equal(sidebarSnapshot(snapshot), snapshot);
  const mixed = scene("not-yours").snapshot;
  assert.equal(sidebarSnapshot(mixed), sidebarSnapshot(mixed));
});

test("侧栏和它的截图都从这一处取会话", () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(
    read("../src/HUDScene.tsx"),
    /const snapshot = sidebarSnapshot\(every\);/,
  );
  assert.match(
    read("../../app/src/HUDPicture.tsx"),
    /sidebarSnapshot\(snapshot\)\s*\.sessions/,
  );
});
