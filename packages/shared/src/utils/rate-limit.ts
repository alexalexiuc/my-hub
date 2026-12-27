/**
 * Counts requests per key in fixed windows, in this process only.
 *
 * @exports createRateLimiter - A function that says whether a request may go on, and how many windows in a row went over.
 */

export interface RateLimitVerdict {
  allowed: boolean;
  /** The request that went over the limit first in this window: the one worth logging. */
  firstOver: boolean;
  /** Windows in a row that went over, this one included. */
  strikes: number;
  /** Seconds until the window ends. */
  retryAfter: number;
}

interface Window {
  start: number;
  count: number;
  strikes: number;
}

const MAX_KEYS = 10_000;

/**
 * A window without going over, or a pause of `forgetWindows` windows, clears the strikes.
 * @returns `hit(key)`, to be called once per request, and `reset(key)`
 */
export function createRateLimiter({
  limit,
  windowMs,
  forgetWindows = 10,
}: {
  limit: number;
  windowMs: number;
  forgetWindows?: number;
}) {
  const windows = new Map<string, Window>();
  const isOld = (w: Window, now: number) => now - w.start >= windowMs * forgetWindows;
  return {
    hit(key: string, now = Date.now()): RateLimitVerdict {
      let w = windows.get(key);
      if (!w || now - w.start >= windowMs) {
        const strikes = w && w.count > limit && !isOld(w, now) ? w.strikes : 0;
        if (!w && windows.size >= MAX_KEYS) {
          for (const [k, other] of windows) if (isOld(other, now)) windows.delete(k);
          // Still full of recent ones: drop the oldest entry, so memory stays bounded.
          const [oldest] = windows.keys();
          if (windows.size >= MAX_KEYS && oldest !== undefined) windows.delete(oldest);
        }
        w = { start: now, count: 0, strikes };
        windows.set(key, w);
      }
      w.count += 1;
      const firstOver = w.count === limit + 1;
      if (firstOver) w.strikes += 1;
      return {
        allowed: w.count <= limit,
        firstOver,
        strikes: w.strikes,
        retryAfter: Math.max(1, Math.ceil((w.start + windowMs - now) / 1000)),
      };
    },
    reset(key: string): void {
      windows.delete(key);
    },
  };
}
