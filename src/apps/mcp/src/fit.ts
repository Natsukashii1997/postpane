/** The most bytes of JSON one answer of a listing takes (#776). Claude Code
 * sets an MCP answer aside in a file above 25,000 tokens or 50,000 characters,
 * so an agent does not see it. Bytes follow tokens closer than characters do:
 * measured on 2026-12-22, a snapshot and a page of sessions of 43,000 to
 * 44,000 bytes each took about 22,000 tokens. This is about 18,000. */
export const ROOM = 36_000;

/** The most bytes a section of the snapshot takes in the overview that
 * no rule below shortens: one that grew past it is only pointed at. */
const GREAT = 12_000;

type Row = Record<string, unknown>;
const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? "");
const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const pick = (row: Row, keys: string[]): Row =>
  Object.fromEntries(
    keys
      .filter((key) => row[key] !== null && row[key] !== undefined)
      .map((key) => [key, row[key]]),
  );

/** The first of `items` that fit in `room`, at least one, however long, so a
 * page always goes on. */
function prefix(items: unknown[], room: number): unknown[] {
  let left = room;
  const end = items.findIndex((item) => (left -= size(item) + 1) < 0);
  return end < 0 ? items : items.slice(0, Math.max(end, 1));
}

/** A page of `items` the app gave from `offset` on, cut to what fits, its
 * `nextOffset` then where it was cut. */
export function page(answer: unknown, offset: number): unknown {
  if (!isRow(answer) || !Array.isArray(answer.items)) return answer;
  const { items, ...rest } = answer;
  // The next offset may take more digits than the app's.
  const kept = prefix(items, ROOM - size({ ...rest, items: [] }) - 20);
  return kept.length === items.length
    ? answer
    : { ...answer, items: kept, nextOffset: offset + kept.length };
}

/** A page of sessions. What the list may be filtered by, every project and
 * day, is only counted: it took more than the sessions did on each page. */
export function sessions(answer: unknown, offset: number): unknown {
  if (!isRow(answer)) return answer;
  const { projects, days, ...rest } = answer;
  const listed = Object.fromEntries(
    Object.entries({ projects, days })
      .filter(([, all]) => Array.isArray(all) && all.length > 0)
      .map(([list, all]) => [
        list,
        { total: rowsOf(all).length, more: `hud_sessions list="${list}"` },
      ]),
  );
  return page(
    Object.keys(listed).length > 0 ? { ...rest, listed } : answer,
    offset,
  );
}

/** The rows of a section: its own, or those it keeps as `items`. */
const rowsOf = (value: unknown): unknown[] =>
  Array.isArray(value)
    ? value
    : isRow(value) && Array.isArray(value.items)
      ? value.items
      : [];

/** One section of `whole` as it is: a list a page at a time. */
export function section(found: unknown, name: string, offset: number): Row {
  const whole = isRow(found) ? found : {};
  if (!Object.hasOwn(whole, name))
    throw new Error(
      `No such section. The sections are: ${Object.keys(whole).join(", ")}.`,
    );
  const value = whole[name];
  const rows = rowsOf(value);
  if (rows.length === 0 && !Array.isArray(value))
    return { section: name, value };
  return page(
    {
      section: name,
      total: rows.length,
      nextOffset: null,
      items: rows.slice(offset),
    },
    offset,
  ) as Row;
}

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
    more: 'hud_sessions, scope="active" for those running or waiting',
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
  for (const [name, value] of Object.entries(snapshot)) {
    const aside = ASIDE.includes(name);
    const total = rowsOf(value).length;
    const shortened = name in LISTS || name === "providers";
    if (aside ? total === 0 : shortened || size(value) <= GREAT) continue;
    const more =
      name === "capabilities"
        ? "hud_capabilities"
        : `hud_snapshot section="${name}"`;
    listed[name] = { shown: 0, total, more };
    delete seen[name];
  }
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
  let over = size(seen) - ROOM;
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
