// 「跨AI审核轮数上限」 in Settings (#409, #631): how many reviews one side's
// work goes through another's before it stops for the owner — 3, 5, 7, 10
// or no limit (null), five unless set (owner 2026-12-01).

/** The menu's value for no limit. */
export const NO_LIMIT = "none";

/** The cap's menu: `choices` (null for no limit), with `current` kept in
 * order when it is a cap set before #631 (1 to 9), `fallback` marked as the
 * default. */
export function reviewLimitOptions(
  choices: (number | null)[],
  current: number | null,
  fallback: number,
  zh: boolean,
): [string, string][] {
  const caps = choices.filter((n): n is number => n !== null);
  if (current !== null && !caps.includes(current)) caps.push(current);
  caps.sort((a, b) => a - b);
  const options = caps.map((n): [string, string] => {
    const word = zh ? `${n} 轮` : String(n);
    const marked = zh ? `${word}（默认）` : `${n} (default)`;
    return [String(n), n === fallback ? marked : word];
  });
  if (choices.includes(null))
    options.push([NO_LIMIT, zh ? "不限" : "No limit"]);
  return options;
}
