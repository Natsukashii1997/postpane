// ChatGPT's conversations as OpenAI's desktop app tells of them (#796): their
// titles and times, never their words.
import type { Provider, Session } from "@agent-hud/protocol";
import { at, reply, session, snapshot } from "./build.ts";
import type { Scene } from "./scenes.ts";

const chats: Session[] = [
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
];

export const chatgptApp: Scene = {
  key: "chatgpt-app",
  title:
    "ChatGPT 应用里的对话：两条在答（一条不知道何时开始）、一条 40 分钟没消息（待核对）、两条已回",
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

const unread = snapshot({ sessions: chats.slice(3) });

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
