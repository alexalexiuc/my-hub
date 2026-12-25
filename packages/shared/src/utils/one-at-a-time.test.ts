import { describe, expect, it } from 'vitest';
import { createQueue } from './one-at-a-time';

describe('createQueue', () => {
  it('runs one task per key at a time, in order, also after a failure', async () => {
    const run = createQueue();
    const log: string[] = [];
    const task =
      (name: string, fails = false) =>
      async () => {
        log.push(`${name} starts`);
        await new Promise(resolve => setTimeout(resolve, 5));
        log.push(`${name} ends`);
        if (fails) throw new Error(name);
        return name;
      };
    const results = await Promise.allSettled([run('a', task('1', true)), run('a', task('2')), run('a', task('3'))]);
    expect(log).toEqual(['1 starts', '1 ends', '2 starts', '2 ends', '3 starts', '3 ends']);
    expect(results.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  });

  it('does not make other keys wait', async () => {
    const run = createQueue();
    void run('a', () => new Promise(() => {}));
    expect(await run('b', async () => 1)).toBe(1);
  });
});
