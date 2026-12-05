export type { EmbeddingProvider } from '@my-hub/shared/types';

/** Scales a vector to unit length (cosine distance then equals 1 − dot product). */
export function l2Normalize(v: number[]): number[] {
  let sum = 0;
  for (const x of v) sum += x * x;
  const norm = Math.sqrt(sum) || 1;
  return v.map(x => x / norm);
}
