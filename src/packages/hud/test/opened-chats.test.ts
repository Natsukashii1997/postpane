import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Session, Snapshot } from "@agent-hud/protocol";
import { chatgptDesk } from "../src/chatgpt-desk.ts";
import {
  notingOpened,
  useOpenedChats,
  withOpened,
  type OpenedChats,
} from "../src/opened-chats.ts";
import { liveSessions } from "../src/panel/agent-board.ts";
import { withRemoval } from "../src/panel/removed-sessions.ts";
import type { PanelServices } from "../src/PanelContext.tsx";
import { fakeStorage } from "./fake-storage.ts";
import { at, NOW } from "./scenes/build.ts";
import { scene } from "./scenes/scenes.ts";

// The owner, 2026-12-26: a chat ChatGPT has answered leaves 「等待处理」 once it
// was opened from the sidebar, and is back with a later reply (#803); the stub
// and the hover receipt count and list the same chats as the card (#805).
const now = Date.parse("2026-12-26T04:00:00Z"); // 12:00 in Beijing
const min = 60_000;
const key = "postpane.openedChats";

const chat = (id: string, at: number, state = "idle", source = "chatgpt") =>
  ({
    id: `${source}:${id}`,
    source,
    title: `对话 ${id}`,
    state,
    lastMessageAt: new Date(at).toISOString(),
    updatedAt: new Date(at).toISOString(),
    navigationTarget: { kind: "chatgpt-app-conversation", id },
  }) as unknown as Session;

const listed = (sessions: Session[], opened: OpenedChats) =>
  chatgptDesk({ sessions }, now, true, opened)
    .day.filter((c) => c.state === "replied")
    .map((c) => c.id);

test("a chat opened since its reply came is listed no more, the others stay", () => {
  const chats = [chat("a", now - 20 * min), chat("b", now - 30 * min)];
  assert.deepEqual(listed(chats, {}), ["chatgpt:a", "chatgpt:b"]);
  const opened = withOpened({}, chats[0], now - 10 * min);
  assert.deepEqual(listed(chats, opened), ["chatgpt:b"]);
});

test("a reply that came after its chat was opened lists it again", () => {
  const opened = withOpened({}, chat("a", now - 20 * min), now - 10 * min);
  assert.deepEqual(listed([chat("a", now - 5 * min)], opened), ["chatgpt:a"]);
});

test("a chat opened as it was answering is listed once its answer is there", () => {
  const answering = chat("a", now - 20 * min, "running");
  const opened = withOpened({}, answering, now - 10 * min);
  assert.deepEqual(listed([answering], opened), []);
  assert.deepEqual(listed([chat("a", now - 5 * min)], opened), ["chatgpt:a"]);
});

test("an answer told of as its chat comes to the front was read there", () => {
  // Chrome paints nothing new in a tab not shown: the extension tells of an
  // answer's end only once the tab is, a second or so after it was opened.
  const answering = chat("a", now - 20 * min, "running");
  const opened = withOpened({}, answering, now - 10 * min);
  const told = (after: number) => chat("a", now - 10 * min + after);
  assert.deepEqual(listed([told(1_500)], opened), []);
  assert.deepEqual(listed([told(10_000)], opened), []);
  assert.deepEqual(listed([told(10_001)], opened), ["chatgpt:a"]);
});

test("the same reply told of a little later does not come back", () => {
  // As the ChatGPT app did on 2026-12-26: the end it first gave an answer
  // moved by two seconds once its catalogue was brought up to date.
  const opened = withOpened({}, chat("a", now - 20 * min), now - 10 * min);
  const moved = chat("a", now - 20 * min + 2_000);
  assert.deepEqual(listed([moved], opened), []);
  // Nor one the sidebar was still to hear had ended before it was opened.
  assert.deepEqual(listed([chat("a", now - 11 * min)], opened), []);
  // Nor when it was opened before that time moved.
  const reply = chat("a", now - 20 * min);
  const quick = withOpened({}, reply, now - 20 * min + 1_000);
  assert.deepEqual(listed([moved], quick), []);
});

test("the reply a row lists is seen by opening it, even with this Mac's clock behind", () => {
  const ahead = chat("a", now + 2 * min);
  assert.deepEqual(listed([ahead], withOpened({}, ahead, now)), []);
});

test("only a chat that came to the front is noted, and only where a reply stays until seen", async (t) => {
  const storage = fakeStorage(t);
  const noted = () => Object.keys(JSON.parse(storage.get(key) ?? "{}"));
  const opening = (result: () => Promise<true | string>) =>
    notingOpened({ openSession: result } as unknown as PanelServices)
      .openSession!;
  const refused = opening(async () => "ChatGPT 没有打开");
  assert.equal(await refused(chat("a", now)), "ChatGPT 没有打开");
  const broken = opening(() => Promise.reject(new Error("断开")));
  await assert.rejects(broken(chat("a", now)), /断开/);
  assert.deepEqual(noted(), []);
  const reached = opening(async () => true);
  for (const source of ["claude", "codex", "antigravity", "deepseek"])
    assert.equal(await reached(chat("a", now, "idle", source)), true);
  assert.deepEqual(noted(), []);
  // Each by when it was opened, beside those opened before it.
  const before = Date.now();
  for (const id of ["a", "b"])
    assert.equal(await reached(chat(id, before - 20 * min)), true);
  assert.deepEqual(noted(), ["chatgpt:a", "chatgpt:b"]);
  const times: number[] = Object.values(JSON.parse(storage.get(key)!));
  assert.ok(times.every((at) => at >= before && at <= Date.now()));
});

test("what was opened is kept across restarts and read by every window", (t) => {
  const storage = fakeStorage(t);
  storage.set(key, JSON.stringify({ "chatgpt:a": now, "chatgpt:b": "soon" }));
  const read = () => {
    let opened: OpenedChats = {};
    renderToStaticMarkup(
      createElement(() => {
        opened = useOpenedChats();
        return null;
      }),
    );
    return opened;
  };
  assert.deepEqual(read(), { "chatgpt:a": now });
  storage.set(key, "{");
  assert.deepEqual(read(), {});
});

test("the latest hundred are kept", () => {
  let opened: OpenedChats = {};
  for (let index = 0; index < 120; index += 1)
    opened = withOpened(opened, chat(`c${index}`, now), now);
  opened = withOpened(opened, chat("c30", now), now + min);
  const ids = Object.keys(opened);
  assert.equal(ids.length, 100);
  assert.equal(ids.at(-1), "chatgpt:c30");
  assert.equal(opened["chatgpt:c30"], now + min);
  assert.equal("chatgpt:c19" in opened, false);
});

/** ChatGPT's card on a snapshot, in the services every window gives it, and a
 * chat opened from it. Its modules import the way Vite reads them, so plain
 * node cannot load them: Vite does. */
async function chatgptCard(t: TestContext) {
  const vite = await createServer({
    configFile: false,
    root: join(import.meta.dirname, ".."),
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const load = <Module>(path: string) =>
    vite.ssrLoadModule(path) as Promise<Module>;
  const { SourceSessions } = await load<
    typeof import("../src/panel/SourceSessions.tsx")
  >("/src/panel/SourceSessions.tsx");
  const { PanelServicesProvider, usePanelServices } = await load<
    typeof import("../src/PanelContext.tsx")
  >("/src/PanelContext.tsx");
  const { FormatProvider } = await load<
    typeof import("@agent-hud/ui/format-context")
  >("@agent-hud/ui/format-context");
  let services: PanelServices | null = null;
  const Row = () => {
    services = usePanelServices();
    return null;
  };
  const value = { openSession: async () => true } as unknown as PanelServices;
  /** The words it reads, in Chinese. */
  const words = (...drawn: ReactNode[]) =>
    renderToStaticMarkup(
      createElement(FormatProvider, { setting: "zh", children: drawn }),
    ).replace(/<[^>]*>/g, "");
  return {
    load,
    words,
    card: (snapshot: Snapshot) =>
      words(
        createElement(
          PanelServicesProvider,
          { key: "card", value, children: null },
          createElement(Row),
          createElement(SourceSessions, {
            snapshot,
            focusVendor: "chatgpt",
            light: false,
          }),
        ),
      ),
    open: (snapshot: Snapshot, title: string) =>
      services!.openSession!(
        snapshot.sessions.find((session) => session.title === title)!,
      ),
  };
}

test("ChatGPT's card lets go of the reply opened from it, and of that one only", async (t) => {
  fakeStorage(t);
  const { snapshot } = scene("chatgpt-app");
  const { card, open } = await chatgptCard(t);
  const listed = () => {
    const read = card(snapshot);
    return ["改写活动文案", "翻译会议纪要"].filter((title) =>
      read.includes(title),
    );
  };
  assert.deepEqual(listed(), ["改写活动文案", "翻译会议纪要"]);
  await open(snapshot, "改写活动文案");
  assert.deepEqual(listed(), ["翻译会议纪要"]);
});

test("a chat taken off ChatGPT's card is not back among those answered", async (t) => {
  const storage = fakeStorage(t);
  const { snapshot } = scene("chatgpt-app");
  const { card } = await chatgptCard(t);
  const unheard = liveSessions(snapshot.sessions, snapshot.approvals).find(
    ({ session }) => session.state === "unverified",
  )!;
  const read = () => {
    const drawn = card(snapshot);
    return [
      /等待处理 · \d+/.exec(drawn)?.[0],
      drawn.includes(unheard.session.title!),
    ];
  };
  assert.deepEqual(read(), ["等待处理 · 2", true]);
  storage.set(
    "postpane.removedSessions",
    JSON.stringify(withRemoval({}, unheard)),
  );
  assert.deepEqual(read(), ["等待处理 · 2", false]);
});

test("the stub, the hover receipt and the card count the same chats, whichever were opened (#219, #805)", async (t) => {
  fakeStorage(t);
  const { snapshot } = scene("chatgpt-answered");
  const { load, words, card, open } = await chatgptCard(t);
  const { configuredVendors, defaultHUDConfig, meterLabel } =
    await load<typeof import("../src/model.ts")>("/src/model.ts");
  const { AgentPeek, peekItems } = await load<
    typeof import("../src/scene/AgentPeek.tsx")
  >("/src/scene/AgentPeek.tsx");
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const read = (snapshot: Snapshot) => {
    const vendor = configuredVendors(snapshot, {
      ...defaultHUDConfig,
      mode: "logos",
    }).find((each) => each.desk)!;
    const receipt = words(
      createElement(AgentPeek, {
        key: "peek",
        vendor,
        simple: false,
        scale: 1,
        zh: true,
      }),
    );
    const titles = snapshot.sessions.map((session) => session.title);
    const listed = titles.filter((title) => receipt.includes(title)).length;
    const more = Number(/另有 (\d+) 个对话/.exec(receipt)?.[1] ?? 0);
    return {
      stub: meterLabel(vendor),
      receipt: listed + more,
      // Simple's one line, in the receipt's place there.
      line: peekItems(vendor, true)[0].value,
      card: Number(/等待处理 · (\d+)/.exec(card(snapshot))?.[1]),
      says: /今天[^0-9]*?(看过了|没有对话)/.exec(receipt)?.[0] ?? null,
    };
  };
  const count = (n: number) => ({
    stub: n ? `${n} 对话` : "--",
    receipt: n,
    line: String(n),
    card: n,
    says: n ? null : "今天已回的都看过了",
  });
  assert.deepEqual(read(snapshot), count(5));
  const answered = [
    "对比两款投影仪",
    "改写活动文案",
    "翻译会议纪要",
    "列一份采购清单",
    "给读书笔记分类",
  ];
  for (const [index, title] of answered.entries()) {
    await open(snapshot, title);
    assert.deepEqual(read(snapshot), count(answered.length - index - 1), title);
  }
  // One of them is asked again and answers: counted anew, until opened anew.
  const later: Snapshot = {
    ...snapshot,
    generatedAt: at(-6),
    sessions: snapshot.sessions.map((session) =>
      session.title === answered[0]
        ? { ...session, lastMessageAt: at(-5), updatedAt: at(-5) }
        : session,
    ),
  };
  t.mock.timers.setTime(NOW + 6 * min);
  assert.deepEqual(read(later), count(1));
  await open(later, answered[0]);
  assert.deepEqual(read(later), count(0));
});
