# @my-hub/embeddings

The notes embedding model (`Xenova/multilingual-e5-small`, int8 ONNX via Transformers.js, 384 dims) in its own
service, so it never shares a process with the MCP servers. Only the notes server calls it, over the internal
Docker network (`EMBEDDINGS_URL=http://embeddings:3002`); it has no published port, no Traefik route and no auth.

```
src/e5.ts         E5LocalProvider: loads the model, adds the passage:/query: prefixes, batches
src/server.ts     HTTP API (node:http)
src/main.ts       service entry (image CMD)
src/cli.ts        embeddings-cli download-model
src/index.ts      library entry: E5LocalProvider for the notes benchmarks (`--provider e5`)
```

Model name and dimensions are `EMBEDDING_MODEL` / `EMBEDDING_DIMENSIONS` in `@my-hub/shared/constants`; the notes
client (`HttpEmbeddingProvider` in `packages/notes`) refuses a service that reports anything else.

## API

| Request       | Response                                                                                                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health` | `200 { model, dimensions }` once the model is loaded; `503` while it loads (the image healthcheck uses this)                                                                                |
| `POST /embed` | Body `{ kind: 'passage' \| 'query', texts: string[] }` (at most `EMBED_MAX_TEXTS` = 64; each text is cut to 8,000 characters, past what the model reads) → `{ model, dimensions, vectors }` |

The model starts loading at boot; a failed load is logged and retried on the next request.

## Environment

| Variable                      | Default              | Meaning                                                                                           |
| ----------------------------- | -------------------- | ------------------------------------------------------------------------------------------------- |
| `PORT`                        | `3002`               | Listen port.                                                                                      |
| `EMBEDDINGS_HOST`             | `127.0.0.1`          | Listen address (`0.0.0.0` in the image).                                                          |
| `EMBEDDINGS_CACHE_DIR`        | `./data/model-cache` | Where weights are cached (the `notes_model_cache` volume in compose). Never downloaded per start. |
| `EMBEDDINGS_LOCAL_MODEL_PATH` | -                    | Directory with pre-seeded weights (`<dir>/Xenova/multilingual-e5-small/...`); no network.         |

Compose limits: `EMBEDDINGS_CPUS` (2), `EMBEDDINGS_MEM_LIMIT` (1g). The loaded model uses about 480 MB.

## Model weights

The weights (~120 MB) download from huggingface.co on the first start into `EMBEDDINGS_CACHE_DIR`; later starts load
them from the volume in under a second. To fetch them ahead of time:

```bash
docker compose exec embeddings node dist/cli.js download-model
```

On a host that cannot reach huggingface.co, copy the model folder (`config.json`, `tokenizer*.json`,
`onnx/model_quantized.onnx`) to `<dir>/Xenova/multilingual-e5-small/` and set `EMBEDDINGS_LOCAL_MODEL_PATH=<dir>`.

## Image

`packages/embeddings/Dockerfile`, bake target `embeddings`. Debian (`node:26-bookworm-slim`), not Alpine:
onnxruntime-node ships glibc-only binaries. CI (`e2e.yml`, "Smoke-test the embeddings image") starts it on its own and
embeds two texts, because the E2E stack runs with fake embeddings.
