import { notesEnv } from '../config/env';
import { FakeProvider } from './fake';
import { HttpEmbeddingProvider } from './http';
import type { EmbeddingProvider } from './types';

export { FakeProvider, HttpEmbeddingProvider };
export type { EmbeddingProvider };
export { l2Normalize } from './types';

/**
 * Builds the provider selected by `EMBEDDINGS_PROVIDER`: `http` (the embeddings service at `EMBEDDINGS_URL`) or
 * `fake` (deterministic, tests only). The model itself lives in packages/embeddings.
 */
export function createEmbeddingProvider(kind: string = notesEnv.EMBEDDINGS_PROVIDER): EmbeddingProvider {
  switch (kind) {
    case 'fake':
      return new FakeProvider();
    case 'http':
      return new HttpEmbeddingProvider(notesEnv.EMBEDDINGS_URL);
    default:
      throw new Error(`Unknown EMBEDDINGS_PROVIDER "${kind}" (expected http or fake)`);
  }
}
