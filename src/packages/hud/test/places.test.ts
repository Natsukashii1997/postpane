import assert from "node:assert/strict";
import test from "node:test";
import type { Snapshot } from "@agent-hud/protocol";
import { REPLY_STAY } from "../src/alerts/reply-stays.ts";
import { launchFor, placeOf, WORKPLACES } from "../src/places.ts";
import { relaysOf } from "../src/workspace.ts";
import { trayKinds } from "../src/panel/relay-tray.ts";

// One table says what each place can do (#640): the sidebar reads a
// difference between places from it, never from a place's name.

test("the five workplaces are Claude, Codex, ChatGPT, Antigravity and DeepSeek; Hermes is a Feishu desk", () => {
  assert.deepEqual(
    [...WORKPLACES].sort(),
    ["antigravity", "claude", "codex", "chatgpt", "deepseek"].sort(),
  );
  assert.equal(placeOf("hermes").kind, "feishu");
  assert.equal(placeOf("cursor").kind, "other");
  // The ChatGPT mark's key, and a place named as the panel shows it.
  assert.equal(placeOf("openai"), placeOf("chatgpt"));
  assert.equal(placeOf("Claude"), placeOf("claude"));
});

test("a place reads quota windows, a balance, or nothing it can read", () => {
  assert.equal(placeOf("claude").reading, "quota");
  assert.equal(placeOf("codex").reading, "quota");
  assert.equal(placeOf("antigravity").reading, "quota");
  assert.equal(placeOf("deepseek").reading, "balance");
  assert.equal(placeOf("chatgpt").reading, "none");
});

test("Claude and Codex hand work over, ChatGPT reviews it, the rest take no part", () => {
  assert.equal(placeOf("claude").relay, "doer");
  assert.equal(placeOf("codex").relay, "doer");
  assert.equal(placeOf("chatgpt").relay, "reviewer");
  assert.equal(placeOf("antigravity").relay, null);
  assert.equal(placeOf("deepseek").relay, null);
  assert.equal(placeOf("hermes").relay, null);
  assert.equal(placeOf("cursor").relay, null);
});

test("every workplace's reply folds on its setting, Antigravity's on the clock like Claude's", () => {
  assert.equal(REPLY_STAY.antigravity, "clock");
  assert.equal(REPLY_STAY.claude, "clock");
  assert.equal(REPLY_STAY.chatgpt, "seen");
  assert.equal(REPLY_STAY.hermes, "seen");
});

test("a place with no part in relays has none, whoever the doer", () => {
  const handoffs = [
    { id: "a", status: "open", doer: "codex" },
    { id: "b", status: "open" },
  ] as unknown as Snapshot["handoffs"];
  assert.deepEqual(relaysOf(handoffs, "antigravity"), []);
  assert.deepEqual(relaysOf(handoffs, "deepseek"), []);
  assert.deepEqual(
    relaysOf(handoffs, "codex").map((h) => h.id),
    ["a"],
  );
  assert.equal(relaysOf(handoffs, "chatgpt").length, 2);
});

test("only a doer's local session gets the relay tray", () => {
  const kinds = (source: string, client?: string) =>
    trayKinds({ source, client } as never);
  assert.ok(kinds("claude").includes("review"));
  assert.ok(kinds("codex").includes("review"));
  assert.deepEqual(kinds("claude", "claude-cloud"), ["rm"]);
  assert.deepEqual(kinds("antigravity"), ["rm"]);
  assert.deepEqual(kinds("deepseek"), ["rm"]);
});

test("a Codex thread's swipe waiting shows on its row, as a Claude session's does", () => {
  const snapshot = {
    relayLaunches: [
      { session: "t1", doer: "codex", kind: "review", at: 1, state: "queued" },
      { session: "s1", doer: "claude", kind: "review", at: 1, state: "queued" },
    ],
  } as unknown as Snapshot;
  assert.equal(
    launchFor(snapshot, { source: "codex", id: "t1" })?.session,
    "t1",
  );
  assert.equal(
    launchFor(snapshot, { source: "claude", id: "s1" })?.session,
    "s1",
  );
  assert.equal(
    launchFor(snapshot, { source: "antigravity", id: "s1" }),
    undefined,
  );
});

// PP641-P2-01: what a source can do follows its own id, not the mark it
// shares. codex-cli and claude-code draw Codex's and Claude's marks, but the
// host starts relays only for "claude" and "codex".
test("a source that only shares a doer's mark gets no relay tray and no relays", () => {
  assert.equal(placeOf("codex-cli").relay, null);
  assert.equal(placeOf("claude-code").relay, null);
  assert.deepEqual(trayKinds({ source: "codex-cli" } as never), ["rm"]);
  assert.deepEqual(trayKinds({ source: "claude-code" } as never), ["rm"]);
  const handoffs = [{ id: "a", status: "open", doer: "codex" }] as never;
  assert.deepEqual(relaysOf(handoffs, "codex-cli"), []);
  assert.deepEqual(
    relaysOf(handoffs, "Codex").map((h) => h.id),
    ["a"],
  );
});

// PP641-P3-01: a swipe is the doer's, so a Claude session and a Codex thread
// with the same id do not read each other's.
test("a swipe waiting is matched by its doer and session together", () => {
  const snapshot = {
    relayLaunches: [
      {
        session: "same",
        doer: "codex",
        kind: "review",
        at: 1,
        state: "queued",
      },
    ],
  } as unknown as Snapshot;
  assert.equal(
    launchFor(snapshot, { source: "codex", id: "same" })?.doer,
    "codex",
  );
  assert.equal(
    launchFor(snapshot, { source: "claude", id: "same" }),
    undefined,
  );
  // A launch from before the doer was told is Claude's.
  const old = {
    relayLaunches: [{ session: "s", kind: "review", at: 1, state: "queued" }],
  } as unknown as Snapshot;
  assert.equal(launchFor(old, { source: "claude", id: "s" })?.session, "s");
  assert.equal(launchFor(old, { source: "codex", id: "s" }), undefined);
});

// PP641-P2-01 (round 2): a mark's relay stamp follows the sources behind it,
// not the mark. Only codex-cli under Codex's mark: no stamp; codex there too,
// in either order: Codex's.
test("a mark's relay end is the real doer or reviewer behind it, whatever the order", async () => {
  const { relayEnd } = await import("../src/places.ts");
  assert.equal(relayEnd(["codex-cli"]), null);
  assert.equal(relayEnd(["claude-code"]), null);
  assert.equal(relayEnd(["codex-cli", "codex"]), "codex");
  assert.equal(relayEnd(["codex", "codex-cli"]), "codex");
  assert.equal(relayEnd(["claude"]), "claude");
  assert.equal(relayEnd(["chatgpt"]), "chatgpt");
  assert.equal(relayEnd(["antigravity"]), null);
});

// PP641-P2-01 (round 3): the snapshot always lists Claude's and Codex's own
// providers, detected or not (core snapshot.rs provider_rows walks every
// agent). Only those detected and on count behind a mark.
test("a stub's relay end reads the detected, enabled providers under its mark, as a real snapshot lists them", async () => {
  const { markRelayEnd } = await import("../src/places.ts");
  const snapshot = (...rows: [string, boolean][]) =>
    ({
      providers: rows.map(([id, detected]) => ({
        id,
        detected,
        enabled: true,
      })),
    }) as never;
  // Only the look-alike is at work; the real one is listed but not detected.
  assert.equal(
    markRelayEnd(
      snapshot(["claude", false], ["claude-code", true]),
      "claude-code",
    ),
    null,
  );
  assert.equal(
    markRelayEnd(snapshot(["codex", false], ["codex-cli", true]), "codex-cli"),
    null,
  );
  // The real one is there too, in either order.
  for (const rows of [
    [
      ["claude", true],
      ["claude-code", true],
    ],
    [
      ["claude-code", true],
      ["claude", true],
    ],
  ] as [string, boolean][][])
    assert.equal(markRelayEnd(snapshot(...rows), "claude-code"), "claude");
  for (const rows of [
    [
      ["codex", true],
      ["codex-cli", true],
    ],
    [
      ["codex-cli", true],
      ["codex", true],
    ],
  ] as [string, boolean][][])
    assert.equal(markRelayEnd(snapshot(...rows), "codex-cli"), "codex");
  // A real one switched off on the agents page does not count either.
  assert.equal(
    markRelayEnd(
      {
        providers: [
          { id: "codex", detected: true, enabled: false },
          { id: "codex-cli", detected: true, enabled: true },
        ],
      } as never,
      "codex-cli",
    ),
    null,
  );
  assert.equal(markRelayEnd(snapshot(["chatgpt", true]), "chatgpt"), "chatgpt");
  assert.equal(markRelayEnd(snapshot(["claude", true]), "claude"), "claude");
});
