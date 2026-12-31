# Trying things out

Everything is a link. Dev tools need a dev build or `?dev=1`.

| Link | What |
|---|---|
| `/` | the HQ (a first visit goes to boot camp; clear `aoo:bt:sent` in localStorage to be new again) |
| `?mission=<id>&go=1` | straight into a mission: `mission-03` (Breach), `mission-04`, `mission-05`, `normandy`, `omaha`, `pegasus`, `boot-camp`, `suburb`… |
| `?mission=sniper-range&go=1` | long shots, hills and cliffs; every deployment starts afresh |
| `…&new=1` / `&enemies=0` | start fresh / no enemies |
| `?mission=gen-<seed>` | a random level |
| `?scene=map` | the WW2 campaign's map, and the skirmishes |
| `?scene=campaign`, `?scene=world&seed=N` | the random campaign, the map generator |
| `?scene=editor` | the map editor (`&open=boot-camp`) |
| `?scene=arena` | AI against AI, or you |
| `?scene=weapons` | every weapon, its numbers changed live |
| `?scene=soldier-lab`, `?scene=textlab`, `?scene=gallery` | 3D soldier, words in the world, every sprite |
| `?dev=1&autoplay=breach-slow,breach-win&fast=1` | scripted lives; names in `src/app/autoplay-lives.ts` |
| `?stress=100` | an army of echoes |
| `#replay=…` | watch a shared run |

**Keys:** `` ` `` debug overlay, `F2` all settings, `K` die, `[` `]` slower and faster, `X` step out.
**Console:** `__aoo.autoplay('…')`, `__aoo.kill()`, `__aoo.checkDrift()` (does the replay still match?).

**Without a browser:**

```
npm run sim -- --list                 # scripted battles; --scenario rescue|economy|pacing
npm run arena -- --stats              # who wins which fight; --ab compares two AIs
npm run gen -- --seed N               # print a generated level
npm run bench -- --echoes 25,100,400  # speed
npm run check:art                     # is the art to spec?
```

For a phone in Playwright, use `devices['iPhone 13']`: touch controls and auto-aim are the default there.
