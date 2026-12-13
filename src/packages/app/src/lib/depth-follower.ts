// Asks the host for the sidebar window's depth, the host deciding (#720, #725).

/** Timers a follower runs on, so a test can run them by hand. */
export type Timers = {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

/** What the host answers every depth request with (`hud_set_depth`). */
export type DepthReply = {
  /** The ticket the next request carries. */
  ticket: number;
  /** Where the window is: points from the edge, null for the whole canvas. */
  depth: number | null;
  /** Whether the window was read back there; false after a failure. */
  known: boolean;
  /** Whether the request was taken: a newer page's request may be newer. */
  accepted: boolean;
};

type FollowerOptions = {
  /** Asks for `depth` with `ticket`; with no ticket, only where it is. */
  request(depth: number | null, ticket: number | null): Promise<DepthReply>;
  timers: Timers;
  /** Measures again, settled: called when a shrink is due. */
  remeasure(): void;
  settleMs: number;
  /** The first wait after a refused request, doubled each time up to the most. */
  retryMs: number;
  retryMaxMs: number;
};

/** Follows what the sidebar measures and asks the host for it (#720, #725).
 * The host decides: every answer says where the window really is, and that
 * is what a wish is compared with. Wider goes at once; narrower only once the
 * sidebar was still for `settleMs`. One request is on its way at a time and
 * carries the ticket of the last answer, so the host refuses one that a newer
 * page's request overtook. A target the host refused, or placed where it
 * could not confirm, is tried again after a wait that doubles up to
 * `retryMaxMs`; a new, different target goes at once. */
export class DepthFollower {
  /** Where the host last said the window is; undefined while not known. */
  actual: number | null | undefined;
  private readonly options: FollowerOptions;
  private ready = false;
  private ticket: number | null = null;
  private last: { depth: number | null; settled: boolean } | null = null;
  private target: number | null | undefined;
  private sending = false;
  private shrink: unknown = null;
  private retry: unknown = null;
  private failed: { depth: number | null; wait: number } | null = null;
  private stopped = false;

  constructor(options: FollowerOptions) {
    this.options = options;
  }

  /** Asks the host where the window is before anything is decided. */
  start() {
    this.options
      .request(null, null)
      .then(
        (reply) => this.heard(reply),
        () => {},
      )
      .finally(() => {
        this.ready = true;
        if (this.last) this.follow(this.last.depth, this.last.settled);
      });
  }

  /** What the sidebar measured now; `settled` once it was still long enough. */
  follow(depth: number | null, settled: boolean) {
    this.last = { depth, settled };
    if (this.stopped || !this.ready) return;
    const current = this.target !== undefined ? this.target : this.actual;
    const wider =
      current === undefined ||
      depth === null ||
      (current !== null && depth > current);
    if (wider || settled) {
      this.clearShrink();
      this.aim(depth);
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
    this.clearRetry();
  }

  private aim(depth: number | null) {
    this.target = depth;
    // The same target refused waits out its retry; any other goes now.
    if (this.retry !== null && this.failed?.depth === depth) return;
    this.clearRetry();
    if (this.failed?.depth !== depth) this.failed = null;
    this.pump();
  }

  private heard(reply: DepthReply) {
    this.ticket = reply.ticket;
    this.actual = reply.known ? reply.depth : undefined;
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
    if (this.stopped || this.sending || this.retry !== null) return;
    if (depth === undefined || depth === this.actual) return;
    this.sending = true;
    this.options.request(depth, this.ticket ?? 0).then(
      (reply) => {
        this.sending = false;
        this.heard(reply);
        if (!reply.accepted) return this.pump();
        if (reply.known && reply.depth === depth) {
          this.failed = null;
          return this.pump();
        }
        this.wait(depth);
      },
      () => {
        this.sending = false;
        this.actual = undefined;
        this.wait(depth);
      },
    );
  }

  /** The host refused `depth` or could not confirm it: try again later. */
  private wait(depth: number | null) {
    if (this.stopped) return;
    const wait =
      this.failed?.depth === depth
        ? Math.min(this.failed.wait * 2, this.options.retryMaxMs)
        : this.options.retryMs;
    this.failed = { depth, wait };
    this.retry = this.options.timers.set(() => {
      this.retry = null;
      this.pump();
    }, wait);
  }
}
