import { EMBEDDINGS_PORT_DEFAULT } from '@my-hub/shared/constants';
import { getEnvVar } from '@my-hub/shared/utils';

/** Environment for the notes store. All keys are optional here; callers fail fast when a required one is missing. */
export const notesEnv = {
  /** Postgres (with pgvector, pg_trgm, unaccent) holding the disposable search index. */
  get NOTES_DATABASE_URL() {
    return getEnvVar('NOTES_DATABASE_URL');
  },
  /** True when NOTES_DATABASE_URL is set; servers that host notes optionally check this before using it. */
  get notesConfigured() {
    return getEnvVar('NOTES_DATABASE_URL', '') !== '';
  },
  /** Directory holding one directory of Markdown files per user: `<NOTES_ROOT>/<userId>/`. */
  get NOTES_ROOT() {
    return getEnvVar('NOTES_ROOT', './data/notes');
  },
  /** `http` (the embeddings service, packages/embeddings) or `fake` (deterministic, tests only). */
  get EMBEDDINGS_PROVIDER() {
    return getEnvVar('EMBEDDINGS_PROVIDER', 'http');
  },
  /** Base URL of the embeddings service (`http://embeddings:3002` in Docker). */
  get EMBEDDINGS_URL() {
    return getEnvVar('EMBEDDINGS_URL', `http://127.0.0.1:${EMBEDDINGS_PORT_DEFAULT}`);
  },
};
