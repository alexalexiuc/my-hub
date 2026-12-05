import { embeddingsEnv } from './config/env';
import { E5LocalProvider } from './e5';

export { E5LocalProvider, type E5Options } from './e5';
export { createEmbeddingsServer, type Embedder } from './server';

/** The e5 model configured from `EMBEDDINGS_CACHE_DIR` / `EMBEDDINGS_LOCAL_MODEL_PATH`. */
export function createE5Provider(): E5LocalProvider {
  return new E5LocalProvider({
    cacheDir: embeddingsEnv.EMBEDDINGS_CACHE_DIR,
    localModelPath: embeddingsEnv.EMBEDDINGS_LOCAL_MODEL_PATH || undefined,
  });
}
