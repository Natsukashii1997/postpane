/** The most bytes of JSON one answer of a listing takes (#776). Claude Code
 * sets an MCP answer aside in a file above 25,000 tokens or 50,000 characters,
 * so an agent does not see it. Bytes follow tokens closer than characters do:
 * measured on 2026-12-22, a snapshot and a page of sessions of 43,000 to
 * 44,000 bytes each took about 22,000 tokens. This is about 18,000. */
export const ROOM = 36_000;

export type Row = Record<string, unknown>;
export const size = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value) ?? "");
export const isRow = (value: unknown): value is Row =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The rows of a section: its own, or those it keeps as `items`. */
export const rowsOf = (value: unknown): unknown[] | undefined =>
  Array.isArray(value)
    ? value
    : isRow(value) && Array.isArray(value.items)
      ? value.items
      : undefined;

/** What an answer left out: how many rows, if it is a list, and what gives it. */
export const pointer = (value: unknown, more: string): Row => {
  const total = rowsOf(value)?.length;
  return { ...(total !== undefined && { shown: 0, total }), more };
};

/** Which call gives one field of an item that was too long for a page. */
type More = (item: Row, at: number, field: string) => string;

/** An item too long for a page of its own: its longest fields are only pointed
 * at, in `listed`. */
function brief(item: unknown, room: number, more: (field: string) => string) {
  if (!isRow(item)) return item;
  const listed: Row = {};
  const kept: Row = { ...item, listed };
  while (size(kept) > room) {
    const [longest] = Object.keys(kept)
      .filter((field) => !["id", "key", "listed"].includes(field))
      .sort((a, b) => size(kept[b]) - size(kept[a]));
    if (longest === undefined) break;
    listed[longest] = pointer(kept[longest], more(longest));
    delete kept[longest];
  }
  return kept;
}

/** A page of `items` the app gave from `offset` on, cut to what fits, its
 * `nextOffset` then where it was cut. It holds at least one item, so paging
 * always goes on. */
export function page(answer: unknown, offset: number, more: More): unknown {
  if (!isRow(answer) || !Array.isArray(answer.items)) return answer;
  const { items, ...rest } = answer;
  // The next offset may take more digits than the app's.
  const room = ROOM - size({ ...rest, items: [] }) - 20;
  let left = room;
  const end = items.findIndex((item) => (left -= size(item) + 1) < 0);
  if (end < 0) return answer;
  const kept =
    end > 0
      ? items.slice(0, end)
      : [brief(items[0], room, (field) => more(items[0], offset, field))];
  return {
    ...answer,
    items: kept,
    nextOffset:
      kept.length < items.length ? offset + kept.length : answer.nextOffset,
  };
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
        pointer(all, `hud_sessions list="${list}"`),
      ]),
  );
  return page(
    Object.keys(listed).length > 0 ? { ...rest, listed } : answer,
    offset,
    () => "hud_session",
  );
}

/** What `path` names in `value`: a field, or a row by its id or place, and so
 * on after each dot. Names may hold dots, so the longest that fits is taken. */
function find(value: unknown, path: string[]): { value: unknown } | undefined {
  if (path.length === 0) return { value };
  for (let end = path.length; end > 0; end--) {
    const name = path.slice(0, end).join(".");
    const rows = rowsOf(value);
    const row =
      rows?.find((one) => isRow(one) && one.id === name) ??
      (/^\d+$/.test(name) ? rows?.[Number(name)] : undefined);
    const inner =
      isRow(value) && Object.hasOwn(value, name) ? value[name] : row;
    const found =
      inner === undefined ? undefined : find(inner, path.slice(end));
    if (found) return found;
  }
  return undefined;
}

/** One section of `whole`, or a part of one named after dots: a list a page at
 * a time, anything else as it is, or field by field when that is too long. */
export function section(whole: unknown, name: string, offset: number): Row {
  const found = find(whole, name.split("."));
  if (!found)
    throw new Error(
      `No such section. The sections are: ${Object.keys(isRow(whole) ? whole : {}).join(", ")}.`,
    );
  const { value } = found;
  const rows = rowsOf(value);
  if (!rows && (!isRow(value) || size(value) <= ROOM - 100 - size(name)))
    return { section: name, value };
  const about: Row = rows && isRow(value) ? { ...value } : {};
  const all =
    rows ??
    Object.entries(value as Row).map(([key, inner]) => ({ key, value: inner }));
  return page(
    {
      ...about,
      section: name,
      total: all.length,
      nextOffset: null,
      items: all.slice(offset),
    },
    offset,
    (item, at, field) => {
      const id = typeof item.id === "string" ? item.id : at;
      return `hud_snapshot section="${name}.${rows ? `${id}.${field}` : item.key}"`;
    },
  ) as Row;
}
