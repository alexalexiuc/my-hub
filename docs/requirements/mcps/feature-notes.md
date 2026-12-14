# Notes

| Status | in-progress                                                                                         |
| ------ | --------------------------------------------------------------------------------------------------- |
| Code   | `packages/notes`, `packages/mcp-server/src/notes`, `packages/notes-bench`, `docs/notes-mcp-spec.md` |

Full design, benchmarks and rejected alternatives: [`docs/notes-mcp-spec.md`](../../notes-mcp-spec.md).

## Why

Small practical facts get lost: which plumber was good, what a part's size was, what a product cost and
whether it was worth it, an idea from last week. Claude's built-in memory is about the user and how Claude
should behave, not a searchable notebook, and it doesn't find "that dryer voucher" from a vague, misspelled
question. Notes is a notebook Claude writes and searches from claude.ai on the phone, kept in plain files the
user owns.

## What it is

Markdown notes (one per subject, dated entries) per user, a rebuildable search index, and MCP tools to
remember, search, browse, read, edit, merge, move and expire. The Hub has no notes UI.

## Goals and non-goals

- **Goal:** vague, misspelled or differently worded questions find the right note.
- **Goal:** the files are the truth. They stay readable and editable in any editor (Obsidian), and the index
  can always be rebuilt from them.
- **Goal:** notes stay correct. A correction replaces the wrong entry; it is not added next to it.
- **Non-goal:** saving silently. Claude offers to save unless asked.
- **Non-goal:** secrets (passwords, card numbers).

## Decisions

- **Files plus a disposable Postgres index** (full text, trigram, vectors fused with RRF). One database gives
  hybrid ranking in one place; a schema or model change just rebuilds the index.
- **Embeddings run locally** (multilingual-e5-small), free and private, in their own `embeddings` service
  (`packages/embeddings`, internal HTTP API) so the model never shares a process with the other MCP servers. _Rejected:_
  OpenAI embeddings (notes leave the server), Qdrant (a second database for no gain at this size), an
  off-the-shelf memory MCP (no auth, or generic engines).
- **Claude expands the query,** passing up to five phrasings; it is better at that than anything the server
  could do.
- **Notes are written in English,** with proper names kept, so full-text search can stem and drop stopwords.
  The user talks to Claude in English most of the time; asking for RO/RU aliases and translated queries on
  every note forced two extra languages into each save and felt like overhead. _Revisit_ if search misses
  Romanian or Russian questions in practice (the vector leg is multilingual, full text is not).
- **Exact subject match only when remembering.** A note is reused only when its title or an alias equals the
  subject; otherwise a new, unreviewed note is made. Duplicates are merged only when the user asks.
- **Expiry conditions are free text that Claude judges** ("until Alex buys a mini PC"). The server only finds
  candidates; Claude decides whether a condition is met and asks before expiring. _Rejected:_ a similarity
  threshold, which can't know whether "I picked up a Beelink" means "bought a mini PC".
- **Notes can carry a reference block that is stored but not indexed** (`> [!reference]` callout at the top of
  the file, set with `notes_set_reference`). Some text belongs with a note and must be seen when it is opened,
  but would only add noise to search: rules or instructions (how leave pay is calculated, how to log entries),
  templates, background, pasted reference material. Embedded, it would answer every query about the topic
  instead of the facts. It is in the file and backups and shown first by `notes_read`, labelled as context rather
  than saved facts, and search hits flag the note so Claude reads it. An Obsidian callout keeps it readable and needs
  no closing marker. _Rejected:_ a heading section (unclear end), a code fence (renders as code), a frontmatter
  key (multi-line YAML), a sidecar file (two files per note), a `notes_remember` parameter (remember saves one
  fact per call).
- **The server sends instructions on connect** (Notes vs built-in memory, search before answering, no
  secrets), so the behaviour holds before any tool is loaded.
- **Notes also hold Claude's system memory, kept apart from personal notes.** Changes, decisions and gotchas about
  servers and setups go in the `system` category as `change` / `decision` / `gotcha` entries, so the user's own
  notebook stays a notebook. Rejected: a separate store (a second search surface to keep in sync) and tags only
  (mixed in with personal categories when browsing).
- **The rollback lives in the entry text as `Undo: …`, not in a hidden field,** so search finds it ("how do I undo
  X") and it survives hand edits. It points at a script or command rather than pasting it.

## Rules

| ID   | Rule                                                                         | Why                                                                         |
| ---- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| R-01 | Edits change single lines; an untouched file round-trips byte for byte.      | Hand edits and git diffs of the files must stay clean.                      |
| R-02 | Two notes never share a title or alias.                                      | Exact-match remember would write to the wrong note.                         |
| R-03 | Entry ids are stable (kept through edits, moves and merges where possible).  | Entries cite each other (`basedOn`); a correction finds what depends on it. |
| R-04 | Expired items stay in the file, hidden from search unless asked.             | History is kept; only current facts get in the way of answers.              |
| R-05 | Notes are backed up daily to S3; the index is not.                           | The files are the only thing that can't be rebuilt.                         |
| R-06 | A note's reference block is never indexed (no full-text, trigram or vector). | Text kept out of search on purpose would crowd the facts out of results.    |
| R-07 | A `change` entry always carries an `Undo:` clause, on create and on edit.    | A change saved without its rollback is the one you can't revert later.      |

## Open questions

- [ ] Could Notes replace the simpler domains? Several features exist only because there was no notebook.
      Calories and Finances stay (complex data and maths). Travel could become notes; Vacation maybe, as a
      note whose rules are not embedded plus lines of taken leave. The part excluded from embedding now exists
      (reference blocks); what is still missing is everything else a domain gives (calculations, a Hub view).
      Not planned; recorded 2026-12-02.
- [ ] HNSW index once there are ~20k entries? The vector leg is a sequential scan today.
- [ ] RRF `k`, per-leg weights and a minimum-similarity cut-off, once real score distributions are known.
