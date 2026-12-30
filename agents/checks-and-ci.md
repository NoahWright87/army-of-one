# Checks, pull requests, deploys

Before pushing, `npm run lint && npm run lint:purity && npm run test && npm run build` must pass. CI runs
the same four. The tests take a few minutes; two shards at once are quicker:
`npx vitest run --shard=1/2` and `--shard=2/2`.

**Tests**
- Sim, timeline and save code gets tests. Best is a small story: "one dies at the turret, the next
  destroys it, now the first ends in an O".
- Keep screens thin: put the logic in a plain function and test that. Look at the rest in a browser.
- Never skip a test to get green. If one contradicts a newer ruling from the owner, the test is wrong,
  not the game: say so.
- Don't test that a fight can be won. → [player-first](player-first.md)

**Pull requests**
- Several agents work at once. Keep changes to shared files small, and commits focused.
- Every PR gets a preview on GitHub Pages. Give the owner the full link, straight to the thing to
  try (`…?mission=boot-camp&go=1&new=1`), not Netlify's. HQ → **BUILD** sign shows which build it is.
- Co-op previews and the one-time account setup are in the README.
- `main` deploys to production by itself.
