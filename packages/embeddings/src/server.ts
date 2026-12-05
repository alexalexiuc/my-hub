import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { EMBED_MAX_TEXT_CHARS, EMBED_MAX_TEXTS, EmbeddingKinds } from '@my-hub/shared/constants';
import { logger } from '@my-hub/shared/utils';

/** What the server needs from a model (E5LocalProvider in production, a stub in tests). */
export interface Embedder {
  readonly model: string;
  readonly dimensions: number;
  ready(): Promise<void>;
  embedPassages(texts: string[]): Promise<number[][]>;
  embedQueries(texts: string[]): Promise<number[][]>;
}

// A full batch at the character limit, in 3-byte UTF-8, plus JSON overhead.
const MAX_BODY_BYTES = EMBED_MAX_TEXTS * EMBED_MAX_TEXT_CHARS * 3 + 64 * 1024;

const EmbedRequest = z.object({
  kind: z.enum([EmbeddingKinds.Passage, EmbeddingKinds.Query]),
  texts: z.array(z.string().max(EMBED_MAX_TEXT_CHARS)).max(EMBED_MAX_TEXTS),
});

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * The embeddings HTTP API. Internal network only, no auth:
 *   GET  /health  200 `{ model, dimensions }` once the model is loaded, 503 while it loads
 *   POST /embed   `{ kind: 'passage' | 'query', texts }` → `{ model, dimensions, vectors }`
 * Starts loading the model immediately; a failed load is retried on the next request.
 */
export function createEmbeddingsServer(embedder: Embedder): Server {
  let loaded = false;
  let loading: Promise<void> | null = null;
  const warm = () => {
    loading ??= embedder
      .ready()
      .then(() => {
        loaded = true;
        logger.info(`[embeddings] model ${embedder.model} loaded`);
      })
      .catch((err: unknown) => {
        loading = null;
        logger.error(`[embeddings] ${err instanceof Error ? err.message : String(err)}`);
      });
  };
  warm();

  const meta = () => ({ model: embedder.model, dimensions: embedder.dimensions });

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (req.method === 'GET' && path === '/health') {
      if (loaded) return send(res, 200, meta());
      warm();
      return send(res, 503, { error: 'model is loading' });
    }
    if (req.method === 'POST' && path === '/embed') {
      const parsed = EmbedRequest.safeParse(await readJson(req));
      if (!parsed.success) throw new HttpError(400, z.prettifyError(parsed.error));
      const { kind, texts } = parsed.data;
      const vectors =
        kind === EmbeddingKinds.Passage ? await embedder.embedPassages(texts) : await embedder.embedQueries(texts);
      return send(res, 200, { ...meta(), vectors });
    }
    throw new HttpError(404, 'not found');
  };

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof Error ? err.message : String(err);
      if (status === 500) logger.error(`[embeddings] ${req.method} ${req.url}: ${message}`);
      if (!res.headersSent) send(res, status, { error: message });
      else res.destroy();
    });
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'request body too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'body is not valid JSON');
  }
}
