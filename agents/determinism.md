# The sim is deterministic

The same start, inputs and recordings must give the same battle, tick for tick. Echoes, replays,
rewinding, share links and co-op all rest on it. One stray `Math.random()` and a soldier you saved is
dead next time for no reason.

- **Time is a whole number of ticks** (`src/sim/core/time.ts`). Never add up seconds as fractions.
- **Pure modules** (`src/sim`, `src/timeline`, `src/persistence`, `src/contracts`, `src/content`) can't
  touch Phaser, the DOM, `Date.now()` or `performance.now()`. ESLint checks. They run in Node, in a
  worker, and one day perhaps under a 3D renderer.
- **Record outcomes, don't roll them again.** A recording says "fired from here at this angle".
- **Chance is a hash, not a stream.** Whether cover stops a shot is worked out from who, when and which
  cover. With a shared random stream, one extra shot would reshuffle every roll after it.
- **Go through things in id order.** Never let the order of a `Set` or `Map` decide an outcome.
- **On-schedule echoes push but aren't pushed.** Otherwise standing near one would change its history.
- **Chatter, sounds and looks aren't recorded,** and must never feed back into the sim.

## Things that break old saves and replays

- A changed map layout: raise `MapDef.rev`, and saves from the old one are dropped instead of
  replayed wrong.
- Editor maps only exist on the main thread: the resolve worker can't see them.
- A generated map is its seed **plus** the generator and blocks of that build.

Give anything risky a test that runs it twice and compares world hashes.
