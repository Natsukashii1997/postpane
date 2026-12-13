// How far the sidebar's window reaches from its edge (#720, after
// agent-hud-open 63aa2cf0). The page lays out on the whole canvas; at rest the
// window covers only the part next to the edge that something is drawn on, so
// it no longer lies over other apps' windows and dialogs.
import type { HUDEdge } from "@agent-hud/hud/model";

/** A rectangle as getBoundingClientRect() gives it. */
export type Box = {
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

/** Room beyond what is measured: the glow, shadows, a bot leaning out. */
const MARGIN = 72;
/** A growing window rounds up to this, so it is asked again only rarely. */
const STEP = 96;

/** How far what is drawn reaches from the sidebar's edge of `scene`, in points. */
export function reachFromEdge(
  edge: HUDEdge,
  scene: Box,
  parts: Iterable<Box>,
): number {
  let reach = 0;
  for (const part of parts) {
    if (part.width <= 0 || part.height <= 0) continue;
    const from =
      edge === "top"
        ? part.bottom - scene.top
        : edge === "bottom"
          ? scene.bottom - part.top
          : edge === "left"
            ? part.right - scene.left
            : scene.right - part.left;
    reach = Math.max(reach, from);
  }
  return reach;
}

/** The depth to ask for: null (the whole canvas) while the panel opens or is
 * open, otherwise what is drawn plus room, in whole steps. */
export function wantedDepth(open: boolean, reach: number): number | null {
  return open ? null : Math.ceil((reach + MARGIN) / STEP) * STEP;
}

/** A rectangle in the canvas's points, which the host's pointer uses: the
 * window may show only the part of the canvas next to the edge. */
export function inCanvas(rect: Box, scene: Box | undefined) {
  return {
    x: rect.x - (scene?.left ?? 0),
    y: rect.y - (scene?.top ?? 0),
    width: rect.width,
    height: rect.height,
  };
}

/** The parts of a computed style that say whether an element paints. */
export type Look = {
  visibility: string;
  backgroundColor: string;
  backgroundImage: string;
  boxShadow: string;
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
};

/** Whether an element draws something of its own: a picture, its own text, a
 * fill, a border or a shadow. A wrapper as wide as the canvas that only holds
 * others draws nothing, and must not make the window wide (#720). */
export function paintsItself(tag: string, ownText: string, look: Look) {
  if (look.visibility === "hidden") return false;
  if (/^(svg|canvas|img|video)$/i.test(tag) || ownText.trim()) return true;
  const border = [
    look.borderTopWidth,
    look.borderRightWidth,
    look.borderBottomWidth,
    look.borderLeftWidth,
  ].some((width) => parseFloat(width) > 0);
  const clear =
    look.backgroundColor === "transparent" ||
    /^rgba\(.*,\s*0\)$/.test(look.backgroundColor);
  return (
    border ||
    !clear ||
    look.backgroundImage !== "none" ||
    look.boxShadow !== "none"
  );
}

type Running = {
  effect: {
    target?: object | null;
    getTiming(): { iterations?: number | null };
  } | null;
  playState: string;
};

/** Whether something in the sidebar is sliding, folding or flying now: a
 * finite animation still running on an element `contains` holds. Its end is
 * not where it is drawn yet, so the window keeps the whole canvas. A pulse
 * that never ends stays in place and does not count. */
export function moving(
  animations: Iterable<Running>,
  contains: (target: object | null) => boolean,
): boolean {
  for (const animation of animations) {
    if (animation.playState !== "running" || !animation.effect) continue;
    const iterations = animation.effect.getTiming().iterations ?? 1;
    if (
      Number.isFinite(iterations) &&
      contains(animation.effect.target ?? null)
    )
      return true;
  }
  return false;
}

/** Timers a follower runs on, so a test can run them by hand. */
export type Timers = {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

/** Follows what the sidebar measures and asks the host for it (#725). It
 * grows at once and shrinks only once the sidebar was still for `settleMs`.
 * One request is on its way at a time and the newest wish goes next, so an
 * older narrowing can never land after a newer widening. A request the host
 * refused is tried again after `retryMs`, the same depth included. */
type FollowerOptions = {
  send(depth: number | null): Promise<unknown>;
  timers: Timers;
  /** Measures again, settled: called when a shrink is due. */
  remeasure(): void;
  settleMs: number;
  retryMs: number;
  /** After a drag, which the host may have ended whole or not: a first
   * narrowing waits for the sidebar to be still, a widening goes at once. */
  patient?: boolean;
};

export class DepthFollower {
  /** The depth the host last placed the window at; undefined when unknown. */
  applied: number | null | undefined;
  private wanted: number | null | undefined;
  private sending = false;
  private shrink: unknown = null;
  private retry: unknown = null;
  private stopped = false;
  private patient: boolean;

  private readonly options: FollowerOptions;

  constructor(options: FollowerOptions) {
    this.options = options;
    this.patient = Boolean(options.patient);
  }

  /** What the sidebar measured now; `settled` once it was still long enough. */
  follow(depth: number | null, settled: boolean) {
    if (this.stopped) return;
    const current = this.wanted !== undefined ? this.wanted : this.applied;
    const deeper =
      (current === undefined && !this.patient) ||
      depth === null ||
      (current !== null && current !== undefined && depth > current);
    if (deeper || settled) {
      this.clearShrink();
      this.patient = false;
      this.wanted = depth;
      this.pump();
    } else if (depth !== current && this.shrink === null) {
      this.shrink = this.options.timers.set(() => {
        this.shrink = null;
        this.options.remeasure();
      }, this.options.settleMs);
    }
  }

  stop() {
    this.stopped = true;
    this.clearShrink();
    if (this.retry !== null) this.options.timers.clear(this.retry);
    this.retry = null;
  }

  private clearShrink() {
    if (this.shrink !== null) this.options.timers.clear(this.shrink);
    this.shrink = null;
  }

  private pump() {
    const depth = this.wanted;
    if (this.stopped || this.sending || this.retry !== null) return;
    if (depth === undefined || depth === this.applied) return;
    this.sending = true;
    this.options.send(depth).then(
      () => {
        this.sending = false;
        this.applied = depth;
        this.pump();
      },
      () => {
        this.sending = false;
        this.applied = undefined;
        if (this.stopped) return;
        this.retry = this.options.timers.set(() => {
          this.retry = null;
          this.pump();
        }, this.options.retryMs);
      },
    );
  }
}

const MOTION_STARTS = ["transitionrun", "animationstart"];
const CAPTURE = { capture: true };
const MOTION_ENDS = [
  "transitionend",
  "transitioncancel",
  "animationend",
  "animationcancel",
];

/** Calls `started` as a CSS transition or animation starts under `target` and
 * `ended` as one ends. A pressed pendant shrinks for 80 ms with no change to
 * any attribute (#725 P2-04). Returns how to stop listening. */
export function watchMotion(
  target: EventTarget,
  started: () => void,
  ended: () => void,
): () => void {
  for (const type of MOTION_STARTS)
    target.addEventListener(type, started, CAPTURE);
  for (const type of MOTION_ENDS) target.addEventListener(type, ended, CAPTURE);
  return () => {
    for (const type of MOTION_STARTS)
      target.removeEventListener(type, started, CAPTURE);
    for (const type of MOTION_ENDS)
      target.removeEventListener(type, ended, CAPTURE);
  };
}

/** Whether a change in the page can change how deep the sidebar reaches. A
 * bot sets its own canvas's pose every frame it moves; it stays within the
 * room the depth leaves, so measuring the whole sidebar for it is waste
 * (#725 P2-05). */
export function relevantChange(record: {
  type: string;
  attributeName: string | null;
  target: object;
}): boolean {
  const tag = (record.target as { tagName?: string }).tagName ?? "";
  return !(
    record.type === "attributes" &&
    record.attributeName === "style" &&
    tag.toUpperCase() === "CANVAS"
  );
}

/** Whether this host's window at rest follows the depth the page asks; on
 * any other the page asks none and watches nothing (#725 P2-05). */
export function follows(
  geometry: { followsDepth?: boolean } | null | undefined,
): boolean {
  return Boolean(geometry?.followsDepth);
}
