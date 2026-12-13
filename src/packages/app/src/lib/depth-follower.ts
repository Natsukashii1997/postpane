// Asks the host for the sidebar window's depth, the host deciding (#720, #725).

/** Timers a follower runs on, so a test can run them by hand. */
export type Timers = {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

/** Where the host says the window is: with each answer and each geometry. */
export type DepthReport = {
  /** Points from the edge; null for the whole canvas. */
  depth: number | null;
  /** Whether the window was read back there; false after a failure. */
  known: boolean;
  /** Moves at every read-back: an older report is stale. */
  revision: number;
};

/** What the host answers every depth request with (`hud_set_depth`). */
export type DepthReply = DepthReport & {
  /** This page instance's claim on the window. */
  epoch: number;
  /** Whether the request was taken: a newer page instance took the window. */
  accepted: boolean;
};

type FollowerOptions = {
  /** Asks for `depth` under `epoch`; with no epoch, claims the window. */
  request(depth: number | null, epoch: number | null): Promise<DepthReply>;
  timers: Timers;
  /** Measures again, settled: called when a shrink is due. */
  remeasure(): void;
  settleMs: number;
  /** The first wait after a failure, doubled each time up to the most. */
  retryMs: number;
  retryMaxMs: number;
  /** How many times one target is tried before it waits for a change. */
  retryLimit: number;
};

/** Follows what the sidebar measures and asks the host for it.
 *
 * The host decides: every answer and every geometry says where the window
 * really is, and that is what a wish is compared with. Wider goes at once;
 * narrower only once the sidebar was still for `settleMs`. Not knowing where
 * the window is, the follower asks for the whole canvas first and narrows
 * once still: it never clips and never narrows in haste (#725 P2-05).
 *
 * It first claims the window: from then on only its requests are taken. A
 * newer page instance claiming the window supersedes it for good (#725
 * P1-01). One request is on its way at a time; a failure is tried again
 * after a wait that doubles up to `retryMaxMs`, `retryLimit` times, unless the
 * target changed meanwhile, which goes at once (#725 P2-07). */
/** The page's live follower: the one started last and not stopped. */
let live: DepthFollower | null = null;

export class DepthFollower {
  /** Where the host last said the window is; undefined while not known. */
  actual: number | null | undefined;
  /** A newer page instance took the window: this one asks nothing more. */
  superseded = false;
  private readonly options: FollowerOptions;
  private epoch: number | null = null;
  private revision = -1;
  private last: { depth: number | null; settled: boolean } | null = null;
  private target: number | null | undefined;
  private sending = false;
  private shrink: unknown = null;
  private retry: unknown = null;
  private failed: { depth: number | null; wait: number; tries: number } | null =
    null;
  private stopped = false;

  constructor(options: FollowerOptions) {
    this.options = options;
  }

  /** Claims the window; a claim that fails is tried again. This instance
   * is the page's live one until it stops or a newer one starts. */
  start(wait = this.options.retryMs) {
    if (this.inert()) return;
    live = this;
    this.epoch = null;
    this.target = undefined;
    this.options.request(null, null).then(
      (reply) => {
        if (this.inert()) return;
        this.epoch = reply.epoch;
        this.heard(reply, true);
        this.refollow();
      },
      () => {
        if (this.inert()) return;
        this.retry = this.options.timers.set(() => {
          this.retry = null;
          this.start(Math.min(wait * 2, this.options.retryMaxMs));
        }, wait);
      },
    );
  }

  /** Where the host says the window is, from an answer or a geometry. A
   * newer report re-decides what was measured last: the host may have
   * placed the window on its own (#725 P2-08). */
  hostSaid(report: DepthReport) {
    if (!this.heard(report, false)) return;
    // The host moved the window: what was wanted before is compared anew,
    // and a target that kept failing may be tried again.
    if (!this.sending) this.target = undefined;
    if (this.failed && this.retry === null) this.failed = null;
    this.refollow();
  }

  /** Takes a report unless it is older than one already taken. The host's
   * answer to this page's own request is taken at the same revision too:
   * the host moves the revision at every change of what it knows, so the
   * same revision means the same window, and it restores what a failure
   * made this page unsure of (#725 P1-03). */
  private heard(report: DepthReport, answer: boolean): boolean {
    const older = answer
      ? report.revision < this.revision
      : report.revision <= this.revision;
    if (older) return false;
    this.revision = report.revision;
    this.actual = report.known ? report.depth : undefined;
    return true;
  }

  /** Decides again on what was measured last, as if just measured: a
   * narrower depth waits for the sidebar to be still again (#725 P2-05). */
  private refollow() {
    if (this.last) this.follow(this.last.depth, false);
  }

  /** What the sidebar measured now; `settled` once it was still long enough. */
  follow(depth: number | null, settled: boolean) {
    this.last = { depth, settled };
    if (this.inert() || this.epoch === null) return;
    // Not knowing where the window is, a target asked for before says
    // nothing about it: it may have failed half way (#725 P2-05).
    const current =
      this.actual === undefined
        ? undefined
        : this.target !== undefined
          ? this.target
          : this.actual;
    if (current === undefined && depth !== null && !settled) {
      // Not knowing where the window is: whole now, narrower once still.
      this.aim(null);
      this.scheduleShrink();
      return;
    }
    const wider =
      depth === null ||
      current === undefined ||
      (current !== null && depth > current);
    if (wider || settled) {
      this.clearShrink();
      this.aim(depth);
    } else if (depth !== current) this.scheduleShrink();
  }

  stop() {
    if (live === this) live = null;
    this.stopped = true;
    this.clearShrink();
    this.clearRetry();
  }

  private inert() {
    return this.stopped || this.superseded;
  }

  private scheduleShrink() {
    if (this.shrink !== null) return;
    this.shrink = this.options.timers.set(() => {
      this.shrink = null;
      this.options.remeasure();
    }, this.options.settleMs);
  }

  private aim(depth: number | null) {
    this.target = depth;
    if (this.failed?.depth === depth) {
      // The same target: wait out its retry, or for a change once it gave up.
      if (this.retry !== null || this.failed.tries >= this.options.retryLimit)
        return;
    } else {
      this.failed = null;
      this.clearRetry();
    }
    this.pump();
  }

  private clearShrink() {
    if (this.shrink !== null) this.options.timers.clear(this.shrink);
    this.shrink = null;
  }

  private clearRetry() {
    if (this.retry !== null) this.options.timers.clear(this.retry);
    this.retry = null;
  }

  private pump() {
    const depth = this.target;
    if (this.inert() || this.sending || this.retry !== null) return;
    if (this.epoch === null || depth === undefined || depth === this.actual)
      return;
    const failed = this.failed;
    if (failed?.depth === depth && failed.tries >= this.options.retryLimit)
      return;
    this.sending = true;
    this.options.request(depth, this.epoch).then(
      (reply) => {
        this.sending = false;
        if (!reply.accepted) {
          // Another claim came after this instance's. The page's live
          // instance claims again: the late claim was of one already gone
          // (#725 P1-01). Any other instance stops for good.
          if (live === this) return this.start();
          this.superseded = true;
          this.stop();
          return;
        }
        this.heard(reply, true);
        if (reply.known && reply.depth === depth) this.failed = null;
        else this.failedAt(depth);
        this.pump();
      },
      () => {
        this.sending = false;
        this.actual = undefined;
        this.failedAt(depth);
        this.pump();
      },
    );
  }

  /** The host refused `depth` or could not confirm it. A target that changed
   * meanwhile goes at once; the same one is tried again after a wait. */
  private failedAt(depth: number | null) {
    if (this.inert() || this.target !== depth) return;
    const before = this.failed?.depth === depth ? this.failed : null;
    const tries = (before?.tries ?? 0) + 1;
    const wait = before
      ? Math.min(before.wait * 2, this.options.retryMaxMs)
      : this.options.retryMs;
    this.failed = { depth, wait, tries };
    if (tries >= this.options.retryLimit) return;
    this.retry = this.options.timers.set(() => {
      this.retry = null;
      this.pump();
    }, wait);
  }
}
