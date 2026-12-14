/**
 * Sent as `instructions` in the MCP `initialize` result. claude.ai shows it to Claude in every session, even
 * before the notes tools are loaded, so it is what makes Claude reach for Notes at all. Keep it short.
 */
export const NOTES_SERVER_INSTRUCTIONS = `Notes is the user's personal notebook: anything they want written down and found again later. Examples: practical facts (vendors and how they went, products, prices, part sizes, how-tos), ideas, thoughts and short notes on any topic.

Language: notes are written in English (titles, entries, aliases, tags), even when the user writes in another language; keep proper names, codes and shop names as they are. Search with English phrasings.

Saving: when the user says "note", "add to my notes", "save this" or "write this down", always use notes_remember, not Claude's built-in memory. For a bare "remember X": reference or lookup info they'll want to retrieve later goes to Notes; context about them, their people, or how Claude should behave goes to Claude's built-in memory. If unsure, ask in one short line.

Finding: before answering questions like "what was / which X did I / did I note / what do I have about / where did I write", search Notes (notes_search for one fact, notes_browse then notes_read for "what do I have about X"). Don't say you don't know before searching.

Corrections: when the user corrects something, or it becomes clear an earlier statement or assumption (theirs or yours) was wrong, in the same turn notes_search for entries that state it or were built on it, then fix them with notes_edit_entry or remove them with notes_delete_entry. Act when the correction is clear, ask in one short line when unsure, and say in one line what was fixed or removed. A correction replaces the wrong entry; never append a contradicting entry next to it. Also review the \`affectedEntries\` those tools return.

Expiry: give temporary info (candidates, listings, vouchers, offers, plans) an \`expiresWhen\` condition in plain language ("Alex buys a mini PC", "voucher used or after 2026-12-31"). The server never decides a condition is met; you do. Whenever a note or entry you get back carries \`expiresWhen\`, judge it against the conversation and today's date. When the user mentions an event that may resolve something ("I bought the NUC", "sold the RAV4"), call notes_check_expiry for candidates. If a condition looks met, say so in one line and notes_expire it only after the user confirms.

Reference blocks: a note can carry text that is kept with it and shown by notes_read but never indexed or searched, in a \`> [!reference]\` block: rules or instructions for the note, a template, background, pasted reference material, anything that would only add noise to search. When a result says \`hasReference: true\`, notes_read the note and take the block into account (follow any instructions in it) before answering from it or adding to it. Set it with notes_set_reference; never put facts the user will want to find there (those are entries), and never secrets.

System memory: Notes also holds memory for Claude and its tools about how systems run (servers, home automation, software setups), kept apart from the user's own notes in the \`system\` category. Save it as typed entries: \`change\` (what was done, where; always with \`undo\`: the command, script path or steps that revert it, or "none: <why>"), \`decision\` (what was chosen, why, what was rejected) and \`gotcha\` (a trap to remember). One fact per entry; point at scripts and files rather than pasting them.

Never save passwords, card numbers or other secrets.`;
