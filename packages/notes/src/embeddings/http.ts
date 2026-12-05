import {
  EMBED_MAX_TEXT_CHARS,
  EMBED_MAX_TEXTS,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  EmbeddingKinds,
  type EmbeddingKind,
} from '@my-hub/shared/constants';
import type { EmbeddingProvider } from './types';

export interface HttpProviderOptions {
  /** How long `ready()` waits for the service to report the model loaded (first start downloads it). */
  readyTimeoutMs?: number;
  /** Per-request timeout of `POST /embed`. */
  requestTimeoutMs?: number;
}

interface EmbedResponse {
  model: string;
  dimensions: number;
  vectors: number[][];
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

  constructor(
    baseUrl: string,
    private readonly options: HttpProviderOptions = {},
  ) {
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
    const deadline = Date.now() + (this.options.readyTimeoutMs ?? 120_000);
    let last = 'no answer';
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(5_000) });
        if (res.ok) {
          this.checkModel((await res.json()) as Pick<EmbedResponse, 'model' | 'dimensions'>);
          return;
        }
        last = `HTTP ${res.status}`;
      } catch (err) {
        if (err instanceof ModelMismatchError) throw err;
        last = err instanceof Error ? err.message : String(err);
      }
      await new Promise(r => setTimeout(r, 1_000));
    }
    throw new Error(`Embeddings service at ${this.baseUrl} is not ready (${last}).`);
  }

  private async embed(kind: EmbeddingKind, texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_MAX_TEXTS) {
      // Trimmed to the service limit; the model only reads the first ~2,000 characters anyway.
      const batch = texts.slice(i, i + EMBED_MAX_TEXTS).map(t => t.slice(0, EMBED_MAX_TEXT_CHARS));
      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}/embed`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, texts: batch }),
          signal: AbortSignal.timeout(this.options.requestTimeoutMs ?? 60_000),
        });
      } catch (err) {
        throw new Error(`Embeddings service unreachable: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!res.ok) throw new Error(`Embeddings service answered HTTP ${res.status}: ${await res.text()}`);
      const body = (await res.json()) as EmbedResponse;
      this.checkModel(body);
      if (body.vectors.length !== batch.length) {
        throw new Error(`Embeddings service returned ${body.vectors.length} vectors for ${batch.length} texts`);
      }
      out.push(...body.vectors);
    }
    return out;
  }

  private checkModel(got: Pick<EmbedResponse, 'model' | 'dimensions'>): void {
    if (got.model !== this.model || got.dimensions !== this.dimensions) {
      throw new ModelMismatchError(
        `Embeddings service runs ${got.model} (${got.dimensions} dims), expected ${this.model} (${this.dimensions})`,
      );
    }
  }
}

class ModelMismatchError extends Error {}
