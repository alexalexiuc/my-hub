import {
  EMBED_MAX_TEXTS,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EmbeddingKinds,
  type EmbeddingKind,
} from '@my-hub/shared/constants';
import type { EmbeddingProvider } from './types';

/** How long `ready()` waits for the service to report the model loaded (a first start downloads it). */
const READY_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 60_000;

interface ModelInfo {
  model: string;
  dimensions: number;
}

/**
 * Calls the `embeddings` service (packages/embeddings) over HTTP, so the model never loads in this process.
 * `ready()` waits until the service has the model loaded and checks it is the one this index was built for.
 */
export class HttpEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'http';
  readonly model = EMBEDDING_MODEL;
  readonly dimensions = EMBEDDING_DIMENSIONS;
  private readyPromise: Promise<void> | null = null;
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  ready(): Promise<void> {
    this.readyPromise ??= this.waitUntilLoaded().catch((err: unknown) => {
      this.readyPromise = null; // let the next call retry
      throw err;
    });
    return this.readyPromise;
  }

  embedPassages(texts: string[]): Promise<number[][]> {
    return this.embed(EmbeddingKinds.Passage, texts);
  }

  embedQueries(texts: string[]): Promise<number[][]> {
    return this.embed(EmbeddingKinds.Query, texts);
  }

  private async waitUntilLoaded(): Promise<void> {
    const deadline = Date.now() + READY_TIMEOUT_MS;
    let last = 'no answer';
    let info: ModelInfo | null = null;
    while (!info && Date.now() < deadline) {
      try {
        const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(5_000) });
        if (res.ok) info = (await res.json()) as ModelInfo;
        else last = `HTTP ${res.status}`;
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
      if (!info) await new Promise(r => setTimeout(r, 1_000));
    }
    if (!info) throw new Error(`Embeddings service at ${this.baseUrl} is not ready (${last}).`);
    this.checkModel(info);
  }

  private async embed(kind: EmbeddingKind, texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_MAX_TEXTS) {
      const batch = texts.slice(i, i + EMBED_MAX_TEXTS);
      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}/embed`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, texts: batch }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (err) {
        throw new Error(`Embeddings service unreachable: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!res.ok) throw new Error(`Embeddings service answered HTTP ${res.status}: ${await res.text()}`);
      const body = (await res.json()) as ModelInfo & { vectors: number[][] };
      this.checkModel(body);
      if (body.vectors.length !== batch.length) {
        throw new Error(`Embeddings service returned ${body.vectors.length} vectors for ${batch.length} texts`);
      }
      out.push(...body.vectors);
    }
    return out;
  }

  /** Throws when the service runs another model than this index expects (not retried: a restart won't fix it). */
  private checkModel(got: ModelInfo): void {
    if (got.model !== this.model || got.dimensions !== this.dimensions) {
      throw new Error(
        `Embeddings service runs ${got.model} (${got.dimensions} dims), expected ${this.model} (${this.dimensions})`,
      );
    }
  }
}
