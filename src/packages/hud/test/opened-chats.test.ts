import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import type { Session } from "@agent-hud/protocol";
import { chatgptDesk } from "../src/chatgpt-desk.ts";
import {
  notingOpened,
  unseenReplies,
  useOpenedChats,
  withOpened,
  type OpenedChats,
} from "../src/opened-chats.ts";
import type { SourceSessions as Card } from "../src/panel/SourceSessions.tsx";
import type { PanelServices } from "../src/PanelContext.tsx";
import { fakeStorage } from "./fake-storage.ts";
import { scene } from "./scenes/scenes.ts";

// The owner, 2026-12-26 (#803): a chat ChatGPT has answered leaves 「等待处理」
// once it was opened from the sidebar, and is back with a later reply.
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
  unseenReplies(chatgptDesk({ sessions }, now, true).day, opened).map(
    (c) => c.id,
  );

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

test("the day still counts and lists every chat, seen or not", () => {
  const chats = [chat("a", now - 20 * min), chat("b", now - 30 * min)];
  const desk = chatgptDesk({ sessions: chats }, now, true);
  assert.equal(desk.stub.text, "2 对话");
  assert.equal(desk.chats.length, 2);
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

test("ChatGPT's card lets go of the reply opened from it, and of that one only", async (t) => {
  fakeStorage(t);
  // The card itself, in the services every window gives it. Its modules import
  // the way Vite reads them, so plain node cannot load them: Vite does.
  const vite = await createServer({
    configFile: false,
    root: join(import.meta.dirname, ".."),
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  t.after(() => vite.close());
  const load = (path: string) => vite.ssrLoadModule(`/src/${path}`);
  const { SourceSessions } = (await load("panel/SourceSessions.tsx")) as {
    SourceSessions: typeof Card;
  };
  const { PanelServicesProvider, usePanelServices } = (await load(
    "PanelContext.tsx",
  )) as typeof import("../src/PanelContext.tsx");
  const { snapshot } = scene("chatgpt-app");
  let services: PanelServices | null = null;
  const Row = () => {
    services = usePanelServices();
    return null;
  };
  const value = { openSession: async () => true } as unknown as PanelServices;
  const listed = () => {
    const card = { snapshot, focusVendor: "chatgpt", light: false };
    const html = renderToStaticMarkup(
      createElement(
        PanelServicesProvider,
        { value, children: null },
        createElement(Row),
        createElement(SourceSessions, card),
      ),
    );
    return ["改写活动文案", "翻译会议纪要"].filter((title) =>
      html.includes(title),
    );
  };
  assert.deepEqual(listed(), ["改写活动文案", "翻译会议纪要"]);
  const done = snapshot.sessions.find((s) => s.title === "改写活动文案")!;
  await services!.openSession!(done);
  assert.deepEqual(listed(), ["翻译会议纪要"]);
});
