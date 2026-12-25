/**
 * Runs async work in a row instead of all at once.
 *
 * @exports createQueue - A function that runs tasks with the same key one after another, in the order they came.
 */

/** Tasks with different keys don't wait for each other. Only within this process. */
export function createQueue() {
  const last = new Map<string, Promise<unknown>>();
  return async function run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const before = last.get(key);
    // A failed task is its own caller's problem, the next one still runs.
    const mine = before ? before.then(task, task) : task();
    last.set(key, mine);
    try {
      return await mine;
    } finally {
      if (last.get(key) === mine) last.delete(key);
    }
  };
}
