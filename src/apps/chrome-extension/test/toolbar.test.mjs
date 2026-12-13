// The toolbar icon (#712): coloured while PostPane has told its watch list on
// the connection, grey with the reason otherwise. background.js runs in a
// sandbox; Chrome is stubbed as far as a worker starting needs it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../background.js", import.meta.url),
  "utf8",
);
const manifest = JSON.parse(
  readFileSync(new URL("../manifest.json", import.meta.url), "utf8"),
);

const COLOUR = {
  16: "icons/16.png",
  32: "icons/32.png",
  48: "icons/48.png",
  128: "icons/128.png",
};
const GRAY = {
  16: "icons/16-gray.png",
  32: "icons/32-gray.png",
  48: "icons/48-gray.png",
  128: "icons/128-gray.png",
};

/** A worker started: `connectNative` throws `refused` when given. */
function start({ refused = null } = {}) {
  const ports = [];
  const icons = [];
  const titles = [];
  const reconnects = [];
  const event = () => ({ addListener() {} });
  const area = { get: async () => ({}), set: async () => {} };
  const runtime = {
    id: "test",
    lastError: undefined,
    getManifest: () => ({ name: "驿窗 · ChatGPT 接力", version: "9.9.9" }),
    connectNative() {
      if (refused) throw new Error(refused);
      const port = {
        heard: null,
        gone: null,
        onMessage: { addListener: (fn) => (port.heard = fn) },
        onDisconnect: { addListener: (fn) => (port.gone = fn) },
        postMessage() {},
      };
      ports.push(port);
      return port;
    },
    onInstalled: event(),
    onMessage: event(),
  };
  const chrome = {
    runtime,
    action: {
      setIcon: async ({ path }) => icons.push(JSON.parse(JSON.stringify(path))),
      setTitle: async ({ title }) => titles.push(title),
    },
    storage: { local: area, session: area },
    tabs: new Proxy(
      { query: async () => [] },
      { get: (tabs, name) => tabs[name] ?? event() },
    ),
    tabGroups: { query: async () => [] },
    scripting: { getRegisteredContentScripts: async () => [] },
    windows: { onFocusChanged: event() },
  };
  vm.runInNewContext(source, {
    chrome,
    // Held: the test runs a reconnect when it wants one.
    setTimeout: (fn, ms) => (ms >= 5000 && reconnects.push([ms, fn]), 0),
    clearTimeout() {},
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
  });
  /** The port closing, Chrome saying `said` of it. */
  const close = (said) => {
    runtime.lastError = said === undefined ? undefined : { message: said };
    ports.at(-1).gone();
    runtime.lastError = undefined;
  };
  /** The reconnect timer firing. */
  const reconnect = () => reconnects.shift()[1]();
  return { ports, icons, titles, reconnects, close, reconnect };
}

test("the manifest has a toolbar button, grey until the worker says otherwise, and no new permission", () => {
  assert.deepEqual(manifest.action.default_icon, GRAY);
  assert.equal(
    manifest.action.default_title,
    `${manifest.name}\n有问题：正在连接驿窗`,
  );
  assert.deepEqual(manifest.icons, COLOUR);
  assert.deepEqual(manifest.permissions, [
    "nativeMessaging",
    "scripting",
    "storage",
    "tabGroups",
  ]);
  for (const path of [...Object.values(COLOUR), ...Object.values(GRAY)])
    assert.ok(readFileSync(new URL(`../${path}`, import.meta.url)).length);
});

test("connected but not yet told the list: grey, saying it is connecting", () => {
  const kit = start();
  assert.deepEqual(kit.icons.at(-1), GRAY);
  assert.equal(
    kit.titles.at(-1),
    "驿窗 · ChatGPT 接力 9.9.9\n有问题：正在连接驿窗，还没收到驿窗的名单",
  );
});

test("PostPane's watch list come: coloured, the title saying the version and 正常", async () => {
  const kit = start();
  await kit.ports[0].heard({ type: "watch", conversations: ["a", "b"] });
  assert.deepEqual(kit.icons.at(-1), COLOUR);
  assert.equal(
    kit.titles.at(-1),
    "驿窗 · ChatGPT 接力 9.9.9\n正常：已连上驿窗，名单里 2 个会话",
  );
  // The same list again changes nothing; a new one is counted.
  const set = kit.titles.length;
  await kit.ports[0].heard({ type: "watch", conversations: ["a", "b"] });
  assert.equal(kit.titles.length, set);
  await kit.ports[0].heard({ type: "watch", conversations: ["a"] });
  assert.match(kit.titles.at(-1), /名单里 1 个会话/);
  assert.deepEqual(kit.icons.at(-1), COLOUR);
});

test("the connection cut (PostPane quit): grey, saying why; reconnected, grey till the new port's list, then coloured", async () => {
  const kit = start();
  await kit.ports[0].heard({ type: "watch", conversations: ["a"] });
  assert.deepEqual(kit.icons.at(-1), COLOUR);
  kit.close("Native host has exited.");
  assert.deepEqual(kit.icons.at(-1), GRAY);
  assert.equal(
    kit.titles.at(-1),
    "驿窗 · ChatGPT 接力 9.9.9\n有问题：驿窗没开，或和驿窗的连接断了。插件会自动重连",
  );
  assert.equal(kit.reconnects.length, 1, "it tries again");
  kit.reconnect();
  assert.equal(kit.ports.length, 2);
  // The old port's list is not the new one's.
  assert.deepEqual(kit.icons.at(-1), GRAY);
  assert.match(kit.titles.at(-1), /有问题：正在连接驿窗/);
  await kit.ports[1].heard({ type: "watch", conversations: ["a"] });
  assert.deepEqual(kit.icons.at(-1), COLOUR);
  assert.match(kit.titles.at(-1), /正常：已连上驿窗，名单里 1 个会话/);
});

test("Chrome cannot find PostPane's bridge, or it refuses the extension: grey, saying so", () => {
  const lost = start();
  lost.close("Specified native messaging host not found.");
  assert.match(lost.titles.at(-1), /有问题：Chrome 找不到驿窗的转接程序/);
  assert.deepEqual(lost.icons.at(-1), GRAY);

  const refused = start();
  refused.close("Access to the specified native messaging host is forbidden.");
  assert.match(refused.titles.at(-1), /有问题：驿窗的转接程序不认这个插件/);

  const odd = start();
  odd.close("Something else.");
  assert.match(
    odd.titles.at(-1),
    /有问题：连不上驿窗（Chrome：Something else\.）/,
  );

  const silent = start();
  silent.close(undefined);
  assert.match(silent.titles.at(-1), /有问题：连不上驿窗。插件会自动重连/);
});

test("connectNative itself throwing: grey, saying what Chrome said", () => {
  const kit = start({
    refused: "Error when communicating with the native messaging host.",
  });
  assert.deepEqual(kit.icons.at(-1), GRAY);
  assert.match(
    kit.titles.at(-1),
    /有问题：连不上驿窗（Chrome：Error when communicating with the native messaging host\.）/,
  );
  assert.equal(kit.reconnects.length, 1, "it tries again");
});
