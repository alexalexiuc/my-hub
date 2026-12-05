/**
 * Text embeddings for the notes search. The model runs in its own `embeddings` service (packages/embeddings);
 * the notes server calls it over HTTP. Both sides import these so they can never disagree.
 */

/** Model served by the embeddings service. Changing it (or the dimensions) rebuilds every notes index. */
export const EMBEDDING_MODEL = 'Xenova/multilingual-e5-small';

/** Length of every vector the model returns. */
export const EMBEDDING_DIMENSIONS = 384;

/** Port the embeddings service listens on (internal Docker network only). */
export const EMBEDDINGS_PORT_DEFAULT = 3002;

/** Most texts one `POST /embed` request may carry. Callers batch larger lists. */
export const EMBED_MAX_TEXTS = 64;

/**
 * Longest text the service accepts; callers trim to it. The model reads at most 512 tokens (~2,000 characters), so
 * nothing past this changes a vector.
 */
export const EMBED_MAX_TEXT_CHARS = 8_000;

/** Passages are stored text, queries are search input: the model embeds them with different prefixes. */
export const EmbeddingKinds = {
  Passage: 'passage',
  Query: 'query',
} as const;
export type EmbeddingKind = (typeof EmbeddingKinds)[keyof typeof EmbeddingKinds];
