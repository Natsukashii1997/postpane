// ChatGPT's conversations as OpenAI's desktop app tells of them (#796): their
// titles and times, never their words.
import type { Provider, Session } from "@agent-hud/protocol";
import { at, reply, session, snapshot, type SessionSpec } from "./build.ts";
import type { Scene } from "./scenes.ts";

/** An ordinary chat the app says nothing of the last turn of. */
function unknown(spec: SessionSpec): Session {
  const told = session(spec);
  return {
    ...told,
    liveFacts: { ...told.liveFacts!, turnId: null, outcome: null },
  };
}

const told: Session[] = [
  session({
    place: "chatgpt",
    id: "chatgpt:g-work",
    title: "比较两种排期写法",
    state: "running",
    startedAgo: 12,
  }),
  // Its turn was sent elsewhere: when is not known.
  session({
    place: "chatgpt",
    id: "chatgpt:g-elsewhere",
    title: "核对报名表字段",
    state: "running",
  }),
  // An ordinary chat: that it was asked is known, not that it is answered.
  {
    ...session({
      place: "chatgpt",
      id: "chatgpt:g-chat",
      title: "解释一段报错",
      state: "running",
      lastAgo: 4,
    }),
    state: "unverified",
  },
  // At work when last heard of: whether it still is, no one knows.
  {
    ...session({
      place: "chatgpt",
      id: "chatgpt:g-quiet",
      title: "整理访谈要点",
      state: "running",
      lastAgo: 40,
    }),
    state: "unverified",
  },
  session({
    place: "chatgpt",
    id: "chatgpt:g-done",
    title: "改写活动文案",
    state: "idle",
    startedAgo: 32,
    lastAgo: 25,
  }),
  session({
    place: "chatgpt",
    id: "chatgpt:g-early",
    title: "翻译会议纪要",
    state: "idle",
    lastAgo: 190,
  }),
  // Changed today, by an answer or a rename: listed nowhere on the sidebar.
  unknown({
    place: "chatgpt",
    id: "chatgpt:g-renamed",
    title: "改过名的旧对话",
    state: "idle",
    lastAgo: 60,
  }),
];
/** Each with its way back to the app, as every one there has (#803). */
const inApp = (list: readonly Session[]) =>
  list.map((chat): Session => ({
    ...chat,
    navigationTarget: {
      kind: "chatgpt-app-conversation",
      id: chat.id.replace("chatgpt:", ""),
    },
  }));
const chats = inApp(told);

export const chatgptApp: Scene = {
  key: "chatgpt-app",
  title:
    "ChatGPT 应用里的对话：两条在答（一条不知道何时开始）、两条待核对（普通对话应用不说答完没有、一条 40 分钟没消息）、两条已回；改过名的旧对话不列",
  snapshot: snapshot({ sessions: chats }),
};

export const chatgptAppReply: Scene = {
  key: "chatgpt-app-reply",
  title: "ChatGPT 应用里的一条刚回：回执只有标题、没有正文，下面还有在答的",
  snapshot: snapshot({
    sessions: chats,
    events: [
      {
        ...reply("chatgpt", "chatgpt:g-done", 25, "改写活动文案"),
        startedAt: at(32),
        message: null,
      },
    ],
  }),
};

const unread = snapshot({ sessions: chats.slice(4) });

export const chatgptUnread: Scene = {
  key: "chatgpt-unread",
  title: "ChatGPT 应用换了存法、驿窗读不到：卡上说明这里可能不全",
  snapshot: {
    ...unread,
    providers: unread.providers.map((provider): Provider =>
      provider.id === "chatgpt"
        ? {
            ...provider,
            notice: "读不到 ChatGPT 应用里的对话，这里可能不全",
          }
        : provider,
    ),
  },
};

const answered: readonly [id: string, title: string, lastAgo: number][] = [
  ["g-list", "列一份采购清单", 55],
  ["g-lens", "对比两款投影仪", 80],
  ["g-notes", "给读书笔记分类", 140],
];

export const chatgptAnswered: Scene = {
  key: "chatgpt-answered",
  title:
    "ChatGPT 五条都已回、没有在答的：票根、小收据、单家卡数的是同一份，点开一条，三处各减一（#805）",
  snapshot: snapshot({
    sessions: [
      ...chats.slice(4),
      ...inApp(
        answered.map(([id, title, lastAgo]) =>
          session({
            place: "chatgpt",
            id: `chatgpt:${id}`,
            title,
            state: "idle",
            lastAgo,
          }),
        ),
      ),
    ],
  }),
};
