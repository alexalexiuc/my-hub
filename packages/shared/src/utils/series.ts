/**
 * Time-series helpers.
 *
 * Named exports:
 * - `downsampleLttb(points, target, x, y)` — Largest-Triangle-Three-Buckets downsampling that keeps spikes and drops
 */

/**
 * Downsamples a series to about `target` points with Largest-Triangle-Three-Buckets: the first and last points are
 * kept, the rest are split into equal buckets and from each the point forming the largest triangle with its
 * neighbours is kept. That keeps the visual shape, including sharp spikes and drops, while dropping day-to-day noise,
 * unlike averaging, which flattens them.
 *
 * @param points Series sorted by `x`.
 * @param target Number of points to keep (values below 3 keep 3). Series at or below it are returned unchanged.
 * @param x Accessor for the horizontal value (e.g. a timestamp).
 * @param y Accessor for the vertical value.
 * @returns A subset of `points`, in order.
 */
export function downsampleLttb<T>(points: T[], target: number, x: (p: T) => number, y: (p: T) => number): T[] {
  const keep = Math.max(3, Math.floor(target));
  if (points.length <= keep) return points;

  const kept: T[] = [points[0]!];
  const bucketSize = (points.length - 2) / (keep - 2);
  let anchor = points[0]!;
  for (let b = 0; b < keep - 2; b++) {
    const start = Math.floor(b * bucketSize) + 1;
    const end = Math.floor((b + 1) * bucketSize) + 1;
    // Average of the next bucket (the last point for the final bucket) is the triangle's third corner.
    const nextStart = end;
    const nextEnd = Math.min(Math.floor((b + 2) * bucketSize) + 1, points.length);
    let avgX = 0;
    let avgY = 0;
    for (let i = nextStart; i < nextEnd; i++) {
      avgX += x(points[i]!);
      avgY += y(points[i]!);
    }
    const n = nextEnd - nextStart;
    if (n > 0) {
      avgX /= n;
      avgY /= n;
    } else {
      avgX = x(points.at(-1)!);
      avgY = y(points.at(-1)!);
    }

    const ax = x(anchor);
    const ay = y(anchor);
    let best = points[start]!;
    let bestArea = -1;
    for (let i = start; i < end; i++) {
      const p = points[i]!;
      const area = Math.abs((ax - avgX) * (y(p) - ay) - (ax - x(p)) * (avgY - ay));
      if (area > bestArea) {
        bestArea = area;
        best = p;
      }
    }
    kept.push(best);
    anchor = best;
  }
  kept.push(points.at(-1)!);
  return kept;
}
