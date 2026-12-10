// background.js loaded as it is, Chrome stubbed: what it does as a worker
// starts (what it does after is in background.test.mjs, run in a sandbox).
import assert from "node:assert/strict";
import { test } from "node:test";

test("a worker starting connects to PostPane, says hello first, and listens", async () => {
  const posted = [];
  const heard = new Set();
  const event = (name) => ({ addListener: () => heard.add(name) });
  // What is not named here answers nothing, as a call Chrome refuses.
  const area = { get: async () => ({}), set: async () => {} };
  globalThis.chrome = {
    runtime: {
      id: "ext",
      getManifest: () => ({ version: "9.9" }),
      connectNative: (host) => (
        posted.push({ host }),
        {
          onMessage: event("port"),
          onDisconnect: event("gone"),
          postMessage: (message) => posted.push(message),
        }
      ),
      onInstalled: event("installed"),
      onMessage: event("message"),
    },
    storage: { local: area, session: area },
    tabs: new Proxy(
      { query: async () => [] },
      { get: (tabs, name) => tabs[name] ?? event(`tabs.${String(name)}`) },
    ),
    tabGroups: { query: async () => [] },
    scripting: { getRegisteredContentScripts: async () => [] },
    windows: { onFocusChanged: event("windows") },
  };
  await import("../background.js");
  assert.deepEqual(posted.slice(0, 2), [
    { host: "com.postpane.chatgpt" },
    { type: "hello", version: "9.9", extensionId: "ext" },
  ]);
  for (const name of ["port", "gone", "installed", "message"])
    assert.ok(heard.has(name), name);
});
