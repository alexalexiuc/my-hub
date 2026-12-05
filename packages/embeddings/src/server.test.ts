import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { EMBED_MAX_TEXT_CHARS, EMBED_MAX_TEXTS } from '@my-hub/shared/constants';
import { createEmbeddingsServer, type Embedder } from './server';

/** Stub model: vector = [text length, 1 for passages / 2 for queries]. `gate` holds ready() until released. */
function stubEmbedder(): Embedder & { release(): void } {
  let release!: () => void;
  const gate = new Promise<void>(r => (release = r));
  return {
    model: 'stub-model',
    dimensions: 2,
    ready: () => gate,
    embedPassages: async texts => texts.map(t => [t.length, 1]),
    embedQueries: async texts => texts.map(t => [t.length, 2]),
    release,
  };
}

let close: (() => Promise<void>) | null = null;

async function start(embedder: Embedder): Promise<string> {
  const server = createEmbeddingsServer(embedder);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  close = () => new Promise(r => server.close(() => r()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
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
    const embedder = stubEmbedder();
    embedder.release();
    const url = await start(embedder);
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

  it('rejects bad requests with 400 and unknown routes with 404', async () => {
    const embedder = stubEmbedder();
    embedder.release();
    const url = await start(embedder);
    expect((await post(url, 'not json')).status).toBe(400);
    expect((await post(url, { kind: 'other', texts: [] })).status).toBe(400);
    const tooMany = Array.from({ length: EMBED_MAX_TEXTS + 1 }, () => 'a');
    expect((await post(url, { kind: 'query', texts: tooMany })).status).toBe(400);
    expect((await post(url, { kind: 'query', texts: ['a'.repeat(EMBED_MAX_TEXT_CHARS + 1)] })).status).toBe(400);
    expect((await fetch(`${url}/nope`)).status).toBe(404);
  });

  it('accepts a full batch of the longest multi-byte texts', async () => {
    const embedder = stubEmbedder();
    embedder.release();
    const url = await start(embedder);
    const texts = Array.from({ length: EMBED_MAX_TEXTS }, () => 'ж'.repeat(EMBED_MAX_TEXT_CHARS));
    const res = await post(url, { kind: 'passage', texts });
    expect(res.status).toBe(200);
    expect((await res.json()).vectors).toHaveLength(EMBED_MAX_TEXTS);
  });
});
