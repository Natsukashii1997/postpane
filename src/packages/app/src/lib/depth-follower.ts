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
  /** How many times one measured depth is tried before it waits for a
   * change; the last try is only for the whole canvas. */
  retryLimit: number;
};

/** The page's live follower: the one started last and not stopped. */
let live: DepthFollower | null = null;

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
 * after a wait that doubles up to `retryMaxMs`, `retryLimit` times, unless
 * another depth is measured meanwhile, which goes at once (#725 P2-07). The
 * tries belong to the measured depth: the whole canvas asked for on the way
 * to it neither starts them anew nor has its own (#726). */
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
  /** How often the measured depth failed, by itself or on the way to it. */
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
    // and a target that kept failing has its tries again; a wait under way
    // is still waited out by the same depth alone (#766 review P2-01, P2-03).
    if (!this.sending) this.target = undefined;
    if (this.failed)
      this.failed = this.retry === null ? null : { ...this.failed, tries: 0 };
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
   * narrower depth waits for the sidebar to be still again (#725 P2-05),
   * from now, not from a wait begun before (#726). */
  private refollow() {
    this.clearShrink();
    if (this.last) this.follow(this.last.depth, false);
  }

  /** What the sidebar measured now; `settled` once it was still long enough. */
  follow(depth: number | null, settled: boolean) {
    this.last = { depth, settled };
    if (this.inert() || this.epoch === null) return;
    if (this.failed && this.failed.depth !== depth) {
      // Another depth measured has tries of its own, and waits for none.
      this.failed = null;
      this.clearRetry();
    }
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
    this.pump();
  }

  /** Whether `depth` was tried enough for what is measured. The last try is
   * kept for the whole canvas, so giving up leaves nothing cut off. */
  private spent(depth: number | null) {
    const left = this.options.retryLimit - (this.failed?.tries ?? 0);
    return this.failed !== null && left <= (depth === null ? 0 : 1);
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
    if (this.spent(depth)) {
      // The last try is the whole canvas's, though the depth was measured
      // again and took its place as the target (#766 review P2-02).
      if (depth !== null && this.actual !== null && !this.spent(null))
        this.aim(null);
      return;
    }
    const wanted = this.last?.depth;
    const before = this.revision;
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
        this.answered(depth, wanted, !this.heard(reply, true));
      },
      () => {
        this.sending = false;
        // The host refuses only what it has not begun to place: a report
        // that came meanwhile still says where the window is (#726).
        const stale = this.revision !== before;
        if (!stale) this.actual = undefined;
        this.answered(depth, wanted, stale);
      },
    );
  }

  /** The host answered the request for `depth`, sent while `wanted` was
   * measured; `stale` when a newer report was already taken. Where the
   * window is now decides, not what was asked before (#726). */
  private answered(
    depth: number | null,
    wanted: number | null | undefined,
    stale: boolean,
  ) {
    if (this.inert()) return;
    const measured = this.last?.depth;
    if (this.actual === depth) {
      if (depth === measured) this.failed = null;
      // Whole again after a failure: narrower once still.
      else if (this.target === depth) this.scheduleShrink();
      this.pump();
      return;
    }
    if (measured !== undefined && measured === wanted && !stale)
      this.failedAt(measured);
    this.target = undefined;
    if (this.actual === undefined) this.aim(null);
    else this.refollow();
  }

  /** One more failure of the measured `depth`: tried again after a wait. */
  private failedAt(depth: number | null) {
    const { retryMs, retryMaxMs, retryLimit, timers } = this.options;
    const before = this.failed;
    const wait = before ? Math.min(before.wait * 2, retryMaxMs) : retryMs;
    const tries = (before?.tries ?? 0) + 1;
    this.failed = { depth, wait, tries };
    if (tries >= retryLimit) return;
    this.retry = timers.set(() => {
      this.retry = null;
      this.pump();
    }, wait);
  }
}
