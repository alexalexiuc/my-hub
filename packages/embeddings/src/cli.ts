#!/usr/bin/env node
import { createE5Provider } from './index';

const USAGE = `Usage: embeddings-cli download-model

  download-model   load the model once so its weights are cached in EMBEDDINGS_CACHE_DIR`;

async function main() {
  if (process.argv[2] !== 'download-model') throw new Error(USAGE);
  const embedder = createE5Provider();
  const t0 = Date.now();
  await embedder.ready();
  const [vector] = await embedder.embedQueries(['warmup']);
  process.stdout.write(`${embedder.model} ready in ${Date.now() - t0} ms (${vector?.length ?? 0} dims)\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
