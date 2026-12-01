// A relay's rounds against its cap (#347, #409, #631): how many reviews
// count, the cap they count against (none when the person chose 「不限」),
// and the round as words show it.
import type { Handoff } from "@agent-hud/protocol";

/** Reviews one leave of the person's gives, unless set (host handoff/gate/book.rs `LIMIT`, #347). */
export const LIMIT = 5;
/** No cap (host `UNLIMITED`, #631): reviews go on until one passes. */
export const UNLIMITED = 4294967295;

/** Answers since its rounds last began (#258), but those only mending the
 * last lines of the one before (#347, host handoff/gate/book.rs `reviewed`). */
export function reviews(handoff: Handoff): number {
  let count = 0;
  let mending = false;
  for (const step of (handoff.steps ?? []).slice(handoff.roundsFrom ?? 0)) {
    if (step.kind === "format") mending = true;
    else if (step.kind === "ask") mending = false;
    else if (step.kind === "reply") {
      if (!mending) count += 1;
      mending = false;
    }
  }
  return count;
}

/** The cap its reviews count against (#347): as set when it last asked. */
export const budget = (handoff: Handoff) => handoff.limit || LIMIT;

/** Its reviews have a cap: the person did not choose 「不限」 (#631). */
export const capped = (handoff: Handoff) => budget(handoff) !== UNLIMITED;

/** Reviews counted against its budget: its pull request's earlier ones too,
 * unless its rounds began again once the person spoke up (#258). */
export const counted = (handoff: Handoff) =>
  (handoff.roundsFrom ? 0 : (handoff.carried ?? 0)) + reviews(handoff);

/** The round it is in (one asked and not answered counts), of how many;
 * `of` null when there is no cap (#631). */
export function round(handoff: Handoff): { at: number; of: number | null } {
  const last = [...(handoff.steps ?? [])]
    .reverse()
    .find((step) => ["ask", "reply", "format"].includes(step.kind));
  const at = Math.max(1, counted(handoff) + (last?.kind === "ask" ? 1 : 0));
  return { at, of: capped(handoff) ? Math.max(budget(handoff), at) : null };
}

/** The round as words show it: 「3/5」, or 「3」 alone with no cap (#631).
 * Every 「接力 n/m」 and 「第 n / m 轮」 goes through it. */
export const roundText = (
  { at, of }: { at: number; of: number | null },
  between = "/",
) => (of === null ? String(at) : `${at}${between}${of}`);
