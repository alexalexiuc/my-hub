import { EMBEDDINGS_PORT_DEFAULT } from '@my-hub/shared/constants';
import { getEnvVar } from '@my-hub/shared/utils';

/** Environment for the embeddings service. All keys are optional. */
export const embeddingsEnv = {
  get PORT() {
    return Number(getEnvVar('PORT', String(EMBEDDINGS_PORT_DEFAULT)));
  },
  /** `0.0.0.0` in Docker (reachable on the internal network only: no published port). */
  get HOST() {
    return getEnvVar('EMBEDDINGS_HOST', '127.0.0.1');
  },
  /** Where Transformers.js caches model weights (mount a volume; never download on every start). */
  get EMBEDDINGS_CACHE_DIR() {
    return getEnvVar('EMBEDDINGS_CACHE_DIR', './data/model-cache');
  },
  /** Directory with pre-seeded model weights (`<dir>/<model id>/...`). When set, no network access is needed. */
  get EMBEDDINGS_LOCAL_MODEL_PATH() {
    return getEnvVar('EMBEDDINGS_LOCAL_MODEL_PATH', '');
  },
};
