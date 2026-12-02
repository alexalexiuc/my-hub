import { describe, expect, it } from 'vitest';
import { downsampleLttb } from './series';

type P = { t: number; v: number };
const x = (p: P) => p.t;
const y = (p: P) => p.v;

describe('downsampleLttb', () => {
  it('returns short series unchanged', () => {
    const pts = [
      { t: 0, v: 1 },
      { t: 1, v: 2 },
    ];
    expect(downsampleLttb(pts, 10, x, y)).toBe(pts);
  });

  it('keeps the first and last point and reduces to the target size', () => {
    const pts = Array.from({ length: 300 }, (_, t) => ({ t, v: Math.sin(t / 10) }));
    const out = downsampleLttb(pts, 50, x, y);
    expect(out).toHaveLength(50);
    expect(out[0]).toBe(pts[0]);
    expect(out.at(-1)).toBe(pts.at(-1));
    expect(out.map(p => p.t)).toEqual([...out.map(p => p.t)].sort((a, b) => a - b));
  });

  it('keeps a one-day spike and a one-day drop in a noisy series', () => {
    const pts = Array.from({ length: 365 }, (_, t) => ({ t, v: 100 + ((t * 7919) % 11) / 10 }));
    pts[120] = { t: 120, v: 130 };
    pts[250] = { t: 250, v: 70 };
    const out = downsampleLttb(pts, 60, x, y);
    expect(out).toContainEqual({ t: 120, v: 130 });
    expect(out).toContainEqual({ t: 250, v: 70 });
  });
});
