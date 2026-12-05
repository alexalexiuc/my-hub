#!/usr/bin/env node
import { createDb } from './db';
import { createEmbeddingProvider } from './embeddings';
import { notesEnv } from './config/env';
import { createNotesRuntime } from './service';

const USAGE = `Usage: notes-cli <command> [userId]

  reindex <userId>    rebuild the search index from the user's Markdown files (re-embeds everything)
  purge <userId>      DELETE the user's notes directory and index rows

User ids are the folder names under NOTES_ROOT. Reads NOTES_DATABASE_URL, NOTES_ROOT, EMBEDDINGS_PROVIDER and
EMBEDDINGS_URL from the environment. The model's own CLI (download-model) is in packages/embeddings.`;

async function main() {
  const [command, userId] = process.argv.slice(2);
  if (!command || !userId || !['reindex', 'purge'].includes(command)) throw new Error(USAGE);

  const db = await createDb({ connectionString: notesEnv.NOTES_DATABASE_URL });
  const runtime = await createNotesRuntime({
    db,
    embedder: createEmbeddingProvider(),
    root: notesEnv.NOTES_ROOT,
  });
  try {
    const notes = runtime.forUser(userId);
    if (command === 'reindex') {
      await runtime.embedder.ready();
      process.stdout.write(`${JSON.stringify(await notes.reindex({ full: true }))}\n`);
    } else {
      await notes.deleteAll();
      process.stdout.write(`purged notes of ${userId}\n`);
    }
  } finally {
    await runtime.close();
  }
}

main().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
