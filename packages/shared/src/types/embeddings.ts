/**
 * Turns text into fixed-size, L2-normalised vectors. Passages (stored text) and queries are embedded differently.
 * Implemented by the model itself (packages/embeddings) and by the notes clients (http, fake).
 */
export interface EmbeddingProvider {
  /** `e5`, `http` or `fake`. Recorded in benchmark output. */
  readonly name: string;
  readonly model: string;
  readonly dimensions: number;
  /** Loads the model or waits for it (idempotent). Resolves once the first embedding can be produced. */
  ready(): Promise<void>;
  embedPassages(texts: string[]): Promise<number[][]>;
  embedQueries(texts: string[]): Promise<number[][]>;
}
