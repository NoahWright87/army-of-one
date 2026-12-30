# Writing things down

The code says what happens. Write down **why**, when a good reader wouldn't guess it, **next to the
code**. If it's obvious, write nothing.

- **No numbers from the game in docs, and no measurements.** The first are in `tuning.ts`; the second
  belong in the pull request they were made for.
- **No decision log, no numbered decisions, no phase labels.** Numbers collide between branches, and a copy
  of the code in prose drifts until it's wrong.
- **Need shorthand? Link by name:** `// REMEMBER: agents/no-nazis.md`. A test checks that the links work.
- A page in `agents/` earns its place if it saves the next agent a mistake or a long search. One topic
  each, short. Fix or delete what's wrong instead of adding a correction below it.
- `AGENTS.md` is loaded in every session, so it stays short: rules for everyone, and links.
- **Plans live in GitHub issues,** complete enough to start from. Small things without one get a line in
  `todos/README.md`. Don't keep the same plan in both.

**Old numbers.** Old commits and closed issues mention decisions like D282 or Q73, and phases. To look one up:
`git log --oneline -- docs/DECISIONS.md`, then `git show <the commit before it was deleted>:docs/DECISIONS.md`.
