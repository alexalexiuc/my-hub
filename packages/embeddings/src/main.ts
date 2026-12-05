import { logger } from '@my-hub/shared/utils';
import { embeddingsEnv } from './config/env';
import { createE5Provider } from './index';
import { createEmbeddingsServer } from './server';

const server = createEmbeddingsServer(createE5Provider());
const { PORT, HOST } = embeddingsEnv;
server.listen(PORT, HOST, () => logger.info(`[embeddings] listening on ${HOST}:${PORT}`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  });
}
