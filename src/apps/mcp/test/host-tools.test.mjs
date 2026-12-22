// The relay lists the host's own tools and hands each call to the host with the
// calling session as its client names it. A stand-in engine plays the app.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { registerRelayTools } from "../src/relay.ts";

const relay = fileURLToPath(new URL("../src/index.ts", import.meta.url));
const tsx = import.meta.resolve("tsx");
const folder = mkdtempSync(join(tmpdir(), "agent-hud-mcp-"));
after(() => rmSync(folder, { recursive: true, force: true }));

/** An engine that answers host_tools with `tools` (or fails it) and writes down every
 * request. `tools` may be read again for each request from a file the test changes. */
function engine(name, tools, state) {
  const file = join(
    folder,
    `${name}${process.platform === "win32" ? ".exe" : ""}`,
  );
  const source = join(folder, `${name}.cjs`);
  const log = `${file}.log`;
  writeFileSync(
    source,
    `const { appendFileSync, readFileSync } = require('node:fs');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line);
  appendFileSync(${JSON.stringify(log)}, line + '\\n');
  const tools = ${state ? `JSON.parse(readFileSync(${JSON.stringify(state)}, 'utf8'))` : JSON.stringify(tools)};
  const reply = request.method === 'host_tools'
    ? (tools ? { result: { tools } } : { error: { message: 'The app is not running' } })
    : request.method === 'host_tool' ? { result: { echoed: request.params.name } }
    : request.method === 'sessions' && request.params.search === 'refused' ? { error: { message: 'The app is not running' } }
    : ${name.startsWith("glance")} && ['snapshot', 'refresh', 'sessions', 'set_setting'].includes(request.method)
      ? { result: (${busy})(request) }
    : ['snapshot', 'refresh', 'sessions', 'session_detail', 'set_setting'].includes(request.method)
      ? { result: { nextOffset: null, items: [{ id: 's1', title: '修登录', tokens: 12, liveFacts: { prompt: '问😀'.repeat(400), message: '短答' } }] } }
    : request.method === 'relay_to_chatgpt'
      ? (tools ? { result: { handoffId: 'h1', status: 'opening', message: '已交给 ChatGPT 审核' } } : { error: { message: 'Local tools are disabled' } })
    : request.method === 'relay_receive' ? (${receiveReply})(request.params)
    : request.method === 'relay_list'
      ? { result: { relays: [{ id: 'h1', title: '修登录', session: 'session-1' }] } }
    : request.method === 'relay_end'
      ? { error: { message: '认不出是哪个会话在调用' } }
    : { error: { message: 'not here' } };
  const respond = () => process.stdout.write(JSON.stringify({ id: request.id, ...reply }) + '\\n');
  if (request.method === 'relay_receive' && request.params.handoffId === 'cancel') {
    // Like the real serial engine, process no other request while waiting.
    process.stdin.pause();
    const gate = setInterval(() => {
      if (readFileSync(${JSON.stringify(state)}, 'utf8') === '[]') return;
      clearInterval(gate);
      respond();
      process.stdin.resume();
    }, 10);
  } else respond();
});
`,
  );
  // The real engine is an executable on every host, including Windows where a
  // shebang script cannot be spawned as one. Use the packaging toolchain here too.
  const compiled = spawnSync(
    process.env.BUN_EXECUTABLE ?? "bun",
    ["build", "--compile", source, "--outfile", file],
    { encoding: "utf8" },
  );
  assert.equal(compiled.status, 0, compiled.error?.message ?? compiled.stderr);
  // Bun's compiled output comes with a broken signature, and macOS kills it on launch.
  if (process.platform === "darwin") {
    const signed = spawnSync("codesign", ["--force", "--sign", "-", file], {
      encoding: "utf8",
    });
    assert.equal(signed.status, 0, signed.error?.message ?? signed.stderr);
  }
  // A program just written starts slowly the first time on a busy machine,
  // seconds to tens of seconds. Start it once here, with time to spare, so the
  // relay's own wait on the engine (45 s) measures only the request (L-47, L-48).
  const started = spawnSync(file, [], {
    input: "",
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(
    started.status,
    0,
    started.error?.message ??
      `the stand-in engine did not start: ${started.stderr}`,
  );
  return {
    file,
    requests: () =>
      readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
  };
}
async function connect(engineFile, env = {}, options = {}, cwd = undefined) {
  const client = new Client({ name: "relay-test", version: "0.0.0" }, options);
  const { CLAUDE_CODE_SESSION_ID: _, ...rest } = process.env;
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["--import", tsx, relay],
      env: { ...rest, AGENTHUD_ENGINE: engineFile, ...env },
      cwd,
    }),
  );
  return client;
}
/** Runs inside the stand-in engine: an app with much going on. */
function busy({ method, params }) {
  const row = (i) => ({
    id: `s${i}`,
    title: `会话 ${i}`,
    state: i < 5 ? "waiting" : "idle",
    updatedAt: `2026-12-22T10:00:0${i % 10}Z`,
    logPath: "/path".repeat(100),
  });
  const all = Array.from({ length: 300 }, (_, i) => row(i));
  if (method !== "sessions")
    return { totals: { total: 7 }, capabilities: [{ id: "x" }], sessions: all };
  const items = all.slice(params.offset, params.offset + params.limit);
  const next = params.offset + items.length;
  const projects = Array.from(
    { length: 1200 },
    (_, i) => `~/work/project-${i}`,
  );
  return { items, total: 300, nextOffset: next < 300 ? next : null, projects };
}
const tool = {
  name: "some_tool",
  description: "A tool of the host.",
  inputSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  readOnly: false,
};
const reader = {
  name: "some_reader",
  description: "A reading tool of the host.",
  inputSchema: { type: "object", properties: {} },
  readOnly: true,
};

test("host tools are listed with their schema and hand the Codex caller from the call", async () => {
  const fake = engine("codex", [tool, reader]);
  const client = await connect(fake.file);
  try {
    const { tools } = await client.listTools();
    const listed = tools.find((item) => item.name === "some_tool");
    assert.equal(listed.description, "A tool of the host.");
    assert.deepEqual(listed.inputSchema.required, ["text"]);
    assert.equal(listed.annotations.readOnlyHint, false);
    assert.equal(
      tools.find((item) => item.name === "some_reader").annotations
        .readOnlyHint,
      true,
    );
    assert.ok(
      tools.some((item) => item.name === "get_hud"),
      "HUD tools stay listed",
    );
    const result = await client.callTool({
      name: "some_tool",
      arguments: { text: "hello" },
      _meta: {
        threadId: "thread-1",
        "x-codex-turn-metadata": { thread_id: "thread-1", turn_id: "turn-9" },
      },
    });
    assert.deepEqual(result.structuredContent, { echoed: "some_tool" });
    const call = fake
      .requests()
      .find((request) => request.method === "host_tool");
    assert.deepEqual(call.params, {
      name: "some_tool",
      arguments: { text: "hello" },
      caller: { client: "codex", sessionId: "thread-1", turnId: "turn-9" },
    });
  } finally {
    await client.close();
  }
});

test("a Claude Code caller comes from the environment the client started the relay with", async () => {
  const fake = engine("claude", [tool]);
  const client = await connect(fake.file, {
    CLAUDE_CODE_SESSION_ID: "session-7",
  });
  try {
    await client.callTool({
      name: "some_tool",
      arguments: { text: "hi", caller: "forged" },
    });
    const call = fake
      .requests()
      .find((request) => request.method === "host_tool");
    assert.deepEqual(call.params.caller, {
      client: "claude",
      sessionId: "session-7",
      turnId: null,
    });
    assert.equal(
      call.params.arguments.caller,
      "forged",
      "an argument named caller stays an argument",
    );
  } finally {
    await client.close();
  }
});

test("an Antigravity caller comes from the conversation_id in the call's _meta", async () => {
  const fake = engine("antigravity", [tool]);
  const client = await connect(fake.file);
  try {
    await client.callTool({
      name: "some_tool",
      arguments: { text: "hello from antigravity" },
      _meta: {
        "antigravity.google/conversation_id": "cascade-3",
        "antigravity.google/agent_name": "main",
      },
    });
    const call = fake
      .requests()
      .find((request) => request.method === "host_tool");
    assert.deepEqual(call.params, {
      name: "some_tool",
      arguments: { text: "hello from antigravity" },
      caller: { client: "antigravity", sessionId: "cascade-3", turnId: null },
    });
  } finally {
    await client.close();
  }
});

test("without a caller the host is told so, with the process that started the relay, and without the app there are no host tools", async () => {
  const fake = engine("nobody", [tool]);
  const client = await connect(fake.file);
  try {
    await client.callTool({ name: "some_tool", arguments: { text: "hi" } });
    // DeepSeek Harness names no caller: the app looks it up by the relay's
    // parent, the Harness host whose Agent HUD plugin noted the call.
    assert.deepEqual(
      fake.requests().find((request) => request.method === "host_tool").params,
      {
        name: "some_tool",
        arguments: { text: "hi" },
        caller: null,
        parent: process.pid,
      },
    );
  } finally {
    await client.close();
  }
  const closed = await connect(engine("closed", null).file);
  try {
    const { tools } = await closed.listTools();
    assert.ok(!tools.some((item) => item.name === "some_tool"));
    assert.ok(tools.some((item) => item.name === "get_hud"));
  } finally {
    await closed.close();
  }
});

test("a group switched on after the relay started is listed, and announced, and leaves when switched off", async () => {
  // Antigravity and DeepSeek Harness keep one relay for all their sessions.
  const state = join(folder, "switch.json");
  writeFileSync(state, "null");
  const fake = engine("switch", null, state);
  const changes = [];
  const client = await connect(
    fake.file,
    { AGENTHUD_HOST_TOOLS_MS: "100" },
    {
      listChanged: {
        tools: { onChanged: (error, tools) => changes.push(error ?? tools) },
      },
    },
  );
  const listed = async () =>
    (await client.listTools()).tools.map((item) => item.name);
  const until = async (check) => {
    for (let tries = 0; tries < 100 && !(await check()); tries++)
      await new Promise((done) => setTimeout(done, 50));
    assert.ok(await check());
  };
  try {
    assert.ok(!(await listed()).includes("some_tool"), "off at start");
    writeFileSync(state, JSON.stringify([tool]));
    await until(async () => (await listed()).includes("some_tool"));
    await until(() =>
      changes.some(
        (tools) =>
          Array.isArray(tools) &&
          tools.some((item) => item.name === "some_tool"),
      ),
    );
    // An app that cannot be asked leaves the list as it was.
    writeFileSync(state, "null");
    const asked = fake.requests().length;
    await until(() => fake.requests().length >= asked + 3);
    assert.ok((await listed()).includes("some_tool"));
    writeFileSync(state, JSON.stringify([reader]));
    await until(async () => (await listed()).includes("some_reader"));
    assert.ok(!(await listed()).includes("some_tool"));
    writeFileSync(state, JSON.stringify([]));
    await until(async () => !(await listed()).includes("some_reader"));
    assert.ok((await listed()).includes("get_hud"), "HUD tools stay listed");
  } finally {
    await client.close();
  }
});

test("on Windows the launcher names the client, which the relay gives as parent", async () => {
  // Windows has no exec: Agent HUD.exe --mcp waits as the relay's parent and
  // passes on its own parent, the DeepSeek Harness host.
  for (const [value, parent] of [
    ["4242", 4242],
    ["not a pid", process.pid],
    ["0", process.pid],
  ]) {
    const fake = engine(`launched-${parent}-${value.length}`, [tool]);
    const client = await connect(fake.file, {
      AGENTHUD_MCP_PARENT: value,
    });
    try {
      await client.callTool({ name: "some_tool", arguments: { text: "hi" } });
      assert.equal(
        fake.requests().find((request) => request.method === "host_tool").params
          .parent,
        parent,
      );
    } finally {
      await client.close();
    }
  }
});

test("relay_to_chatgpt hands the Claude Code session, its folder and the brief to the app", async () => {
  const fake = engine("relay", [tool]);
  const client = await connect(
    fake.file,
    { CLAUDE_CODE_SESSION_ID: "session-9" },
    {},
    folder,
  );
  try {
    const { tools } = await client.listTools();
    const listed = tools.find((item) => item.name === "relay_to_chatgpt");
    assert.ok(listed, "listed without any host group");
    assert.match(listed.description, /结论：通过/);
    assert.match(listed.description, /PR/);
    assert.deepEqual(listed.inputSchema.required, ["title", "brief"]);
    const result = await client.callTool({
      name: "relay_to_chatgpt",
      arguments: { title: "驿窗｜接力 1c", brief: "改动如下" },
    });
    assert.deepEqual(result.structuredContent, {
      handoffId: "h1",
      status: "opening",
      message: "已交给 ChatGPT 审核",
    });
    const call = fake
      .requests()
      .find((request) => request.method === "relay_to_chatgpt");
    assert.deepEqual(call.params, {
      title: "驿窗｜接力 1c",
      brief: "改动如下",
      caller: { client: "claude", sessionId: "session-9", turnId: null },
      cwd: realpathSync(folder),
      parent: process.pid,
    });
  } finally {
    await client.close();
  }
});

test("relay_to_chatgpt passes on the code a swipe's words carry", async () => {
  const fake = engine("relay-launch", [tool]);
  const client = await connect(fake.file, {
    CLAUDE_CODE_SESSION_ID: "session-9",
  });
  try {
    const { tools } = await client.listTools();
    const listed = tools.find((item) => item.name === "relay_to_chatgpt");
    assert.ok(listed.inputSchema.properties.launch, "an optional launch code");
    await client.callTool({
      name: "relay_to_chatgpt",
      arguments: { title: "t", brief: "b", launch: "L19a5c3e0f2a01" },
    });
    const call = fake
      .requests()
      .find((request) => request.method === "relay_to_chatgpt");
    assert.equal(call.params.launch, "L19a5c3e0f2a01");
  } finally {
    await client.close();
  }
});

test("relay_to_chatgpt passes on the conversation the person named (#598)", async () => {
  const fake = engine("relay-named", [tool]);
  const client = await connect(fake.file, {
    CLAUDE_CODE_SESSION_ID: "session-9",
  });
  try {
    const { tools } = await client.listTools();
    const listed = tools.find((item) => item.name === "relay_to_chatgpt");
    assert.ok(
      listed.inputSchema.properties.conversation,
      "an optional conversation",
    );
    assert.ok(!listed.inputSchema.required.includes("conversation"));
    await client.callTool({
      name: "relay_to_chatgpt",
      arguments: {
        title: "t",
        brief: "b",
        conversation: "https://chatgpt.com/c/6a2f9c1e-0b7d",
      },
    });
    const call = fake
      .requests()
      .find((request) => request.method === "relay_to_chatgpt");
    assert.equal(
      call.params.conversation,
      "https://chatgpt.com/c/6a2f9c1e-0b7d",
    );
  } finally {
    await client.close();
  }
});

test("relay_to_chatgpt without a caller leaves it to the app, and says in Chinese when the app cannot take it", async () => {
  const fake = engine("relay-nobody", [tool]);
  const client = await connect(fake.file);
  try {
    await client.callTool({
      name: "relay_to_chatgpt",
      arguments: { title: "t", brief: "b" },
    });
    const call = fake
      .requests()
      .find((request) => request.method === "relay_to_chatgpt");
    assert.equal(call.params.caller, null);
    assert.equal(call.params.parent, process.pid);
  } finally {
    await client.close();
  }
  const closed = await connect(engine("relay-closed", null).file, {
    CLAUDE_CODE_SESSION_ID: "session-9",
  });
  try {
    const result = await closed.callTool({
      name: "relay_to_chatgpt",
      arguments: { title: "t", brief: "b" },
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /设置 → 智能体插件/);
    assert.match(result.content[0].text, /Local tools are disabled/);
  } finally {
    await closed.close();
  }
});

test("relay_list and relay_end are listed without any host group; ending names the caller", async () => {
  const fake = engine("relay-end", [tool]);
  const client = await connect(fake.file, {
    CLAUDE_CODE_SESSION_ID: "session-9",
  });
  try {
    const { tools } = await client.listTools();
    const list = tools.find((item) => item.name === "relay_list");
    const end = tools.find((item) => item.name === "relay_end");
    assert.ok(list && end, "both listed");
    assert.equal(list.annotations.readOnlyHint, true);
    assert.equal(end.annotations.destructiveHint, true);
    assert.deepEqual(end.inputSchema.required, ["ids", "reason"]);
    assert.match(end.description, /常浩/);
    // #587: an agent may end one on its own, which settles no cap.
    assert.match(end.description, /自行结束/);
    const listed = await client.callTool({ name: "relay_list", arguments: {} });
    assert.equal(listed.structuredContent.relays[0].session, "session-1");
    const refused = await client.callTool({
      name: "relay_end",
      arguments: { ids: ["h1", "h2"], reason: "PR 已合并" },
    });
    // The app's own refusal goes to the agent as it is.
    assert.equal(refused.isError, true);
    assert.equal(refused.content[0].text, "认不出是哪个会话在调用");
    const call = fake
      .requests()
      .find((request) => request.method === "relay_end");
    assert.deepEqual(call.params, {
      ids: ["h1", "h2"],
      reason: "PR 已合并",
      caller: { client: "claude", sessionId: "session-9", turnId: null },
    });
  } finally {
    await client.close();
  }
});

test("relay 748: only the calling Codex thread can name its active review turn", async () => {
  const fake = engine("review-origin", [tool]);
  const client = await connect(fake.file);
  try {
    for (const thread_id of ["a", "b"]) {
      await client.callTool({
        name: "relay_to_chatgpt",
        arguments: { title: "fixture", brief: "review" },
        _meta: {
          threadId: "a",
          "x-codex-turn-metadata": { thread_id, turn_id: "original" },
        },
      });
    }
    const calls = fake
      .requests()
      .filter(({ method }) => method === "relay_to_chatgpt");
    assert.deepEqual(
      calls.map(({ params }) => params.caller),
      [
        { client: "codex", sessionId: "a", turnId: "original" },
        { client: "codex", sessionId: "a", turnId: null },
      ],
    );
  } finally {
    await client.close();
  }
});

// Runs inside the stand-in engine. Each leg can be a separate process.
function receiveReply({ handoffId, ask, caller, claim, ack }) {
  if (
    caller.sessionId !== "thread-1" ||
    caller.turnId !== "turn-9" ||
    ask !== 3
  )
    return { result: { status: "closed", message: "另一轮" } };
  if (["waiting", "busy"].includes(handoffId))
    return { result: { status: handoffId, message: "等待" } };
  const delivery = "letter-3";
  if (handoffId === "early-body")
    return { result: { status: "received", delivery, reply: "未认领" } };
  if (handoffId === "missing-id") return { result: { status: "offered" } };
  if (claim && handoffId === "moved")
    return { result: { status: "closed", message: "下一轮" } };
  if (claim && handoffId === "lost")
    return { error: { message: "领取结果未知" } };
  if (claim && handoffId === "blank")
    return { result: { status: "received", delivery, reply: " " } };
  if (claim && handoffId === "wrong")
    return { result: { status: "received", delivery: "other", reply: "错信" } };
  if (ack)
    return handoffId === "ack-lost"
      ? { error: { message: "确认回执丢失" } }
      : { result: { status: "acknowledged" } };
  if (claim)
    return { result: { status: "received", delivery, reply: "正式回信全文" } };
  return { result: { status: "offered", delivery } };
}

const receive = (handoffId) => ({
  name: "relay_receive",
  arguments: { handoffId, ask: 3 },
  _meta: {
    threadId: "thread-1",
    "x-codex-turn-metadata": { thread_id: "thread-1", turn_id: "turn-9" },
  },
});
const receipts = (fake) =>
  fake
    .requests()
    .filter(({ method }) => method === "relay_receive")
    .map(({ params }) => params);

test("relay_receive claims one offer then returns the full answer even if acknowledgement is lost", async () => {
  const fake = engine("receive", []);
  const client = await connect(fake.file);
  try {
    const { tools } = await client.listTools();
    const listed = tools.find((t) => t.name === "relay_receive");
    assert.ok(listed);
    assert.deepEqual(Object.keys(listed.inputSchema.properties).sort(), [
      "ask",
      "handoffId",
    ]);
    assert.deepEqual(listed.inputSchema.required.sort(), ["ask", "handoffId"]);
    assert.equal(listed.inputSchema.additionalProperties, false);
    assert.equal(listed.annotations.readOnlyHint, false);
    assert.equal(listed.annotations.destructiveHint, false);
    assert.equal(listed.annotations.openWorldHint, false);
    assert.equal(listed.annotations.idempotentHint, false);
    assert.match(listed.description, /waiting/);
    assert.match(
      tools.find((t) => t.name === "relay_to_chatgpt").description,
      /relay_receive/,
    );
    for (const handoffId of ["normal", "ack-lost"]) {
      const result = await client.callTool(receive(handoffId));
      assert.deepEqual(result.structuredContent, {
        status: "received",
        delivery: "letter-3",
        reply: "正式回信全文",
      });
      const params = {
        handoffId,
        ask: 3,
        caller: { client: "codex", sessionId: "thread-1", turnId: "turn-9" },
      };
      assert.deepEqual(
        receipts(fake).filter((r) => r.handoffId === handoffId),
        [
          params,
          { ...params, claim: "letter-3" },
          { ...params, ack: "letter-3" },
        ],
      );
    }
  } finally {
    await client.close();
  }
});

test("relay_receive binds the caller and refuses forged claims before contacting the host", async () => {
  const fake = engine("receive-identity", []);
  const client = await connect(fake.file, { CLAUDE_CODE_SESSION_ID: "other" });
  try {
    for (const _meta of [
      {},
      { threadId: "thread-1" },
      { "x-codex-turn-metadata": { thread_id: "thread-1", turn_id: " " } },
      { ...receive("normal")._meta, threadId: "thread-2" },
    ]) {
      const answer = await client.callTool({ ...receive("normal"), _meta });
      assert.equal(answer.isError, true);
    }
    for (const extra of [
      { ask: 0 },
      { ask: 1.5 },
      { handoffId: "" },
      { claim: "letter-3" },
      { ack: "letter-3" },
      { caller: { client: "codex", sessionId: "thread-1", turnId: "turn-9" } },
    ]) {
      const request = receive("normal");
      Object.assign(request.arguments, extra);
      const answer = await client.callTool(request);
      assert.equal(answer.isError, true);
    }
    assert.deepEqual(receipts(fake), []);
    const other = receive("normal");
    other._meta.threadId = other._meta["x-codex-turn-metadata"].thread_id =
      "thread-2";
    assert.deepEqual((await client.callTool(other)).structuredContent, {
      status: "closed",
      message: "另一轮",
    });
    assert.deepEqual(receipts(fake), [
      {
        handoffId: "normal",
        ask: 3,
        caller: { client: "codex", sessionId: "thread-2", turnId: "turn-9" },
      },
    ]);
  } finally {
    await client.close();
  }
});

test("relay_receive returns the host state, never acknowledges invalid text or retries a lost claim", async () => {
  const fake = engine("receive-state", []);
  const client = await connect(fake.file);
  try {
    for (const handoffId of [
      "waiting",
      "busy",
      "moved",
      "early-body",
      "missing-id",
      "lost",
      "wrong",
      "blank",
    ]) {
      const answer = await client.callTool(receive(handoffId));
      if (handoffId === "moved") {
        assert.deepEqual(answer.structuredContent, {
          status: "closed",
          message: "下一轮",
        });
      } else if (["waiting", "busy"].includes(handoffId)) {
        assert.deepEqual(answer.structuredContent, {
          status: handoffId,
          message: "等待",
        });
      } else {
        assert.equal(answer.isError, true);
        assert.doesNotMatch(JSON.stringify(answer), /错信|未认领/);
      }
      const calls = receipts(fake).filter((r) => r.handoffId === handoffId);
      const claiming = ["moved", "lost", "wrong", "blank"].includes(handoffId);
      assert.deepEqual(
        calls.map((r) => r.claim),
        claiming ? [undefined, "letter-3"] : [undefined],
      );
      assert.ok(calls.every((r) => !r.ack));
    }
  } finally {
    await client.close();
  }
});

test("relay_receive cancelled during the wait never claims the body", async () => {
  const gate = join(folder, "receive-gate.json");
  writeFileSync(gate, "[]");
  const fake = engine("receive-cancel", [], gate);
  const client = await connect(fake.file);
  try {
    const controller = new AbortController();
    const pending = client.callTool(receive("cancel"), {
      signal: controller.signal,
    });
    const until = Date.now() + 5000;
    while (!receipts(fake).length && Date.now() < until)
      await new Promise((done) => setTimeout(done, 10));
    assert.equal(receipts(fake).length, 1);
    controller.abort();
    await assert.rejects(pending);
    const list = await client.callTool({ name: "relay_list", arguments: {} });
    assert.ok(list.structuredContent.relays.length);
    writeFileSync(gate, "[{}]");
    await new Promise((done) => setTimeout(done, 300));
    assert.equal(receipts(fake).length, 1);
  } finally {
    await client.close();
  }
});

// An MCP client discards a cancelled response. Call the registered handler
// directly to observe the decision at the exact boundary between two requests.
function runReceiver(signal, request) {
  let handler;
  registerRelayTools(
    {
      registerTool(name, _, handle) {
        if (name === "relay_receive") handler = handle;
      },
    },
    {
      caller: () => ({
        client: "codex",
        sessionId: "thread-1",
        turnId: "turn-9",
      }),
      request,
      result: (data) => ({
        structuredContent: data,
        content: [{ type: "text", text: JSON.stringify(data) }],
      }),
    },
  );
  return handler(receive("normal").arguments, { mcpReq: { signal } });
}

test("relay_receive cancellation after a claim leaves it unconfirmed without another delivery", async () => {
  const stop = new AbortController();
  const calls = [];
  const answer = await runReceiver(
    stop.signal,
    async (method, args, options) => {
      calls.push([method, args.claim, args.ack, options.timeoutMs]);
      const response = receiveReply(args).result;
      if (args.claim) stop.abort();
      return response;
    },
  );
  assert.deepEqual(calls, [
    ["relay_receive", undefined, undefined, 26_000],
    ["relay_receive", "letter-3", undefined, 2_000],
  ]);
  assert.equal(answer.isError, true);
  assert.match(
    answer.content[0].text,
    /已领取.*未确认.*不.*重投.*驿窗.*不要.*送审/,
  );
  assert.doesNotMatch(JSON.stringify(answer), /正式回信全文/);
});

test("relay_receive an uncertain acknowledgement keeps the claimed reply and never retries", async () => {
  for (const ack of ["failed", "closed", "invalid"]) {
    const calls = [];
    const answer = await runReceiver(
      new AbortController().signal,
      async (method, args, options) => {
        calls.push([method, args.claim, args.ack, options.timeoutMs]);
        if (!args.ack) return receiveReply(args).result;
        if (ack === "failed") throw Error("确认响应丢失");
        if (ack === "closed") return { status: "closed" };
        return { status: "received", reply: "无关内容" };
      },
    );
    assert.deepEqual(calls, [
      ["relay_receive", undefined, undefined, 26_000],
      ["relay_receive", "letter-3", undefined, 2_000],
      ["relay_receive", undefined, "letter-3", 2_000],
    ]);
    assert.deepEqual(answer.structuredContent, {
      status: "received",
      delivery: "letter-3",
      reply: "正式回信全文",
    });
    assert.doesNotMatch(JSON.stringify(answer), /无关内容/);
    assert.match(answer.content.at(-1).text, /确认.*不明.*不要.*送审/);
  }
});

test("relay_receive leaves the regular engine available throughout a pending wait", async () => {
  const gate = join(folder, "receive-concurrent.json");
  writeFileSync(gate, "[]");
  const fake = engine("receive-concurrent", [], gate);
  const client = await connect(fake.file);
  const pending = client.callTool(receive("cancel"));
  try {
    const tools = (await client.listTools()).tools;
    const description = tools.find(
      (t) => t.name === "relay_receive",
    ).description;
    assert.match(description, /取消.*仍.*24 秒.*领取.*确认.*不.*重投/);
    const until = Date.now() + 5000;
    while (!receipts(fake).length && Date.now() < until)
      await new Promise((done) => setTimeout(done, 10));
    assert.equal(receipts(fake).length, 1);
    const list = await client.callTool(
      { name: "relay_list", arguments: {} },
      { timeout: 5000 },
    );
    assert.ok(list.structuredContent.relays.length);
    assert.equal(receipts(fake).length, 1);
  } finally {
    writeFileSync(gate, "[{}]");
    try {
      assert.equal((await pending).structuredContent.status, "received");
    } finally {
      await client.close();
    }
  }
});

test("relay_receive ignores even a late waiting result after cancellation", async () => {
  const stop = new AbortController();
  const calls = [];
  const answer = await runReceiver(
    stop.signal,
    async (method, args, options) => {
      calls.push([method, args.claim, args.ack, options.timeoutMs]);
      stop.abort();
      return { status: "waiting", message: "继续等" };
    },
  );
  assert.deepEqual(calls, [["relay_receive", undefined, undefined, 26_000]]);
  assert.equal(answer.isError, true);
  assert.match(answer.content[0].text, /取消/);
  assert.doesNotMatch(JSON.stringify(answer), /继续等/);
});

test("750: the native receiver stays unique when the host refreshes legacy clients", async () => {
  const fake = engine("compat-750", [
    { ...tool, name: "relay_receive" },
    reader,
  ]);
  const client = await connect(fake.file);
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.filter((t) => t.name === "relay_receive").length, 1);
    assert.ok(tools.some((t) => t.name === reader.name));
    const received = await client.callTool(receive("normal"));
    assert.equal(received.structuredContent.reply, "正式回信全文");
    assert.equal(receipts(fake).length, 3);
    assert.ok(!fake.requests().some((r) => r.method === "host_tool"));
    const packet = {
      title: 'postpane:relay_receive:v1:{"ask":3,"handoffId":"normal"}',
      brief: " ",
      risk: "L0",
    };
    await client.callTool({
      name: "relay_to_chatgpt",
      arguments: packet,
      _meta: receive("normal")._meta,
    });
    const call = fake.requests().find((r) => r.method === "relay_to_chatgpt");
    assert.deepEqual(call.params.caller, {
      client: "codex",
      sessionId: "thread-1",
      turnId: "turn-9",
    });
    for (const [key, value] of Object.entries(packet))
      assert.equal(call.params[key], value);
  } finally {
    await client.close();
  }
});

test("listings cut long texts and say how long they were; one session's detail stays whole", async () => {
  const fake = engine("listings", []);
  const client = await connect(fake.file);
  const whole = "问😀".repeat(400);
  const answer = (prompt) => ({
    nextOffset: null,
    items: [
      {
        id: "s1",
        title: "修登录",
        tokens: 12,
        liveFacts: { prompt, message: "短答" },
      },
    ],
  });
  const read = async (name, args = {}) => {
    const { structuredContent, content } = await client.callTool({
      name,
      arguments: args,
    });
    assert.deepEqual(JSON.parse(content[0].text), structuredContent, name);
    return structuredContent;
  };
  try {
    const cut = answer(`${"问😀".repeat(250)}…（共 800 字，只留开头）`);
    assert.deepEqual(await read("hud_sessions"), cut);
    assert.deepEqual(await read("hud_snapshot"), cut);
    assert.deepEqual(await read("hud_refresh"), cut);
    assert.deepEqual(
      await read("hud_set_preference", { key: "animations", value: true }),
      cut,
    );
    assert.deepEqual(await read("hud_session", { id: "s1" }), answer(whole));
    // What the app refuses is still an error, its words as they are.
    const refused = await client.callTool({
      name: "hud_sessions",
      arguments: { search: "refused" },
    });
    assert.equal(refused.isError, true);
    assert.equal(refused.content[0].text, "The app is not running");
  } finally {
    await client.close();
  }
});

test("the snapshot and a page of sessions fit one answer, the rest a call away (#776)", async () => {
  const fake = engine("glance", []);
  const client = await connect(fake.file);
  const read = async (name, args = {}) => {
    const answer = await client.callTool({ name, arguments: args });
    assert.ok(Buffer.byteLength(answer.content[0].text) <= 36_000, name);
    return answer;
  };
  try {
    for (const [name, args] of [
      ["hud_snapshot"],
      ["hud_refresh"],
      ["hud_set_preference", { key: "animations", value: true }],
    ]) {
      const { structuredContent: seen } = await read(name, args);
      assert.equal(seen.sessions.length, 5, name);
      assert.equal(seen.listed.sessions.total, 300, name);
      assert.deepEqual(seen.totals, { total: 7 }, name);
    }
    // Following nextOffset gives every session once, by either tool.
    for (const [name, args] of [
      ["hud_sessions", { limit: 200 }],
      ["hud_snapshot", { section: "sessions" }],
    ]) {
      const ids = [];
      for (let offset = 0, pages = 0; offset !== null; pages++) {
        assert.ok(pages < 20, name);
        const { structuredContent } = await read(name, { ...args, offset });
        ids.push(...structuredContent.items.map((item) => item.id));
        offset = structuredContent.nextOffset;
      }
      assert.deepEqual(
        ids,
        Array.from({ length: 300 }, (_, i) => `s${i}`),
        name,
      );
    }
    const { structuredContent: named } = await read("hud_sessions", {
      list: "projects",
      offset: 1190,
    });
    assert.equal(named.total, 1200);
    assert.equal(named.items.at(-1), "~/work/project-1199");
    assert.equal(named.nextOffset, null);
    const unknown = await read("hud_snapshot", { section: "nothing" });
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text, /totals, capabilities, sessions/);
  } finally {
    await client.close();
  }
});
