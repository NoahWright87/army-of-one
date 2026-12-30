# Writing things down

The code says what happens. Write down **why**, when a good reader wouldn't guess it, **next to the
code**. If it's obvious, write nothing.

- **No numbers from the game in docs.** They're in `tuning.ts` and they change.
- **No decision log, no numbered decisions, no phase labels.** Numbers collide between branches, and a copy
  of the code in prose drifts until it's wrong.
- **Need shorthand? Link by name:** `// REMEMBER: agents/no-nazis.md`. A test checks that the links work.
- A page in `agents/` earns its place if it saves the next agent a mistake or a long search. One topic
  each, short. Fix or delete what's wrong instead of adding a correction below it.
- `AGENTS.md` is loaded in every session, so it stays short: rules for everyone, and links.
- Plans are GitHub issues or a line in `todos/README.md`. Delete them when they're done.

**Old numbers.** Issues and old commits mention decisions like D282 or Q73, and phases. To look one up:
`git log --oneline -- docs/DECISIONS.md`, then `git show <the commit before it was deleted>:docs/DECISIONS.md`.
