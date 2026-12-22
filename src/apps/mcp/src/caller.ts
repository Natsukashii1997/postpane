/** The agent session that called, as its client names it and never as an argument the
 * agent writes: Codex and Antigravity in each call's `_meta`, Claude Code in the
 * environment it starts this relay with. DeepSeek Harness names neither: it runs one
 * relay per host for all its sessions. For a call no client names, the relay says which
 * process started it (`parent`), and the app finds the session from what Agent HUD's
 * plugin in that Harness host noted. On Windows the app's `--mcp` launcher stays as
 * this relay's parent, so it names the client in AGENTHUD_MCP_PARENT. */
export const launchedBy = (() => {
  const named = Number(process.env.AGENTHUD_MCP_PARENT);
  return Number.isSafeInteger(named) && named > 0 ? named : process.ppid;
})();
export const caller = (meta: Record<string, unknown> | undefined) => {
  const turn = meta?.["x-codex-turn-metadata"] as
    Record<string, unknown> | undefined;
  const thread = meta?.threadId ?? turn?.thread_id;
  if (typeof thread === "string" && thread)
    return {
      client: "codex",
      sessionId: thread,
      turnId:
        typeof turn?.turn_id === "string" &&
        (turn.thread_id === undefined || turn.thread_id === thread)
          ? turn.turn_id
          : null,
    };
  const cascade = meta?.["antigravity.google/conversation_id"];
  if (typeof cascade === "string" && cascade)
    return { client: "antigravity", sessionId: cascade, turnId: null };
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  return session
    ? { client: "claude", sessionId: session, turnId: null }
    : null;
};
