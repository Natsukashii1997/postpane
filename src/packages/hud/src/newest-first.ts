// The sidebar's lists run newest first (owner 2026-11-14, #325): the waiting
// card, the replies, the quota notices, a reply card's 「待审批」. One way to
// read a time for that, so a line without one goes last everywhere (#653).

/** A time to order by; one that does not read sorts after every other. */
export function sortTime(iso: string | null | undefined): number {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY;
}

/** `list` newest first by `at`, a line without a readable time last; ties
 * keep their order. The list given is left as it was. */
export const newestFirstBy = <T>(
  list: readonly T[],
  at: (item: T) => string | null | undefined,
): T[] => [...list].sort((a, b) => sortTime(at(b)) - sortTime(at(a)));
