// The caps in Settings → Agent plugins: 「跨AI审核轮数上限」 (#409, #631), how
// many reviews one side's work goes through another's before it stops for
// the owner — 3, 5, 7, 10 or no limit (null), five unless set (owner
// 2026-12-01) — and 「本AI连续来回上限」 (#278), passes in a row. Both menus
// read alike: a unit after each number, the default marked (owner 2026-12-02).

/** The menu's value for no limit. */
export const NO_LIMIT = "none";

/** A cap's menu: `caps` with `current` kept in order when it is a cap set
 * before the menu changed, `fallback` marked as the default, `unit` after
 * each number in Chinese, and no limit last when `none`. */
export function limitOptions(
  caps: number[],
  current: number | null,
  fallback: number,
  unit: string,
  zh: boolean,
  none: boolean,
): [string, string][] {
  const shown = [...caps];
  if (current !== null && !shown.includes(current)) shown.push(current);
  shown.sort((a, b) => a - b);
  const options = shown.map((n): [string, string] => {
    const word = zh ? `${n} ${unit}` : String(n);
    const marked = zh ? `${word}（默认）` : `${n} (default)`;
    return [String(n), n === fallback ? marked : word];
  });
  if (none) options.push([NO_LIMIT, zh ? "不限" : "No limit"]);
  return options;
}

/** The review cap's menu: `choices` (null for no limit), with `current`
 * kept when it is a cap set before #631 (1 to 9). */
export function reviewLimitOptions(
  choices: (number | null)[],
  current: number | null,
  fallback: number,
  zh: boolean,
): [string, string][] {
  const caps = choices.filter((n): n is number => n !== null);
  return limitOptions(
    caps,
    current,
    fallback,
    "轮",
    zh,
    choices.includes(null),
  );
}
