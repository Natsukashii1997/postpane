// Less motion, one answer for the side bar and its panel (#687).
import { useContext, useSyncExternalStore } from "react";
import { MotionConfigContext } from "motion/react";

const QUERY = "(prefers-reduced-motion: reduce)";
let query: MediaQueryList | null | undefined;
const media = () =>
  query === undefined
    ? (query = typeof matchMedia === "function" ? matchMedia(QUERY) : null)
    : query;
const subscribe = (change: () => void) => {
  const list = media();
  list?.addEventListener("change", change);
  return () => list?.removeEventListener("change", change);
};
const systemStill = () => media()?.matches ?? false;

/** Whether what moves should stand still: the side bar's 动画 switch is off
 * (motion's setting "always", which HUDGroundProvider sets round the side bar
 * and every picture of it, and the hover panel for its own 动画 switches) or
 * the system asks for less motion. Not still is "never", not "user". The system's choice is followed as it
 * changes: motion's own useReducedMotion reads it once, when it mounts. */
export function useStill(): boolean {
  const forced = useContext(MotionConfigContext).reducedMotion === "always";
  const system = useSyncExternalStore(subscribe, systemStill, () => false);
  return forced || system;
}
