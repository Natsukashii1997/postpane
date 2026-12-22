// Runs background.js in a sandbox with a stubbed extension API.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { createHash } from "node:crypto";

const source = readFileSync(
  new URL("../background.js", import.meta.url),
  "utf8",
);

// A token as data.js makes one.
const TOKEN = "0123456789abcdef0123456789abcdef";

function load(
  tabs,
  {
    asked = [],
    dead = new Set(),
    watched = [],
    answers = [],
    now = false,
    fronted = [],
    posted = [],
    onPost,
    windows = {},
    waits = [],
    clock = null,
    registered = [],
    sent = [],
    stored = {},
    called = [],
    unreachable = new Set(),
    // #488: each tab's document, what data.js says when put in a tab
    // (`installed` unless named), a read the test lets go of (`gate`), and
    // what fails on purpose.
    docs = {},
    installs = {},
    gate = null,
    faults = {},
    stalledReads = [],
    // The token mark.js kept in a document as it loaded, by document: by
    // default one only in a document loaded again since the test began
    // (`doc-2-…`), none in the first one of each tab, open from before; and
    // what a page's handle answers to prove it (by default, rightly).
    marks = {},
    proofs = {},
    // #544: the mark of the sign-in each tab's page holds, by tab (none
    // unless named).
    logins = {},
    sendGates = [],
    // The reads due 20 s after words went out, held for the test to run.
    held = null,
    // #507: the tabs loaded again, and what a loading again does; tabs
    // whose page says nothing and takes no script in time (frozen, busy:
    // what they are asked stays unanswered); the conversation a page says
    // it shows, when not its address's; what making a tab does.
    reloaded = [],
    onReload = null,
    hung = new Set(),
    shows = {},
    onCreate = null,
    // Waits of these lengths do not end, though `now`: what is waited for
    // comes first, or never.
    parked = [],
    // #542: the tab groups, the tabs closed, and what each tab's page says
    // asked whether it may be closed (unanswered when not named).
    groups = [],
    removed = [],
    closable = {},
    // Round 4, P1-06: what a tab's page says asked whether it shows the
    // words it was opened with; by default, that it does when it shows the
    // conversation asked of.
    opened = {},
    // #544 gap 13: waits of these lengths go to `held` too, for the test to
    // run (the reconnect after PostPane went away).
    holdsWaits = [],
  } = {},
) {
  const listeners = {};
  const injected = [];
  const gets = {};
  const event = (name) => ({ addListener: (fn) => (listeners[name] = fn) });
  // As Chrome: a tab made active is told to each listener, with its window.
  const activated = new Set();
  const activate = (tabId) => {
    const tab = tabs.find((tab) => tab.id === tabId);
    for (const other of tabs)
      if (other.windowId === tab?.windowId) other.active = other.id === tabId;
    for (const fn of activated) fn({ tabId, windowId: tab?.windowId });
  };
  const chrome = {
    runtime: {
      id: "test",
      getManifest: () => ({ version: "0" }),
      connectNative: () => ({
        onMessage: event("port"),
        onDisconnect: event("gone"),
        postMessage: (message) => {
          posted.push(JSON.parse(JSON.stringify(message)));
          onPost?.(message);
        },
      }),
      onInstalled: event("installed"),
      onMessage: event("message"),
    },
    storage: {
      // #542: what lives as long as the browser does.
      session: (() => {
        const kept = {};
        return {
          get: async () => JSON.parse(JSON.stringify(kept)),
          set: async (values) =>
            Object.assign(kept, JSON.parse(JSON.stringify(values))),
        };
      })(),
      local: {
        get: async (keys) => {
          if ([keys].flat().some((k) => stalledReads.includes(k)))
            return new Promise(() => {});
          if (faults.restore && [keys].flat().includes("shadowLedger"))
            throw new Error("storage unavailable");
          // What a switching reads of the switch, held back by the test.
          if (faults.switchGate && [keys].flat().includes("shadowArm"))
            await faults.switchGate();
          return { watched, ...stored };
        },
        set: async (values) => {
          // What a switching writes of the switch, held back by the test.
          if (faults.writeGate && "shadowStops" in values)
            await faults.writeGate();
          Object.assign(stored, JSON.parse(JSON.stringify(values)));
        },
      },
    },
    tabs: {
      query: async () => {
        if (faults.query) throw new Error("No tabs");
        return tabs;
      },
      // As Chrome: a tab that is not there throws.
      get: async (tabId) => {
        // #542 round 3: Chrome failing once to say, for a tab that is there;
        // `getAt`: at that call for the tab, counted from 1.
        gets[tabId] = (gets[tabId] ?? 0) + 1;
        if (
          faults.getOnce?.delete(tabId) ||
          faults.getAt?.[tabId] === gets[tabId]
        )
          throw new Error("Tabs cannot be queried right now.");
        const tab = tabs.find((tab) => tab.id === tabId);
        if (!tab) throw new Error(`No tab with id: ${tabId}.`);
        return tab;
      },
      create: async ({ url }) => {
        const tab = { id: 99, url, active: false, windowId: 1 };
        tabs.push(tab);
        onCreate?.(tab);
        return tab;
      },
      update: async (tabId, { active }) => {
        fronted.push(tabId);
        if (active) activate(tabId);
      },
      remove: async (tabId) => {
        const at = tabs.findIndex((tab) => tab.id === tabId);
        if (at < 0) throw new Error(`No tab with id: ${tabId}.`);
        tabs.splice(at, 1);
        removed.push(tabId);
      },
      onActivated: {
        addListener: (fn) => activated.add(fn),
        removeListener: (fn) => activated.delete(fn),
      },
      // The person making a tab active, for the tests.
      activate,
      reload: async (tabId) => {
        if (!tabs.some((tab) => tab.id === tabId)) throw new Error("No tab");
        reloaded.push(tabId);
        dead.delete(tabId);
        onReload?.(tabId);
      },
      sendMessage: async (tabId, message) => {
        if (message.op === "submitStatus") return null;
        if (message.op === "state")
          return hung.has(tabId) ? new Promise(() => {}) : null;
        if (hung.has(tabId)) return new Promise(() => {});
        // #542: whether the page may be closed; a page that does not know
        // the question (an older script) answers nothing.
        if (message.op === "closable") {
          asked.push([tabId, message.op]);
          if (dead.has(tabId)) throw new Error("Receiving end does not exist.");
          return closable[tabId];
        }
        if (message.op === "opened") {
          asked.push([tabId, message.op]);
          if (tabId in opened) return opened[tabId];
          const tab = tabs.find((tab) => tab.id === tabId);
          const shown = tab?.url?.split("/c/")[1] ?? null;
          return { conversation: shown, ours: shown === message.conversation };
        }
        // #507: whether the page is there, and which conversation it shows.
        if (message.op === "alive") {
          if (dead.has(tabId)) throw new Error("Receiving end does not exist.");
          if (tabId in shows) return { conversation: shows[tabId] };
          const tab = tabs.find((tab) => tab.id === tabId);
          return { conversation: tab?.url?.split("/c/")[1] ?? null };
        }
        asked.push([tabId, message.op]);
        sent.push([tabId, JSON.parse(JSON.stringify(message))]);
        if (dead.has(tabId)) throw new Error("Receiving end does not exist.");
        const answer = answers.shift() ?? { ok: true };
        // #509 round 1 P1-03: a page that says it may loads itself again.
        if (message.op === "reload" && answer === true) {
          reloaded.push(tabId);
          setImmediate(() => onReload?.(tabId));
        }
        // A sending the test holds back answers once let go.
        if (message.op === "submit" && sendGates.length)
          await sendGates.shift()();
        return answer;
      },
      onRemoved: event("removed"),
      onReplaced: event("replaced"),
      onUpdated: event("updated"),
    },
    windows: {
      get: async (id) => windows[id] ?? { state: "normal", focused: true },
    },
    tabGroups: {
      query: async ({ title }) => {
        if (faults.groups) throw new Error("No groups");
        return groups.filter((g) => g.title === title);
      },
    },
    scripting: {
      // As Chrome: a script already registered, or not registered, throws.
      registerContentScripts: async (scripts) => {
        if (faults.register) throw new Error("Could not register");
        if (faults.registerGate) await faults.registerGate();
        if (stored.registered) throw new Error("Duplicate script ID");
        stored.registered = true;
        registered.push(["on", JSON.parse(JSON.stringify(scripts))]);
      },
      unregisterContentScripts: async ({ ids }) => {
        if (faults.unregister) throw new Error("Could not unregister");
        if (faults.unregisterGate) await faults.unregisterGate();
        if (!stored.registered) throw new Error("Nonexistent script ID");
        stored.registered = false;
        registered.push(["off", [...ids]]);
      },
      getRegisteredContentScripts: async () =>
        stored.registered
          ? [{ id: "postpane-data" }, { id: "postpane-mark" }]
          : [],
      executeScript: async ({ target, files, world, func, args }) => {
        // A function run in the page (#488): what the page in that tab
        // answers. `unreachable` tabs take no script at all.
        if (unreachable.has(target.tabId)) throw new Error("Cannot access");
        if (hung.has(target.tabId) && files) return new Promise(() => {});
        const documentId = docs[target.tabId] ?? `doc-${target.tabId}`;
        const tokenOf = (documentId) =>
          documentId in marks
            ? marks[documentId]
            : documentId !== `doc-${target.tabId}`
              ? TOKEN
              : null;
        if (func?.name === "identifyDocument")
          return faults.noDocumentId ? [{}] : [{ documentId }];
        if (func?.name === "loadedWithData") {
          called.push([
            target.tabId,
            "loadedWithData",
            [...(target.documentIds ?? []), world ?? "ISOLATED"],
          ]);
          const marked = tokenOf(documentId);
          if (faults.noDocumentId) return [{ result: marked }];
          return [{ documentId, result: marked }];
        }
        if (func?.name === "proveInPage") {
          called.push([target.tabId, "proveInPage", [world]]);
          const token = tokenOf(documentId);
          const proof =
            documentId in proofs
              ? proofs[documentId]
              : token &&
                createHash("sha256")
                  .update(`${token}:${args[0]}`)
                  .digest("hex");
          return [{ documentId, result: proof }];
        }
        if (func?.name === "markInPage") {
          called.push([target.tabId, "markInPage", [...args]]);
          return [{ documentId, result: logins[target.tabId] ?? null }];
        }
        if (faults.noDocumentId && func?.name === "readInPage") {
          called.push([target.tabId, func.name, [...args]]);
          return [{ result: answers.shift() ?? { outcome: "read" } }];
        }
        if (func) {
          called.push([
            target.tabId,
            func.name,
            JSON.parse(JSON.stringify(args ?? [])),
          ]);
          if (func.name === "stopInPage")
            return [{ documentId, result: { stopped: true, restored: true } }];
          if (gate) await gate();
          return [
            { documentId, result: answers.shift() ?? { outcome: "read" } },
          ];
        }
        // Copied out of the sandbox's realm, so deepEqual compares values.
        injected.push(
          world
            ? [target.tabId, [...files], world]
            : [target.tabId, [...files]],
        );
        if (target.tabId === 1) throw new Error("Frame with ID 0 was removed.");
        dead.delete(target.tabId);
        return [{ documentId, result: installs[target.tabId] ?? "installed" }];
      },
    },
  };
  const pendingReads = vm.runInNewContext(source + "\n;() => [...inflight]", {
    chrome,
    // `now`: a pause ends at once, so waits that are counted run through;
    // as a timer does, after what is already on its way.
    setTimeout: (fn, ms) => {
      waits.push(ms);
      if (held && (ms === 20000 || holdsWaits.includes(ms)))
        return held.push(fn);
      if (now && !parked.some((duration) => Math.abs(duration - ms) < 1000))
        setImmediate(fn);
      return 0;
    },
    clearTimeout() {},
    crypto: globalThis.crypto,
    TextEncoder,
    URL,
    // `clock`: the time the script reads, moved by the test.
    ...(clock && { Date: { now: () => clock.now } }),
  });
  return {
    listeners,
    injected,
    chrome,
    pendingReads,
    readsDone: (except = []) =>
      bounded(Promise.all(pendingReads().filter((p) => !except.includes(p)))),
  };
}

test("installing or reloading the extension puts the scripts into chatgpt.com tabs already open", async () => {
  // Chrome gives those tabs no content script of their own (#206); a tab
  // that refuses one does not stop the rest, nor one whose script is not
  // done being put in (a frozen tab's, #507 review P1-02).
  const { listeners, injected } = load([{ id: 3 }, { id: 1 }, { id: 2 }], {
    hung: new Set([3]),
    now: true,
  });
  await listeners.installed({ reason: "update" });
  assert.deepEqual(injected, [
    [1, ["page.js", "content.js"]],
    [2, ["page.js", "content.js"]],
  ]);
});

test("resync ends when a tab never answers its state request", async () => {
  const waits = [];
  const posted = [];
  const { listeners } = load([{ id: 3 }], {
    hung: new Set([3]),
    now: true,
    waits,
    posted,
  });
  await listeners.installed({ reason: "update" });
  await settle();
  assert.ok(waits.includes(2000), `期限列表：${waits}`);
  assert.ok(posted.some((message) => message.type === "tabs"));
});

test("installation ends when Chrome never lists the open tabs", async () => {
  const waits = [];
  const { listeners, chrome } = load([], { now: true, waits });
  chrome.tabs.query = () => new Promise(() => {});
  await listeners.installed({ reason: "update" });
  assert.ok(waits.includes(3000), `期限列表：${waits}`);
});

test("open timeout before sending reports pressed false", async () => {
  const posted = [];
  const { listeners, chrome } = load([], { posted, now: true });
  chrome.tabs.create = () => new Promise(() => {});
  await listeners.port({ type: "open", requestId: "open-1", text: "hello" });
  await tick();
  assert.deepEqual(
    posted.find((message) => message.type === "opened"),
    {
      type: "opened",
      requestId: "open-1",
      ok: false,
      reason: "timeout",
      pressed: false,
    },
  );
});

test("opening 754: first command shares the worker deadline even for long text", async () => {
  const waits = [];
  const posted = [];
  let api;
  const { listeners, chrome } = load([], {
    now: true,
    clock: { now: 100000 },
    waits,
    posted,
    onCreate: (tab) =>
      setImmediate(() =>
        api.listeners.message(
          { type: "page", conversation: null, hidden: false },
          { tab },
        ),
      ),
  });
  api = { listeners };
  let pageAsk;
  const sendMessage = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = (tabId, message) => {
    if (message.op === "submit") {
      pageAsk = message;
      return new Promise(() => {});
    }
    return sendMessage(tabId, message);
  };
  await listeners.port({
    type: "open",
    requestId: "open-long-send",
    text: "长文本".repeat(5000),
  });
  assert.ok(waits.includes(pressBy()), `期限列表：${waits}`);
  assert.equal(pageAsk.until, pageAsk.retrySince + pressBy());
  assert.equal(pageAsk.target, "https://chatgpt.com/");
  assert.equal(
    posted.find((message) => message.type === "opened")?.reason,
    "timeout",
  );
});

// #728: chatgpt.com puts what was in a new chat's box back on the next new
// chat's page, an opening's words included. Each opening keeps their
// fingerprint, on disk, and the next one sends the page those kept before.
test("an opening sends the page the fingerprints of earlier openings' words, and keeps its own", async () => {
  const stored = {};
  let api;
  const { listeners, chrome } = load([], {
    now: true,
    stored,
    onCreate: (tab) =>
      setImmediate(() =>
        api.listeners.message(
          { type: "page", conversation: null, hidden: false },
          { tab },
        ),
      ),
  });
  api = { listeners };
  const asks = [];
  const sendMessage = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = (tabId, message) => {
    if (message.op === "submit") {
      asks.push(message);
      return Promise.resolve({ ok: false, reason: "draft", pressed: false });
    }
    return sendMessage(tabId, message);
  };
  const FIRST = "【驿窗送审 h1~0】\n第 1 轮";
  await listeners.port({ type: "open", requestId: "h1~0", text: FIRST });
  await listeners.port({ type: "open", requestId: "h2~0", text: "第 2 轮" });
  const digest = async (text) =>
    [
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(text.replace(/\s/g, "")),
        ),
      ),
    ]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  assert.equal(asks.length, 2);
  assert.equal(asks[0].prints, undefined, "none kept before the first");
  assert.equal(asks[0].conversation, null);
  assert.deepEqual(asks[1].prints, [await digest(FIRST)]);
  assert.deepEqual(stored.openedPrints, [
    await digest(FIRST),
    await digest("第 2 轮"),
  ]);
  assert.ok(
    !JSON.stringify(stored).includes("第 1 轮"),
    "fingerprints are kept, not the words",
  );
});

// #729 review P2-01: Chrome not saying what is kept, the fingerprints kept
// are not written over with this one alone.
test("an opening that cannot read the fingerprints kept does not write over them", async () => {
  const stored = { openedPrints: ["a".repeat(64)] };
  let api;
  const { listeners, chrome } = load([], {
    now: true,
    stored,
    onCreate: (tab) =>
      setImmediate(() =>
        api.listeners.message(
          { type: "page", conversation: null, hidden: false },
          { tab },
        ),
      ),
  });
  api = { listeners };
  const get = chrome.storage.local.get;
  let reads = 0;
  chrome.storage.local.get = async (keys) => {
    if ([keys].flat().includes("openedPrints") && ++reads === 2)
      throw new Error("storage unavailable");
    return get(keys);
  };
  const sendMessage = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = (tabId, message) =>
    message.op === "submit"
      ? Promise.resolve({ ok: false, reason: "draft", pressed: false })
      : sendMessage(tabId, message);
  await listeners.port({ type: "open", requestId: "h1~0", text: "第 1 轮" });
  assert.equal(reads, 2);
  assert.deepEqual(stored.openedPrints, ["a".repeat(64)]);
});

test("focus times out when tabs.update never answers", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const waits = [];
  const { listeners, chrome } = load(
    [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }],
    { now: true, waits },
  );
  listeners.message(
    { type: "page", conversation, hidden: false },
    { tab: { id: 2 } },
  );
  await listeners.port({ type: "watch", conversations: [conversation] });
  chrome.tabs.update = () => new Promise(() => {});
  await listeners.port({ type: "focus", conversation });
  assert.ok(waits.includes(3000), `期限列表：${waits}`);
});

test("focus ends when Chrome never creates or focuses a tab", async () => {
  const waits = [];
  const { listeners, chrome } = load([], { now: true, waits });
  chrome.tabs.create = () => new Promise(() => {});
  await listeners.port({ type: "focus", conversation: "missing" });
  assert.ok(waits.includes(3000), `创建期限列表：${waits}`);

  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const windowWaits = [];
  const other = load(
    [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }],
    { now: true, waits: windowWaits },
  );
  other.listeners.message(
    { type: "page", conversation, hidden: false },
    { tab: { id: 2 } },
  );
  other.chrome.tabs.update = async () => ({ id: 2, windowId: 1 });
  other.chrome.windows.update = () => new Promise(() => {});
  await other.listeners.port({ type: "focus", conversation });
  assert.ok(windowWaits.includes(3000), `聚焦期限列表：${windowWaits}`);
});

test("sending timeout leaves pressed unknown", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const { listeners, chrome } = load(
    [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }],
    { posted, watched: [conversation], now: true },
  );
  listeners.message(
    { type: "page", conversation, hidden: false },
    { tab: { id: 2 } },
  );
  await listeners.port({ type: "watch", conversations: [conversation] });
  const sendMessage = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = (tabId, message) =>
    message.op === "submit"
      ? new Promise(() => {})
      : sendMessage(tabId, message);
  await listeners.port({
    type: "send",
    requestId: "send-1",
    conversation,
    text: "hello",
  });
  await settle();
  assert.equal(
    posted.find((message) => message.type === "sent")?.reason,
    "timeout",
  );
  assert.equal(
    posted.find((message) => message.type === "sent")?.pressed,
    undefined,
    "the timeout does not claim the words were or were not sent",
  );
});

// #356: PostPane heard nothing of a turn it waits on. The tab showing the
// conversation is asked to tell its newest reply again; one whose script
// was cut off gets one first.
test("reading again asks the conversation's tab, putting a script in first if it has none", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const asked = [];
  const tabs = [{ id: 2, url: `https://chatgpt.com/g/p/c/${conversation}` }];
  const { listeners, injected } = load(tabs, {
    asked,
    dead: new Set([2]),
    watched: [conversation],
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  // Asked whether it is there, it says nothing; with the script, it does,
  // and is read.
  assert.deepEqual(asked, [[2, "reread"]]);
  assert.deepEqual(injected, [[2, ["page.js", "content.js"]]]);
  // One not on the watch list is not read.
  await listeners.port({ type: "reread", conversation: "other" });
  assert.equal(asked.length, 1);
});

// #507: 2026-11-21 a discarded tab was read 128 times, two minutes apart,
// each `unreachable`: it takes no script, and nothing loaded it again.
test("reading again loads a tab again that Chrome unloaded", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const asked = [];
  const posted = [];
  const reloaded = [];
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${conversation}`,
      status: "unloaded",
    },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners } = load(tabs, {
    asked,
    posted,
    reloaded,
    dead: new Set([2]),
    unreachable: new Set([2]),
    watched: [conversation],
    answers: [{ ok: true, told: true, loaded: true }],
    now: true,
    onReload: (tabId) =>
      listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.deepEqual(reloaded, [2]);
  const [found] = posted.filter((m) => m.type === "reread");
  assert.equal(found.outcome, "told");
  assert.equal(found.reloaded, true);
  // Loaded again and still nothing: said so, and not loaded a second time.
  const still = load(tabs, {
    posted,
    reloaded,
    dead: new Set([2]),
    unreachable: new Set([2]),
    watched: [conversation],
    now: true,
  });
  posted.length = reloaded.length = 0;
  still.chrome.tabs.reload = async (tabId) => void reloaded.push(tabId);
  await new Promise((resolve) => setImmediate(resolve));
  await still.listeners.port({ type: "reread", conversation });
  assert.deepEqual(reloaded, [2]);
  assert.equal(posted.find((m) => m.type === "reread").outcome, "unreachable");
});

// #544 (E6): the conversation's tab was closed while its answer was waited
// on. A read again makes none (#433) and says so, rather than leaving
// PostPane to end the wait as "ChatGPT did not answer". Another
// conversation's tab is not its tab.
test("a read again with no tab of the conversation left says it was closed", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const tabs = [{ id: 3, url: "https://chatgpt.com/c/someone-else" }];
  const { listeners } = load(tabs, {
    posted,
    watched: [conversation],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.equal(tabs.length, 1, "没有另开标签页");
  assert.equal(posted.find((m) => m.type === "reread").outcome, "closed");
});

// #507 review P1-01, P1-02: a page that says nothing may be writing the very
// answer waited for; loading it again would end that. It is left as it is,
// and the conversation read in a tab made for it. A script that is not done
// being put in (a frozen tab's) does not hold the read up.
test("reading again leaves an unresponsive tab alone and does not make another", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const reloaded = [];
  const asked = [];
  const tabs = [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners } = load(tabs, {
    posted,
    reloaded,
    asked,
    hung: new Set([2]),
    watched: [conversation],
    answers: [{ ok: true, told: true, loaded: true }],
    now: true,
    onCreate: (tab) => setImmediate(() => listeners.message(page, { tab })),
  });
  await new Promise((resolve) => setImmediate(resolve));
  listeners.message(page, { tab: { id: 2 } });
  await listeners.port({ type: "reread", conversation });
  assert.deepEqual(reloaded, []);
  assert.deepEqual(asked, []);
  assert.equal(tabs.length, 1, "没有另开标签页");
  const [found] = posted.filter((m) => m.type === "reread");
  assert.equal(found.outcome, "unreachable");
  assert.equal("reloaded" in found, false);
});

// #507 review P2-01: the tab loaded again is the one read, and the one asked
// after; a listed tab that is gone is passed over for another showing the
// conversation, which is asked, not loaded again.
test("reading again loads and asks the tab that did not answer, not another showing the conversation", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const url = `https://chatgpt.com/c/${conversation}`;
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const read = async (tabs) => {
    const asked = [];
    const posted = [];
    const reloaded = [];
    const { listeners } = load(tabs, {
      asked,
      posted,
      reloaded,
      dead: new Set([2]),
      unreachable: new Set([2]),
      watched: [conversation],
      answers: [{ ok: true, told: true, loaded: true }],
      now: true,
      onReload: (tabId) =>
        listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
    });
    await new Promise((resolve) => setImmediate(resolve));
    listeners.message(page, { tab: { id: 2 } });
    await listeners.port({ type: "reread", conversation });
    const [found] = posted.filter((m) => m.type === "reread");
    return { asked, reloaded, outcome: found.outcome };
  };
  const both = await read([
    { id: 5, url },
    { id: 2, url, discarded: true },
  ]);
  assert.deepEqual(both.reloaded, [2]);
  assert.deepEqual(both.asked.at(-1), [2, "reread"]);
  assert.equal(both.outcome, "told");
  const gone = await read([{ id: 5, url }]);
  assert.deepEqual(gone.reloaded, []);
  assert.deepEqual(gone.asked.at(-1), [5, "reread"]);
  assert.equal(gone.outcome, "told");
});

// #507 review P2-01: Chrome may have dropped a tab from the list by the time
// a read finds it gone; and a listed tab may show another conversation by
// now. Either way the read goes on to a tab that does show this one.
test("reading again passes over a tab closed meanwhile, or showing another conversation, for one that shows this", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const url = `https://chatgpt.com/c/${conversation}`;
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const read = async (options, rig) => {
    const asked = [];
    const posted = [];
    const reloaded = [];
    const tabs = [
      { id: 2, url },
      { id: 5, url },
    ];
    const kit = load(tabs, {
      asked,
      posted,
      reloaded,
      watched: [conversation],
      answers: [{ ok: true, told: true, loaded: true }],
      now: true,
      ...options,
    });
    rig?.(kit, tabs);
    await new Promise((resolve) => setImmediate(resolve));
    kit.listeners.message(page, { tab: { id: 2 } });
    await kit.listeners.port({ type: "reread", conversation });
    const [found] = posted.filter((m) => m.type === "reread");
    return { asked, reloaded, outcome: found.outcome };
  };
  // Closed as it is asked whether it is there: `onRemoved` drops it from
  // the list before the read looks for it.
  const closed = await read({}, ({ chrome, listeners }, tabs) => {
    const { sendMessage } = chrome.tabs;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (tabId !== 2 || message.op !== "alive")
        return sendMessage(tabId, message);
      tabs.splice(
        tabs.findIndex((tab) => tab.id === 2),
        1,
      );
      listeners.removed(2);
      throw new Error("Receiving end does not exist.");
    };
  });
  assert.deepEqual(closed, {
    asked: [[5, "reread"]],
    reloaded: [],
    outcome: "told",
  });
  // Showing another conversation by now, as its page says.
  const moved = await read({ shows: { 2: "another" } });
  assert.deepEqual(moved, {
    asked: [[5, "reread"]],
    reloaded: [],
    outcome: "told",
  });
});

// The same found only as the page is read: not taken for a page still
// waiting on its answer.
test("a page that shows another conversation by the time it is read counts as not reached", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const tabs = [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }];
  const { listeners } = load(tabs, {
    posted,
    watched: [conversation],
    answers: [{ ok: false, reason: "other-conversation" }],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.equal(posted.find((m) => m.type === "reread").outcome, "unreachable");
});

// #509: words never known to have gone in are looked for in a tab of the
// conversation, loaded again so it shows what ChatGPT has; every prompt it
// holds is read: the words begin with a line naming their request. The page
// loads itself again only when it says, at that moment, that it may
// (`stood`: true by default; false when it writes, holds a draft or shows
// another conversation, #509 round 1 P1-03).
const finding = async (
  answers,
  {
    loads = true,
    watched = true,
    stood = true,
    after = "p7",
    // The tab as Chrome has it; its page says nothing and takes no script
    // (`dead`), or neither is done in time (`hung`); a tab made reports.
    tab = {},
    dead = false,
    hung = false,
    makes = false,
  } = {},
) => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const reloaded = [];
  const sent = [];
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}`, ...tab },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners } = load(tabs, {
    posted,
    reloaded,
    sent,
    answers: [...(dead || hung ? [] : [stood]), ...answers],
    watched: watched ? [conversation] : [],
    dead: new Set(dead ? [2] : []),
    unreachable: new Set(dead ? [2] : []),
    hung: new Set(hung ? [2] : []),
    now: true,
    onReload: (tabId) =>
      loads &&
      listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
    onCreate: (tab) =>
      makes && setImmediate(() => listeners.message(page, { tab })),
  });
  await new Promise((resolve) => setImmediate(resolve));
  const request = "h1~send5";
  await listeners.port({ type: "find", conversation, request, after });
  const [found] = posted.filter((m) => m.type === "found");
  assert.deepEqual(
    [found.conversation, found.request],
    [conversation, request],
  );
  for (const [, m] of sent.filter(([, m]) => m.op === "asked"))
    assert.deepEqual([m.request, m.after], [request, after]);
  return {
    outcome: found.outcome,
    ...(found.promptId !== undefined && { promptId: found.promptId }),
    ...(found.heldBy !== undefined && { heldBy: found.heldBy }),
    reloaded,
    asked: sent
      .filter(([, m]) => ["asked", "reload"].includes(m.op))
      .map(([tabId, m]) => [tabId, m.op]),
  };
};
const shows = (there, more = {}) => ({
  here: true,
  loaded: true,
  there,
  twice: false,
  promptId: there ? "p9" : null,
  anchored: true,
  unreadable: false,
  streaming: false,
  ...more,
});
const RELOAD = [2, "reload"];
const ASKED = [2, "asked"];

// #701: two looks for the same words may be out at once and answer in any
// order. Each answer says which look it is, as PostPane numbered it.
test("a look's answer says which look it was", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const { listeners } = load(
    [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }],
    { posted, answers: [], watched: [], now: true },
  );
  await new Promise((resolve) => setImmediate(resolve));
  const request = "h1~send5";
  await listeners.port({ type: "find", conversation, request, look: 3 });
  await listeners.port({ type: "find", conversation, request });
  const found = posted.filter((m) => m.type === "found");
  assert.deepEqual(
    found.map((m) => [m.request, m.look]),
    [
      [request, 3],
      [request, undefined],
    ],
  );
});

test("words looked for are found among the prompts of the tab loaded again, with their prompt's id", async () => {
  const found = await finding([shows(true)]);
  assert.deepEqual(found, {
    outcome: "there",
    promptId: "p9",
    reloaded: [2],
    // The page loads itself again, then is read.
    asked: [RELOAD, ASKED],
  });
});

// #509 round 1 P1-01: Changhao may have asked something after the words.
test("words are absent only when no prompt names them, read twice, past the last prompt known to have gone in", async () => {
  assert.equal((await finding([shows(false), shows(false)])).outcome, "absent");
  // There by the second read: the page was still drawing.
  const late = await finding([shows(false), shows(true)]);
  assert.deepEqual([late.outcome, late.promptId], ["there", "p9"]);
  for (const answers of [
    // An answer being written, at either read.
    [shows(false, { streaming: true }), shows(false)],
    [shows(false), shows(false, { streaming: true })],
    [shows(false), { loaded: false }],
    // The history may not reach back past the words.
    [shows(false, { anchored: false }), shows(false)],
    [shows(false), shows(false, { anchored: false })],
    // A prompt after the last known one shows no words: maybe theirs.
    [shows(false, { unreadable: true }), shows(false)],
    [shows(false), shows(false, { unreadable: true })],
  ])
    assert.equal(
      (await finding(answers)).outcome,
      "unread",
      JSON.stringify(answers),
    );
  // No prompt known to have gone in before them: never absent.
  const unanchored = { after: null };
  assert.equal(
    (await finding([shows(false), shows(false)], unanchored)).outcome,
    "unread",
  );
});

// #509 round 1 P1-02: two prompts naming the request: neither is taken.
test("words named by two prompts are not known", async () => {
  for (const answers of [
    [shows(true, { there: false, twice: true })],
    [shows(false), shows(false, { twice: true })],
  ])
    assert.equal((await finding(answers)).outcome, "unread");
});

test("words looked for in a page that cannot be read are not known", async () => {
  // Its history never drawn, however often asked.
  const undrawn = await finding(Array(8).fill({ loaded: false }));
  assert.equal(undrawn.outcome, "unread");
  // The tab does not load again in time: its page is not asked.
  const unloaded = await finding([shows(false), shows(false)], {
    loads: false,
  });
  assert.deepEqual([unloaded.outcome, unloaded.asked], ["unread", [RELOAD]]);
  // Not a conversation of PostPane's: not read.
  const other = await finding([shows(true)], { watched: false });
  assert.deepEqual([other.outcome, other.reloaded], ["unread", []]);
});

// #507 review P1-01, #509 round 1 P1-03: words not known to have gone in
// often did, and their answer is being written; or Changhao has words in
// hand on the page. Loading the tab again would lose either.
test("words are not looked for by loading again a page that writes, holds a draft, or does not say", async () => {
  // The page says it may not be loaded again (it writes, holds a draft, or
  // shows another conversation by now).
  const refused = await finding([shows(true)], { stood: false });
  assert.deepEqual(refused, {
    outcome: "unread",
    heldBy: "busy",
    reloaded: [],
    asked: [RELOAD],
  });
  // A page from 0.2.24 on says why (#705).
  const draft = await finding([shows(true)], {
    stood: { reload: false, why: "draft" },
  });
  assert.equal(draft.heldBy, "draft");
  // It says nothing, and takes no script in time: left as it is, and the
  // words looked for in a tab made for the conversation.
  const silent = await finding([shows(true)], { hung: true, makes: true });
  assert.deepEqual(silent, {
    outcome: "there",
    promptId: "p9",
    reloaded: [],
    asked: [[99, "asked"]],
  });
  // A tab Chrome discarded runs no page: loaded again, and read once.
  const discarded = await finding([shows(true)], {
    dead: true,
    tab: { discarded: true },
  });
  assert.deepEqual(discarded, {
    outcome: "there",
    promptId: "p9",
    reloaded: [2],
    asked: [ASKED],
  });
});

// #356 P2-02: a tab that has not drawn its history yet (just opened) is asked
// again shortly, a few times, until it has or gives up; not every two minutes.
test("reading again asks a tab without its history again, a few times", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const asked = [];
  const tabs = [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }];
  const unloaded = { ok: true, streaming: false, told: false, loaded: false };
  const { listeners } = load(tabs, {
    asked,
    watched: [conversation],
    answers: [unloaded, unloaded, { ok: true, told: true, loaded: true }],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.equal(asked.length, 3, "asked until the history was there");
  const never = [];
  const again = load(tabs, {
    asked: never,
    watched: [conversation],
    answers: Array(10).fill(unloaded),
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await again.listeners.port({ type: "reread", conversation });
  // Then loaded again (#669), which this page does not come back from, and
  // left to PostPane.
  assert.deepEqual(
    never.map(([, op]) => op),
    [...Array(6).fill("reread"), "reload"],
    "once and five more",
  );
});

// #410: ChatGPT draws nothing new in a tab in the background. An answer the
// tab holds but has not drawn gets the tab put in front for a moment; the tab
// that was in front comes back. One already in front is left as it is.
test("an answer not drawn in a background tab is read with the tab in front, then the front tab comes back", async () => {
  const conversation = "6afd1d01-7f94-83ee-9a56-242c44a95051";
  const asked = [];
  const fronted = [];
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${conversation}`,
      active: false,
      windowId: 9,
    },
    { id: 5, url: "https://chatgpt.com/c/other", active: true, windowId: 9 },
  ];
  const undrawn = {
    ok: true,
    streaming: false,
    told: false,
    loaded: true,
    undrawn: true,
  };
  const { listeners } = load(tabs, {
    asked,
    fronted,
    watched: [conversation],
    answers: [undrawn, undrawn, { ok: true, told: true, loaded: true }],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.equal(asked.length, 3, "asked in front until told");
  assert.deepEqual(fronted, [2, 5]);
  // Already in front: nothing is moved.
  const still = [];
  tabs[0].active = true;
  tabs[1].active = false;
  const again = load(tabs, {
    fronted: still,
    watched: [conversation],
    answers: [undrawn],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await again.listeners.port({ type: "reread", conversation });
  assert.deepEqual(still, []);
});

// #457: #439's answer stayed undrawn in a tab whose window was not on screen,
// and nothing said so. Each read again tells PostPane what it found and how
// the tab stood: hidden, in front of its window, its window minimized, put
// in front for the read.
const readsOf = (posted) => posted.filter((m) => m.type === "reread");

// Round 4 review P1-04: PostPane forgets an answer being written when it
// starts again, and so does a worker; each tab writing says so again.
test("a tab writing when PostPane or the worker starts again tells a beginning", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}` },
    {
      id: 3,
      url: "https://chatgpt.com/c/6af7ec47-c0f4-83ee-9b9e-000000000003",
    },
  ];
  const posted = [];
  const { chrome, listeners } = load(tabs, { posted, now: true });
  chrome.tabs.sendMessage = async (tabId, message) =>
    message.op === "state"
      ? {
          conversation: tabs
            .find((tab) => tab.id === tabId)
            .url.split("/c/")[1],
          streaming: tabId === 2,
          hidden: true,
          title: "审核",
          // The newest prompt on the page; the one being answered is
          // `writingFor`, when drawn (round 5 review P1-04).
          promptId: `old${tabId}`,
          writingFor: `p${tabId}`,
        }
      : null;
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  const starts = () =>
    posted.filter((m) => m.type === "turn" && m.phase === "start");
  assert.deepEqual(
    starts().map((m) => [m.conversation, m.promptId, m.again, m.tab]),
    [[conversation, "p2", true, 2]],
  );
  // PostPane starts again: the port is made anew, and each says again.
  posted.length = 0;
  listeners.gone();
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  assert.equal(starts().length, 1);
  // What a tab tells goes on with which tab told it (round 5 review P1-04).
  posted.length = 0;
  listeners.message(
    { type: "turn", phase: "start", conversation, promptId: null },
    { tab: { id: 7 } },
  );
  assert.equal(starts()[0].tab, 7);
});

// Review P2-04: what Chrome says of a tab is not waited on without end.
test("Chrome not saying how a tab stands, or not putting it in front, does not hold a read", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}`, windowId: 1 },
    { id: 3, url: "https://chatgpt.com/", windowId: 1, active: true },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const read = async (answer, rig) => {
    tabs[0].active = false;
    tabs[1].active = true;
    const posted = [];
    const fronted = [];
    const { listeners, chrome } = load(tabs, {
      posted,
      fronted,
      watched: [conversation],
      answers: Array(5).fill(answer),
      now: true,
    });
    await tick();
    listeners.message(page, { tab: { id: 2 } });
    rig(chrome);
    await listeners.port({ type: "reread", conversation });
    return { found: posted.find((m) => m.type === "reread"), fronted };
  };
  const told = { ok: true, told: true, loaded: true };
  const stood = await read(told, (chrome) => {
    chrome.tabs.get = never;
    chrome.windows.get = never;
  });
  assert.equal(stood.found.outcome, "told");
  assert.equal(stood.found.active, false);
  // Not known to be in front, it is not read as if it were.
  const undrawn = { ok: true, undrawn: true, loaded: true };
  const unasked = await read(undrawn, (chrome) => (chrome.tabs.query = never));
  assert.equal(unasked.found.outcome, "undrawn");
  assert.deepEqual(unasked.fronted, [], "no tab is put in front");
  // Asked to the front with no word back: not known to be in front, so
  // nothing is moved back (round 4 review P2-05): the person may have moved
  // on meanwhile, and a late move to it is not crossed.
  const late = await read(undrawn, (chrome) => {
    const { update } = chrome.tabs;
    chrome.tabs.update = (tabId, to) =>
      tabId === 2 ? never() : update(tabId, to);
  });
  assert.equal(late.found.outcome, "undrawn");
  assert.equal(late.found.fronted, true);
  assert.deepEqual(late.fronted, []);
});

// Round 4 and 5 review P2-05: the person moved to another tab, window or app
// while the answer was read in front, or came to the window: that stays as
// it is. One in another app all along gets the tab back.
test("a tab put in front for a read is moved back from only while it and its window's focus are as they were", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}`, windowId: 1 },
    { id: 3, url: "https://chatgpt.com/", windowId: 1, active: true },
    { id: 4, url: "https://chatgpt.com/", windowId: 1 },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const read = async (moves, focus = [true, true], rig = () => {}) => {
    const posted = [];
    const fronted = [];
    tabs.forEach((tab) => (tab.active = tab.id === 3));
    const window = { state: "normal", focused: focus[0] };
    const { listeners, chrome } = load(tabs, {
      windows: { 1: window },
      posted,
      fronted,
      watched: [conversation],
      answers: Array(5).fill({ ok: true, undrawn: true, loaded: true }),
      now: true,
    });
    await tick();
    listeners.message(page, { tab: { id: 2 } });
    const { sendMessage } = chrome.tabs;
    let asks = 0;
    chrome.tabs.sendMessage = async (tabId, message) => {
      // Asked again with the tab in front: the person moves to tab 4.
      if (message.op === "reread" && ++asks === 2) {
        if (moves === true) chrome.tabs.activate(4);
        // To another tab and back to the one read: it is in front again,
        // but the person chose (round 6 review P2-05).
        if (moves === "back")
          (chrome.tabs.activate(4), chrome.tabs.activate(2));
        window.focused = focus[1];
        if (focus[1] === "never") chrome.windows.get = never;
      }
      return sendMessage(tabId, message);
    };
    rig(chrome);
    await listeners.port({ type: "reread", conversation });
    return fronted;
  };
  assert.deepEqual(await read(false), [2, 3], "in front still: moved back");
  assert.deepEqual(await read("back"), [2], "went away and back");
  // Round 6 review P2-05: the person chooses a tab while Chrome is asked
  // whether the window has the focus, before the read or after it (the
  // first ask is how the tab stood, before it is put in front).
  const choosing = (at) => (chrome) => {
    const { get } = chrome.windows;
    let asked = 0;
    chrome.windows.get = async (id) => {
      if (++asked === at) chrome.tabs.activate(4);
      return get(id);
    };
  };
  assert.deepEqual(await read(false, [true, true], choosing(2)), [], "before");
  assert.equal(tabs.find((tab) => tab.active).id, 4);
  assert.deepEqual(await read(false, [true, true], choosing(3)), [2], "after");
  assert.equal(tabs.find((tab) => tab.active).id, 4);
  // Round 7 review P2-05: the person chooses a tab while Chrome is first
  // asked how the tab stands, before anything is watched as it was.
  const choosingAsTabIs = (at) => (chrome) => {
    const { get } = chrome.tabs;
    let asked = 0;
    chrome.tabs.get = async (id) => {
      const answer = await get(id);
      if (id === 2 && ++asked === at) chrome.tabs.activate(4);
      return answer;
    };
  };
  assert.deepEqual(await read(false, [true, true], choosingAsTabIs(2)), []);
  assert.equal(tabs.find((tab) => tab.active).id, 4);
  // ...or while it is being put in front, which Chrome does after: nothing
  // is put back, theirs not either, and it is not read (#518: who made the
  // last move is not guessed; the ChatGPT tab may stay in front).
  const late = (chrome) => {
    const { update } = chrome.tabs;
    chrome.tabs.update = async (id, to) => {
      if (id === 2) chrome.tabs.activate(4);
      return update(id, to);
    };
  };
  assert.deepEqual(await read(false, [true, true], late), [2], "late");
  assert.equal(tabs.find((tab) => tab.active).id, 2);
  assert.deepEqual(await read(true), [2], "the person's choice stays");
  assert.equal(tabs.find((tab) => tab.active).id, 4);
  // The tab in front of its window still, but the person went to another
  // window or app: its window is left as it is now.
  assert.deepEqual(await read(false, [true, false]), [2], "moved away");
  // In another app all along: nothing of the person's moved, it goes back.
  assert.deepEqual(await read(false, [false, false]), [2, 3], "never here");
  // Came to the window meanwhile: they see what they came to.
  assert.deepEqual(await read(false, [false, true]), [2], "came to it");
  // Chrome does not say in time whether the window has the focus.
  assert.deepEqual(await read(false, [true, "never"]), [2], "not known");
});

test("reading again tells PostPane what it found and how the tab stood", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${conversation}`,
      active: true,
      windowId: 9,
    },
  ];
  const undrawn = {
    ok: true,
    streaming: false,
    told: false,
    loaded: true,
    undrawn: true,
  };
  const posted = [];
  const { listeners } = load(tabs, {
    posted,
    watched: [conversation],
    answers: [undrawn],
    windows: { 9: { state: "minimized" } },
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.message(
    { type: "page", conversation, hidden: true, streaming: false },
    { tab: { id: 2 } },
  );
  await listeners.port({ type: "reread", conversation });
  assert.deepEqual(readsOf(posted), [
    {
      type: "reread",
      conversation,
      outcome: "undrawn",
      hidden: true,
      active: true,
      minimized: true,
      fronted: false,
    },
  ]);
});

test("a read again says whether it was told, in front or not, still written, or found nothing yet", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const tabs = () => [
    {
      id: 2,
      url: `https://chatgpt.com/c/${conversation}`,
      active: false,
      windowId: 9,
    },
    { id: 5, url: "https://chatgpt.com/c/other", active: true, windowId: 9 },
  ];
  const undrawn = {
    ok: true,
    streaming: false,
    told: false,
    loaded: true,
    undrawn: true,
  };
  const told = { ok: true, streaming: false, told: true, loaded: true };
  // Read so, loaded again once (#669), and read so still, in front too.
  const again = (answer, outcome) => {
    const tries = answer.loaded ? 1 : 6;
    const asks = [...Array(tries).fill(answer), true];
    return [[...asks, ...Array(tries + 3).fill(answer)], outcome, true];
  };
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const cases = [
    [[told], "told", false],
    [[undrawn, undrawn, told], "told", true],
    [[undrawn, undrawn, undrawn, undrawn], "undrawn", true],
    [
      [{ ok: true, streaming: true, told: false, loaded: true }],
      "streaming",
      false,
    ],
    [
      [{ ok: true, streaming: false, told: false, loaded: true }],
      "waiting",
      false,
    ],
    again(
      { ok: true, streaming: false, told: false, loaded: false },
      "unloaded",
    ),
    // #548: a page that cannot find what PostPane reads says what, told or not.
    again(
      {
        ok: true,
        streaming: false,
        told: false,
        loaded: false,
        missing: ["answers"],
      },
      "changed",
    ),
    again(
      {
        ok: true,
        streaming: false,
        told: true,
        loaded: true,
        missing: ["prompt-ids"],
      },
      "changed",
    ),
  ];
  for (const [answers, outcome, fronted] of cases) {
    const posted = [];
    const { listeners } = load(tabs(), {
      posted,
      watched: [conversation],
      answers: [...answers],
      now: true,
      onReload: (tabId) =>
        listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
    });
    await new Promise((resolve) => setImmediate(resolve));
    await listeners.port({ type: "reread", conversation });
    const [read] = readsOf(posted);
    assert.equal(read?.outcome, outcome, JSON.stringify(answers[0]));
    assert.deepEqual(read.missing, answers.at(-1).missing, outcome);
    assert.equal(read.fronted, fronted, outcome);
    assert.equal(read.active, false);
    assert.equal(read.minimized, false);
  }
  // A tab that cannot be reached even with a script put in (the stub
  // refuses tab 1 one): left as it is, with no replacement tab made.
  const posted = [];
  const { listeners } = load(
    [
      {
        id: 1,
        url: `https://chatgpt.com/c/${conversation}`,
        active: true,
        windowId: 9,
      },
    ],
    { posted, watched: [conversation], dead: new Set([1]), now: true },
  );
  await new Promise((resolve) => setImmediate(resolve));
  await listeners.port({ type: "reread", conversation });
  assert.equal(readsOf(posted)[0]?.outcome, "unreachable");
  // One not on the watch list says nothing.
  const none = [];
  const other = load(tabs(), {
    posted: none,
    watched: [conversation],
    now: true,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await other.listeners.port({ type: "reread", conversation: "other" });
  assert.deepEqual(readsOf(none), []);
});

// #466: words send was never pressed for did not go, and PostPane lets them
// go again; pressed on either try, or the tab gone meanwhile, it cannot
// know, and stays unsure of them. What the extension tells of each sending.
/** What PostPane is told of a sending to a tab that is there (`tab: false`:
 * to none). `rig` changes the browser first; `submits` takes what the page
 * was asked, `waits` the pauses of the sending alone. */
const sending = async (
  answers,
  {
    text = "下一轮",
    watched = true,
    // #507, the tab the conversation is listed in: its script cut off
    // (`dead`); `discarded` by Chrome, so it runs no page and takes no
    // script; `refuses` a script though not discarded (an error page);
    // `frozen`: it says nothing, and a script put in is not done in time.
    dead = false,
    discarded = false,
    refuses = false,
    frozen = false,
    // What Chrome says of the tab beside that, and other tabs open.
    tab = true,
    more = [],
    rig,
    clock = null,
    submits = [],
    waits = [],
    reloaded = [],
    asked = [],
    // #507: loaded again, or made, the tab's page reports (`true`), or
    // never does.
    reloads = false,
    makes = false,
    // The scripts put in on the way, and the tabs made.
    scripts = [],
    made = [],
  } = {},
) => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const there = {
    id: 7,
    url: `https://chatgpt.com/c/${conversation}`,
    active: false,
    windowId: 1,
    ...(discarded && { discarded }),
    ...(typeof tab === "object" && tab),
  };
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const silent = dead || discarded || refuses;
  const { listeners, chrome, injected } = load(
    tab ? [there, ...more] : [...more],
    {
      posted,
      waits,
      clock,
      asked,
      watched: watched ? [conversation] : [],
      answers: [...answers],
      dead: new Set(silent ? [7, there.id] : []),
      unreachable: new Set(discarded || refuses ? [7, there.id] : []),
      hung: new Set([
        ...(frozen ? [7] : []),
        ...more.filter((tab) => tab.hung).map((tab) => tab.id),
      ]),
      now: true,
      reloaded,
      onReload: (tabId) =>
        reloads &&
        listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
      onCreate: (tab) => {
        made.push(tab.url);
        if (makes) setImmediate(() => listeners.message(page, { tab }));
      },
    },
  );
  const { sendMessage } = chrome.tabs;
  chrome.tabs.sendMessage = (tabId, message) => {
    if (message.op === "submit") submits.push(message);
    const sent = sendMessage(tabId, message);
    if (message.op !== "submit" || message.retryTurn || message.verify)
      return sent;
    // The fixture's unchanged conversation supplies a retry stamp just
    // like the real content script. Receipts without one are tested below.
    return sent.then((r) =>
      r?.pressed === false
        ? { ...r, retryTurn: { key: "first", prompt: "p2", answer: "m2" } }
        : r,
    );
  };
  rig?.(chrome, listeners);
  await new Promise((resolve) => setImmediate(resolve));
  if (tab) listeners.message(page, { tab: { id: 7 } });
  waits.length = 0;
  await listeners.port({
    type: "send",
    requestId: "r1",
    conversation,
    text,
  });
  scripts.push(...injected);
  const [sent] = posted.filter((m) => m.type === "sent");
  return sent;
};
const unsent = (reason, pressed) => ({ ok: false, reason, pressed });

test("a sending says whether send was pressed, on either try", async () => {
  assert.deepEqual(await sending([unsent("busy", false)]), {
    type: "sent",
    requestId: "r1",
    ...unsent("busy", false),
  });
  const twice = [
    unsent("composer-mismatch", false),
    unsent("composer-mismatch", false),
  ];
  assert.equal((await sending(twice)).pressed, false);
  // Pressed the first time: whatever the second try says, it may have gone.
  const pressedFirst = await sending([
    unsent("send-failed", true),
    unsent("busy", false),
  ]);
  assert.deepEqual(
    [pressedFirst.ok, pressedFirst.reason, pressedFirst.pressed],
    [false, "busy", true],
  );
  const wentSecond = await sending([unsent("send-failed", true), { ok: true }]);
  assert.equal(wentSecond.ok, true);
});

// #544-6 (2026-11-30, the first daily self-check; relays 11-28 15:31,
// 11-29 21:25 and 21:52): a tab opened or kept in the background showed no
// composer in 15 seconds, and the words never went. Put in front, it does.
test("a page that shows no composer is put in front and tried again", async () => {
  const went = await sending([unsent("no-composer", false), { ok: true }]);
  assert.equal(went.ok, true);
  const never = await sending([
    unsent("no-composer", false),
    unsent("no-composer", false),
  ]);
  assert.deepEqual(
    [never.ok, never.reason, never.pressed],
    [false, "no-composer", false],
  );
});

// #756: the site in Codex mode is no page left undrawn. Asked once only, the
// tab not put in front, though a second try would have been answered.
test("a page in Codex mode is not put in front and not tried again", async () => {
  const submits = [];
  const fronted = [];
  const went = await sending([unsent("codex-mode", false), { ok: true }], {
    submits,
    rig: (chrome) => {
      const { update } = chrome.tabs;
      chrome.tabs.update = async (tabId, change) => {
        if (change.active) fronted.push(tabId);
        return update?.(tabId, change);
      };
    },
  });
  assert.deepEqual(
    [went.ok, went.reason, went.pressed],
    [false, "codex-mode", false],
  );
  assert.equal(submits.length, 1);
  assert.deepEqual(fronted, []);
});

test("a sending never begun is told as not pressed, a tab gone meanwhile as not known", async () => {
  assert.deepEqual(await sending([], { watched: false }), {
    type: "sent",
    requestId: "r1",
    ...unsent("not-watched", false),
  });
  // Gone once the page was found there: it may have pressed.
  const meanwhile = (chrome) => {
    const { sendMessage } = chrome.tabs;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message.op === "submit")
        throw new Error("Receiving end does not exist.");
      return sendMessage(tabId, message);
    };
  };
  const gone = await sending([], { rig: meanwhile });
  assert.equal(gone.reason, "tab-closed");
  assert.equal("pressed" in gone, false);
});

// #507: a tab Chrome discarded is still listed, and does not answer.
// 2026-11-21: words to one came back `tab-closed` in 0.3 s, or not at all,
// and were kept as not known to have gone; the handoff took no words since.
test("a tab Chrome discarded is loaded again, and the words go to it", async () => {
  const submits = [];
  const reloaded = [];
  const made = [];
  const sent = await sending([], {
    discarded: true,
    reloads: true,
    submits,
    reloaded,
    made,
  });
  assert.deepEqual(reloaded, [7]);
  assert.deepEqual(made, [], "no other tab is made for it");
  assert.equal(submits.length, 1, "asked to send once, after it loaded");
  assert.equal(sent.ok, true);
});

// As Chromium 156 does it (2026-11-22, `real-chromium/probe-discard.log`):
// a discarded tab has a new id, and the one it had, still listed, is no
// tab's. The tab is found at its address.
test("a discarded tab listed under the id it had is found at its address and loaded again", async () => {
  const reloaded = [];
  const made = [];
  const asked = [];
  const renamed = (chrome) => {
    const { get } = chrome.tabs;
    chrome.tabs.get = async (tabId) => {
      if (tabId === 7) throw new Error("No tab with id: 7.");
      return get(tabId);
    };
  };
  const sent = await sending([], {
    tab: { id: 8 },
    discarded: true,
    reloads: true,
    rig: renamed,
    reloaded,
    made,
    asked,
  });
  assert.deepEqual(reloaded, [8]);
  assert.deepEqual(made, []);
  assert.deepEqual(asked, [[8, "submit"]]);
  assert.equal(sent.ok, true);
});

test("a discarded tab that does not load again in time is told as not pressed", async () => {
  const submits = [];
  const reloaded = [];
  const waits = [];
  const sent = await sending([], {
    discarded: true,
    submits,
    reloaded,
    waits,
  });
  assert.deepEqual(reloaded, [7]);
  assert.deepEqual(submits, [], "the page was never asked to send");
  assert.deepEqual(sent, {
    type: "sent",
    requestId: "r1",
    ...unsent("timeout", false),
  });
  assert.ok(Math.max(...waits) <= hostWait() - 5000, `${waits}`);
});

test("a listed tab that is gone has one made for its conversation, and none loaded again", async () => {
  const submits = [];
  const reloaded = [];
  const made = [];
  const gone = (chrome) => {
    chrome.tabs.get = async (tabId) => {
      throw new Error(`No tab with id: ${tabId}.`);
    };
    chrome.tabs.query = async () => [];
  };
  const sent = await sending([], {
    dead: true,
    rig: gone,
    submits,
    reloaded,
    made,
  });
  // No page loads in the test: the tab made is told as not pressed.
  assert.deepEqual([sent.reason, sent.pressed], ["timeout", false]);
  assert.deepEqual(submits, []);
  assert.deepEqual(reloaded, []);
  assert.equal(made.length, 1);
});

// #507 review P1-01: no answer in two seconds is not a page gone. Loading a
// tab again ends an answer being written in it, and what the page last said
// of that is not gone by (a restarted worker has not heard it): only a tab
// no page of the conversation runs in is loaded again. Any other that says
// nothing is left as it is, and the words go to another.
const SCRIPTS = [[7, ["page.js", "content.js"]]];

test("a tab cut off from the extension gets a script put in and is asked again, not loaded again", async () => {
  const submits = [];
  const reloaded = [];
  const scripts = [];
  const sent = await sending([], { dead: true, submits, reloaded, scripts });
  assert.deepEqual(scripts, SCRIPTS);
  assert.deepEqual(reloaded, []);
  assert.equal(submits.length, 1);
  assert.equal(sent.ok, true);
});

test("a page slow to say it is there is not loaded again", async () => {
  const submits = [];
  const reloaded = [];
  // Its first answer comes after the time it had; asked again, it answers.
  const slow = (chrome) => {
    const { sendMessage } = chrome.tabs;
    let asked = 0;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message.op === "alive" && !asked++)
        for (let rounds = 0; rounds < 5; rounds++) await tick();
      return sendMessage(tabId, message);
    };
  };
  const sent = await sending([], { rig: slow, submits, reloaded });
  assert.deepEqual(reloaded, []);
  assert.equal(submits.length, 1);
  assert.equal(sent.ok, true);
});

test("a tab that says nothing, and takes no script in time, is left as it is: the words go to one made for them", async () => {
  const reloaded = [];
  const made = [];
  const asked = [];
  const sent = await sending([], {
    frozen: true,
    reloads: true,
    makes: true,
    reloaded,
    made,
    asked,
  });
  assert.deepEqual(reloaded, [], "it may be writing an answer");
  assert.equal(made.length, 1);
  assert.deepEqual(asked, [[99, "submit"]]);
  assert.equal(sent.ok, true);
  // The same of one Chrome says is frozen, or still loading, that refuses
  // a script: a page is there, or on its way.
  for (const tab of [{ frozen: true }, { status: "loading" }]) {
    const reloaded = [];
    const sent = await sending([], {
      refuses: true,
      tab,
      reloads: true,
      makes: true,
      reloaded,
    });
    assert.deepEqual(reloaded, [], JSON.stringify(tab));
    assert.equal(sent.ok, true, JSON.stringify(tab));
  }
});

// As Chromium 156 has a tab whose page crashed (2026-11-22,
// `real-chromium/probe-crashed.log`): at its address still, not discarded,
// `status: "unloaded"`, and it takes no script.
test("a tab whose page crashed, unloaded as Chrome has it, runs no page of the conversation: it is loaded again", async () => {
  const reloaded = [];
  const made = [];
  const sent = await sending([], {
    refuses: true,
    tab: { status: "unloaded" },
    reloads: true,
    reloaded,
    made,
  });
  assert.deepEqual(reloaded, [7]);
  assert.deepEqual(made, []);
  assert.equal(sent.ok, true);
});

// #507 review round 3, P1-01: Chrome refuses a script as the tab's document
// gives way to another (one prerendered, one back from its cache), and that
// one is alive. A script refused is not "no page": only a tab Chrome itself
// says has nothing loaded is loaded again.
test("a tab that refuses a script, loaded as Chrome has it, is not loaded again", async () => {
  for (const status of ["complete", "loading", undefined]) {
    const reloaded = [];
    const made = [];
    const sent = await sending([], {
      refuses: true,
      tab: { status },
      reloads: true,
      makes: true,
      reloaded,
      made,
    });
    assert.deepEqual(reloaded, [], String(status));
    assert.equal(made.length, 1, "the words go to a tab made for them");
    assert.equal(sent.ok, true, String(status));
  }
});

test("a tab Chrome unloaded since it was first looked at is loaded again", async () => {
  // Its page crashes, or Chrome discards it, as the script is put in.
  for (const gone of [{ status: "unloaded" }, { discarded: true }]) {
    const unloading = (chrome) => {
      const { executeScript } = chrome.scripting;
      chrome.scripting.executeScript = async (details) => {
        if (details.files) Object.assign(await chrome.tabs.get(7), gone);
        return executeScript(details);
      };
    };
    const reloaded = [];
    const made = [];
    const sent = await sending([], {
      refuses: true,
      tab: { status: "complete" },
      rig: unloading,
      reloads: true,
      reloaded,
      made,
    });
    assert.deepEqual([reloaded, made], [[7], []], JSON.stringify(gone));
    assert.equal(sent.ok, true);
  }
});

// Review P2-02: out of time, the one who asked for a tab goes on without
// it, and Chrome may make it all the same. Till Chrome says, it is being
// made: another looking for a tab meanwhile makes none.
test("a tab asked of Chrome and not made in time is still being made: no other is asked for", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const tabs = [];
  const clock = { now: 1_000_000 };
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners, chrome } = load(tabs, {
    posted,
    clock,
    watched: [conversation],
    answers: [{ ok: true, told: true, loaded: true }],
    now: true,
  });
  let creates = 0;
  let comes;
  chrome.tabs.create = () => {
    creates++;
    return new Promise((resolve) => (comes = resolve));
  };
  // Time goes by once Chrome was asked `patient` times which tabs are open.
  const { query } = chrome.tabs;
  let patient = Infinity;
  chrome.tabs.query = async (asked) => {
    if (--patient < 0) clock.now += 50_000;
    return query(asked);
  };
  await tick();
  await listeners.port({
    type: "send",
    requestId: "r1",
    conversation,
    text: "x",
  });
  assert.equal(creates, 1);
  assert.deepEqual(
    posted.find((m) => m.type === "sent"),
    { type: "sent", requestId: "r1", ...unsent("timeout", false) },
  );
  // A read with time of its own waits for that tab, and makes none: it has
  // time to look for a tab, and to ask for one, before its own runs out.
  patient = 2;
  await listeners.port({ type: "reread", conversation });
  assert.equal(creates, 1, "no second tab asked for");
  assert.equal(posted.find((m) => m.type === "reread").outcome, "unreachable");
  // Chrome made it after all: it is the conversation's tab, found and read.
  patient = Infinity;
  const tab = { id: 99, url: `https://chatgpt.com/c/${conversation}` };
  tabs.push(tab);
  comes(tab);
  await tick();
  listeners.message(page, { tab });
  posted.length = 0;
  await listeners.port({ type: "reread", conversation });
  assert.equal(creates, 1);
  assert.equal(posted.find((m) => m.type === "reread").outcome, "told");
});

// Review P2-02, as Chrome makes a tab: it answers with a tab that has no
// address yet, so it is not found at the conversation's. One still waiting
// for it then waits on, till its page reports, and asks for no other.
test("a tab Chrome makes late has no address yet: the one waiting for it asks for no other", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const tabs = [];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners, chrome } = load(tabs, {
    posted,
    clock: { now: 1_000_000 },
    watched: [conversation],
    answers: [{ ok: true, told: true, loaded: true }],
    now: true,
    // The wait for a tab made late to show its conversation.
    parked: [15000],
  });
  let creates = 0;
  let comes;
  chrome.tabs.create = () => {
    creates++;
    return new Promise((resolve) => (comes = resolve));
  };
  await tick();
  await listeners.port({
    type: "send",
    requestId: "r1",
    conversation,
    text: "x",
  });
  assert.equal(posted.find((m) => m.type === "sent").reason, "timeout");
  // A read looks for a tab meanwhile, with time of its own.
  const reading = listeners.port({ type: "reread", conversation });
  for (let ticks = 0; ticks < 5; ticks++) await tick();
  // Chrome answers: the tab is made, its address not there yet.
  const tab = { id: 99, url: "" };
  tabs.push(tab);
  comes(tab);
  for (let ticks = 0; ticks < 20; ticks++) await tick();
  assert.equal(creates, 1, "no second tab asked for while it loads");
  // Its page reports: it is the conversation's tab, and is read.
  tab.url = `https://chatgpt.com/c/${conversation}`;
  listeners.message(page, { tab });
  await reading;
  assert.equal(creates, 1);
  assert.equal(posted.find((m) => m.type === "reread").outcome, "told");
});

// Round 4 review P2-02: a tab made that never shows its conversation (its
// page not committed: an address on its way, `pendingUrl`, and none yet) is
// counted past the time it was waited for: no third tab is made.
test("a tab made that never reports is counted by the address it is on its way to", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const url = `https://chatgpt.com/c/${conversation}`;
  const posted = [];
  const made = [];
  // One there that says nothing, and does not take a script in time.
  const tabs = [{ id: 7, url }];
  const { listeners, chrome } = load(tabs, {
    posted,
    hung: new Set([7]),
    watched: [conversation],
    now: true,
  });
  chrome.tabs.create = async ({ url: going }) => {
    const tab = { id: 90 + made.length, url: "", pendingUrl: going };
    made.push(tab.id);
    tabs.push(tab);
    return tab;
  };
  await tick();
  for (const requestId of ["r1", "r2", "r3"])
    await listeners.port({ type: "send", requestId, conversation, text: "x" });
  assert.deepEqual(made, [90], "one made beside it, and no more");
  const sent = posted.filter((m) => m.type === "sent");
  assert.ok(sent.every((m) => m.ok === false && m.pressed === false));
});

// Review P2-02: Chrome not saying which tabs are open is not none open.
test("no tab is made when Chrome does not say which are open", async () => {
  const silent = (chrome) =>
    (chrome.tabs.query = async () => {
      throw new Error("Tabs cannot be queried right now.");
    });
  const made = [];
  const sent = await sending([], {
    tab: false,
    rig: silent,
    makes: true,
    made,
  });
  assert.deepEqual(made, []);
  assert.deepEqual(sent, {
    type: "sent",
    requestId: "r1",
    ...unsent("timeout", false),
  });
});

test("no third tab is made for a conversation two tabs show already", async () => {
  const reloaded = [];
  const made = [];
  const submits = [];
  const other = {
    id: 5,
    url: "https://chatgpt.com/c/6aff2027-bec4-83e8-b12d-2b531c27937f",
    hung: true,
  };
  const sent = await sending([], {
    frozen: true,
    more: [other],
    makes: true,
    reloaded,
    made,
    submits,
  });
  assert.deepEqual([reloaded, made, submits], [[], [], []]);
  assert.deepEqual(sent, {
    type: "sent",
    requestId: "r1",
    ...unsent("timeout", false),
  });
});

// A listed tab that went to another site is still listed: Chrome tells
// this extension no address but chatgpt.com's, so nothing says it left. It
// takes no script, and is not loaded again for that: it is someone's page.
test("a listed tab gone to another site is not loaded again", async () => {
  const reloaded = [];
  const made = [];
  const sent = await sending([], {
    refuses: true,
    tab: { url: undefined },
    reloads: true,
    makes: true,
    reloaded,
    made,
  });
  assert.deepEqual(reloaded, []);
  assert.equal(made.length, 1);
  assert.equal(sent.ok, true);
});

// A sending and a read may look for a tab at once: one is made, and the
// other waits for it.
test("a sending and a read at once make one tab between them", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const made = [];
  const tabs = [{ id: 7, url: `https://chatgpt.com/c/${conversation}` }];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners } = load(tabs, {
    posted,
    hung: new Set([7]),
    watched: [conversation],
    // Whichever asks first: the same answer does for either.
    answers: Array(2).fill({ ok: true, told: true, loaded: true }),
    now: true,
    onCreate: (tab) => {
      made.push(tab.id);
      // As Chrome: a tab just made has no address till its page is on its
      // way, so counting the tabs at the address does not find it yet.
      const { url } = tab;
      tab.url = "";
      setImmediate(() => {
        tab.url = url;
        listeners.message(page, { tab });
      });
    },
  });
  await tick();
  listeners.message(page, { tab: { id: 7 } });
  await Promise.all([
    listeners.port({ type: "send", requestId: "r1", conversation, text: "x" }),
    listeners.port({ type: "reread", conversation }),
  ]);
  assert.equal(made.length, 1);
  assert.equal(posted.find((m) => m.type === "sent").ok, true);
  assert.equal(posted.find((m) => m.type === "reread").outcome, "told");
});

// A restarted worker may not have heard from a tab (it asks each for two
// seconds): found at its address and there, it is listed again.
test("a tab found at its address that says it is there is listed", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const tabs = [{ id: 7, url: `https://chatgpt.com/c/${conversation}` }];
  const { listeners } = load(tabs, {
    posted,
    watched: [conversation],
    now: true,
  });
  await tick();
  await listeners.port({ type: "reread", conversation });
  await tick();
  await tick();
  const [listed] = posted.filter((m) => m.type === "tabs").at(-1).conversations;
  assert.equal(listed.open, true);
});

// #507 review P2-01: the tab loaded again is the one that did not answer,
// not another showing the same conversation (it may be writing an answer).
test("of two tabs showing the conversation, the one that does not answer is loaded again, not the other", async () => {
  const reloaded = [];
  const other = {
    id: 5,
    url: "https://chatgpt.com/c/6aff2027-bec4-83e8-b12d-2b531c27937f",
  };
  const sent = await sending([], {
    discarded: true,
    reloads: true,
    more: [other],
    reloaded,
  });
  assert.deepEqual(reloaded, [7]);
  assert.equal(sent.ok, true);
});

// #507 review P1-03: between being asked whether it is there and pressing
// send, a tab may be moved to another conversation. The words name theirs,
// and the page presses send only while it shows it.
test("the words name their conversation to the page, and are not sent again into another", async () => {
  const submits = [];
  const elsewhere = unsent("other-conversation", false);
  const sent = await sending([elsewhere], { submits });
  assert.deepEqual(
    submits.map((m) => m.conversation),
    ["6aff2027-bec4-83e8-b12d-2b531c27937f"],
    "asked once, no second try",
  );
  assert.deepEqual(sent, { type: "sent", requestId: "r1", ...elsewhere });
});

// #507, Chromium 156: a discarded tab gets a new id; the one it had is
// dropped from the list.
test("a tab replaced by another is no longer listed", async () => {
  const conversation = "6aff2027-bec4-83e8-b12d-2b531c27937f";
  const posted = [];
  const { listeners } = load([], {
    posted,
    watched: [conversation],
    now: true,
  });
  await tick();
  listeners.message(
    { type: "page", conversation, hidden: true },
    { tab: { id: 7 } },
  );
  await tick();
  await tick();
  const open = () =>
    posted.filter((m) => m.type === "tabs").at(-1).conversations[0].open;
  assert.equal(open(), true);
  listeners.replaced(8, 7);
  await tick();
  await tick();
  assert.equal(open(), false);
});

test("a tab showing another conversation by now is not sent to", async () => {
  const submits = [];
  const moved = (chrome) => {
    const { sendMessage } = chrome.tabs;
    chrome.tabs.sendMessage = async (tabId, message) =>
      message.op === "alive"
        ? { conversation: "another" }
        : sendMessage(tabId, message);
  };
  const sent = await sending([], { rig: moved, submits });
  assert.deepEqual(submits, []);
  assert.deepEqual([sent.reason, sent.pressed], ["timeout", false]);
});

// #466 review P1-01: PostPane waits `SEND_TIME` for word of a sending, and
// what the extension says after that of words never pressed is not heard:
// they would be kept as not known to have gone. So a sending has less than
// that to get to pressing send; out of it, it says so and does not press.
const hostWait = () => {
  const host = readFileSync(
    new URL(
      "../../../crates/platform/src/clients/chatgpt/mod.rs",
      import.meta.url,
    ),
    "utf8",
  );
  const [, seconds] = host.match(
    /pub const SEND_TIME: Duration = Duration::from_secs\((\d+)\);/,
  );
  return seconds * 1000;
};

// The time a sending has to press send. Moved on by just that, the clock
// stands at the very moment it is up: none left (#466 review P2-03).
const pressBy = () => Number(source.match(/const PRESS_BY = (\d+);/)[1]);
const readBy = () => Number(source.match(/const READ_BY = (\d+);/)[1]);

test("a sending gives up getting to send before PostPane stops waiting for word", async () => {
  assert.ok(pressBy() <= hostWait() - 5000, `${pressBy()} ms`);
});

test("a tab that does not load in time is told as not pressed, before PostPane stops waiting", async () => {
  const submits = [];
  const waits = [];
  assert.deepEqual(await sending([], { tab: false, submits, waits }), {
    type: "sent",
    requestId: "r1",
    ...unsent("timeout", false),
  });
  assert.deepEqual(submits, [], "the page was never asked to send");
  assert.ok(Math.max(...waits) <= hostWait() - 5000, `${waits}`);
});

const never = () => new Promise(() => {});
const notPressed = unsent("composer-mismatch", false);
const stands = { type: "sent", requestId: "r1", ...notPressed };

test("a sending tells the page by when send must be pressed, and tries no second time past it", async () => {
  // The first try comes back not pressed, out of time: no second one.
  const clock = { now: 1000 };
  const submits = [];
  let fronted = 0;
  const slow = (chrome) => {
    const { sendMessage } = chrome.tabs;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message.op === "submit") clock.now += pressBy();
      return sendMessage(tabId, message);
    };
    chrome.tabs.update = async () => void fronted++;
  };
  const sent = await sending([notPressed], { rig: slow, clock, submits });
  assert.deepEqual(sent, {
    type: "sent",
    requestId: "r1",
    ok: false,
    reason: "timeout",
  });
  assert.equal(submits.length, 1);
  assert.equal(fronted, 0, "nor is the tab brought to the front for one");
  const [{ until }] = submits;
  assert.ok(until > 1000 && until <= 1000 + hostWait() - 5000, until);
});

// #466 review P1-02: between the two tries the tab is brought to the front.
// That failing, or taking the time left, the second try is not begun, and
// what the first said of send stands: said as a tab gone, words known not
// to be pressed were kept as not known to have gone.
test("what the first try said of send stands while the second is not begun", async () => {
  // The tab cannot be brought to the front: closed meanwhile.
  const closed = (chrome) => {
    chrome.tabs.update = async () => {
      throw new Error("No tab with id: 7.");
    };
  };
  let submits = [];
  assert.deepEqual(
    await sending([notPressed], { rig: closed, submits }),
    stands,
  );
  assert.equal(submits.length, 1);
  // Pressed the first time: that stands as well.
  const pressed = await sending([unsent("send-failed", true)], { rig: closed });
  assert.deepEqual([pressed.reason, pressed.pressed], ["send-failed", true]);
  // The browser refuses outright, not by a promise.
  const refused = (chrome) => {
    chrome.tabs.update = () => {
      throw new Error("Tabs cannot be edited right now.");
    };
  };
  submits = [];
  assert.deepEqual(
    await sending([notPressed], { rig: refused, submits }),
    stands,
  );
  assert.equal(submits.length, 1);
  // Bringing it to the front takes longer than the sending has.
  const hung = (chrome) => {
    chrome.tabs.update = never;
  };
  submits = [];
  const waits = [];
  assert.deepEqual(
    await sending([notPressed], { rig: hung, submits, waits }),
    stands,
  );
  assert.equal(submits.length, 1);
  assert.ok(Math.max(...waits) <= hostWait() - 5000, `${waits}`);
  // In front, but out of time by then.
  const clock = { now: 1000 };
  const slow = (chrome) => {
    chrome.tabs.update = async () => {
      clock.now += pressBy();
    };
  };
  submits = [];
  assert.deepEqual(
    await sending([notPressed], { rig: slow, clock, submits }),
    stands,
  );
  assert.equal(submits.length, 1);
});

test("a second try gone out with no word back is not known to have pressed", async () => {
  const lost = (chrome) => {
    const { sendMessage } = chrome.tabs;
    let submits = 0;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message.op === "submit" && ++submits === 2)
        throw new Error(
          "The message port closed before a response was received.",
        );
      return sendMessage(tabId, message);
    };
  };
  const sent = await sending([notPressed], { rig: lost });
  assert.equal(sent.reason, "tab-closed");
  assert.equal("pressed" in sent, false);
});

test("a second try that never answers reports timeout", async () => {
  const hung = (chrome) => {
    const { sendMessage } = chrome.tabs;
    let submits = 0;
    chrome.tabs.sendMessage = (tabId, message) => {
      if (message.op === "submit" && ++submits === 2)
        return new Promise(() => {});
      return sendMessage(tabId, message);
    };
  };
  assert.deepEqual(await sending([notPressed], { rig: hung }), {
    type: "sent",
    requestId: "r1",
    ok: false,
    reason: "timeout",
  });
});

test("a tab that is not made, or not put in its group, in time is told as not pressed", async () => {
  const none = { type: "sent", requestId: "r1", ...unsent("timeout", false) };
  for (const rig of [
    (chrome) => (chrome.tabs.create = never),
    (chrome) =>
      (chrome.tabs.create = async () => {
        throw new Error("Tabs cannot be edited right now.");
      }),
    (chrome) =>
      (chrome.tabs.create = () => {
        throw new Error("Tabs cannot be edited right now.");
      }),
    // Grouping asks for the tab first.
    (chrome) => (chrome.tabs.get = never),
    // Not grouped in time, with the page there by then: still not asked.
    (chrome, listeners) => {
      chrome.tabs.get = never;
      const { create } = chrome.tabs;
      chrome.tabs.create = async (options) => {
        const made = await create(options);
        const conversation = options.url.split("/c/")[1];
        listeners.message(
          { type: "page", conversation, hidden: true, streaming: false },
          { tab: { id: made.id } },
        );
        return made;
      };
    },
  ]) {
    const submits = [];
    const waits = [];
    assert.deepEqual(
      await sending([], { tab: false, rig, submits, waits }),
      none,
    );
    assert.deepEqual(submits, [], "the page was never asked to send");
    assert.ok(Math.max(...waits) <= hostWait() - 5000, `${waits}`);
  }
});

// #466 review P1-03: what two failed tries say of send is put together.
// Not pressed only when both say so; a try that does not say (the page threw,
// or no word came back) may have pressed, and one "not pressed" beside it
// would let the same words go a second time.
test("two failed tries say not pressed only when both do", async () => {
  const threw = { ok: false, reason: "send-failed", detail: "Error: x" };
  const unknownFirst = await sending([threw, unsent("busy", false)]);
  assert.equal(unknownFirst.reason, "busy");
  assert.equal("pressed" in unknownFirst, false);
  const unknownSecond = await sending([notPressed, threw]);
  assert.equal(unknownSecond.reason, "send-failed");
  assert.equal("pressed" in unknownSecond, false);
  const both = await sending([notPressed, unsent("busy", false)]);
  assert.equal(both.pressed, false);
  // Pressed on the second: pressed, whatever the first said.
  for (const first of [notPressed, threw]) {
    const pressedSecond = await sending([first, unsent("send-failed", true)]);
    assert.equal(pressedSecond.pressed, true);
  }
  // Pressed the first time, no word back of the second: pressed all the same.
  const lost = (chrome) => {
    const { sendMessage } = chrome.tabs;
    let submits = 0;
    chrome.tabs.sendMessage = async (tabId, message) => {
      if (message.op === "submit" && ++submits === 2)
        throw new Error(
          "The message port closed before a response was received.",
        );
      return sendMessage(tabId, message);
    };
  };
  const pressedThenLost = await sending([unsent("send-failed", true)], {
    rig: lost,
  });
  assert.deepEqual(
    [pressedThenLost.reason, pressedThenLost.pressed],
    ["tab-closed", true],
  );
});

// --- #488: the shadow read of ChatGPT's own data ------------------------------

const SHADOWED = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
const HOUR = 60 * 60 * 1000;
// Prompts and replies are named by UUIDs, as ChatGPT's are.
const P = (n) => `0b1c2d3e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const M = (n) => `0b1c2d3e-0000-4000-9000-${String(n).padStart(12, "0")}`;
const OTHER = "6af7ec47-c0f4-83ee-9b9e-bf518660aaaa";
const tick = () => new Promise((resolve) => setImmediate(resolve));
// Real time bounds the test only. Wait for a specific message or the actual
// tracked read (including WebCrypto), not a fixed number of event-loop turns.
async function bounded(work) {
  let timer;
  try {
    return await Promise.race([
      work,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("missing background event")),
          5000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};

/** Background with tabs 2 and 3 showing two watched conversations. */
async function shadowed(options = {}) {
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${SHADOWED}`, windowId: 1 },
    { id: 3, url: `https://chatgpt.com/c/${OTHER}`, windowId: 1 },
    ...(options.more ?? []),
  ];
  const kit = {
    asked: [],
    sent: [],
    posted: [],
    registered: [],
    waits: [],
    stored: {},
    called: [],
    unreachable: new Set(),
    docs: {},
    faults: {},
    marks: {},
    proofs: {},
    sendGates: [],
    held: null,
    ...options,
  };
  delete kit.more;
  const loaded = load(tabs, { watched: [SHADOWED, OTHER], now: true, ...kit });
  for (const [tabId, conversation] of [
    [2, SHADOWED],
    [3, OTHER],
  ])
    loaded.listeners.message(
      { type: "page", conversation, hidden: tabId === 3, streaming: false },
      { tab: { id: tabId } },
    );
  await settle();
  const reads = () =>
    kit.called
      .filter(([, name]) => name === "readInPage")
      .map(([tabId, , args]) => [tabId, ...args]);
  const stopsAsked = () =>
    kit.called
      .filter(([, name]) => name === "stopInPage")
      .map(([tabId]) => tabId);
  const shadows = () =>
    kit.posted.filter((message) => message.type === "shadow");
  const complete = (tabId, conversation, more = {}) =>
    loaded.listeners.message(
      {
        type: "turn",
        phase: "complete",
        conversation,
        promptId: P(1),
        messageId: M(1),
        reply: "abc",
        ...more,
      },
      { tab: { id: tabId } },
    );
  const watch = async (shadow) => {
    await loaded.listeners.port({
      type: "watch",
      conversations: [SHADOWED, OTHER],
      ...(shadow === undefined ? {} : { shadow }),
    });
    await settle();
  };
  return {
    ...loaded,
    ...kit,
    tabs,
    reads,
    stopsAsked,
    shadows,
    complete,
    watch,
  };
}

test("with the shadow switch off, no script is put in pages and nothing is read from the data", async () => {
  const kit = await shadowed();
  await kit.watch();
  kit.complete(2, SHADOWED);
  await kit.listeners.port({ type: "reread", conversation: SHADOWED });
  await settle();
  assert.deepEqual(kit.registered, []);
  assert.deepEqual(kit.injected, []);
  assert.deepEqual(kit.called, []);
  assert.deepEqual(kit.shadows(), []);
  assert.ok(!kit.waits.includes(20000));
});

// #488 review P2-03: on, every chatgpt.com page gets it, the ones open now too.
test("the shadow switch puts data.js in chatgpt.com pages' own world, the ones open now as well", async () => {
  const kit = await shadowed({
    more: [{ id: 4, url: "https://chatgpt.com/c/the-persons-own" }],
  });
  await kit.watch(true);
  await kit.watch(true);
  assert.deepEqual(kit.registered, [
    [
      "on",
      [
        {
          id: "postpane-data",
          js: ["data.js"],
          matches: ["https://chatgpt.com/*"],
          runAt: "document_start",
          world: "MAIN",
        },
        // Its mark, in the same call (review round 4, P1-01).
        {
          id: "postpane-mark",
          js: ["mark.js"],
          matches: ["https://chatgpt.com/*"],
          runAt: "document_start",
          world: "ISOLATED",
        },
      ],
    ],
  ]);
  assert.deepEqual(kit.injected, [
    [2, ["data.js"], "MAIN"],
    [3, ["data.js"], "MAIN"],
    [4, ["data.js"], "MAIN"],
  ]);
  assert.equal(kit.stored.shadow, true);
});

// #488 review P1-02: off, every copy in a page is stopped, and until each is
// known stopped the switch-off is tried again.
test("switched off, data.js is taken out of the pages it is in, and said so", async () => {
  const kit = await shadowed();
  await kit.watch(true);
  await kit.watch();
  assert.deepEqual(kit.registered[1], [
    "off",
    ["postpane-data", "postpane-mark"],
  ]);
  // Stopped, then once what was on its way has ended, stopped again.
  assert.deepEqual(kit.stopsAsked(), [2, 3, 2, 3]);
  assert.equal(kit.stored.shadow, false);
  assert.deepEqual(kit.stored.shadowDisarm.pending, false);
  const said = kit.shadows().at(-1);
  assert.deepEqual(
    [
      said.why,
      said.outcome,
      said.tabs,
      said.stopped,
      said.failed,
      said.unregistered,
    ],
    ["off", "disarmed", 2, 2, 0, true],
  );
  // Off and done: the next lists ask nothing of the pages.
  await kit.watch();
  assert.deepEqual(kit.stopsAsked(), [2, 3, 2, 3]);
});

test("a page it could not reach keeps the switch-off pending, and it is tried again; a discarded one does not", async () => {
  const kit = await shadowed({
    more: [{ id: 5, url: "https://chatgpt.com/", discarded: true }],
  });
  await kit.watch(true);
  kit.unreachable.add(3);
  kit.unreachable.add(5);
  await kit.watch();
  assert.equal(kit.stored.shadowDisarm.pending, true);
  assert.deepEqual(kit.stored.shadowDisarm.failed, [3]);
  assert.equal(kit.shadows().at(-1).outcome, "disarm-pending");
  kit.unreachable.delete(3);
  await kit.watch();
  assert.equal(kit.stored.shadowDisarm.pending, false);
  assert.deepEqual(kit.stopsAsked(), [2, 2, 2, 3, 2, 3]);
  assert.equal(kit.shadows().at(-1).outcome, "disarmed");
});

test("a reply the page reports is read from the data too, once, and told beside the page's", async () => {
  const kit = await shadowed({
    answers: [
      {
        outcome: "read",
        written: true,
        final: { id: M(1), chars: 3, sha: "0123456789abcdef" },
      },
    ],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  kit.complete(2, SHADOWED);
  // One PostPane does not watch is the person's own chat: never read.
  kit.complete(4, "6af7ec47-c0f4-83ee-9b9e-bf518660bbbb");
  await settle();
  assert.deepEqual(kit.reads(), [[2, SHADOWED, P(1)]]);
  const [told, ...rest] = kit.shadows();
  assert.deepEqual(rest, []);
  const { at, ...record } = told;
  assert.equal(typeof at, "number");
  assert.deepEqual(record, {
    type: "shadow",
    conversation: SHADOWED,
    why: "complete",
    asked: P(1),
    pagePromptId: P(1),
    pageMessageId: M(1),
    pageChars: 3,
    outcome: "read",
    written: true,
    final: { id: M(1), chars: 3, sha: "0123456789abcdef" },
    // Put into this page when switched on, after it loaded: not trusted.
    trusted: false,
  });
  // The next prompt's reply is read again.
  kit.complete(2, SHADOWED, { promptId: P(2), messageId: M(2) });
  await settle();
  assert.equal(kit.reads().length, 2);
});

test("shadow read times out when executeScript never answers", async () => {
  // A fixed clock: the deadline is read twice, and a millisecond between
  // the two made it 64999 once in a thousand runs (PP754-P2-04).
  const kit = await shadowed({ gate: never, clock: { now: 1_000_000 } });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  assert.ok(kit.waits.includes(readBy()), `期限列表：${kit.waits}`);
  assert.equal(kit.shadows().at(-1)?.outcome, "unreachable");
});

// #488 review P1-01: what the page says is a summary of known fields, or it
// is not taken: words, other fields or other kinds make it invalid.
test("what a page answers is told only as a summary of known fields", async () => {
  const kit = await shadowed({
    answers: [
      { outcome: "read", written: true, text: "the reply's words" },
      { outcome: "read", final: { id: M(1), sha: "not a sha" } },
      { outcome: "made up" },
      "a string",
    ],
  });
  await kit.watch(true);
  for (const prompt of [P(1), P(2), P(3), P(4)]) {
    kit.complete(2, SHADOWED, { promptId: prompt });
    await settle();
  }
  assert.deepEqual(
    kit
      .shadows()
      .map((told) => [
        told.outcome,
        told.fields,
        "text" in told,
        "final" in told,
      ]),
    [
      ["invalid", ["text"], false, false],
      ["invalid", ["final"], false, false],
      ["invalid", ["outcome"], false, false],
      ["invalid", [], false, false],
    ],
  );
});

test("a read that failed ends the reads of that conversation; a limit or a refusal pauses them all", async () => {
  const clock = { now: 1_000_000 };
  const kit = await shadowed({
    clock,
    answers: [
      { outcome: "http", status: 500 },
      { outcome: "read" },
      { outcome: "http", status: 429 },
    ],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  kit.complete(2, SHADOWED, { promptId: P(2) });
  await settle();
  assert.equal(kit.reads().length, 1, "the conversation is not read again");
  kit.complete(3, OTHER);
  await settle();
  kit.complete(3, OTHER, { promptId: P(2) });
  await settle();
  assert.equal(kit.reads().length, 3);
  kit.complete(3, OTHER, { promptId: P(3) });
  await settle();
  assert.equal(kit.reads().length, 3, "after a limit no conversation is read");
  assert.deepEqual(kit.stored.shadowStops, {
    paused: { status: 429, at: 1_000_000, until: 1_000_000 + HOUR },
    unread: [SHADOWED],
    salt: null,
  });
  assert.deepEqual(
    kit.shadows().map((told) => [told.outcome, told.status ?? null]),
    [
      ["http", 500],
      ["read", null],
      ["http", 429],
      ["paused", 429],
    ],
  );
  assert.deepEqual(kit.shadows().at(-1), {
    type: "shadow",
    why: "pause",
    outcome: "paused",
    status: 429,
    at: 1_000_000,
    until: 1_000_000 + HOUR,
  });
  // Switched off and on again by the person: reads start over.
  await kit.watch();
  await kit.watch(true);
  kit.complete(2, SHADOWED, { promptId: P(4) });
  await settle();
  assert.equal(kit.reads().length, 4);
});

// #544, in place of #488's stop for good: refused or over a limit, the
// reads pause an hour, then one tries again; not refused, they go on.
test("an hour after a refusal one read tries again: refused again, another hour; not refused, the reads go on", async () => {
  const clock = { now: 1_000_000 };
  const kit = await shadowed({
    clock,
    answers: [
      { outcome: "http", status: 403 },
      { outcome: "http", status: 403 },
      { outcome: "read", status: 200 },
      { outcome: "read", status: 200 },
    ],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  clock.now += HOUR - 1;
  kit.complete(3, OTHER);
  await settle();
  assert.equal(kit.reads().length, 1, "nothing is read within the hour");
  clock.now += 1;
  kit.complete(3, OTHER);
  await settle();
  assert.equal(kit.reads().length, 2, "the hour over, one read tries");
  assert.deepEqual(kit.stored.shadowStops.paused, {
    status: 403,
    at: 1_000_000 + HOUR,
    until: 1_000_000 + 2 * HOUR,
  });
  clock.now += HOUR;
  kit.complete(3, OTHER, { promptId: P(2) });
  await settle();
  kit.complete(2, SHADOWED, { promptId: P(2) });
  await settle();
  assert.equal(kit.reads().length, 4, "not refused: the reads go on");
  assert.equal(kit.stored.shadowStops.paused, null);
  assert.deepEqual(
    kit
      .shadows()
      .filter((told) => told.why === "pause")
      .map((told) => [told.outcome, told.status, told.at]),
    [
      ["paused", 403, 1_000_000],
      ["paused", 403, 1_000_000 + HOUR],
      ["resumed", 403, 1_000_000 + 2 * HOUR],
    ],
  );
});

test("signed out, the reads wait for the page to sign in anew, not for an hour", async () => {
  const clock = { now: 1_000_000 };
  const kit = await shadowed({
    clock,
    logins: { 2: "1".repeat(16), 3: "1".repeat(16) },
    answers: [
      { outcome: "http", status: 401 },
      { outcome: "read", status: 200 },
    ],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  const { paused, salt } = kit.stored.shadowStops;
  assert.deepEqual(paused, {
    status: 401,
    at: 1_000_000,
    mark: "1".repeat(16),
  });
  assert.match(salt, /^[0-9a-f]{32}$/);
  assert.ok(
    kit.called
      .filter(([, name]) => name === "markInPage")
      .every(([, , args]) => args[0] === salt),
    "the mark is made with the salt kept",
  );
  // The same sign-in, an hour on: nothing is read.
  clock.now += 2 * HOUR;
  kit.complete(3, OTHER);
  await settle();
  assert.equal(kit.reads().length, 1);
  // Signed in anew: one read tries, and the reads go on.
  kit.logins[3] = "2".repeat(16);
  kit.complete(3, OTHER, { promptId: P(2) });
  await settle();
  assert.equal(kit.reads().length, 2);
  assert.equal(kit.stored.shadowStops.paused, null);
  assert.deepEqual(
    kit
      .shadows()
      .filter((told) => told.why === "pause")
      .map((told) => [told.outcome, told.status, "until" in told]),
    [
      ["paused", 401, false],
      ["resumed", 401, false],
    ],
  );
});

test("a worker of before #544 that stopped the reads for good is paused an hour", async () => {
  const clock = { now: 5_000_000 };
  const kit = await shadowed({
    clock,
    stored: {
      shadow: true,
      registered: true,
      shadowStops: { halted: true, unread: [] },
    },
    answers: [{ outcome: "read", status: 200 }],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  await settle();
  assert.deepEqual(kit.reads(), []);
  clock.now += HOUR;
  kit.complete(2, SHADOWED, { promptId: P(2) });
  await settle();
  assert.equal(kit.reads().length, 1);
  assert.deepEqual(kit.shadows().at(-1), {
    type: "shadow",
    why: "pause",
    outcome: "resumed",
    at: 5_000_000 + HOUR,
  });
});

test("a restarted worker goes by what the extension kept: stops still hold, and a switch off still takes data.js out", async () => {
  const kept = {
    shadow: true,
    registered: true,
    shadowStops: { halted: false, unread: [SHADOWED] },
  };
  const off = await shadowed({ stored: { ...kept } });
  await off.watch();
  assert.deepEqual(off.registered, [
    ["off", ["postpane-data", "postpane-mark"]],
  ]);
  assert.equal(off.stored.shadow, false);
  assert.deepEqual(off.stopsAsked(), [2, 3, 2, 3]);
  const kit = await shadowed({ stored: { ...kept } });
  // Not told the switch yet (PostPane not connected again): nothing is read.
  kit.complete(3, OTHER, { promptId: P(0) });
  await settle();
  assert.deepEqual(kit.reads(), []);
  await kit.watch(true);
  assert.deepEqual(kit.registered, []);
  kit.complete(2, SHADOWED);
  kit.complete(3, OTHER);
  await settle();
  assert.deepEqual(
    kit.reads().map(([tabId]) => tabId),
    [3],
  );
});

// #488 review P1-03: what was read is kept, so a restarted worker hearing the
// same events again reads nothing twice.
test("a restarted worker reads nothing it read before", async () => {
  const first = await shadowed();
  await first.watch(true);
  first.complete(2, SHADOWED);
  await settle();
  assert.equal(first.reads().length, 1);
  const again = await shadowed({
    stored: JSON.parse(JSON.stringify(first.stored)),
  });
  await again.watch(true);
  again.complete(2, SHADOWED);
  await settle();
  assert.deepEqual(again.reads(), []);
  // A new prompt is read.
  again.complete(2, SHADOWED, { promptId: P(2) });
  await settle();
  assert.equal(again.reads().length, 1);
});

test("reading again, and words sent, are read from the data too: once the page was asked, and 20 s after sending", async () => {
  const kit = await shadowed({
    answers: [
      { ok: true, streaming: false, told: false, loaded: true },
      { ok: true, promptId: P(9) },
      { outcome: "read", written: false },
      { outcome: "read", written: true },
    ],
  });
  await kit.watch(true);
  // Before any prompt is known, reading again reads nothing and says so.
  await kit.listeners.port({ type: "reread", conversation: SHADOWED });
  await settle();
  assert.deepEqual(kit.reads(), []);
  const first = kit.shadows()[0];
  assert.deepEqual(
    [first.why, first.outcome, first.pageOutcome],
    ["reread", "no-prompt", "waiting"],
  );
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  assert.ok(kit.waits.includes(20000));
  assert.deepEqual(kit.reads().at(-1), [2, SHADOWED, P(9)]);
  assert.equal(kit.shadows().at(-1).why, "writing");
  // Read again later for the same prompt: read, once.
  kit.asked.length = 0;
  kit.answers?.push?.({ ok: true, streaming: false, told: true, loaded: true });
  await kit.listeners.port({ type: "reread", conversation: SHADOWED });
  await settle();
  assert.equal(kit.reads().length, 2);
  assert.deepEqual(kit.reads().at(-1), [2, SHADOWED, P(9)]);
  // A reply the page reports names its own prompt: that one is read, not the
  // one PostPane's words became before it (the person asked on by hand).
  kit.complete(2, SHADOWED, { promptId: P(10), messageId: M(10) });
  await settle();
  assert.deepEqual(kit.reads().at(-1), [2, SHADOWED, P(10)]);
});

test("words whose prompt is not known are not read 20 s later, and that is said", async () => {
  const kit = await shadowed({ answers: [{ ok: true }] });
  await kit.watch(true);
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  assert.deepEqual(kit.reads(), []);
  assert.deepEqual(
    [kit.shadows().at(-1).why, kit.shadows().at(-1).outcome],
    ["writing", "no-prompt"],
  );
});

test("a page open from before data.js came gets it put in, and says it had none", async () => {
  const kit = await shadowed({ answers: [{ outcome: "no-script" }] });
  await kit.watch(true);
  kit.injected.length = 0;
  kit.complete(2, SHADOWED);
  await settle();
  assert.deepEqual(kit.injected, [[2, ["data.js"], "MAIN"]]);
  assert.equal(kit.reads().length, 1);
  assert.equal(kit.shadows()[0].outcome, "no-script");
});

// #488 review P1-01: only a page data.js went into as it loaded is trusted;
// one it was put into after it loaded is not, and from one that held the
// handle already nothing is taken.
test("what a page read says is trusted only of a page data.js went into as it loaded", async () => {
  const kit = await shadowed({
    installs: { 3: "present" },
    answers: [
      { outcome: "read", written: true },
      { outcome: "read", written: true, asked: P(1) },
      { outcome: "read", written: true },
    ],
  });
  await kit.watch(true);
  assert.deepEqual(kit.stored.shadowDocs, {
    "doc-2": "late",
    "doc-3": "conflict",
  });
  kit.complete(2, SHADOWED);
  await kit.readsDone();
  kit.complete(3, OTHER);
  await kit.readsDone();
  // The page in tab 2 loads again: data.js goes in as it loads.
  kit.docs[2] = "doc-2-again";
  kit.complete(2, SHADOWED, { promptId: P(2) });
  await kit.readsDone();
  assert.deepEqual(
    kit
      .shadows()
      .map((told) => [told.conversation, told.outcome, told.trusted]),
    [
      [SHADOWED, "read", false],
      [OTHER, "conflict", undefined],
      [SHADOWED, "read", true],
    ],
  );
  // A worker started again still knows which pages are not trusted.
  const again = await shadowed({
    stored: { ...kit.stored },
    docs: { 2: "doc-2-again" },
  });
  await again.watch(true);
  again.complete(2, SHADOWED, { promptId: P(5) });
  await again.readsDone();
  assert.equal(again.shadows()[0].trusted, true);
  again.docs[2] = "doc-2";
  again.complete(2, SHADOWED, { promptId: P(6) });
  await again.readsDone();
  assert.equal(again.shadows()[1].trusted, false);
});

// #488 review P1-02: switched off while a read is on its way, the switch-off
// waits for it, nothing is put in after, and what it found is not told.
test("switched off while a read is on its way: it is waited for, superseded, and puts nothing in", async () => {
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  const kit = await shadowed({
    gate: () => held,
    answers: [{ outcome: "no-script" }],
    parked: [readBy()],
  });
  await kit.watch(true);
  kit.injected.length = 0;
  kit.complete(2, SHADOWED);
  await settle();
  assert.equal(kit.reads().length, 1);
  const off = kit.watch();
  await settle();
  // The switch-off stopped the pages once and waits for the read.
  assert.deepEqual(kit.stopsAsked(), [2, 3]);
  assert.ok(!kit.shadows().some((told) => told.why === "off"));
  letGo();
  await off;
  await settle();
  assert.deepEqual(kit.injected, [], "nothing put in after the switch-off");
  assert.deepEqual(kit.stopsAsked(), [2, 3, 2, 3]);
  assert.deepEqual(
    kit.shadows().map((told) => [told.why, told.outcome]),
    [
      ["complete", "superseded"],
      ["off", "disarmed"],
    ],
  );
});

// #488 review P1-03: what was read not known, nothing is read.
test("what was read cannot be restored: nothing is read, and nothing kept is written over", async () => {
  const kit = await shadowed({
    faults: { restore: true },
    stored: { shadowLedger: { kept: ["complete"] } },
  });
  await kit.watch(true);
  assert.deepEqual(kit.injected, [], "nothing put into pages either");
  kit.complete(2, SHADOWED);
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  assert.deepEqual(kit.reads(), []);
  assert.deepEqual(
    kit.shadows().map((told) => told.outcome),
    ["ledger-unavailable"],
  );
  assert.deepEqual(kit.stored.shadowLedger, { kept: ["complete"] });
  assert.equal(kit.stored.shadowArm.pending, true);
});

test("the same event twice at once reads once; a late reply of an earlier prompt has its own reads and changes nothing", async () => {
  const kit = await shadowed({
    answers: [{ outcome: "read" }, { ok: true, promptId: P(2) }],
  });
  await kit.watch(true);
  kit.complete(2, SHADOWED);
  kit.complete(2, SHADOWED);
  await settle();
  assert.deepEqual(kit.reads(), [[2, SHADOWED, P(1)]]);
  // Words went out, and became P(2); P(1)'s reply is told again, late.
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  kit.complete(2, SHADOWED, { promptId: P(1) });
  await kit.listeners.port({ type: "reread", conversation: SHADOWED });
  await settle();
  assert.deepEqual(
    kit
      .shadows()
      .map((told) => [told.why, told.asked])
      .filter(([why]) => why !== "writing"),
    [
      ["complete", P(1)],
      ["reread", P(2)],
    ],
  );
});

// #488 review P2-05: the read 20 s after words went out is of their prompt.
test("words sent twice within 20 s: each prompt is read 20 s after its own words", async () => {
  const kit = await shadowed({
    answers: [
      { ok: true, promptId: P(1) },
      { ok: true, promptId: P(2) },
    ],
  });
  await kit.watch(true);
  const send = (requestId) =>
    kit.listeners.port({
      type: "send",
      requestId,
      conversation: SHADOWED,
      text: "words",
    });
  await send("r1");
  await send("r2");
  await settle();
  assert.deepEqual(
    kit
      .shadows()
      .filter((told) => told.why === "writing")
      .map((told) => told.asked),
    [P(1), P(2)],
  );
  assert.deepEqual(
    kit.reads().map(([, , promptId]) => promptId),
    [P(1), P(2)],
  );
});

// #488 review P2-03: a page data.js could not go into, or a registering that
// failed, is tried again with each list, after a restart as well.
test("switched on, a page it could not go into and a failed registering are tried again", async () => {
  const kit = await shadowed({
    more: [{ id: 5, url: "https://chatgpt.com/", discarded: true }],
    faults: { register: true },
  });
  kit.unreachable.add(3);
  kit.unreachable.add(5);
  await kit.watch(true);
  assert.deepEqual(kit.stored.shadowArm.failed, [3]);
  assert.equal(kit.stored.shadowArm.registered, false);
  assert.equal(kit.stored.shadowArm.pending, true);
  kit.unreachable.delete(3);
  kit.faults.register = false;
  kit.injected.length = 0;
  const again = await shadowed({
    stored: { ...kit.stored },
    more: [{ id: 5, url: "https://chatgpt.com/", discarded: true }],
  });
  await again.watch(true);
  assert.deepEqual(again.injected, [[3, ["data.js"], "MAIN"]]);
  assert.equal(again.stored.shadowArm.pending, false);
  assert.equal(again.registered.length, 1);
  await again.watch(true);
  assert.equal(again.injected.length, 1, "nothing left to put in");
});

test("data.js injection timeout lists the tab as failed", async () => {
  const kit = await shadowed({ hung: new Set([3]) });
  await kit.watch(true);
  assert.equal(kit.stored.shadowArm.pending, true);
  assert.deepEqual(kit.stored.shadowArm.failed, [3]);
});

// #488 review: ids are UUIDs, kinds are data.js's words, and a prompt found
// is the one asked for.
test("a summary takes UUIDs, data.js's words for a message's kinds, and only the prompt asked", async () => {
  const data = {};
  vm.runInNewContext(
    readFileSync(new URL("../data.js", import.meta.url), "utf8"),
    data,
  );
  const { KINDS } = data.PostPaneData;
  const lastOf = (field, value) => ({
    outcome: "read",
    last: { [field]: value },
  });
  const known = Object.entries(KINDS)
    .filter(([field]) => field !== "finish")
    .flatMap(([field, words]) =>
      [...words, "other"].map((word) => lastOf(field, word)),
    );
  const finishes = [...KINDS.finish, "other"].map((finish) => ({
    outcome: "read",
    final: { id: M(1), finish },
  }));
  const wrong = [
    lastOf("status", "token_abc"),
    { outcome: "read", final: { id: "m1" } },
    { outcome: "read", asked: P(9) },
    { outcome: "read", askFound: true, prompt: P(2) },
    { outcome: "read", asyncStatus: "token_abc" },
  ];
  const all = [...known, ...finishes, ...wrong];
  const kit = await shadowed({ answers: [...all] });
  await kit.watch(true);
  for (let n = 0; n < all.length; n++) {
    kit.complete(2, SHADOWED, { promptId: P(1000 + n) });
    await settle();
  }
  const outcomes = kit.shadows().map((told) => told.outcome);
  assert.deepEqual(
    outcomes,
    all.map((_, n) => (n < all.length - wrong.length ? "read" : "invalid")),
  );
  assert.deepEqual(
    kit
      .shadows()
      .slice(-wrong.length)
      .map((told) => told.fields),
    [["last"], ["final"], ["asked"], ["askFound"], ["asyncStatus"]],
  );
});

// #488 review round 3 and 4, P1-01: trusted takes evidence that data.js
// went in as the page loaded: mark.js's mark in that very document, asked
// for in the extension's own world. No mark, or no document named: not
// trusted, whatever was or was not kept of the page, whatever the clocks.
test("a page is trusted only on evidence: mark.js's mark in that very document", async () => {
  const kit = await shadowed({
    answers: [{ outcome: "read" }, { outcome: "read" }, { outcome: "read" }],
  });
  await kit.watch(true);
  // What was kept of the pages put in is gone (as when the oldest are let
  // go): the page in tab 2, open from before, has no mark.
  kit.stored.shadowDocs = {};
  const again = await shadowed({
    stored: { ...kit.stored },
    answers: [{ outcome: "read" }, { outcome: "read" }, { outcome: "read" }],
  });
  await again.watch(true);
  again.complete(2, SHADOWED, { promptId: P(1) });
  await again.readsDone();
  // Asked of that very document, in the extension's own world.
  assert.deepEqual(
    again.called.filter(([, name]) => name === "loadedWithData").at(-1),
    [2, "loadedWithData", ["doc-2", "ISOLATED"]],
  );
  // A page loaded since data.js was registered: marked, trusted.
  again.docs[2] = "doc-2-new";
  again.complete(2, SHADOWED, { promptId: P(2) });
  await again.readsDone();
  // No document named: not trusted.
  again.faults.noDocumentId = true;
  again.complete(2, SHADOWED, { promptId: P(3) });
  await again.readsDone();
  assert.deepEqual(
    again.shadows().map((told) => told.trusted),
    [false, true, false],
  );
});

// #488 review round 3, P1-02: switched off while data.js is being
// registered, it ends unregistered, and said so.
test("switched off while data.js is being registered: it ends unregistered", async () => {
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  const kit = await shadowed({ faults: { registerGate: () => held } });
  const on = kit.watch(true);
  await settle();
  const off = kit.watch();
  await settle();
  letGo();
  await on;
  await off;
  await settle();
  assert.equal(kit.stored.registered, false);
  assert.deepEqual(
    kit.registered.map(([what]) => what),
    ["on", "off"],
  );
  assert.equal(kit.stored.shadowDisarm.pending, false);
  assert.equal(kit.shadows().at(-1).outcome, "disarmed");
  // Switched on and off at once: nothing is left put in either.
  const quick = await shadowed();
  const both = [
    quick.watch(true),
    quick.watch(),
    quick.watch(true),
    quick.watch(),
  ];
  await Promise.all(both);
  await settle();
  assert.ok(!quick.stored.registered);
});

// #488 review round 3, P1-03: what was read not known, data.js is not
// registered either, and one registered before is taken out.
test("what was read cannot be restored: data.js is not registered, and one registered before goes", async () => {
  const kit = await shadowed({
    faults: { restore: true },
    stored: { registered: true, shadow: true },
  });
  await kit.watch(true);
  assert.deepEqual(kit.registered, [
    ["off", ["postpane-data", "postpane-mark"]],
  ]);
  assert.equal(kit.stored.registered, false);
  assert.deepEqual(kit.injected, []);
  assert.deepEqual(kit.stopsAsked(), [2, 3]);
  assert.deepEqual(
    [kit.stored.shadowArm.pending, kit.stored.shadowArm.ledger],
    [true, false],
  );
});

// #488 review round 3, P2-08: off, words sent leave nothing in the store.
test("with the switch off, or switched while words went out, nothing of them is kept", async () => {
  const kit = await shadowed({ answers: [{ ok: true, promptId: P(1) }] });
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  assert.equal(kit.stored.shadowPrompts, undefined);
  assert.equal(kit.stored.shadowLedger, undefined);
  assert.equal(kit.stored.shadowDocs, undefined);
  // On, but switched off and on again while they went out.
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  const later = await shadowed({
    answers: [{ ok: true, promptId: P(2) }],
    sendGates: [() => held],
  });
  await later.watch(true);
  const sending = later.listeners.port({
    type: "send",
    requestId: "r2",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  await later.watch();
  await later.watch(true);
  letGo();
  await sending;
  await settle();
  assert.equal(later.stored.shadowPrompts?.[SHADOWED], undefined);
  assert.ok(!later.shadows().some((told) => told.why === "writing"));
});

// #488 review round 3, P2-09: of words sent twice, the later ones' prompt
// stays the conversation's, whichever came back first.
test("words sent twice that come back out of order: the later words' prompt stays", async () => {
  let first;
  const waits = [];
  const held = new Promise((resolve) => (first = resolve));
  const kit = await shadowed({
    waits,
    parked: [pressBy()],
    answers: [
      { ok: true, promptId: P(1) },
      { ok: true, promptId: P(2) },
    ],
    sendGates: [() => held, async () => {}],
  });
  await kit.watch(true);
  const send = (requestId) =>
    kit.listeners.port({
      type: "send",
      requestId,
      conversation: SHADOWED,
      text: "words",
    });
  const one = send("r1");
  await settle();
  const two = send("r2");
  await two;
  await settle();
  assert.equal(kit.stored.shadowPrompts[SHADOWED], P(2));
  first();
  await one;
  await settle();
  assert.deepEqual(
    kit.posted.find(
      (message) => message.type === "sent" && message.requestId === "r1",
    ),
    { type: "sent", requestId: "r1", ok: true, promptId: P(1) },
    `timeouts: ${waits}`,
  );
  assert.equal(kit.stored.shadowPrompts[SHADOWED], P(2));
  // Each is still read 20 s after its own words.
  assert.deepEqual(
    kit
      .shadows()
      .filter((told) => told.why === "writing")
      .map((told) => told.asked)
      .sort(),
    [P(1), P(2)],
  );
});

// #488 review round 4, P1-02: switched off while a switching on still reads
// or writes what was kept of the switch, it ends with nothing registered.
test("switched off while the switch-on reads or writes what was kept: nothing is left registered", async () => {
  for (const gate of ["switchGate", "writeGate"]) {
    let letGo;
    const held = new Promise((resolve) => (letGo = resolve));
    const kit = await shadowed({ faults: { [gate]: () => held } });
    const on = kit.watch(true);
    await settle();
    kit.faults[gate] = null;
    const off = kit.watch();
    await settle();
    letGo();
    await on;
    await off;
    await settle();
    assert.ok(!kit.stored.registered, `${gate}: left registered`);
    assert.notEqual(kit.stored.shadow, true, gate);
    assert.deepEqual(kit.injected, [], `${gate}: put into pages`);
  }
});

test("switched off with data.js registered though nothing kept says so: it is taken out", async () => {
  const kit = await shadowed({ stored: { registered: true } });
  await kit.watch(false);
  assert.equal(kit.stored.registered, false);
  assert.equal(kit.shadows().at(-1).outcome, "disarmed");
});

// #488 review round 4, P1-03: what was read not known, taking data.js out
// that fails is kept as not done, with the tabs, and tried again.
test("what was read not known: taking data.js out that fails stays pending, and is tried again", async () => {
  const kit = await shadowed({
    faults: { restore: true, unregister: true },
    stored: { registered: true, shadow: true },
  });
  kit.unreachable.add(3);
  await kit.watch(true);
  assert.deepEqual(kit.stored.shadowArm, {
    pending: true,
    ledger: false,
    unregistered: false,
    failed: [3],
    at: kit.stored.shadowArm.at,
  });
  assert.equal(kit.stored.registered, true);
  kit.faults.unregister = false;
  kit.unreachable.delete(3);
  await kit.watch(true);
  assert.equal(kit.stored.registered, false);
  assert.deepEqual(
    [kit.stored.shadowArm.unregistered, kit.stored.shadowArm.failed],
    [true, []],
  );
  assert.equal(kit.stored.shadowArm.pending, true, "still not read");
  assert.deepEqual(kit.stopsAsked(), [2, 2, 3]);
});

// #488 review round 4, P2-08: a read due 20 s after words went out does not
// outlive the switch going off and on again.
test("a read due 20 s after words went out is not made once the switch went off, even on again", async () => {
  const held = [];
  const kit = await shadowed({
    held,
    answers: [
      { ok: true, promptId: P(1) },
      { ok: true, promptId: P(2) },
    ],
  });
  await kit.watch(true);
  await kit.listeners.port({
    type: "send",
    requestId: "r1",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  assert.equal(held.length, 1);
  await kit.watch();
  await kit.watch(true);
  held[0]();
  await settle();
  assert.deepEqual(kit.reads(), []);
  assert.ok(!kit.shadows().some((told) => told.why === "writing"));
  // Words sent since are read 20 s on, as before.
  await kit.listeners.port({
    type: "send",
    requestId: "r2",
    conversation: SHADOWED,
    text: "words",
  });
  await settle();
  held[1]();
  await settle();
  assert.deepEqual(kit.reads(), [[2, SHADOWED, P(2)]]);
});

// #488 review round 5, P1-04: a switch-off keeps that it is not done before
// it does anything, whatever started it; a worker stopped midway takes
// data.js out of the pages when it starts again.
test("a switch-off cut short, even of a registering nothing kept, is taken up again by a restarted worker", async () => {
  const kit = await shadowed({
    stored: { registered: true },
    faults: { unregisterGate: () => new Promise(() => {}) },
  });
  // The worker stops while taking the registering out.
  kit.watch(false);
  await settle();
  assert.equal(kit.stored.shadowDisarm.pending, true);
  assert.deepEqual(kit.stopsAsked(), []);
  // Started again; the registering had gone, the pages not stopped.
  const again = await shadowed({
    stored: { ...kit.stored, registered: false },
  });
  await again.watch(false);
  assert.deepEqual(again.stopsAsked(), [2, 3, 2, 3]);
  assert.equal(again.stored.shadowDisarm.pending, false);
  assert.equal(again.shadows().at(-1).outcome, "disarmed");
});

test("a switch-off that cannot list the tabs stays pending, and is tried again", async () => {
  const kit = await shadowed();
  await kit.watch(true);
  kit.faults.query = true;
  await kit.watch(false);
  assert.equal(kit.stored.shadowDisarm.pending, true);
  assert.equal(kit.stored.shadowDisarm.unlisted, true);
  assert.equal(kit.shadows().at(-1).outcome, "disarm-pending");
  kit.faults.query = false;
  await kit.watch(false);
  assert.equal(kit.stored.shadowDisarm.pending, false);
  assert.equal(kit.shadows().at(-1).outcome, "disarmed");
});

// #488 review, new cycle round 2, P1-01: a sign another extension put in
// carries no token a handle of the page can prove: not trusted.
test("a page whose handle cannot prove the sign's token is not trusted", async () => {
  const kit = await shadowed({
    answers: [{ outcome: "read" }, { outcome: "read" }, { outcome: "read" }],
  });
  await kit.watch(true);
  kit.docs[2] = "doc-2-new";
  // Another extension's sign; data.js absent; the page's own handle.
  kit.proofs["doc-2-new"] = "f".repeat(64);
  // Each read is told before the next: how many turns of the loop its hash
  // takes is the machine's (a slow one took more than `settle` waits).
  const toldBy = async (n) => {
    for (let i = 0; i < 2000 && kit.shadows().length < n; i++) await tick();
  };
  kit.complete(2, SHADOWED, { promptId: P(1) });
  await toldBy(1);
  // No handle at all to prove it.
  kit.proofs["doc-2-new"] = null;
  kit.complete(2, SHADOWED, { promptId: P(2) });
  await toldBy(2);
  // A sign with a token of another form.
  delete kit.proofs["doc-2-new"];
  kit.marks["doc-2-new"] = "not a token";
  kit.complete(2, SHADOWED, { promptId: P(3) });
  await toldBy(3);
  // data.js's own sign and handle: trusted.
  kit.marks["doc-2-new"] = TOKEN;
  kit.complete(2, SHADOWED, { promptId: P(4) });
  await toldBy(4);
  assert.deepEqual(
    kit.shadows().map((told) => told.trusted),
    [false, false, false, true],
  );
  assert.deepEqual(
    kit.called.filter(([, name]) => name === "proveInPage").at(-1),
    [2, "proveInPage", ["MAIN"]],
  );
});

// #518 (owner 2026-11-24): a put in front Chrome answers only after its
// wait is not over: watched a while more, and come with the window as the
// person left it, the tab that was in front comes back; the person having
// moved in the window, nothing. Moves in other windows are not theirs here.
test("a tab put in front late is moved back from only with its window untouched", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}`, windowId: 1 },
    { id: 3, url: "https://chatgpt.com/", windowId: 1, active: true },
    { id: 4, url: "https://chatgpt.com/", windowId: 1 },
    { id: 5, url: "https://example.com/", windowId: 2, active: true },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const read = async (meanwhile) => {
    tabs.forEach((tab) => (tab.active = tab.id === 3 || tab.id === 5));
    const posted = [];
    const fronted = [];
    const { listeners, chrome } = load(tabs, {
      posted,
      fronted,
      watched: [conversation],
      answers: Array(5).fill({ ok: true, undrawn: true, loaded: true }),
      now: true,
      parked: [10000],
    });
    await tick();
    listeners.message(page, { tab: { id: 2 } });
    const { update } = chrome.tabs;
    let letGo;
    const landed = new Promise((done) => (letGo = done));
    chrome.tabs.update = (id, to) =>
      id === 2 ? landed.then(() => update(id, to)) : update(id, to);
    const done = listeners.port({ type: "reread", conversation });
    for (let ticks = 0; ticks < 20; ticks++) await tick();
    meanwhile(chrome);
    letGo();
    await done;
    return { fronted, found: posted.find((m) => m.type === "reread") };
  };
  const untouched = await read(() => {});
  assert.deepEqual(untouched.fronted, [2, 3], "come late, put back");
  assert.equal(untouched.found.outcome, "undrawn", "not read as in front");
  const moved = await read((chrome) => chrome.tabs.activate(4));
  assert.deepEqual(moved.fronted, [2], "the person moved: nothing");
  const elsewhere = await read((chrome) => chrome.tabs.activate(5));
  assert.deepEqual(elsewhere.fronted, [2, 3], "another window is not this one");
});

// #433：常浩关掉会话后，自动重读不反复新开标签页；#544 起报 `closed`，
// 驿窗等到头时据此说「标签页已经关了」。
test("automatic rereads never reopen a closed conversation tab", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  let created = 0;
  const { listeners } = load([], {
    posted,
    watched: [conversation],
    now: true,
    onCreate: () => {
      created++;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < 3; i++) {
    await listeners.port({ type: "reread", conversation });
  }
  assert.equal(created, 0);
  assert.deepEqual(
    posted.filter((m) => m.type === "reread").map((m) => m.outcome),
    ["closed", "closed", "closed"],
  );
});

// #542: every relay opened a ChatGPT tab and none was ever closed; on
// 2026-11-25 Changhao's swap stood at 21–25 GB. PostPane names the
// conversations every handoff of which has ended; their tabs in the relay
// group are closed, and no other.
const ENDED = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
const LIVE = "7bf8fd58-d1a5-94ff-ac0f-c0a29771878f";
const settleLong = async () => {
  for (let i = 0; i < 30; i++) await tick();
};
/** A tab an opening makes, `more` to it, whose page says at once it is a
 * new chat's: the words go in (round 4, P1-06). `api` is what `load` gave. */
const madeBlank = (api, more) => (tab) => {
  Object.assign(tab, more);
  api.listeners.message(
    { type: "page", conversation: null, hidden: true },
    { tab: { id: tab.id } },
  );
};

test("conversations PostPane says ended have their tabs in the relay group closed, and only those", async () => {
  const at = (id, conversation, more = {}) => ({
    id,
    url: `https://chatgpt.com/c/${conversation}`,
    windowId: 1,
    active: false,
    groupId: 7,
    ...more,
  });
  const tabs = [
    at(2, ENDED),
    // Changhao's own, outside the group.
    at(3, ENDED, { groupId: -1 }),
    // A live handoff's.
    at(4, LIVE),
    // In front of its window: he may be looking at it.
    at(5, ENDED, { active: true, windowId: 2 }),
    // Discarded: no page in it to lose anything.
    at(6, ENDED, { discarded: true }),
    // Its page holds words not sent, or is writing.
    at(8, ENDED),
    // Its page says nothing (an older script, or frozen).
    at(9, ENDED),
    // In another group of the same name's look, but not the relay's.
    at(10, ENDED, { groupId: 11 }),
  ];
  const asked = [];
  const removed = [];
  const { listeners } = load(tabs, {
    asked,
    removed,
    groups: [
      { id: 7, title: "驿窗接力" },
      { id: 11, title: "别的" },
    ],
    closable: { 2: true, 8: false },
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED, LIVE],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed.sort(), [2, 6]);
  assert.deepEqual(
    asked
      .filter(([, op]) => op === "closable")
      .map(([id]) => id)
      .sort(),
    [2, 8, 9],
    "a discarded tab is not asked; one in front, outside the group or live is not looked at",
  );
  // A list naming none ended closes nothing more.
  await listeners.port({ type: "watch", conversations: [ENDED, LIVE] });
  await settleLong();
  assert.deepEqual(removed.sort(), [2, 6]);
});

test("an ended conversation's tab left in front is closed once another tab of its window is", async () => {
  const tabs = [
    {
      id: 5,
      url: `https://chatgpt.com/c/${ENDED}`,
      windowId: 1,
      active: true,
      groupId: 7,
    },
    { id: 12, url: "https://example.com/", windowId: 1, active: false },
  ];
  const removed = [];
  const { listeners, chrome } = load(tabs, {
    removed,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 5: true },
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed, [], "not while he may be looking at it");
  chrome.tabs.activate(12);
  await settleLong();
  assert.deepEqual(removed, [5]);
});

test("a tab words are going into is not closed meanwhile, though its conversation ended", async () => {
  // A new handoff may take an ended conversation on (#542): PostPane names
  // it ended no more by its next list, but one sent before may be in hand.
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${ENDED}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
  ];
  const removed = [];
  let release;
  const { listeners } = load(tabs, {
    removed,
    watched: [ENDED],
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 2: true },
    sendGates: [() => new Promise((resolve) => (release = resolve))],
  });
  await settleLong();
  const sending = listeners.port({
    type: "send",
    requestId: "r1",
    conversation: ENDED,
    text: "第 2 轮",
  });
  await settleLong();
  assert.ok(release, "the words reached the page");
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed, []);
  release();
  await sending;
  // Done with it, the tab is looked at again (round 2, P2-10).
  await settleLong();
  assert.deepEqual(removed, [2]);
});

// #542 review P1-01: a handoff whose opening failed knows no conversation
// (the page did not say its address in time); once it ended, the tab it
// opened is closed all the same, by the handoff.
test("the tab a failed opening made is closed once its handoff ended", async () => {
  const tabs = [];
  const removed = [];
  const posted = [];
  const api = {};
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      posted,
      removed,
      groups: [{ id: 7, title: "驿窗接力" }],
      closable: { 99: true },
      shows: { 99: null }, // no address in the direct probe either
      // The words went in and the address came, but the page never said so;
      // asked, it shows them.
      onCreate: madeBlank(api, {
        url: `https://chatgpt.com/c/${ENDED}`,
        groupId: 7,
      }),
    }),
  );
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  // #544 gap 3: send pressed, no address in time: said, so no retry sends
  // the words blind.
  const answer = posted.find(
    (m) => m.type === "opened" && m.requestId === "h7~1",
  );
  assert.deepEqual(
    [answer?.ok, answer?.reason, answer?.pressed],
    [false, "timeout", true],
  );
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h8"],
  });
  await settleLong();
  assert.deepEqual(removed, [], "another handoff's end");
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await settleLong();
  assert.deepEqual(removed, [99]);
});

// #542 review P2-05: only a chatgpt.com conversation's address counts, and
// where a tab is going comes before where it was.
test("only a chatgpt.com conversation address names an ended conversation", async () => {
  const tabs = [
    {
      id: 2,
      url: `https://example.com/redirect?next=/c/${ENDED}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
    {
      id: 3,
      url: `https://chatgpt.com/c/${ENDED}`,
      pendingUrl: `https://chatgpt.com/c/${LIVE}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
    {
      id: 4,
      url: `https://chatgpt.com/g/g-p-abc/c/${ENDED}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
  ];
  const removed = [];
  const { listeners } = load(tabs, {
    removed,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 2: true, 3: true, 4: true },
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed, [4], "a project's conversation counts");
});

// #542 review P2-04: a tab left open as its page was writing is closed once
// the answer is done, with nothing else changed.
test("a tab left open while its page wrote is closed once its answer is done", async () => {
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${ENDED}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
  ];
  const removed = [];
  const closable = { 2: false };
  const { listeners } = load(tabs, {
    removed,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable,
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed, [], "writing");
  closable[2] = true;
  listeners.message(
    { type: "turn", phase: "complete", conversation: ENDED, reply: "好" },
    { tab: { id: 2 } },
  );
  await settleLong();
  assert.deepEqual(removed, [2]);
});

// #542 review round 2, P1-01 path A: the handoff ended while its opening
// was still on; once the opening is over, its tab is looked at again.
test("a tab whose handoff ended while it opened is closed once the opening is over", async () => {
  const tabs = [];
  const removed = [];
  const api = {};
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      removed,
      groups: [{ id: 7, title: "驿窗接力" }],
      closable: { 99: true },
      onCreate: madeBlank(api, {
        url: `https://chatgpt.com/c/${ENDED}`,
        groupId: 7,
      }),
    }),
  );
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  assert.deepEqual(removed, [99]);
});

// Round 2, P1-03: no conversation is not an identity. A blank tab a failed
// opening left is closed only while its page says it is still that blank
// page; not once it went to another site, nor unloaded.
test("a blank tab a failed opening left is closed only as the same blank page", async () => {
  const run = async (after) => {
    const tabs = [];
    const removed = [];
    const asked = [];
    const { listeners } = load(tabs, {
      now: true,
      removed,
      asked,
      groups: [{ id: 7, title: "驿窗接力" }],
      closable: { 99: true },
      onCreate: (tab) => Object.assign(tab, { groupId: 7 }),
    });
    await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
    await settleLong();
    after(tabs[0]);
    await listeners.port({
      type: "watch",
      conversations: [],
      endedRelays: ["h7"],
    });
    await settleLong();
    return { removed, asked: asked.filter(([, op]) => op === "closable") };
  };
  const same = await run(() => {});
  assert.deepEqual(same.removed, [99], "still the blank page");
  const away = await run((tab) =>
    Object.assign(tab, { url: "https://example.com/", discarded: true }),
  );
  assert.deepEqual(away.removed, [], "taken to another site");
  const unloadedBlank = await run((tab) =>
    Object.assign(tab, { discarded: true }),
  );
  assert.deepEqual(unloadedBlank.removed, [], "cannot say it is the same");
  assert.deepEqual(unloadedBlank.asked, []);
});

// Round 2, P1-01 path B: the page of a blank tab says its conversation soon
// after: that conversation is the handoff's.
test("a blank tab whose page comes to show a conversation is kept", async () => {
  // Round 3, P1-04: whether the opening or Changhao going to another brought
  // it there cannot be told, so it is not known as the handoff's any more.
  const tabs = [];
  const removed = [];
  const { listeners } = load(tabs, {
    now: true,
    removed,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 99: true },
    onCreate: (tab) => Object.assign(tab, { groupId: 7 }),
  });
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  tabs[0].url = `https://chatgpt.com/c/${ENDED}`;
  listeners.message(
    { type: "page", conversation: ENDED, hidden: true },
    { tab: { id: 99 } },
  );
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await settleLong();
  assert.deepEqual(removed, [], "now at a conversation");
  // Back at the blank page: still not known as the handoff's.
  tabs[0].url = "https://chatgpt.com/";
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await settleLong();
  assert.deepEqual(removed, []);
});

// Round 2, P1-01 path C and P2-09: whose a conversation's tab is outlives the
// browser starting again (new tab ids); a conversation PostPane heard of but
// no handoff took (a try given up on) is no reason to keep it, one a
// handoff not ended has is.
test("a conversation a failed opening came to is closed by its handoff, after a restart too", async () => {
  const at = (id) => ({
    id,
    url: `https://chatgpt.com/c/${ENDED}`,
    windowId: 1,
    active: false,
    groupId: 7,
  });
  const kept = { strays: { [ENDED]: "h7" } };
  const first = [];
  const one = load([at(41)], {
    removed: first,
    stored: { ...kept },
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 41: true },
  });
  await one.listeners.port({
    type: "watch",
    conversations: [ENDED],
    endedRelays: ["h7"],
    live: [ENDED],
  });
  await settleLong();
  assert.deepEqual(first, [], "a handoff not ended has it");
  const removed = [];
  const { listeners } = load([at(41)], {
    removed,
    stored: { ...kept },
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 41: true },
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    endedRelays: ["h7"],
  });
  await settleLong();
  assert.deepEqual(removed, [41]);
});

// Round 2, P2-04: Chrome not saying which groups there are is not "none":
// looked at again later.
test("Chrome not answering for the groups has the tabs looked at again later", async () => {
  const waits = [];
  const { listeners } = load([], {
    waits,
    faults: { groups: true },
    groups: [{ id: 7, title: "驿窗接力" }],
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.ok(waits.includes(5 * 60 * 1000), JSON.stringify(waits));
});

// Round 3, P2-12: Chrome not saying how the tab stood as its opening ended is
// not "no tab": its owner is noted once Chrome says, and it is closed.
test("a tab whose owner Chrome did not let be noted at once is noted later", async () => {
  const tabs = [];
  const removed = [];
  const waits = [];
  // The first ask is the grouping's; the second, as the opening ends, fails.
  const faults = { getAt: { 99: 2 } };
  const api = {};
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      removed,
      waits,
      faults,
      groups: [{ id: 7, title: "驿窗接力" }],
      closable: { 99: true },
      // The page never says its address, so `ready` gives up and Chrome is
      // asked of the tab only as the opening ends.
      onCreate: madeBlank(api, {
        url: `https://chatgpt.com/c/${ENDED}`,
        groupId: 7,
      }),
    }),
  );
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await settleLong();
  assert.deepEqual(removed, [99]);
});

// Round 3, P2-04: Chrome not saying how a tab stands, asked just before it is
// closed, has it looked at again later.
test("Chrome not answering for a tab just before closing it has it looked at again", async () => {
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${ENDED}`,
      windowId: 1,
      active: false,
      groupId: 7,
    },
  ];
  const removed = [];
  const waits = [];
  const { listeners } = load(tabs, {
    removed,
    waits,
    faults: { getOnce: new Set([2]) },
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 2: true },
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(removed, []);
  assert.ok(waits.includes(5 * 60 * 1000), JSON.stringify(waits));
});

// Round 3, P2-11 (owner 2026-11-27, 「不再关」): Changhao went on in an ended
// relay's conversation himself: its tab is his now, and not closed, after a
// restart of the worker too.
test("a conversation Changhao went on with after its relay ended is not closed", async () => {
  const tab = () => ({
    id: 2,
    url: `https://chatgpt.com/c/${ENDED}`,
    windowId: 1,
    active: false,
    groupId: 7,
  });
  const stored = {};
  const removed = [];
  const closable = { 2: false };
  const { listeners } = load([tab()], {
    removed,
    stored,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable,
  });
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  listeners.message(
    {
      type: "turn",
      phase: "start",
      conversation: ENDED,
      prompt: "再问一句",
      promptId: P(41),
    },
    { tab: { id: 2 } },
  );
  await settleLong();
  closable[2] = true;
  listeners.message(
    {
      type: "turn",
      phase: "complete",
      conversation: ENDED,
      promptId: P(41),
      reply: "好",
    },
    { tab: { id: 2 } },
  );
  await settleLong();
  assert.deepEqual(removed, []);
  // A worker started again knows it.
  const again = [];
  const next = load([tab()], {
    removed: again,
    stored,
    groups: [{ id: 7, title: "驿窗接力" }],
    closable: { 2: true },
  });
  await next.listeners.port({
    type: "watch",
    conversations: [ENDED],
    ended: [ENDED],
  });
  await settleLong();
  assert.deepEqual(again, []);
});

// Round 4 and 5, P1-05: whose a prompt is goes by what proves it the
// extension's: its id, as the page that sent it had it, or its words. Not
// by when it is heard of, nor by being the next one heard of: any other is
// Changhao's, and keeps his tab open.
const endedTab = (id = 2) => ({
  id,
  url: `https://chatgpt.com/c/${ENDED}`,
  windowId: 1,
  active: false,
  groupId: 7,
});
const SENT = "【驿窗送审 h7~send1】\n补格式";
const MINE = "我自己再问一句";
/** A turn told by tab `tab` of conversation `ENDED`. */
const turn = (listeners, phase, promptId, more = {}) =>
  listeners.message(
    {
      type: "turn",
      phase,
      conversation: ENDED,
      promptId,
      reply: "好",
      ...more,
    },
    { tab: { id: more.tab ?? 2 } },
  );
/** A relay whose conversation is `ENDED`, its tab 2 (and tab 3, `more`),
 * the words `SENT` sent once: the page answers `answer` once `during` (run
 * while it sends) is done. `clock` moves a millisecond with each turn. */
async function sentOnce(answer, during = async () => {}, more = {}) {
  const removed = [];
  const closable = { 2: false, 3: false };
  const stored = {};
  const clock = { now: 1_000_000 };
  const api = {};
  const tabs = [endedTab(2), ...(more.tab3 ? [endedTab(3)] : [])];
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      parked: [pressBy()],
      clock,
      removed,
      closable,
      stored,
      answers: [answer],
      groups: [{ id: 7, title: "驿窗接力" }],
      sendGates: [
        async () => {
          clock.now += 10;
          await during(api.listeners, clock);
          clock.now += 10;
        },
      ],
    }),
  );
  listeners.message(
    { type: "page", conversation: ENDED, hidden: true },
    { tab: { id: 2 } },
  );
  await listeners.port({
    type: "watch",
    conversations: [ENDED],
    live: [ENDED],
  });
  await (more.before ?? (async () => {}))(listeners, clock);
  clock.now += 10;
  await listeners.port({
    type: "send",
    requestId: "s1",
    conversation: ENDED,
    text: SENT,
  });
  await settleLong();
  const end = async () => {
    await listeners.port({
      type: "watch",
      conversations: [ENDED],
      ended: [ENDED],
    });
    await settleLong();
  };
  // The answer done in each tab: what may be closed now is.
  const done = async (promptId, words) => {
    closable[2] = closable[3] = true;
    turn(listeners, "complete", promptId, { prompt: words });
    await settleLong();
  };
  return { listeners, removed, stored, clock, end, done };
}

test("an answer to the words PostPane sent, begun only after its relay ended, is PostPane's", async () => {
  // Its id, as the page that sent the words had it.
  const known = await sentOnce({ ok: true, promptId: P(51) });
  await known.end();
  turn(known.listeners, "start", P(51), { prompt: SENT });
  await settleLong();
  await known.done(P(51), SENT);
  assert.deepEqual(known.removed, [2], "id seen");
  // Its id not seen: its words show it.
  const unseen = await sentOnce({ ok: true });
  await unseen.end();
  turn(unseen.listeners, "start", P(52), { prompt: SENT });
  await settleLong();
  await unseen.done(P(52), SENT);
  assert.deepEqual(unseen.removed, [2], "words seen");
  // Neither: no proof is his, and kept (a paste ChatGPT made a file).
  const none = await sentOnce({ ok: true });
  await none.end();
  turn(none.listeners, "start", P(53), { prompt: null });
  await settleLong();
  await none.done(P(53), null);
  assert.deepEqual(none.removed, [], "nothing shows whose");
});

test("a prompt of Changhao's heard of before PostPane says its relay ended is his all the same", async () => {
  const sent = await sentOnce({ ok: true, promptId: P(61) });
  turn(sent.listeners, "start", P(62), { prompt: MINE });
  await settleLong();
  await sent.end();
  await sent.done(P(62), MINE);
  assert.deepEqual(sent.removed, []);
});

// Round 5, review tests 1 and 2: a prompt of his heard of while PostPane's
// words go, before the page says what became of them, in the tab sending
// them or in another of the same conversation, is not taken for theirs; nor
// does theirs, known after, make the conversation the relay's again.
test("a prompt of Changhao's heard of while PostPane's words go is his", async () => {
  for (const tab of [2, 3])
    for (const answer of [{ ok: true, promptId: P(63) }, { ok: true }]) {
      const sent = await sentOnce(
        answer,
        async (listeners) => {
          turn(listeners, "start", P(64), { prompt: MINE, tab });
          await settleLong();
        },
        { tab3: true },
      );
      await sent.end();
      await sent.done(P(64), MINE);
      const what = `tab ${tab}, ${JSON.stringify(answer)}`;
      assert.deepEqual(sent.removed, [], what);
      assert.ok(!sent.stored.asks?.[ENDED]?.includes(P(64)), what);
    }
});

test("words PostPane sends after Changhao went on make the conversation the relay's again", async () => {
  const sent = await sentOnce({ ok: true, promptId: P(71) }, async () => {}, {
    before: async (listeners) => {
      turn(listeners, "start", P(72), { prompt: MINE });
      await settleLong();
    },
  });
  await sent.end();
  await sent.done(P(71), SENT);
  assert.deepEqual(sent.removed, [2]);
});

// Round 5, review test 3: words not known to have gone. Gone after all,
// their prompt shows them; not gone, the next prompt is his; and what he
// went on with before is not undone by them.
test("words not known to have gone count only as their prompt shows them", async () => {
  const unknown = { ok: false, reason: "tab-closed" };
  const went = await sentOnce(unknown);
  await went.end();
  turn(went.listeners, "start", P(73), { prompt: SENT });
  await settleLong();
  await went.done(P(73), SENT);
  assert.deepEqual(went.removed, [2], "they went");
  const not = await sentOnce(unknown);
  await not.end();
  turn(not.listeners, "start", P(74), { prompt: MINE });
  await settleLong();
  await not.done(P(74), MINE);
  assert.deepEqual(not.removed, [], "they did not, and he asked");
  const before = await sentOnce(unknown, async () => {}, {
    before: async (listeners) => {
      turn(listeners, "start", P(75), { prompt: MINE });
      await settleLong();
    },
  });
  await before.end();
  await before.done(P(75), MINE);
  assert.deepEqual(before.removed, [], "his from before stands");
  assert.ok(before.stored.taken?.[ENDED]);
});

// Round 5, review test 8: an answer stopped before its prompt was named:
// the newest prompt then tells whose it was.
test("a stopped answer whose beginning named no prompt is told by the newest", async () => {
  const sent = await sentOnce({ ok: true, promptId: P(81) });
  await sent.end();
  turn(sent.listeners, "start", null, { prompt: null });
  await settleLong();
  sent.listeners.message(
    {
      type: "turn",
      phase: "stopped",
      conversation: ENDED,
      promptId: null,
      newest: P(82),
      prompt: MINE,
    },
    { tab: { id: 2 } },
  );
  await settleLong();
  await sent.done(P(81), SENT);
  assert.deepEqual(sent.removed, []);
});

// What PostPane opens a conversation with: its first line names the
// request (round 6, owner 2026-11-27 「甲」).
const OPENING = "【驿窗送审 h7~1】\n第 1 轮";
test("a new conversation's beginning, told again as it has its address, is PostPane's by its words", async () => {
  const tabs = [];
  const removed = [];
  const stored = {};
  const closable = { 99: false };
  const api = {};
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      removed,
      closable,
      groups: [{ id: 7, title: "驿窗接力" }],
      stored,
      onCreate: madeBlank(api, { groupId: 7 }),
      // The words go in, their id not seen; the page has its address.
      sendGates: [
        async () => {
          tabs[0].url = `https://chatgpt.com/c/${ENDED}`;
          listeners.message(
            { type: "page", conversation: ENDED, hidden: true },
            { tab: { id: 99 } },
          );
        },
      ],
    }),
  );
  await listeners.port({ type: "open", requestId: "h7~1", text: OPENING });
  await settleLong();
  await listeners.port({
    type: "watch",
    conversations: [ENDED, LIVE],
    ended: [ENDED],
  });
  await settleLong();
  // Round 6: Changhao asks the same words, no request named, in another
  // relay's conversation: his, and no head is taken away by it.
  listeners.message(
    {
      type: "turn",
      phase: "start",
      conversation: LIVE,
      promptId: P(92),
      prompt: "第 1 轮",
    },
    { tab: { id: 98 } },
  );
  await settleLong();
  assert.ok(P(92) in (stored.taken?.[LIVE] ?? {}), "his, words alike");
  // Begun on the new chat's page, told again once it has its address.
  turn(listeners, "start", P(91), { tab: 99, prompt: OPENING });
  await settleLong();
  closable[99] = true;
  turn(listeners, "complete", P(91), { tab: 99, prompt: OPENING });
  await settleLong();
  assert.deepEqual(removed, [99]);
});

test("words with no request named prove no prompt the extension's", async () => {
  // An older PostPane's opening, its words not named; his prompt the same.
  const tabs = [];
  const stored = {};
  const api = {};
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      stored,
      groups: [{ id: 7, title: "驿窗接力" }],
      onCreate: madeBlank(api, { groupId: 7 }),
    }),
  );
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  await listeners.port({ type: "watch", conversations: [LIVE], live: [LIVE] });
  listeners.message(
    {
      type: "turn",
      phase: "start",
      conversation: LIVE,
      promptId: P(93),
      prompt: "第 1 轮",
    },
    { tab: { id: 98 } },
  );
  await settleLong();
  assert.ok(P(93) in (stored.taken?.[LIVE] ?? {}));
});

// Round 4 and 5, P1-06: Changhao moved the tab an opening made on to a
// conversation of his own: the words do not go there, nor is it the
// handoff's, nor closed with it; a prompt of his there, heard of while it
// opens, is not taken for the extension's (review test 4).
const HIS = "8c09ae69-e2a1-a5aa-bd01-d1b30298898a";
async function movedOn(how) {
  const tabs = [];
  const removed = [];
  const asked = [];
  const posted = [];
  const stored = {};
  const api = {};
  const toHis = () => {
    tabs[0].url = `https://chatgpt.com/c/${HIS}`;
    api.listeners.message(
      { type: "page", conversation: HIS, hidden: true },
      { tab: { id: 99 } },
    );
    api.listeners.message(
      {
        type: "turn",
        phase: "start",
        conversation: HIS,
        promptId: P(95),
        prompt: MINE,
      },
      { tab: { id: 99 } },
    );
  };
  const { listeners } = Object.assign(
    api,
    load(tabs, {
      now: true,
      removed,
      asked,
      posted,
      stored,
      closable: { 99: true },
      groups: [{ id: 7, title: "驿窗接力" }],
      onCreate:
        how === "before"
          ? (tab) => {
              Object.assign(tab, { groupId: 7 });
              api.listeners.message(
                { type: "page", conversation: null, hidden: true },
                { tab: { id: tab.id } },
              );
              toHis();
            }
          : madeBlank(api, { groupId: 7 }),
      // As the words went in, the tab moved on; the page says so.
      sendGates: how === "after" ? [async () => toHis()] : [],
      opened: { 99: { conversation: HIS, ours: false } },
    }),
  );
  await listeners.port({ type: "open", requestId: "h7~1", text: "第 1 轮" });
  await settleLong();
  await listeners.port({
    type: "watch",
    conversations: [],
    endedRelays: ["h7"],
  });
  await settleLong();
  return {
    removed,
    submitted: asked.some(([, op]) => op === "submit"),
    opened: posted.find((m) => m.type === "opened"),
    strays: stored.strays ?? {},
    watched: stored.watched ?? [],
    asks: stored.asks ?? {},
  };
}

test("an opening whose tab was moved on to another conversation before the words went sends nothing there", async () => {
  const before = await movedOn("before");
  assert.equal(before.submitted, false);
  assert.equal(before.opened.ok, false);
  assert.equal(before.opened.reason, "other-conversation");
  assert.deepEqual(before.strays, {});
  assert.deepEqual(before.asks, {});
  assert.deepEqual(before.removed, []);
});

test("a conversation an opening's tab was moved on to, not showing its words, is not the handoff's", async () => {
  const after = await movedOn("after");
  assert.equal(after.submitted, true);
  assert.equal(after.opened.ok, false);
  assert.equal(after.opened.reason, "unconfirmed");
  assert.ok(!after.watched.includes(HIS));
  assert.deepEqual(after.strays, {});
  assert.deepEqual(after.asks, {});
  assert.deepEqual(after.removed, []);
});

// Round 5: the worker is a plain script, where a second function of a name
// stands in for the first without a word (a `sending` of #542 did so).
test("no two functions of the worker share a name", () => {
  const names = [...source.matchAll(/^(?:async )?function (\w+)/gm)].map(
    (match) => match[1],
  );
  const twice = names.filter((name, at) => names.indexOf(name) !== at);
  assert.deepEqual(twice, []);
});

// Round 6, P2-11: a prompt of Changhao's whose hold PostPane's later words
// let go does not take it back, told again late (its answer stopped, from
// another tab); a new prompt of his does.
test("a prompt of Changhao's let go by PostPane's words after it does not take the conversation back when told again", async () => {
  const sent = await sentOnce({ ok: true, promptId: P(77) }, async () => {}, {
    tab3: true,
    before: async (listeners) => {
      turn(listeners, "start", P(76), { prompt: MINE, tab: 3 });
      await settleLong();
    },
  });
  assert.equal(sent.stored.taken?.[ENDED], undefined, "let go");
  sent.listeners.message(
    {
      type: "turn",
      phase: "stopped",
      conversation: ENDED,
      promptId: P(76),
      newest: P(76),
      prompt: MINE,
    },
    { tab: { id: 3 } },
  );
  await settleLong();
  assert.equal(sent.stored.taken?.[ENDED], undefined, "told again");
  await sent.end();
  await sent.done(P(77), SENT);
  assert.ok(sent.removed.includes(2), JSON.stringify(sent.removed));
  // A new one of his takes it.
  turn(sent.listeners, "start", P(78), { prompt: MINE, tab: 3 });
  await settleLong();
  assert.deepEqual(Object.keys(sent.stored.taken?.[ENDED] ?? {}), [P(78)]);
});

// Round 6, P1-05: words alike are the extension's only in a relay's
// conversation, and only as one of its words: two of them alike prove
// neither; those past their week, kept from before, prove nothing.
test("words alike prove a prompt the extension's only once, in a relay's conversation, within the week", async () => {
  // Two openings of words alike, neither's prompt known.
  const twice = await sentOnce({ ok: true });
  await twice.listeners.port({
    type: "send",
    requestId: "s2",
    conversation: ENDED,
    text: SENT,
  });
  await settleLong();
  await twice.end();
  turn(twice.listeners, "start", P(84), { prompt: SENT });
  await settleLong();
  await twice.done(P(84), SENT);
  assert.deepEqual(twice.removed, [], "two alike");
  // Another conversation, not a relay's, takes no head away.
  const elsewhere = await sentOnce({ ok: true });
  elsewhere.listeners.message(
    {
      type: "turn",
      phase: "start",
      conversation: LIVE,
      promptId: P(85),
      prompt: SENT,
    },
    { tab: { id: 2 } },
  );
  await settleLong();
  await elsewhere.end();
  turn(elsewhere.listeners, "start", P(86), { prompt: SENT });
  await settleLong();
  await elsewhere.done(P(86), SENT);
  assert.deepEqual(elsewhere.removed, [2], "still there");
  // Kept from more than a week ago.
  const clock = { now: 2_000_000_000 };
  const stored = {
    heads: [
      {
        head: "【驿窗送审h7~old】旧",
        conversation: ENDED,
        at: clock.now - 8 * 24 * 3600 * 1000,
      },
    ],
  };
  const removed = [];
  const closable = { 2: false };
  const again = load([endedTab(2)], {
    now: true,
    clock,
    removed,
    stored,
    closable,
    groups: [{ id: 7, title: "驿窗接力" }],
  });
  const ended = () =>
    again.listeners.port({
      type: "watch",
      conversations: [ENDED],
      ended: [ENDED],
    });
  await ended();
  await settleLong();
  turn(again.listeners, "complete", P(87), {
    prompt: "【驿窗送审 h7~old】\n旧",
  });
  await settleLong();
  closable[2] = true;
  await ended();
  await settleLong();
  assert.deepEqual(removed, [], "a week old");
});

// #665 round 1, P1-02: words going into one conversation are looked for
// there only; and their request's line quoted before words of his own is
// his. Copied whole there they count, as settled 2026-11-27.
test("words sent are looked for in their own conversation, and by more than the line naming them", async () => {
  const start = (listeners, conversation, promptId, prompt) =>
    listeners.message(
      { type: "turn", phase: "start", conversation, promptId, prompt },
      { tab: { id: 2 } },
    );
  const kept = async (conversation, prompt) => {
    const sent = await sentOnce({ ok: true });
    await sent.listeners.port({
      type: "watch",
      conversations: [ENDED, LIVE],
      live: [ENDED, LIVE],
    });
    start(sent.listeners, conversation, P(90), prompt);
    await settleLong();
    return sent.stored;
  };
  const own = await kept(ENDED, SENT);
  assert.deepEqual(own.asks[ENDED], [P(90)]);
  assert.equal(own.heads.length, 0);
  let kept0;
  const other = await kept(LIVE, SENT);
  assert.equal(other.asks?.[LIVE], undefined);
  assert.ok(P(90) in other.taken[LIVE], "his");
  assert.equal(other.heads.length, 1, "still looked for");
  // Kept by a version that did not say where they went: for no conversation
  // (round 2).
  const older = load([endedTab(2)], {
    now: true,
    clock: { now: 2_000_000_000 },
    stored: (kept0 = {
      heads: [{ head: "【驿窗送审h7~send1】补格式", at: 1_999_999_000 }],
    }),
  });
  await older.listeners.port({
    type: "watch",
    conversations: [ENDED],
    live: [ENDED],
  });
  start(older.listeners, ENDED, P(91), SENT);
  await settleLong();
  assert.equal(kept0.asks?.[ENDED], undefined);
  assert.ok(P(91) in kept0.taken[ENDED]);
  const quoted = await kept(ENDED, "【驿窗送审 h7~send1】\n我想问这一轮");
  assert.equal(quoted.asks?.[ENDED], undefined);
  assert.ok(P(90) in quoted.taken[ENDED], "his");
});

// Round 7, P2-11: his prompts are kept each by when it began; one told late
// stands in for no other. P1 began before PostPane's words Q, P2 after;
// P1's start is heard only after P2's, and Q's prompt known only after
// both: Q lets P1 go, and P2 still holds the conversation.
test("a prompt of Changhao's told late stands in for no later one of his", async () => {
  const sent = await sentOnce(
    { ok: true },
    async (listeners, clock) => {
      turn(listeners, "start", P(102), { prompt: MINE, tab: 3, at: clock.now });
      await settleLong();
    },
    { tab3: true },
  );
  const q = sent.stored.heads.at(-1).at;
  turn(sent.listeners, "start", P(101), { prompt: MINE, tab: 3, at: q - 5 });
  await settleLong();
  turn(sent.listeners, "start", P(103), { prompt: SENT });
  await settleLong();
  assert.deepEqual(Object.keys(sent.stored.taken?.[ENDED] ?? {}), [P(102)]);
  assert.deepEqual(sent.stored.freed?.[ENDED], [P(101)]);
  await sent.end();
  await sent.done(P(103), SENT);
  assert.deepEqual(sent.removed, []);
});

// Round 8, P2-11: a prompt of his begun before PostPane's words, its start
// first told only after those words are known, is let go as well; one
// begun after them, or whose beginning is not told, still holds.
test("a prompt of Changhao's begun before PostPane's words, told first after they are known, takes nothing", async () => {
  const late = await sentOnce({ ok: true, promptId: P(110) }, async () => {}, {
    tab3: true,
  });
  const since = late.stored.ownedSince?.[ENDED];
  assert.ok(Number.isFinite(since), "when the words began is kept");
  turn(late.listeners, "start", P(111), {
    prompt: MINE,
    tab: 3,
    at: since - 5,
  });
  await settleLong();
  assert.equal(late.stored.taken?.[ENDED], undefined, "begun before");
  await late.end();
  await late.done(P(110), SENT);
  assert.ok(late.removed.includes(2), JSON.stringify(late.removed));

  const later = await sentOnce({ ok: true, promptId: P(112) }, async () => {}, {
    tab3: true,
  });
  const from = later.stored.ownedSince[ENDED];
  turn(later.listeners, "start", P(113), {
    prompt: MINE,
    tab: 3,
    at: from - 5,
  });
  turn(later.listeners, "start", P(114), {
    prompt: MINE,
    tab: 3,
    at: from + 5,
  });
  turn(later.listeners, "start", P(115), { prompt: MINE, tab: 3 });
  await settleLong();
  assert.deepEqual(
    Object.keys(later.stored.taken?.[ENDED] ?? {}).sort(),
    [P(114), P(115)],
    "begun after, or when not told, still his",
  );
  await later.end();
  await later.done(P(112), SENT);
  assert.deepEqual(later.removed, []);
});

// Round 9, P2-11: a prompt shown old by when it began stays let go though
// another tab tells of it with no beginning, before or after.
test("a prompt of his shown older than PostPane's words takes nothing, whichever tab tells of it first", async () => {
  for (const oldFirst of [true, false]) {
    const sent = await sentOnce(
      { ok: true, promptId: P(120) },
      async () => {},
      { tab3: true },
    );
    const since = sent.stored.ownedSince[ENDED];
    const old = () =>
      turn(sent.listeners, "start", P(121), {
        prompt: MINE,
        tab: 3,
        at: since - 5,
      });
    const untimed = () =>
      turn(sent.listeners, "complete", P(121), { prompt: MINE, tab: 2 });
    if (oldFirst) old();
    else untimed();
    await settleLong();
    if (oldFirst) untimed();
    else old();
    await settleLong();
    assert.equal(sent.stored.taken?.[ENDED], undefined, `oldFirst ${oldFirst}`);
    assert.ok(sent.stored.freed?.[ENDED]?.includes(P(121)));
    await sent.end();
    await sent.done(P(120), SENT);
    assert.ok(sent.removed.includes(2), JSON.stringify(sent.removed));
  }
});

// An end whose beginning was not heard tells when its turn began
// (`begunAt`): kept from then, not from when it is heard.
test("an end of a prompt of his counts from when its turn began, as told", async () => {
  // Heard while the words go, begun well before them.
  const sent = await sentOnce(
    { ok: true, promptId: P(104) },
    async (listeners, clock) => {
      turn(listeners, "complete", P(105), {
        prompt: MINE,
        begunAt: clock.now - 50,
      });
      await settleLong();
    },
  );
  assert.equal(sent.stored.taken?.[ENDED], undefined);
  assert.deepEqual(sent.stored.freed?.[ENDED], [P(105)]);
});

// #544 gap 13: what a page told while PostPane was away is not dropped: an
// answer done waits, and is told once PostPane is heard on the new port. A
// port is there at once whether or not PostPane runs (gap 39): one that
// closes with nothing heard on it has told nothing.
test("an answer done while PostPane is away is told once it is back", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const tabs = [
    { id: 2, url: `https://chatgpt.com/c/${conversation}`, windowId: 1 },
  ];
  const posted = [];
  const held = [];
  const { listeners } = load(tabs, {
    posted,
    held,
    holdsWaits: [5000],
    watched: [conversation],
  });
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  listeners.gone();
  posted.length = 0;
  const done = {
    type: "turn",
    phase: "complete",
    conversation,
    promptId: "p1",
    messageId: "m1",
    reply: "回信",
  };
  listeners.message(done, { tab: { id: 2 } });
  listeners.message(
    { type: "turn", phase: "start", conversation, promptId: "p2" },
    { tab: { id: 2 } },
  );
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  assert.deepEqual(posted, [], "away: nothing goes");
  assert.equal(held.length, 1, "the reconnect is due");
  const completes = () => posted.filter((m) => m.phase === "complete").length;
  held.shift()();
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  assert.equal(posted[0].type, "hello");
  assert.equal(completes(), 0, "nothing heard on this port yet");
  listeners.gone();
  posted.length = 0;
  held.shift()();
  await listeners.port({ type: "watch", conversations: [conversation] });
  for (let ticks = 0; ticks < 10; ticks++) await tick();
  const types = posted
    .filter((m) => m.type === "hello" || m.phase === "complete")
    .map((m) => [m.type, m.phase ?? null]);
  assert.deepEqual(types.slice(0, 2), [
    ["hello", null],
    ["turn", "complete"],
  ]);
  assert.equal(posted.find((m) => m.phase === "complete").messageId, "m1");
  assert.equal(completes(), 1, "told once");
});

// #544-6: the daily self-check asks the tab showing its conversation for the
// page check and a copy of the page's structure, and says what it found.
test("the self-check's question goes to the conversation's tab, and its answer back under the request id", async () => {
  const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
  const posted = [];
  const sent = [];
  const tabs = [{ id: 2, url: `https://chatgpt.com/c/${conversation}` }];
  const said = {
    ok: true,
    conversation,
    hidden: false,
    missing: [],
    html: "<!doctype html><html><body></body></html>",
  };
  const { listeners } = load(tabs, { posted, sent, answers: [said] });
  await new Promise((resolve) => setImmediate(resolve));
  listeners.message(
    { type: "page", conversation, hidden: false, streaming: false },
    { tab: { id: 2 } },
  );
  await listeners.port({ type: "snapshot", conversation, requestId: "c1" });
  assert.deepEqual(
    sent.map(([tabId, m]) => [tabId, m.op]),
    [[2, "snapshot"]],
  );
  const replies = () => posted.filter((m) => m.type === "snapshot");
  assert.deepEqual(replies()[0], {
    type: "snapshot",
    requestId: "c1",
    ...said,
  });
  // No tab shows it, or its page answers for another conversation: said so.
  await listeners.port({
    type: "snapshot",
    conversation: "other",
    requestId: "c2",
  });
  assert.deepEqual(replies()[1], {
    type: "snapshot",
    requestId: "c2",
    conversation: "other",
    ok: false,
    error: "no-tab",
  });
});

// #669: a page gone bad (its history torn out, an answer cut off by the
// machine sleeping) read the same however often it was asked, and was told
// as ChatGPT's page having changed. It is loaded again once, and read.
const read669 = async (
  answers,
  { watched = true, loads = true, active = true, before = [], more = {} } = {},
) => {
  const conversation = "6b1bcc2b-13ec-83ec-a5de-5cfd9bd3bd4e";
  const [posted, reloaded, sent, fronted] = [[], [], [], []];
  const tabs = [
    {
      id: 2,
      url: `https://chatgpt.com/c/${conversation}`,
      active,
      windowId: 9,
    },
    {
      id: 5,
      url: "https://chatgpt.com/c/other",
      active: !active,
      windowId: 9,
    },
  ];
  const page = { type: "page", conversation, hidden: true, streaming: false };
  const { listeners } = load(tabs, {
    posted,
    reloaded,
    sent,
    fronted,
    answers,
    watched: watched ? [conversation] : [],
    now: true,
    onReload: (tabId) =>
      loads &&
      listeners.message(page, { tab: { id: tabId }, documentId: "new" }),
    ...more,
  });
  await new Promise((resolve) => setImmediate(resolve));
  // PostPane is heard, so what is told goes to it at once.
  const conversations = watched ? [conversation] : [];
  await listeners.port({ type: "watch", conversations });
  for (const step of before) await step(listeners, conversation);
  if (!before.length) await listeners.port({ type: "reread", conversation });
  for (let n = 0; n < 60; n++) await new Promise((r) => setImmediate(r));
  return { found: readsOf(posted), posted, reloaded, sent, fronted };
};
const bad = {
  ok: true,
  streaming: false,
  told: false,
  loaded: false,
  missing: ["answers"],
};
const told669 = { ok: true, streaming: false, told: true, loaded: true };
const six = (answer) => Array(6).fill(answer);

test("a page that cannot find what PostPane reads is loaded again before that is told", async () => {
  const mended = await read669([...six(bad), true, told669]);
  assert.deepEqual(mended.reloaded, [2], "loaded again, once");
  assert.equal(mended.found.length, 1);
  assert.deepEqual(
    [
      mended.found[0].outcome,
      mended.found[0].reloaded,
      mended.found[0].missing,
    ],
    ["told", true, undefined],
  );
  // Still without it: then it is ChatGPT's page that changed.
  const changed = await read669([...six(bad), true, ...six(bad)]);
  assert.deepEqual(changed.reloaded, [2]);
  assert.deepEqual(
    [changed.found[0].outcome, changed.found[0].missing],
    ["changed", ["answers"]],
  );
  // Its history only not there (19:04 and 19:14 that day): the same.
  const unloaded = { ...bad, missing: undefined };
  const back = await read669([...six(unloaded), true, told669]);
  assert.deepEqual([back.found[0].outcome, back.reloaded], ["told", [2]]);
});

test("a page not to be loaded again (a draft, no network) is not told as changed", async () => {
  const held = await read669([...six(bad), false]);
  assert.deepEqual(held.reloaded, []);
  assert.deepEqual(
    [held.found[0].outcome, held.found[0].missing],
    ["stale", ["answers"]],
  );
  // Writing, it is waited on, as before.
  const writing = await read669([
    { ...bad, loaded: true, streaming: true },
    false,
  ]);
  assert.equal(writing.found[0].outcome, "streaming");
  // Told, with only the composer not drawn (a tab in the background, L-96):
  // the answer is in, and nothing is loaded again for it.
  const composer = await read669([{ ...told669, missing: ["composer"] }]);
  assert.deepEqual(
    [composer.found[0].outcome, composer.reloaded],
    ["told", []],
  );
});

// L-96: a tab loaded again in the background may draw nothing.
test("loaded again in the background and drawing nothing, the tab is read in front", async () => {
  const { found, fronted } = await read669(
    [...six(bad), true, ...six(bad), told669],
    { active: false },
  );
  assert.deepEqual([found[0].outcome, found[0].fronted], ["told", true]);
  assert.deepEqual(fronted, [2, 5], "and the tab in front comes back");
});

// #717 (2026-12-13, #693's third sleep): loaded again in a minimized window,
// the page drew nothing, put in front of its window as well, and was told as
// ChatGPT's page having changed. Two such reads stop the round trip. A page
// not shown that draws nothing of the conversation says nothing of the page.
test("loaded again and drawing nothing in a window not shown, the page is not told as changed", async () => {
  const away = { ...bad, missing: ["composer", "turns"], away: true };
  const { found, reloaded } = await read669(
    [...six(away), true, ...six(away), ...six(away)],
    {
      active: false,
    },
  );
  assert.deepEqual(reloaded, [2]);
  assert.deepEqual(
    [found[0].outcome, found[0].missing, found[0].reloaded],
    ["unloaded", ["composer", "turns"], true],
  );
  // Shown and still without them: ChatGPT's page changed, as before.
  const shown = { ...away, away: undefined };
  const changed = await read669(
    [...six(shown), true, ...six(shown), ...six(shown)],
    {
      active: false,
    },
  );
  assert.equal(changed.found[0].outcome, "changed");
  // Not shown when read and loaded again, shown once put in front of its
  // window, and still without them (#718 review P2-01): what is read in
  // front decides, so a page that really changed is not let by as unloaded.
  const fronted = await read669(
    [...six(away), true, ...six(away), ...six(shown)],
    { active: false },
  );
  assert.deepEqual(
    [fronted.found[0].outcome, fronted.found[0].fronted, fronted.fronted],
    ["changed", true, [2, 5]],
  );
  // Drawn but not shown (its turns there), what it lacks still counts.
  const drawn = { ...bad, loaded: true, missing: ["answers"], away: true };
  const lacking = await read669([drawn, true, ...six(drawn)]);
  assert.deepEqual(lacking.reloaded, [2]);
  assert.equal(lacking.found[0].outcome, "changed");
});

test("an answer cut off is not told of a conversation waited on: its page is loaded again and read", async () => {
  const cut = (conversation) => ({
    type: "turn",
    phase: "complete",
    conversation,
    prompt: "审",
    promptId: "p1",
    reply: "写到一半",
    messageId: "m1",
    cut: true,
  });
  const before = [
    async (listeners, conversation) =>
      listeners.message(cut(conversation), { tab: { id: 2 } }),
  ];
  const stale = { ...told669, told: false, stale: true, promptId: "p1" };
  const waited = await read669([stale, true, told669], { before });
  assert.deepEqual(
    waited.posted.filter((m) => m.type === "turn"),
    [],
    "the half is not told",
  );
  assert.deepEqual(waited.reloaded, [2]);
  assert.equal(waited.found[0].outcome, "told");
  // No network yet: said so, and PostPane reads again later.
  const off = await read669([stale, false], { before });
  assert.deepEqual([off.found[0].outcome, off.reloaded], ["stale", []]);
  assert.equal(off.found[0].promptId, "p1");
  // Changhao's own chat, which nothing reads again: told as it is.
  const his = await read669([], { before, watched: false });
  assert.equal(his.posted.filter((m) => m.type === "turn").length, 1);
  assert.deepEqual(his.reloaded, []);
});

test("words back in the box have their conversation read at once; PostPane's own do not hold it", async () => {
  const words = "【驿窗送审 h1~format5】\n请只重写末尾四行";
  const stale = { ...told669, told: false, stale: true, promptId: "p1" };
  const { sent, found } = await read669(
    [{ ok: true, promptId: "p2" }, stale, true, { ...told669, promptId: "p1" }],
    {
      before: [
        async (listeners, conversation) => {
          await listeners.port({
            type: "send",
            conversation,
            text: words,
            requestId: "h1~format5",
          });
          listeners.message(
            { type: "stale", conversation },
            { tab: { id: 2 } },
          );
        },
      ],
    },
  );
  const reload = sent.find(([, m]) => m.op === "reload");
  assert.deepEqual(reload[1].own, [words]);
  assert.deepEqual([found[0].outcome, found[0].promptId], ["told", "p1"]);
});

// Before ChatGPT is asked to mend an answer's last lines (#669): its page is
// loaded again first, whatever it shows, and says so.
test("a read anew loads the page again before it reads, and says what is there", async () => {
  const anew = async (answers) => {
    const read = await read669(answers, {
      before: [
        (listeners, conversation) =>
          listeners.port({ type: "reread", conversation, anew: true }),
      ],
    });
    const ops = read.sent.map(([, m]) => m.op);
    return [read.found[0].outcome, read.found[0].anew, ops];
  };
  assert.deepEqual(await anew([true, told669]), [
    "told",
    true,
    ["reload", "reread"],
  ]);
  const writing = { ...told669, told: false, streaming: true };
  assert.equal((await anew([true, writing]))[0], "streaming");
  // Writing again already, it is not loaded again, and that is the answer.
  assert.equal((await anew([false, writing]))[0], "streaming");
  const failed = { ok: true, streaming: false, told: false, failed: true };
  assert.equal((await anew([true, failed]))[0], "failed");
  assert.equal((await anew([false, told669]))[0], "stale");
});

// #702: a page that will not be loaded again says why, and PostPane hears
// it; one from before that says only no is "busy".
test("a page not loaded again for a read says why", async () => {
  const held = async (said) => {
    const read = await read669([said, told669], {
      before: [
        (listeners, conversation) =>
          listeners.port({ type: "reread", conversation, anew: true }),
      ],
    });
    return [read.found[0].outcome, read.found[0].heldBy];
  };
  assert.deepEqual(await held({ reload: false, why: "draft" }), [
    "stale",
    "draft",
  ]);
  assert.deepEqual(await held(false), ["stale", "busy"]);
  assert.deepEqual(await held(true), ["told", undefined]);
  // No word from the page in time (#703 review P2-01).
  const gone = { then: (_, fail) => fail(new Error("gone")) };
  assert.deepEqual(await held(gone), ["stale", "silent"]);
  // It said yes, and its new page never came back in time.
  const read = await read669([true, told669], {
    loads: false,
    before: [
      (listeners, conversation) =>
        listeners.port({ type: "reread", conversation, anew: true }),
    ],
  });
  assert.equal(read.found[0].heldBy, "not-back");
});

// Review PP670-P2-01: answered, the words kept to know them by are let go.
test("the words last sent are let go once they are answered", async () => {
  const words = "【驿窗送审 h1~send5】第 2 轮";
  const { sent } = await read669([{ ok: true }, true, told669], {
    before: [
      async (listeners, conversation) => {
        await listeners.port({
          type: "send",
          conversation,
          text: words,
          requestId: "h1~send5",
        });
        listeners.message(
          {
            type: "turn",
            phase: "complete",
            conversation,
            reply: "好",
            messageId: "m1",
          },
          { tab: { id: 2 } },
        );
        for (let n = 0; n < 20; n++) await new Promise((r) => setImmediate(r));
        await listeners.port({ type: "reread", conversation, anew: true });
      },
    ],
  });
  const reload = sent.find(([, m]) => m.op === "reload");
  assert.deepEqual(reload[1].own, []);
});

// The same, read whole after the page was loaded again (round 3): known by
// the prompt it answers; another prompt's answer read again lets nothing go.
test("words answered as read again are let go by their prompt; not by an older one's answer", async () => {
  const words = "【驿窗送审 h1~send5】第 2 轮";
  for (const [promptId, own] of [
    ["p2", []],
    ["p1", [words]],
  ]) {
    const { sent } = await read669(
      [{ ok: true, promptId: "p2" }, true, told669],
      {
        before: [
          async (listeners, conversation) => {
            const turns = () => new Promise((r) => setImmediate(r));
            await listeners.port({
              type: "send",
              conversation,
              text: words,
              requestId: "h1~send5",
            });
            const turn = { type: "turn", phase: "complete", conversation };
            listeners.message(
              { ...turn, reply: "好", messageId: "m1", promptId, reread: true },
              { tab: { id: 2 } },
            );
            for (let n = 0; n < 20; n++) await turns();
            await listeners.port({ type: "reread", conversation, anew: true });
          },
        ],
      },
    );
    const reload = sent.find(([, m]) => m.op === "reload");
    assert.deepEqual(reload[1].own, own, promptId);
  }
});

// Review PP670-P1-04, round 3: a page that may not be loaded again (a draft
// of Changhao's in it) still shows that ChatGPT broke its answer off.
test("an answer broken off is told failed though the page may not be loaded again", async () => {
  const broke = { ...told669, told: false, stale: true, failed: true };
  const { found, reloaded } = await read669([broke, false]);
  assert.deepEqual([found[0].outcome, reloaded], ["failed", []]);
  // Loaded again, what it shows then counts: ChatGPT may be at it still.
  const writing = { ...told669, told: false, streaming: true };
  const on = await read669([broke, true, writing]);
  assert.equal(on.found[0].outcome, "streaming");
});

// #732: the first click can reach the page even when its acknowledgement
// does not make it back. Never send a second copy to find out.
test("relay recovery: never resubmit a possibly clicked send", async () => {
  for (const pressed of [true, undefined]) {
    const submits = [];
    const result = await sending(
      [unsent("send-failed", pressed), unsent("send-failed", false)],
      { submits },
    );
    assert.equal(submits.filter((m) => m.text).length, 1);
    assert.equal(submits.length, 2);
    assert.equal(submits[1].verify, submits[0].text);
    assert.equal(submits[1].until, 0);
    assert.equal(submits[1].conversation, submits[0].conversation);
    assert.equal(result.ok, false);
    assert.equal(result.pressed, pressed);
    assert.equal(result.reason, "send-failed");
  }
  const submits = [];
  assert.ok(
    (await sending([unsent("send-failed", false), { ok: true }], { submits }))
      .ok,
  );
  assert.equal(submits.length, 2);
});

test("relay recovery: parallel chats retain both sent drafts", async () => {
  const ids = [P(10), P(11)];
  const tabs = ids.map((id, i) => ({
    id: i + 2,
    url: "https://chatgpt.com/c/" + id,
  }));
  const { listeners, chrome } = load(tabs, { watched: ids, now: true });
  await tick();
  await listeners.port({ type: "watch", conversations: ids });
  await Promise.all(
    ids.map((conversation, i) =>
      listeners.port({
        type: "send",
        conversation,
        requestId: "r" + i,
        text: "brief" + i,
      }),
    ),
  );
  const { words } = await chrome.storage.session.get("words");
  assert.deepEqual(words.map(([c]) => c).sort(), ids);
});

test("relay recovery: a failed draft read cannot overwrite other conversations", async () => {
  const { listeners, chrome } = load(
    [{ id: 2, url: "https://chatgpt.com/c/" + P(4) }],
    { watched: [P(4)], now: true },
  );
  await tick();
  await chrome.storage.session.set({ words: [[P(1), "keep", P(2)]] });
  const get = chrome.storage.session.get;
  chrome.storage.session.get = async (key) => {
    if ([key].flat().includes("words")) throw new Error("unavailable");
    return get(key);
  };
  await listeners.port({
    type: "send",
    conversation: P(4),
    requestId: "r",
    text: "next",
  });
  assert.deepEqual((await get("words")).words, [[P(1), "keep", P(2)]]);
});

function openingRecovery() {
  const posted = [],
    stored = {},
    tabs = [];
  // The delayed cache write uses real timers. Do not fast-forward
  // the cache deadline while waiting for that write.
  const { listeners, chrome } = load(tabs, {
    now: true,
    posted,
    stored,
    parked: [1500],
  });
  let n = 0;
  chrome.tabs.create = async ({ url }) => {
    const tab = { id: ++n, url, windowId: 1 };
    tabs.push(tab);
    setImmediate(() =>
      listeners.message(
        { type: "page", conversation: null, hidden: true },
        { tab },
      ),
    );
    return tab;
  };
  const original = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = async (id, msg) => {
    if (msg.op !== "submit") return original(id, msg);
    const tab = tabs.find((t) => t.id === id);
    const conversation = P(id);
    tab.url = "https://chatgpt.com/c/" + conversation;
    listeners.message({ type: "page", conversation, hidden: true }, { tab });
    return { ok: true, promptId: M(id) };
  };
  const open = (i) =>
    listeners.port({ type: "open", text: "hello" + i, requestId: "r" + i });
  return { chrome, stored, open, posted };
}

test("relay recovery: concurrent openings retain both fingerprints", async () => {
  const { chrome, stored, open } = openingRecovery();
  const set = chrome.storage.local.set;
  chrome.storage.local.set = async (values) => {
    if (values.openedPrints)
      await new Promise((resolve) => setTimeout(resolve, 15));
    return set(values);
  };
  await Promise.all([open(1), open(2)]);
  const expected = [1, 2].map((i) =>
    createHash("sha256")
      .update("hello" + i)
      .digest("hex"),
  );
  assert.deepEqual(stored.openedPrints.sort(), expected.sort());
});

test("relay recovery: watched cache failure cannot swallow a proven opening", async () => {
  const { chrome, open, posted } = openingRecovery();
  const set = chrome.storage.local.set;
  chrome.storage.local.set = async (v) => {
    if (v.watched) throw new Error("cache unavailable");
    return set(v);
  };
  await open(1);
  assert.deepEqual(
    posted
      .filter((m) => m.type === "opened")
      .map((m) => [m.ok, m.conversation, m.promptId]),
    [[true, P(1), M(1)]],
  );
});

async function stuckTab({
  missingComposer = false,
  leaveAfter = null,
  other = false,
  focused = false,
  growing = false,
  stays = false,
} = {}) {
  const conversation = P(20),
    promptId = P(22);
  const url = "https://chatgpt.com/c/" + conversation;
  const tabs = [
    { id: 2, url, windowId: 1, active: false },
    {
      id: 5,
      url: other ? url : "https://example.com/",
      windowId: 1,
      active: true,
    },
  ];
  const clock = { now: 100000 },
    posted = [],
    fronted = [],
    reloaded = [],
    reads = [];
  const { listeners, chrome } = load(tabs, {
    clock,
    now: true,
    posted,
    fronted,
    reloaded,
    windows: { 1: { focused, state: "normal" } },
  });
  await tick();
  await listeners.port({ type: "watch", conversations: [conversation] });
  for (const tab of tabs)
    if (tab.url === url)
      listeners.message(
        { type: "page", conversation, hidden: !tab.active },
        { tab },
      );
  const original = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = async (id, msg) => {
    if (missingComposer && msg.op === "reload")
      return { reload: false, why: "writing" };
    if (!["reread", "rereadSame"].includes(msg.op)) return original(id, msg);
    reads.push(id);
    if (id === 5) {
      assert.equal(msg.op, "rereadSame");
      assert.equal(msg.promptId, promptId);
      assert.equal(msg.conversation, conversation);
    }
    if (id === 5 || (tabs[0].active && !stays)) return { ...told669, promptId };
    return {
      ok: true,
      streaming: true,
      told: false,
      loaded: true,
      promptId,
      ...(missingComposer && { missing: ["composer"], away: true }),
      progress: { id: M(10), chars: growing ? reads.length : 50 },
    };
  };
  for (let i = 0; i < 7; i++) {
    clock.now += 120000;
    if (i === leaveAfter)
      chrome.windows.get = async () => ({ focused: false, state: "normal" });
    await listeners.port({ type: "reread", conversation });
    if (readsOf(posted).at(-1)?.outcome === "told") break;
  }
  return {
    fronted,
    reloaded,
    reads,
    results: readsOf(posted).map((m) => m.outcome),
  };
}
test("relay recovery: a stale first tab cannot hide the same prompt answered in another", async () => {
  const r = await stuckTab({ other: true });
  assert.equal(r.results.at(-1), "told");
  assert.equal(r.reads.at(-1), 5);
  assert.deepEqual(r.fronted, []);
  assert.deepEqual(r.reloaded, []);
});
test("relay recovery: repeated unchanged hidden stream gets one guarded redraw", async () => {
  const r = await stuckTab();
  assert.equal(r.results.at(-1), "told");
  assert.deepEqual(r.fronted, [2, 5]);
  assert.deepEqual(r.reloaded, []);
  const slow = await stuckTab({ stays: true });
  assert.deepEqual(slow.fronted, [2, 5]);
  assert.ok(slow.results.every((x) => x === "streaming"));
  for (const options of [{ focused: true }, { growing: true }]) {
    const keep = await stuckTab(options);
    assert.deepEqual(keep.fronted, []);
    assert.deepEqual(keep.reloaded, []);
    assert.ok(keep.results.every((x) => x === "streaming"));
  }
});

test("relay recovery: a stalled draft cache cannot block a send or swallow its receipt", async () => {
  for (const op of ["get", "set"]) {
    const submits = [];
    const result = await Promise.race([
      sending([{ ok: true, promptId: P(3) }], {
        submits,
        rig(chrome) {
          chrome.storage.session[op] = never;
        },
      }),
      new Promise((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    assert.equal(result?.promptId, P(3));
    assert.equal(submits.length, 1);
  }
});

test("relay recovery: a clicked opening gets the normal address window even after a lost receipt", async () => {
  const posted = [],
    waits = [];
  let tab,
    clicks = 0;
  const { chrome, listeners } = load([], {
    now: true,
    posted,
    waits,
    parked: [60000],
    onCreate(t) {
      tab = t;
      setImmediate(() =>
        listeners.message({ type: "page", conversation: null }, { tab }),
      );
    },
  });
  const original = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = async (id, msg) => {
    if (msg.op !== "submit") return original(id, msg);
    clicks++;
    // Allow the accelerated 10s deadline to pass before the address.
    setImmediate(() =>
      setImmediate(() => {
        tab.url = "https://chatgpt.com/c/" + P(11);
        listeners.message({ type: "page", conversation: P(11) }, { tab });
      }),
    );
    return unsent("send-failed", true);
  };
  await listeners.port({ type: "open", requestId: "r11", text: "hello" });
  assert.equal(clicks, 1);
  assert.ok(waits.includes(60000));
  assert.equal(posted.find((m) => m.type === "opened")?.conversation, P(11));
});

test("relay recovery: a restarted worker never treats an interrupted cache update as draft ownership", async () => {
  const submits = [];
  const result = await sending([{ ok: true }], {
    submits,
    rig(chrome) {
      chrome.storage.session.set({
        words: [["6aff2027-bec4-83e8-b12d-2b531c27937f", "old draft", "p1"]],
        wordsSaved: "old",
        wordsIntent: "removing",
      });
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual([...submits[0].own], []);
});

test("relay recovery: restarting after the first removal write fails cannot reclaim old words", async () => {
  for (const fault of ["reject", "hang", "legacy"]) {
    let session, finish;
    const first = [];
    await sending([{ ok: true, promptId: "p1" }], {
      submits: first,
      rig(chrome, listeners) {
        session = chrome.storage.session;
        finish = () =>
          listeners.message(
            {
              type: "turn",
              phase: "complete",
              conversation: first[0].conversation,
              promptId: "p1",
              reply: "done",
              messageId: "m1",
            },
            { tab: { id: 7 } },
          );
      },
    });
    const initial = await session.get("words");
    assert.ok(initial.wordsSaved && initial.wordsSaved === initial.wordsIntent);
    let failed = false;
    const set = session.set;
    session.set = async (value) => {
      if ("wordsIntent" in value) {
        failed = true;
        if (fault === "hang") return never();
        throw new Error("intent not committed");
      }
      return set(value);
    };
    finish();
    for (let i = 0; i < 10; i++) await tick();
    assert.ok(failed);
    assert.deepEqual((await session.get("words")).words, initial.words);
    session.set = set;
    const submits = [];
    // Fresh worker, same Chrome session, no memory of the failed removal.
    await sending([{ ok: true }], {
      submits,
      rig(chrome) {
        if (fault === "legacy")
          chrome.storage.session.set({ words: initial.words });
        else chrome.storage.session = session;
      },
    });
    assert.deepEqual([...submits[0].own], [], fault);
  }
});

test("recovery 734: a skipped redraw does not use the next safe opportunity", async () => {
  const r = await stuckTab({ focused: true, leaveAfter: 6 });
  assert.deepEqual(r.results, [...Array(6).fill("streaming"), "told"]);
  assert.deepEqual(r.fronted, [2, 5]);
  assert.deepEqual(r.reloaded, []);
});

test("recovery 734: a missing composer while writing cannot block a read-only recovery", async () => {
  const one = await stuckTab({ missingComposer: true });
  assert.equal(one.results.at(-1), "told");
  assert.deepEqual(one.fronted, [2, 5]);
  assert.deepEqual(one.reloaded, []);
  const other = await stuckTab({ other: true, missingComposer: true });
  assert.deepEqual(other.results, ["told"]);
  assert.deepEqual(other.reads, [2, 5]);
  assert.deepEqual(other.fronted, []);
  assert.deepEqual(other.reloaded, []);
});

const done734 = {
  outcome: "read",
  status: 200,
  asked: P(1),
  prompt: P(1),
  written: true,
  askFound: true,
  exchange: true,
  final: {
    id: M(1),
    status: "finished_successfully",
    endTurn: true,
    complete: true,
    finish: "stop",
    chars: 123,
  },
};

// Only the page may send a turn. A positive data check may ask the page
// for it, without issuing another submission or another host receipt.
async function delayed734(answers, { trusted = true, ...options } = {}) {
  const clock = { now: 1_000_000 };
  let gateEntered;
  const reread = Promise.withResolvers();
  const kit = await shadowed({
    clock,
    answers,
    stored: { shadowPrompts: { [SHADOWED]: P(1) } },
    ...options,
    onPost(message) {
      if (message.type === "reread") reread.resolve();
      options.onPost?.(message);
    },
    gate:
      options.gate &&
      (() => {
        const held = options.gate();
        if (held) gateEntered?.();
        return held;
      }),
  });
  const watch = async (prompt = P(1)) => {
    await kit.listeners.port({
      type: "watch",
      shadow: true,
      conversations: [SHADOWED],
      live: [SHADOWED],
      awaiting: prompt ? [[SHADOWED, prompt]] : [],
    });
  };
  await watch();
  if (trusted) kit.docs[2] = "doc-2-reloaded";
  const verify = [];
  const original = kit.chrome.tabs.sendMessage;
  kit.chrome.tabs.sendMessage = async (id, command) => {
    if (command.op === "reread")
      return {
        ok: true,
        loaded: true,
        streaming: true,
        promptId: P(1),
        progress: { id: M(1), chars: 8 },
      };
    if (command.op === "rereadSame") {
      verify.push(JSON.parse(JSON.stringify(command)));
      return { ok: true, told: true, promptId: P(1) };
    }
    return original(id, command);
  };
  const read = async (advance = 120000) => {
    clock.now += advance;
    const paused = Promise.withResolvers();
    gateEntered = paused.resolve;
    try {
      await bounded(
        kit.listeners.port({ type: "reread", conversation: SHADOWED }),
      );
      // A deliberate stall ends only when the host gets its report. A
      // deliberately blocked read stops at its gate until the test releases it.
      if (options.stalledLedger) await bounded(reread.promise);
      else
        await bounded(
          Promise.race([Promise.all(kit.pendingReads()), paused.promise]),
        );
    } finally {
      gateEntered = null;
    }
  };
  return {
    ...kit,
    read,
    verify,
    watch,
    rereadReported: () => bounded(reread.promise),
  };
}

test("recovery 734: a later trustworthy finish asks the page for exactly that answer", async () => {
  const kit = await delayed734([
    { outcome: "read", status: 200, written: false },
    done734,
  ]);
  await kit.read();
  await kit.read(1);
  assert.equal(kit.reads().length, 1);
  assert.deepEqual(kit.verify, []);
  await kit.read();
  assert.equal(kit.reads().length, 2);
  assert.deepEqual(kit.verify, [
    {
      op: "rereadSame",
      conversation: SHADOWED,
      promptId: P(1),
      progress: { id: M(1), chars: 8 },
      verifyOnly: true,
    },
  ]);
  assert.ok(!kit.posted.some((x) => x.type === "turn"));
  assert.deepEqual(
    readsOf(kit.posted).map((r) => r.outcome),
    Array(3).fill("streaming"),
  );
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.equal(kit.reads().length, 2);
});

test("recovery 734: stale, untrusted or incomplete signals never authorize recovery", async () => {
  for (const change of [
    { trusted: false },
    { prompt: P(2) },
    { exchange: false },
    { askFound: false },
    { written: false },
    { status: 403 },
    { final: { ...done734.final, complete: null } },
    { final: { ...done734.final, finish: "max_tokens" } },
  ]) {
    const kit = await delayed734(
      [change.trusted === false ? done734 : { ...done734, ...change }],
      { trusted: change.trusted !== false },
    );
    await kit.read();
    assert.deepEqual(kit.verify, []);
  }
  for (const prompt of [null, P(2)]) {
    const kit = await delayed734([done734, done734]);
    await kit.watch(prompt);
    await kit.read();
    await kit.read();
    assert.deepEqual(kit.verify, []);
    assert.equal(kit.reads().length, 1);
  }
});

test("recovery 734: repeated checks stop on a refusal and have a finite budget", async () => {
  const kit = await delayed734(
    Array(100).fill({ outcome: "read", status: 200, written: false }),
  );
  for (let i = 0; i < 80; i++) await kit.read();
  assert.ok(kit.reads().length > 3 && kit.reads().length <= 19);
  const refused = await delayed734([
    { outcome: "read", status: 200, written: false },
    { outcome: "http", status: 429 },
    done734,
  ]);
  await refused.read();
  await refused.read();
  await refused.read();
  assert.equal(refused.reads().length, 2);
  assert.deepEqual(refused.verify, []);
});

test("recovery 734: pausing during a follow-up cannot swallow a rate limit", async () => {
  const block = Promise.withResolvers();
  let n = 0;
  const kit = await delayed734(
    [
      { outcome: "read", status: 200, written: false },
      { outcome: "http", status: 429 },
    ],
    {
      gate: () => (++n === 2 ? block.promise : undefined),
      parked: [65000],
    },
  );
  await kit.read();
  await kit.read();
  assert.equal(kit.reads().length, 2);
  await kit.watch(null);
  block.resolve();
  await kit.readsDone();
  assert.equal(kit.shadows().at(-1).outcome, "paused");
  assert.deepEqual(kit.verify, []);
});

test("recovery 734: a resumed wait can check again after its first ordinary read", async () => {
  const kit = await delayed734([
    { outcome: "read", status: 200, written: false },
    done734,
  ]);
  await kit.watch(null);
  await kit.read();
  await kit.watch(P(1));
  await kit.read();
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.equal(kit.reads().length, 2);
});

test("recovery 734: a cut reply cannot disable the pending web check", async () => {
  const kit = await delayed734([done734]);
  kit.complete(2, SHADOWED, { cut: true });
  await kit.rereadReported();
  await kit.readsDone();
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.ok(!kit.posted.some((x) => x.type === "turn"));
});

test("recovery 734: a page still drawing gets another bounded chance with no extra data check", async () => {
  const kit = await delayed734([done734]);
  const original = kit.chrome.tabs.sendMessage;
  let first = true;
  kit.chrome.tabs.sendMessage = async (id, m) => {
    const proof = await original(id, m);
    if (m.op === "rereadSame" && first) {
      first = false;
      return { ok: false };
    }
    return proof;
  };
  await kit.read();
  await kit.read();
  assert.equal(kit.verify.length, 2);
  assert.equal(kit.reads().length, 1);
});

test("recovery 734: a page proof is rechecked after the stability window", async () => {
  for (const change of ["pause", "resume", "next", "short", "wrong", "ok"]) {
    const kit = await delayed734([done734]);
    const original = kit.chrome.tabs.sendMessage;
    let checked = 0;
    kit.chrome.tabs.sendMessage = async (id, m) => {
      if (m.op !== "rereadSame") return original(id, m);
      checked++;
      if (change === "pause" || change === "resume") await kit.watch(null);
      if (change === "resume") await kit.watch();
      if (change === "next") await kit.watch(P(2));
      return {
        verified: {
          type: "turn",
          phase: "complete",
          conversation: SHADOWED,
          promptId: P(1),
          messageId: change === "wrong" ? M(2) : M(1),
          reread: true,
          reply: change === "short" ? "cut" : "the full answer",
        },
      };
    };
    await kit.read();
    assert.equal(checked, 1, change);
    const turns = kit.posted.filter((x) => x.type === "turn");
    assert.equal(turns.length, change === "ok" ? 1 : 0, change);
    if (turns.length) assert.equal(turns[0].reply, "the full answer");
  }
});

test("recovery 734: a fronted retry cannot restart the original opening budget", async () => {
  const clock = { now: 500000 };
  let api;
  api = load([], {
    clock,
    now: true,
    stored: {},
    onCreate: (tab) =>
      setImmediate(() =>
        api.listeners.message(
          { type: "page", conversation: null, hidden: false },
          { tab },
        ),
      ),
  });
  const seen = [];
  const original = api.chrome.tabs.sendMessage;
  api.chrome.tabs.sendMessage = async (id, m) => {
    if (m.op !== "submit") return original(id, m);
    seen.push(m);
    return {
      ok: false,
      reason: "composer-mismatch",
      pressed: false,
      ...(!m.retryTurn && {
        retryTurn: { key: "home", prompt: null, answer: null },
      }),
    };
  };
  await api.listeners.port({
    type: "open",
    requestId: "h1~0",
    text: "a new check",
  });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].until, seen[0].retrySince + pressBy());
  assert.equal(seen[1].until, seen[0].retrySince + pressBy());
  assert.equal(seen[0].retrySince, seen[1].retrySince);
});

test("recovery 734: a withdrawn partial completion cannot disable the renewed wait", async () => {
  const pending = { outcome: "read", status: 200, written: false };
  const kit = await delayed734([pending, pending, done734]);
  await kit.read();
  kit.complete(2, SHADOWED, { reply: "unfinished header", reread: true });
  await kit.readsDone();
  await kit.watch(null);
  await kit.read();
  assert.deepEqual(kit.verify, []);
  assert.equal(kit.reads().length, 2);
  // The desk rejected a provisional page report and went back to waiting
  // on the original prompt. A new check still needs a positive finish.
  await kit.watch(P(1));
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.equal(kit.reads().length, 3);
  await kit.read();
  assert.equal(kit.verify.length, 1);
});

test("recovery 734: a provisional reply cancels in-flight work and never resets the limit", async () => {
  const pending = { outcome: "read", status: 200, written: false };
  const block = Promise.withResolvers();
  let n = 0;
  const kit = await delayed734([pending, done734, ...Array(80).fill(pending)], {
    gate: () => (++n === 2 ? block.promise : undefined),
  });
  await kit.read();
  await kit.read();
  const held = kit.pendingReads();
  kit.complete(2, SHADOWED);
  await kit.readsDone(held);
  await kit.watch(P(1));
  block.resolve();
  await kit.readsDone();
  assert.deepEqual(kit.verify, []);
  await kit.read(1);
  assert.equal(kit.reads().length, 3);
  for (let i = 0; i < 25; i++) {
    await kit.read(600000);
    kit.complete(2, SHADOWED);
    await kit.readsDone();
    await kit.watch(P(1));
  }
  assert.deepEqual(kit.verify, []);
  assert.equal(kit.reads().length, 20); // first + 18 follow-ups + one complete
});

test("recovery 734: a worker never retries a legacy receipt without a turn", async () => {
  const submits = [];
  const result = await sending([], {
    rig(chrome) {
      const original = chrome.tabs.sendMessage;
      chrome.tabs.sendMessage = async (id, m) => {
        if (m.op !== "submit") return original(id, m);
        submits.push(m);
        return unsent("no-composer", false);
      };
    },
  });
  assert.equal(result.ok, false);
  assert.equal(submits.length, 1);
});

test("recovery 734: a refused copy can be made later, an unconfirmed one cannot", async () => {
  for (const mode of ["refused", "unconfirmed"]) {
    const kit = await delayed734([done734]);
    kit.tabs[0].active = false;
    const api = kit.chrome.tabs;
    const send = api.sendMessage,
      create = api.create;
    let made = 0;
    api.sendMessage = async (id, m) => {
      if (m.op === "rereadSame" && !m.verifyOnly) return { ok: false };
      if (m.op === "rereadSame" && id === 2)
        return { stuck: true, promptId: P(1) };
      return send(id, m);
    };
    api.create = async (options) => {
      if (++made === 1) {
        if (mode === "unconfirmed") return new Promise(() => {});
        throw new Error("tab creation refused");
      }
      const tab = await create(options);
      kit.listeners.message(
        {
          type: "page",
          conversation: SHADOWED,
          hidden: true,
          streaming: false,
        },
        { tab },
      );
      return tab;
    };
    await kit.read();
    assert.equal(made, 1);
    await kit.read();
    await kit.read();
    assert.equal(made, mode === "refused" ? 2 : 1);
    assert.equal(kit.verify.length, mode === "refused" ? 1 : 0);
    assert.equal(kit.reads().length, 1);
  }
});

test("missing view 734: a blank original cannot strand the verified copy on a later read", async () => {
  const kit = await delayed734([done734], { parked: [150000] });
  const api = kit.chrome.tabs;
  const send = api.sendMessage;
  let ready = false;
  let documentNumber = 0;
  const checked = [];
  api.sendMessage = async (id, m) => {
    if (m.op === "reload") {
      setImmediate(() =>
        kit.listeners.message(
          {
            type: "page",
            conversation: SHADOWED,
            hidden: true,
            streaming: false,
          },
          { tab: { id }, documentId: `fresh-${++documentNumber}` },
        ),
      );
      return true;
    }
    if (m.op === "reread") return { ok: true, loaded: false };
    if (m.op === "rereadSame") {
      checked.push(m);
      return ready ? send(id, m) : { ok: false };
    }
    return send(id, m);
  };
  await kit.read();
  assert.equal(checked.length, 1);
  ready = true;
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.equal(checked.length, 2);
  assert.ok(
    checked.every(
      (m) => m.verifyOnly && m.promptId === P(1) && m.progress.id === M(1),
    ),
  );
  assert.equal(kit.reads().length, 1);
});

test("missing view 734: second undrawn must not pause the host before verification", async () => {
  // This clock otherwise expires the 150 s guard in one event loop tick,
  // even before WebCrypto has returned the page proof.
  const kit = await delayed734(
    [{ outcome: "read", status: 200, written: false }, done734],
    { parked: [150000] },
  );
  const api = kit.chrome.tabs;
  const send = api.sendMessage;
  api.sendMessage = async (id, m) => {
    if (m.op === "reread")
      return { ok: true, loaded: true, undrawn: true, promptId: P(1) };
    if (m.op === "rereadSame" && m.verifyOnly)
      return {
        verified: {
          type: "turn",
          phase: "complete",
          reread: true,
          conversation: SHADOWED,
          promptId: P(1),
          messageId: M(1),
          reply: "verified reply",
        },
      };
    return send(id, m);
  };
  await kit.read();
  await kit.read();
  const events = kit.posted
    .filter((m) => m.type === "reread" || m.type === "turn")
    .map((m) => m.outcome || m.phase);
  assert.deepEqual(events, ["undrawn", "complete"]);
});

test("missing view 734: a stalled ledger cannot swallow the page report", async () => {
  const kit = await delayed734([done734], { stalledLedger: true });
  const send = kit.chrome.tabs.sendMessage;
  kit.chrome.tabs.sendMessage = (id, m) =>
    m.op === "reread"
      ? Promise.resolve({
          ok: true,
          loaded: true,
          undrawn: true,
          promptId: P(1),
        })
      : send(id, m);
  const set = kit.chrome.storage.local.set;
  kit.chrome.storage.local.set = (items) =>
    "shadowLedger" in items ? new Promise(() => {}) : set(items);
  await kit.read();
  assert.deepEqual(
    kit.posted.filter((m) => m.type === "reread").map((m) => m.outcome),
    ["undrawn"],
  );
  assert.equal(kit.verify.length, 0);
  assert.equal(kit.reads().length, 0);
});

test("previous turn 734: a stale page triggers the current check only with both prior ids", async () => {
  for (const mode of [
    "ok",
    "bad reply",
    "other prompt",
    "old wait",
    "duplicate",
    "no proof",
  ]) {
    const kit = await delayed734([done734], { parked: [150000, 65000] });
    const pair = [SHADOWED, mode === "old wait" ? P(3) : P(1), P(2), M(2)];
    // Deliver the full watch for a fresh wait, as on a new connection.
    await kit.watch(null);
    const watch = () =>
      kit.listeners.port({
        type: "watch",
        shadow: true,
        conversations: [SHADOWED],
        live: [SHADOWED],
        awaiting: [[SHADOWED, P(1)]],
        previousTurns: mode === "duplicate" ? [pair, pair] : [pair],
      });
    await watch();
    await watch();
    const tabs = kit.chrome.tabs;
    const send = tabs.sendMessage;
    let checks = 0;
    tabs.sendMessage = async (id, m) => {
      if (m.op === "reread")
        return {
          ok: true,
          loaded: true,
          told: true,
          promptId: mode === "other prompt" ? P(3) : P(2),
          previousReply: mode === "bad reply" ? M(3) : M(2),
        };
      if (m.op === "rereadSame") {
        checks++;
        assert.equal(m.promptId, P(1));
        assert.equal(m.progress.id, M(1));
        assert.equal(m.progress.chars, 1);
        assert.equal(m.previous.answer, M(2));
        assert.equal(m.verifyOnly, true);
        if (mode === "no proof") return { ok: false };
        return {
          verified: {
            type: "turn",
            phase: "complete",
            reread: true,
            conversation: SHADOWED,
            promptId: P(1),
            messageId: M(1),
            reply: "verified",
          },
        };
      }
      return send(id, m);
    };
    await kit.read();
    assert.equal(checks, Number(mode === "ok" || mode === "no proof"), mode);
    const reports = kit.posted.filter(
      (m) => m.type === "turn" || m.type === "reread",
    );
    assert.deepEqual(
      reports.map((m) => m.phase || m.outcome),
      mode === "ok" ? ["complete"] : ["told"],
      mode,
    );
    assert.ok(reports.every((m) => !("previousReply" in m)));
  }
});

for (const source of [
  "state sync",
  "report from the old document",
  "worker with only state sync",
  "report predating the current document",
  "missing document identity",
]) {
  test(`a ${source} cannot finish a reload (#746)`, async () => {
    const conversation = "6af7ec47-c0f4-83ee-9b9e-bf518660767e";
    const tab = { id: 2, url: `https://chatgpt.com/c/${conversation}` };
    const posted = [];
    const { listeners, chrome } = load([tab], {
      watched: [conversation],
      posted,
      now: true,
      docs: { 2: "old" },
      faults: { noDocumentId: source === "missing document identity" },
      parked: source === "missing document identity" ? [] : [45000],
    });
    await tick();
    const report = (documentId) =>
      listeners.message(
        { type: "page", conversation, hidden: false },
        { tab, documentId },
      );
    if (!source.startsWith("worker") && !source.startsWith("missing"))
      report(source.startsWith("report predating") ? "earlier" : "old");
    const send = chrome.tabs.sendMessage;
    const events = [];
    chrome.tabs.sendMessage = async (id, message) => {
      if (message.op === "state") {
        events.push("state");
        return { conversation, hidden: false };
      }
      if (message.op === "reload") {
        if (source === "state sync") {
          // Reconnecting reads the old document before the new one reports.
          await listeners.installed({ reason: "update" });
          await tick();
        } else if (source.startsWith("report predating")) report("earlier");
        else report("old");
        setImmediate(() => {
          events.push("new page");
          report("new");
        });
        return true;
      }
      if (message.op === "asked") {
        events.push("asked");
        return shows(true);
      }
      return send(id, message);
    };
    if (source.startsWith("worker") || source.startsWith("missing")) {
      await listeners.installed({ reason: "update" });
      await tick();
      assert.deepEqual(events.splice(0), ["state"]);
    }
    await listeners.port({ type: "find", conversation, request: "h1~send5" });
    await tick();
    if (source.startsWith("missing")) {
      assert.deepEqual(events, []);
      assert.equal(posted.find((m) => m.type === "found").outcome, "unread");
      return;
    }
    assert.deepEqual(
      events,
      source === "state sync"
        ? ["state", "new page", "asked"]
        : ["new page", "asked"],
    );
    assert.equal(posted.find((m) => m.type === "found").outcome, "there");
  });
}

// The first permitted read can be the last one before the host timeout.
const resume752 = {
  shadow: true,
  shadowPrompts: { [SHADOWED]: P(1) },
  shadowStops: {
    paused: { status: 429, at: 1_000_000, until: 1_000_000 + HOUR },
    unread: [],
    salt: null,
  },
};
test("restore 752: one successful probe after a global 429 must verify the missing turn before reporting failure", async () => {
  const kit = await delayed734([{ ...done734, more: true }], {
    stored: structuredClone(resume752),
    parked: [150000],
  });
  const send = kit.chrome.tabs.sendMessage;
  const calls = [];
  kit.chrome.tabs.sendMessage = async (id, m) => {
    if (m.op === "reread")
      return { ok: true, loaded: true, undrawn: true, promptId: P(1) };
    if (m.op === "rereadSame" && m.verifyOnly) {
      calls.push([m.promptId, m.progress.id]);
      return {
        verified: {
          type: "turn",
          phase: "complete",
          reread: true,
          conversation: SHADOWED,
          promptId: P(1),
          messageId: M(1),
          reply: "complete page answer",
        },
      };
    }
    return send(id, m);
  };
  await kit.read(HOUR - 1);
  assert.equal(kit.reads().length, 0);
  await kit.read(1);
  assert.equal(kit.reads().length, 1);
  assert.equal(kit.stored.shadowStops.paused, null);
  assert.deepEqual(calls, [[P(1), M(1)]]);
  assert.deepEqual(
    kit.posted
      .filter((m) => m.type === "reread" || m.type === "turn")
      .map((m) => m.reply || m.outcome),
    ["undrawn", "complete page answer"],
  );
});

test("restore 752: a rate-limited reread of the same prompt may try again only when due", async () => {
  const kit = await delayed734([
    { outcome: "http", status: 429 },
    { outcome: "http", status: 403 },
    done734,
  ]);
  await kit.read();
  await kit.read(HOUR - 1);
  assert.equal(kit.reads().length, 1);
  await kit.read(1);
  assert.equal(kit.reads().length, 2);
  assert.equal(kit.stored.shadowStops.paused.status, 403);
  await kit.read(HOUR - 1);
  assert.equal(kit.reads().length, 2);
  assert.equal(kit.verify.length, 0);
  await kit.read(1);
  assert.equal(kit.reads().length, 3);
  assert.equal(kit.verify.length, 1);
  assert.deepEqual(
    kit
      .shadows()
      .filter((m) => m.why === "pause")
      .map((m) => m.outcome),
    ["paused", "paused", "resumed"],
  );
});

test("restore 752: refreshing the watch during a rejected probe cannot annul the next hour", async () => {
  const block = Promise.withResolvers();
  let n = 0;
  const kit = await delayed734([{ outcome: "http", status: 429 }, done734], {
    stored: structuredClone(resume752),
    parked: [65000],
    gate: () => (++n === 1 ? block.promise : undefined),
  });
  await kit.read(HOUR);
  assert.equal(kit.reads().length, 1);
  await kit.watch();
  block.resolve();
  await kit.readsDone();
  assert.equal(kit.shadows().at(-1).outcome, "paused");
  await kit.read(HOUR - 1);
  assert.equal(kit.reads().length, 1);
  await kit.read(1);
  assert.equal(kit.verify.length, 1);
});

test("restore 752: recovery respects the wait, final identity, provenance and original follow-up budget", async () => {
  for (const mode of [
    "withdraw",
    "next prompt",
    "not trusted",
    "wrong answer",
    "incomplete",
    "unknown exchange",
  ]) {
    const block = Promise.withResolvers();
    const answer = structuredClone(done734);
    if (mode === "wrong answer") answer.final.id = M(7);
    if (mode === "incomplete") answer.final.complete = false;
    if (mode === "unknown exchange") answer.exchange = null;
    const kit = await delayed734([answer], {
      stored: structuredClone(resume752),
      trusted: mode !== "not trusted",
      parked: [65000],
      gate: () => block.promise,
    });
    await kit.read(HOUR);
    assert.equal(kit.reads().length, 1);
    if (mode === "withdraw") await kit.watch(null);
    if (mode === "next prompt") await kit.watch(P(2));
    block.resolve();
    await kit.readsDone();
    assert.equal(kit.stored.shadowStops.paused, null, mode);
    assert.equal(kit.verify.length, 0, mode);
    assert.equal(kit.posted.filter((m) => m.type === "turn").length, 0);
  }
  const stored = structuredClone(resume752);
  stored.shadowLedger = {
    [`${SHADOWED}:${P(1)}`]: [
      "reread",
      ...Array.from({ length: 19 }, (_, i) => "check@" + (i + 1)),
    ],
  };
  const kit = await delayed734([done734], { stored });
  await kit.read(HOUR);
  assert.equal(kit.reads().length, 0);
  assert.equal(kit.verify.length, 0);
});

test("restore 752: 401 still waits for a changed sign-in before verifying the first good read", async () => {
  const kit = await delayed734([{ outcome: "http", status: 401 }, done734], {
    logins: { 2: "1".repeat(16) },
  });
  await kit.read();
  await kit.read(HOUR);
  assert.equal(kit.reads().length, 1);
  assert.equal(kit.verify.length, 0);
  kit.logins[2] = "2".repeat(16);
  await kit.read();
  assert.equal(kit.verify.length, 1);
  assert.equal(kit.reads().length, 2);
  assert.equal(kit.stored.shadowStops.paused, null);
});

// #754: isolate the native request, Chrome's delivery and the independently
// changing page. A command with verify but no text can never press send.
function open754({ report = true, answer, parked, ...options } = {}) {
  const posted = [],
    writes = [],
    proofs = [];
  const clock = { now: 500000 };
  const project = "https://chatgpt.com/g/g-p-123/project";
  const requestId = "test754~0";
  const text = "【驿窗送审 test754~0】\nprivate test words";
  const input = { type: "open", project, requestId, text };
  let tab;
  const checking = Promise.withResolvers();
  const show = (conversation) => {
    if (conversation) tab.url = "https://chatgpt.com/c/" + conversation;
    listeners.message({ type: "page", conversation, hidden: true }, { tab });
  };
  const { chrome, listeners } = load([], {
    clock,
    now: true,
    posted,
    onPost(m) {
      if (m.type === "sendProgress" && m.phase === "checking")
        checking.resolve();
    },
    parked,
    ...options,
    onCreate(t) {
      tab = t;
      if (report) setImmediate(() => show(null));
    },
  });
  const original = chrome.tabs.sendMessage;
  chrome.tabs.sendMessage = async (id, msg) => {
    if (msg.op === "submit" && msg.text) {
      writes.push(msg);
      return (
        answer?.({ msg, tab, show, clock, listeners }) ?? unsent("draft", false)
      );
    }
    if (msg.op === "submit" && msg.verify) {
      proofs.push(msg);
      return { ok: true, promptId: P(1) };
    }
    return original(id, msg);
  };
  return {
    chrome,
    listeners,
    posted,
    writes,
    proofs,
    show,
    clock,
    input,
    run: () => bounded(listeners.port(input)),
    checking: () => bounded(checking.promise),
    results: () => posted.filter((m) => m.type === "opened"),
    trace: () => posted.filter((m) => m.type === "sendProgress"),
  };
}

test("opening 754: an alive page recovers a lost initial report without a second tab", async () => {
  const k = open754({ report: false });
  await k.run();
  assert.equal(k.writes.length, 1);
  assert.equal(k.writes[0].target, k.input.project);
  assert.equal(k.writes[0].until, 500000 + pressBy());
  assert.equal(k.results()[0].reason, "draft");
});

test("opening 754: a dead page is explicitly unsent before dispatch", async () => {
  const k = open754({ report: false, dead: new Set([99]) });
  await k.run();
  assert.equal(k.writes.length, 0);
  assert.equal(k.results()[0].pressed, false);
  assert.equal(k.results()[0].reason, "page-unavailable");
});

test("opening 754: address and full prompt recover a hung submit without waiting for its timeout", async () => {
  const k = open754({
    parked: [pressBy()],
    answer: ({ show }) => {
      show(P(4));
      return never();
    },
  });
  const done = k.run();
  await done;
  assert.equal(k.proofs.length, 1);
  assert.equal(k.writes.length, 1);
  assert.equal(k.proofs[0].verify, k.input.text);
  assert.equal(k.proofs[0].cancelTrace, k.writes[0].trace);
  assert.equal(k.proofs[0].until, 0);
  assert.equal(k.results()[0].promptId, P(1));
  assert.equal(k.results()[0].conversation, P(4));
  assert.ok(k.trace().some((m) => m.phase === "recovered"));
});

test("opening 754: early unknown retains one read-only late proof for exactly this request", async () => {
  const k = open754({
    parked: [60000],
    answer: ({ clock }) => {
      clock.now += pressBy();
      return never();
    },
  });
  const done = k.run();
  await k.checking();
  const before = k.trace().map((m) => m.phase);
  const early = k.results();
  k.show(P(2));
  await done;
  assert.equal(k.writes.length, 1);
  assert.deepEqual(
    k.results().map((m) => [m.requestId, m.ok]),
    [[k.input.requestId, true]],
  );
  assert.equal(k.proofs[0].verify, k.input.text);
  assert.equal(k.proofs[0].cancelTrace, k.writes[0].trace);
  assert.equal(k.results()[0].conversation, P(2));
  assert.deepEqual(
    early,
    [],
    "failing early would close the original receiver",
  );
  assert.ok(before.includes("checking"));
});

test("opening 754: a partial prompt cannot confirm a lost receipt", async () => {
  const k = open754({
    answer: ({ show }) => {
      show(P(3));
      return { ok: false, reason: "timeout" };
    },
  });
  const original = k.chrome.tabs.sendMessage;
  k.chrome.tabs.sendMessage = (id, msg) =>
    msg.verify ? Promise.resolve({ ok: false }) : original(id, msg);
  await k.run();
  assert.equal(k.writes.length, 1);
  assert.equal(k.results().length, 1);
  assert.equal(k.results()[0].ok, false);
  assert.notEqual(k.results()[0].pressed, false);
});

test("opening 754: same request in flight, one submission and only its own stages", async () => {
  const k = open754({
    answer: ({ msg, tab, listeners, show }) => {
      const mark = (stage, t = tab, trace = msg.trace) =>
        listeners.message({ type: "sendStage", stage, trace }, { tab: t });
      mark("clicking", { id: 12 });
      mark("writing", tab, "another");
      mark("unexpected");
      mark("writing");
      mark("writing");
      mark("clicking");
      show(P(1));
      return { ok: true, promptId: P(2) };
    },
  });
  await Promise.all([k.run(), k.run()]);
  assert.equal(k.writes.length, 1);
  assert.equal(k.results().length, 1);
  const phases = () => k.trace().map((m) => m.phase);
  assert.deepEqual(phases(), [
    "opening",
    "ready",
    "submitting",
    "writing",
    "clicking",
    "confirming",
    "confirmed",
  ]);
  const complete = {
    type: "turn",
    phase: "complete",
    conversation: P(1),
    promptId: P(2),
    messageId: M(1),
    reply: "private reply",
    webWritingAt: 500150,
    webDoneAt: 500200,
  };
  k.clock.now += 1100;
  const emit = (extra) =>
    k.listeners.message({ ...complete, ...extra }, { tab: { id: 99 } });
  emit({ promptId: P(4) });
  emit({ reread: true });
  assert.ok(!phases().includes("web-done"));
  emit({});
  emit({});
  assert.deepEqual(
    k
      .trace()
      .filter((x) => x.phase.startsWith("web-"))
      .map((x) => [x.phase, x.observedAt]),
    [
      ["web-writing", 500150],
      ["web-done", 500200],
      ["web-received", 501100],
    ],
  );
  assert.doesNotMatch(JSON.stringify(k.trace()), /private|https:|unexpected/);
});

test("opening 754: a missing submit response is recovered once only with the original receipt", async () => {
  const retryTurn = { key: "same-document", prompt: null, answer: null };
  for (const pressed of [false, true, undefined]) {
    const k = open754({
      parked: [pressBy()],
      answer: ({ msg, show }) => {
        if (!msg.retryTurn) return never();
        show(P(4));
        return { ok: true, promptId: P(1) };
      },
    });
    const original = k.chrome.tabs.sendMessage;
    k.chrome.tabs.sendMessage = async (id, msg) => {
      if (msg.op === "submitStatus") {
        assert.equal(msg.trace, k.writes[0].trace);
        if (pressed !== false) k.show(P(4));
        return { ok: false, reason: "composer-mismatch", pressed, retryTurn };
      }
      return original(id, msg);
    };
    const done = k.run();
    await done;
    assert.equal(k.results().length, 1);
    assert.equal(k.writes.length, pressed === false ? 2 : 1);
    assert.equal(k.results()[0].ok, true);
    if (pressed === false) {
      assert.notEqual(k.writes[0].trace, k.writes[1].trace);
      assert.equal(k.writes[1].retryTurn.key, retryTurn.key);
      assert.equal(k.writes[1].target, k.input.project);
      assert.equal(k.writes[1].until, k.writes[0].until);
    }
  }
});

test("opening 754: a closed tab ends a hung dispatch immediately without declaring it unsent", async () => {
  const k = open754({
    parked: [pressBy(), 60000],
    answer: ({ tab, listeners }) => {
      listeners.removed(tab.id);
      return never();
    },
  });
  const done = k.run();
  await done;
  assert.equal(k.results().length, 1);
  assert.equal(k.results()[0].reason, "tab-closed");
  assert.notEqual(k.results()[0].pressed, false);
  assert.equal(k.writes.length, 1);
});

test("opening 754: hanging ownership reads cannot hold a proven opening or skip a deadline", async () => {
  const k = open754({
    answer: ({ show }) => {
      show(P(1));
      return { ok: true, promptId: P(2) };
    },
    stalledReads: ["heads", "asks", "strays"],
  });
  const done = k.run();
  await done;
  assert.equal(k.results().length, 1);
  assert.equal(k.results()[0].ok, true);
  assert.equal(k.writes.length, 1);
});

test("opening 754: fast final text may arrive before the opening result", async () => {
  const k = open754({
    answer: ({ show, clock, listeners, tab }) => {
      show(P(1));
      clock.now += 1300;
      listeners.message(
        {
          type: "turn",
          phase: "complete",
          conversation: P(1),
          promptId: P(2),
          messageId: M(1),
          reply: "short",
          webWritingAt: 500100,
          webDoneAt: 500200,
        },
        { tab },
      );
      clock.now += 2500;
      return { ok: true, promptId: P(2) };
    },
  });
  await k.run();
  assert.deepEqual(
    k
      .trace()
      .filter((x) => x.phase.startsWith("web-"))
      .map((x) => x.observedAt),
    [500100, 500200, 501300],
  );
});

test("opening 754: recheck a just drawn prompt without submitting when the page is still rendering", async () => {
  const k = open754({
    answer: ({ show }) => {
      show(P(1));
      return { ok: false, reason: "send-failed", pressed: true };
    },
  });
  const original = k.chrome.tabs.sendMessage;
  let read = 0;
  k.chrome.tabs.sendMessage = async (id, msg) =>
    msg.verify && ++read === 1 ? { ok: false } : original(id, msg);
  await k.run();
  assert.equal(k.results()[0].ok, true);
  assert.equal(read, 2);
  assert.equal(k.writes.length, 1);
});

test("opening 754: do not wait for the deadline after Chrome loses a submit response", async () => {
  const k = open754({
    answer: ({ show }) => {
      show(P(3));
      throw new Error("closed response channel");
    },
  });
  const original = k.chrome.tabs.sendMessage;
  let checked = 0;
  k.chrome.tabs.sendMessage = async (id, m) => {
    if (m.op === "submitStatus") {
      checked++;
      assert.equal(m.trace, k.writes[0].trace);
      return { ok: true, promptId: P(1) };
    }
    return original(id, m);
  };
  await k.run();
  assert.equal(checked, 1);
  assert.equal(k.results()[0].ok, true);
  assert.equal(k.writes.length, 1);
});

test("opening 754: a cached click never proves a partial or different prompt", async () => {
  for (const promptId of [undefined, P(2)]) {
    const k = open754({
      answer: ({ show }) => {
        show(P(3));
        throw Error("response lost");
      },
    });
    k.input.text += "x".repeat(285);
    const send = k.chrome.tabs.sendMessage;
    let checked = 0;
    k.chrome.tabs.sendMessage = async (id, m) => {
      if (m.op === "submitStatus") return { ok: true, promptId };
      if (m.verify) {
        checked++;
        return promptId ? { ok: true, promptId: P(1) } : { ok: false };
      }
      return send(id, m);
    };
    await bounded(k.run());
    assert.equal(k.results()[0].ok, false);
    assert.notEqual(k.results()[0].pressed, false);
    assert.ok(checked > 0);
    assert.equal(k.writes.length, 1);
  }
});

test("opening 754: a lost continuation receipt requires current full proof even with cached success", async () => {
  const text = "【驿窗送审 r1】\n" + "z".repeat(285);
  for (const id of [null, P(1), P(2)]) {
    let trace,
      proof,
      writes = 0;
    const sent = await bounded(
      sending([], {
        text,
        rig(chrome) {
          const send = chrome.tabs.sendMessage;
          chrome.tabs.sendMessage = async (tab, m) => {
            if (m.text && m.op === "submit") {
              writes++;
              trace = m.trace;
              throw Error("lost");
            }
            if (m.op === "submitStatus") return { ok: true, promptId: P(1) };
            if (m.verify) {
              proof = m;
              return id ? { ok: true, promptId: id } : { ok: false };
            }
            return send(tab, m);
          };
        },
      }),
    );
    assert.equal(sent.ok, id === P(1));
    assert.equal(proof?.verify, text);
    assert.equal(proof?.cancelTrace, trace);
    assert.notEqual(sent.pressed, false);
    assert.equal(writes, 1);
  }
});

test("opening 754: fifth proof after 90 seconds still reaches the waiting host", async () => {
  const k = open754({
    parked: [60000],
    answer: ({ clock, show }) => {
      clock.now += 24800;
      setImmediate(() => {
        clock.now += 59400;
        show(P(3));
      });
      return { ok: false, reason: "send-failed", pressed: true };
    },
  });
  const host = readFileSync(
    new URL(
      "../../../crates/platform/src/clients/chatgpt/mod.rs",
      import.meta.url,
    ),
    "utf8",
  );
  const limit =
    Number(
      host.match(
        /pub const OPEN_TIME: Duration = Duration::from_secs\((\d+)\);/,
      )[1],
    ) * 1000;
  const send = k.chrome.tabs.sendMessage;
  let readings = 0;
  k.chrome.tabs.sendMessage = async (id, m) => {
    if (m.op === "opened") {
      k.clock.now += ++readings === 5 ? 1200 : 1400;
      if (readings < 5) return { conversation: P(3), ours: false };
    }
    return send(id, m);
  };
  await bounded(k.run());
  assert.deepEqual(
    k.results().map((m) => m.ok),
    [true],
  );
  assert.equal(k.writes.length, 1);
  assert.equal(k.proofs.length, 1);
  assert.equal(k.proofs[0].cancelTrace, k.writes[0].trace);
  assert.equal(k.clock.now - 500000, 91000);
  assert.ok(k.clock.now - 500000 < limit);
});

test("opening 754: record a second actual click separately, require same request for visible copies", async () => {
  for (const copies of [1, 2, null]) {
    const k = open754({
      answer: ({ listeners, msg, tab, show }) => {
        const clicked = () =>
          listeners.message(
            { type: "sendStage", trace: msg.trace, stage: "clicked" },
            { tab },
          );
        clicked();
        if (copies === 2) clicked();
        show(P(1));
        return { ok: true, promptId: P(2) };
      },
    });
    await k.run();
    k.clock.now += 2000;
    k.listeners.message(
      {
        type: "turn",
        phase: "complete",
        conversation: P(1),
        promptId: P(2),
        messageId: M(2),
        reply: "reply",
        webWritingAt: 500100,
        webDoneAt: 500200,
        prompt: copies ? k.input.text : "【驿窗送审 other】",
        webCopies: copies ?? 1,
      },
      { tab: { id: 99 } },
    );
    const stages = k.trace().map((m) => m.phase);
    assert.equal(stages.filter((s) => s === "clicked").length, 1);
    assert.equal(stages.includes("extra-click"), copies === 2);
    assert.equal(stages.includes("web-single"), copies === 1);
    assert.equal(stages.includes("web-duplicate"), copies === 2);
    assert.deepEqual(
      k.results().map((r) => r.ok),
      [true],
      "diagnostics grant or revoke no receipts",
    );
  }
});

test("opening 754: cut text before binding is never delivered and matching recovery waits for opened", async () => {
  for (const mode of ["same", "other", "unreadable", "complete"]) {
    const seen = Promise.withResolvers();
    let reads = 0,
      later;
    const k = open754({
      answer: ({ show, tab, listeners }) => {
        show(P(1));
        const emit = (fields) =>
          listeners.message(
            {
              type: "turn",
              conversation: P(1),
              phase: "complete",
              promptId: P(2),
              messageId: M(2),
              prompt: k.input.text,
              reply: "partial",
              ...fields,
            },
            { tab },
          );
        emit({ phase: "start", reply: undefined });
        emit({
          cut: true,
          ...(mode === "other" && { promptId: P(3) }),
          ...(mode === "unreadable" && { prompt: null }),
        });
        later = () => emit({ reply: "complete" });
        if (mode === "complete") later();
        return { ok: true, promptId: P(2) };
      },
    });
    const send = k.chrome.tabs.sendMessage;
    k.chrome.tabs.sendMessage = async (id, m) => {
      if (m.op === "reread") {
        reads++;
        seen.resolve(k.results().length);
        return {
          ok: true,
          loaded: true,
          told: false,
          streaming: true,
          promptId: P(2),
        };
      }
      return send(id, m);
    };
    await k.run();
    const completed = () =>
      k.posted
        .filter((m) => m.type === "turn" && m.phase === "complete")
        .map((m) => m.reply);
    assert.deepEqual(
      completed(),
      mode === "complete" ? ["complete"] : [],
      mode,
    );
    assert.equal(k.results()[0].ok, true);
    if (mode === "same" || mode === "unreadable")
      assert.equal(await bounded(seen.promise), 1);
    if (mode !== "complete") later();
    assert.deepEqual(completed(), ["complete"]);
    assert.equal(reads, mode === "same" || mode === "unreadable" ? 1 : 0);
    assert.equal(k.writes.length, 1);
  }
});

test("opening 754: an unbound relay cut never becomes a formal reply on another tab", async () => {
  const k = open754();
  await k.listeners.port({ type: "watch", conversations: [] });
  for (const prompt of [null, k.input.text]) {
    k.listeners.message(
      {
        type: "turn",
        conversation: P(1),
        promptId: P(2),
        messageId: M(1),
        phase: "complete",
        cut: true,
        prompt,
        reply: "partial",
      },
      { tab: { id: 11 } },
    );
  }
  assert.equal(k.posted.filter((m) => m.type === "turn").length, 0);
  assert.equal(k.writes.length, 0);
});

test("opening 754: the deadline retains only draft risk, never a late success or retry", async () => {
  for (const delta of [-1, 0, 1]) {
    const k = open754({
      answer: ({ clock, msg }) => {
        clock.now = msg.until + delta;
        return {
          ok: false,
          pressed: false,
          left: true,
          reason: "other-conversation",
          retryTurn: { key: "no" },
        };
      },
    });
    await k.run();
    const [r] = k.results();
    assert.equal(r.left, true);
    assert.equal(r.ok, false);
    if (delta >= 0) {
      assert.equal(r.reason, "timeout");
      assert.equal(r.pressed, undefined);
      assert.equal(r.retryTurn, undefined);
    }
    assert.equal(k.writes.length, 1);
  }
});

test("opening 754: a writer can leave a draft even when the response never arrives", async () => {
  const k = open754({
    answer: ({ clock, msg, listeners, tab }) => {
      listeners.message(
        { type: "sendStage", trace: msg.trace, stage: "writing" },
        { tab },
      );
      clock.now = msg.until;
      return never();
    },
  });
  await k.run();
  const [r] = k.results();
  assert.equal(r.ok, false);
  assert.equal(r.left, true);
  assert.notEqual(r.pressed, false);
  assert.equal(k.writes.length, 1);
});

test("a chat ChatGPT limits for now is told once, and its data is not read either", async () => {
  const read = async (answer) => {
    const kit = await shadowed({ answers: Array(12).fill(answer) });
    await kit.listeners.port({
      type: "watch",
      shadow: true,
      conversations: [SHADOWED, OTHER],
      live: [SHADOWED],
      awaiting: [[SHADOWED, P(1)]],
    });
    await settle();
    await bounded(
      kit.listeners.port({ type: "reread", conversation: SHADOWED }),
    );
    await settle();
    return {
      told: kit.posted
        .filter((message) => message.type === "reread")
        .map((message) => [message.outcome, message.heldBy]),
      reads: kit.reads().length,
    };
  };
  const empty = { ok: true, loaded: false, told: false, streaming: false };
  assert.deepEqual(await read({ ...empty, limited: true }), {
    told: [["unloaded", "limited"]],
    reads: 0,
  });
  // Merely not loaded, its data is still read.
  assert.ok((await read(empty)).reads > 0);
});
