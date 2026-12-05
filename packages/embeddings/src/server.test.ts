import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { EMBED_MAX_TEXTS } from '@my-hub/shared/constants';
import type { EmbeddingProvider } from '@my-hub/shared/types';
import { createEmbeddingsServer, MAX_TEXT_CHARS } from './server';

/** Stub model: vector = [text length, 1 for passages / 2 for queries]. `ready()` waits for `release()`. */
function stubEmbedder(): EmbeddingProvider & { release(): void } {
  let release!: () => void;
  const gate = new Promise<void>(r => (release = r));
  return {
    name: 'stub',
    model: 'stub-model',
    dimensions: 2,
    ready: () => gate,
    embedPassages: async texts => texts.map(t => [t.length, 1]),
    embedQueries: async texts => texts.map(t => [t.length, 2]),
    release,
  };
}

let close: (() => Promise<void>) | null = null;

async function start(embedder: EmbeddingProvider): Promise<string> {
  const server = createEmbeddingsServer(embedder);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  close = () => new Promise(r => server.close(() => r()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A server whose model is already loaded. */
function startLoaded(): Promise<string> {
  const embedder = stubEmbedder();
  embedder.release();
  return start(embedder);
}

const post = (url: string, body: unknown) =>
  fetch(`${url}/embed`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

afterEach(async () => {
  await close?.();
  close = null;
});

describe('embeddings server', () => {
  it('reports 503 while the model loads and 200 with its metadata once loaded', async () => {
    const embedder = stubEmbedder();
    const url = await start(embedder);
    expect((await fetch(`${url}/health`)).status).toBe(503);
    embedder.release();
    await new Promise(r => setTimeout(r, 0));
    const res = await fetch(`${url}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ model: 'stub-model', dimensions: 2 });
  });

  it('embeds passages and queries with their own kind', async () => {
    const url = await startLoaded();
    const passages = await post(url, { kind: 'passage', texts: ['abc', 'de'] });
    expect(await passages.json()).toEqual({
      model: 'stub-model',
      dimensions: 2,
      vectors: [
        [3, 1],
        [2, 1],
      ],
    });
    const queries = await post(url, { kind: 'query', texts: ['x'] });
    expect((await queries.json()).vectors).toEqual([[1, 2]]);
  });

  it('cuts long texts and accepts a full batch of them in multi-byte text', async () => {
    const url = await startLoaded();
    const texts = Array.from({ length: EMBED_MAX_TEXTS }, () => 'ж'.repeat(MAX_TEXT_CHARS + 500));
    const res = await post(url, { kind: 'passage', texts });
    expect(res.status).toBe(200);
    const { vectors } = (await res.json()) as { vectors: number[][] };
    expect(vectors).toHaveLength(EMBED_MAX_TEXTS);
    expect(vectors[0]![0]).toBe(MAX_TEXT_CHARS);
  });

  it('rejects bad requests with 400 and unknown routes with 404', async () => {
    const url = await startLoaded();
    expect((await post(url, 'not json')).status).toBe(400);
    expect((await post(url, { kind: 'other', texts: [] })).status).toBe(400);
    const tooMany = Array.from({ length: EMBED_MAX_TEXTS + 1 }, () => 'a');
    expect((await post(url, { kind: 'query', texts: tooMany })).status).toBe(400);
    expect((await fetch(`${url}/nope`)).status).toBe(404);
  });
});
