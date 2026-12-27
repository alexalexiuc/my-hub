import { describe, expect, it } from 'vitest';
import { createRateLimiter } from './rate-limit';

const MIN = 60_000;
const make = () => createRateLimiter({ limit: 2, windowMs: MIN });
const burst = (l: ReturnType<typeof make>, at: number, n: number, key = 'a') =>
  Array.from({ length: n }, () => l.hit(key, at)).at(-1)!;

describe('createRateLimiter', () => {
  it('allows up to the limit, then says when to come back', () => {
    const l = make();
    expect(burst(l, 0, 2)).toMatchObject({ allowed: true, strikes: 0 });
    expect(l.hit('a', 20_000)).toEqual({ allowed: false, firstOver: true, strikes: 1, retryAfter: 40 });
    expect(l.hit('a', 20_000)).toMatchObject({ allowed: false, firstOver: false, strikes: 1 });
    expect(l.hit('a', MIN)).toMatchObject({ allowed: true });
  });

  it('counts windows in a row that went over', () => {
    const l = make();
    expect(burst(l, 0, 3).strikes).toBe(1);
    expect(burst(l, MIN, 3).strikes).toBe(2);
    expect(burst(l, 2 * MIN, 9).strikes).toBe(3);
  });

  it('forgets strikes after a window within the limit or a long pause', () => {
    const l = make();
    burst(l, 0, 3);
    burst(l, MIN, 1);
    expect(burst(l, 2 * MIN, 3).strikes).toBe(1);
    expect(burst(l, 60 * MIN, 3).strikes).toBe(1);
  });

  it('keeps keys apart and can be reset', () => {
    const l = make();
    burst(l, 0, 3);
    expect(l.hit('b', 0).allowed).toBe(true);
    l.reset('a');
    expect(l.hit('a', 0)).toMatchObject({ allowed: true, strikes: 0 });
  });
});
