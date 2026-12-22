import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { answers } from "./answers.ts";
import { overview } from "./fit.ts";
import { section, sessions } from "./pages.ts";

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const CUT = "Texts over 500 characters are cut and say their full length.";
const GLANCE =
  "Sessions are only those not idle, handoffs only those not closed, approvals the newest, each with its main fields; listed says how many of each there are in all, sessions and handoffs also by state, what else was left out, and which call gives the whole.";

/** The tools that give the snapshot and the session list, each answer short
 * enough for an agent to take in whole (#776). */
export function registerListings(
  server: McpServer,
  { listing }: ReturnType<typeof answers>,
) {
  server.registerTool(
    "hud_snapshot",
    {
      description: `Read PostPane’s current local snapshot at a glance: active sessions, complete token totals, quotas and provider status. ${GLANCE} section gives one section of the snapshot whole instead, its rows a page at a time: pass nextOffset as offset to go on. Historical sessions are paged with hud_sessions. ${CUT} Unavailable data stays unavailable.`,
      inputSchema: z.object({
        section: z
          .string()
          .min(1)
          .optional()
          .describe(
            "A section of the snapshot, for example sessions, handoffs, approvals, providers or timeline, or a part of one after dots, as listed names it.",
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .default(0)
          .describe("Where in section to go on from; not used without it."),
      }),
      annotations,
    },
    ({ section: name, offset }) =>
      listing("snapshot", {}, (whole) =>
        name === undefined ? overview(whole) : section(whole, name, offset),
      ),
  );
  server.registerTool(
    "hud_refresh",
    {
      description: `Read the latest snapshot already published by the running app, at a glance as hud_snapshot gives it. The app owns background refresh; this tool does not start provider reads or another collector. ${CUT}`,
      inputSchema: z.object({}),
      annotations,
    },
    () => listing("refresh", {}, overview),
  );
  server.registerTool(
    "hud_sessions",
    {
      description: `Page the running app’s already indexed sessions without refreshing providers or scanning transcripts. Recent is the display scope; active selects current work, all includes retained history. Filters use exact source/project IDs; search matches the recorded session presentation. A page may hold fewer sessions than limit, as many as fit one answer: pass nextOffset as offset to continue the same filters. list gives instead the projects of that scope, or the days the filters cover, paged the same way by offset; limit is not used with it. ${CUT} hud_session gives one session’s whole.`,
      inputSchema: z.object({
        offset: z.number().int().min(0).default(0),
        limit: z.number().int().min(1).max(200).default(100),
        scope: z.enum(["recent", "active", "all"]).default("recent"),
        source: z.string().min(1).optional(),
        project: z
          .string()
          .nullable()
          .optional()
          .describe(
            "Exact project ID; null selects sessions without a project.",
          ),
        search: z.string().optional(),
        rootsOnly: z.boolean().default(true),
        parentId: z.string().min(1).optional(),
        list: z.enum(["sessions", "projects", "days"]).default("sessions"),
      }),
      annotations,
    },
    ({ list, ...query }) =>
      list === "sessions"
        ? listing("sessions", query, (answer) => sessions(answer, query.offset))
        : listing("sessions", { ...query, offset: 0, limit: 1 }, (answer) =>
            section(answer, list, query.offset),
          ),
  );
}
