import { ROOM, isRow, pointer, rowsOf, size, type Row } from "./pages.ts";

/** The most bytes one section takes in the overview that no rule below
 * shortens, and all of those together: past it the longest is only pointed at,
 * so what runs and waits keeps its room. */
const GREAT = 12_000;
const READINGS = 24_000;

const pick = (row: Row, keys: string[]): Row =>
  Object.fromEntries(
    keys
      .filter((key) => row[key] !== null && row[key] !== undefined)
      .map((key) => [key, row[key]]),
  );

const newest = (key: string) => (a: Row, b: Row) => {
  const [left, right] = [a[key], b[key]];
  return typeof left === "number" && typeof right === "number"
    ? right - left
    : String(right ?? "").localeCompare(String(left ?? ""));
};
const first = (ahead: (row: Row) => boolean, then: string) => {
  const later = newest(then);
  return (a: Row, b: Row) => Number(ahead(b)) - Number(ahead(a)) || later(a, b);
};

const counted = (rows: Row[], key: string) => {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const value = String(row[key]);
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
};

/** The lists an overview shortens: which rows, in what order, with what of
 * each. The rows at the end go first when it is still too long. */
const LISTS: Record<
  string,
  {
    keep: (row: Row) => boolean;
    order: (a: Row, b: Row) => number;
    row: (row: Row) => Row;
    /** The field whose values are counted over the whole list. */
    states?: string;
    more: string;
  }
> = {
  sessions: {
    states: "state",
    keep: (row) => row.state !== "idle",
    order: first((row) => row.state === "running", "updatedAt"),
    row: (row) =>
      pick(row, [
        "id",
        "title",
        "source",
        "project",
        "state",
        "updatedAt",
        "tokens",
        "parentId",
      ]),
    more: 'hud_snapshot section="sessions"',
  },
  handoffs: {
    states: "status",
    keep: (row) => row.status !== "closed",
    order: newest("updatedAt"),
    row: (row) => ({
      ...pick(row, [
        "id",
        "title",
        "status",
        "phase",
        "auto",
        "halt",
        "error",
        "rounds",
        "limit",
        "doer",
        "pr",
        "claudeSession",
        "chatgptConversation",
        "updatedAt",
      ]),
      stepCount: Array.isArray(row.steps) ? row.steps.length : 0,
    }),
    more: 'hud_snapshot section="handoffs"',
  },
  approvals: {
    keep: () => true,
    order: newest("createdAt"),
    row: (row) =>
      pick(row, [
        "sessionId",
        "source",
        "kind",
        "toolName",
        "title",
        "createdAt",
      ]),
    more: 'hud_snapshot section="approvals"',
  },
};

/** Sections the overview only points at: long, and no part of what goes on. */
const ASIDE = ["capabilities", "timeline", "islandEvents", "hermesBots"];

/** The snapshot at a glance: what runs, what waits and the readings, in one
 * answer an agent can take in. `listed` says what each shortened list holds in
 * all and which tool gives it whole. */
export function overview(snapshot: unknown): unknown {
  if (!isRow(snapshot)) return snapshot;
  const seen: Row = { ...snapshot };
  const listed: Record<string, Row> = {};
  const aside = (name: string) => {
    const more =
      name === "capabilities"
        ? "hud_capabilities"
        : `hud_snapshot section="${name}"`;
    listed[name] = pointer(snapshot[name], more);
    delete seen[name];
  };
  for (const name of ASIDE) if (rowsOf(seen[name])?.length) aside(name);
  if (Array.isArray(seen.providers)) {
    const all = seen.providers.filter(isRow);
    const used = all.filter((row) => row.detected && row.enabled);
    listed.providers = {
      shown: used.length,
      total: all.length,
      more: 'hud_snapshot section="providers"',
    };
    seen.providers = used;
  }
  const readings = Object.keys(seen)
    .filter((name) => !(name in LISTS))
    .map((name) => ({ name, bytes: size(seen[name]) }))
    .sort((a, b) => b.bytes - a.bytes);
  let read = readings.reduce((total, { bytes }) => total + bytes, 0);
  for (const { name, bytes } of readings) {
    if (bytes <= GREAT && read <= READINGS) break;
    aside(name);
    read -= bytes;
  }
  const lists: Record<string, { rows: Row[]; sizes: number[]; sum: number }> =
    {};
  for (const [name, list] of Object.entries(LISTS)) {
    const all = seen[name];
    if (!Array.isArray(all)) continue;
    const rows = all.filter(isRow);
    const kept = rows.filter(list.keep).sort(list.order).map(list.row);
    const sizes = kept.map((row) => size(row) + 1);
    const sum = sizes.reduce((total, one) => total + one, 0);
    lists[name] = { rows: kept, sizes, sum };
    seen[name] = kept;
    listed[name] = {
      shown: kept.length,
      total: rows.length,
      ...(list.states && { states: counted(rows, list.states) }),
      more: list.more,
    };
  }
  if (Object.keys(listed).length === 0) return snapshot;
  seen.listed = listed;
  // The last row of a list has no comma to give back.
  let over = size(seen) - ROOM + Object.keys(lists).length;
  while (over > 0) {
    const [longest] = Object.values(lists).sort((a, b) => b.sum - a.sum);
    const last = longest?.sizes.pop();
    if (!longest || last === undefined) break;
    longest.rows.pop();
    longest.sum -= last;
    over -= last;
  }
  for (const [name, { rows }] of Object.entries(lists))
    listed[name] = { ...listed[name], shown: rows.length };
  return seen;
}
