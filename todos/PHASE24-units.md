# PHASE24: More units and stepping out

Owner session 2026-12. Rulings: [D178]–[D186] in `docs/DECISIONS.md`; open details in [Q72].

**Owns:** `src/content/roles.ts`, the role sections of `src/content/tuning.ts`, `src/sim/combat/`,
new role code under `src/sim/`, the role picker/loadout UI. Touch the timeline (`src/timeline/`)
only for 24-b.

## 24-a Rifle/SMG, Shotgunner, Grenadier (built)

- [x] Rifle fires slower (`rifle.cooldownSeconds` 0.22, was 0.15; `recoveryPerSecond` 0.15 so
      held fire still blooms) ([D178]).
- [x] SMG: new free role `smg`, gun `tuning.smg` (range 340, ~12 shots/s, more spread, bullets
      drop fast: `bullets.drag.smg`). Role icon, weapon icon, strings, AI profile (closes in), sound.
- [x] Shotgunner: 1.8× HP, 30 % armor; trigger cancels a sprint and fires that tick ([D179]).
- [x] Grenadier: throws while sprinting, range 560, fuse 1.4 s, throw speed 760 ([D180]).
- [x] Role hotkeys: 1–9, then 0 for the tenth role.
- [x] SMG miniature sculpt, with allied and enemy paint.
- [ ] Playtest: pacing sim (`npm run sim -- --scenario pacing`) and the dev arena (rifle vs SMG,
      Shotgunner rushes, sprint-throws).

## 24-b Step out ([D181]): do this next, it unlocks the setup roles

- [x] **X**, or **Step out** on the pause card (Esc / P / ⏸, so touch has it too and nobody
      taps it by accident mid-fight). `LiveRun.stepOut`, `GameController.stepOut`.
- [x] Ends the life like a death, alive: the segment's `endReason` is `'stepOut'` (saved by the
      codec), the lane ends in an O and is resumable without a rescue.
- [x] Before resume: the echo plays to its end and turns static (non-interactive: not
      targeted, [D181]). After resume: a normal soldier.
- [x] Flow: `attemptEnded` reason `'stepOut'` goes through the death beat to the in-world
      respawn view, without the KIA caption.
- [x] Headless test (`game.test.ts` "step out"): step out → O → resume → step out again; autoplay
      lives `west-stepout`, `resume-stepout`. Browser check: pause card + X, resume, no errors.
- [ ] The stepped-out O's own look on the timeline (it's drawn like a saved O today).
- [ ] Multiplayer (party) battles: not offered yet.

## 24-c Scout ([D182])

- [x] Role `scout` ($20): 0.55× HP, 1.3× speed, the pistol (its "tiny" gun), AI sight 1.6×,
      camera look reach 2.4× its pistol's range. Custom miniature and binoculars icon.
- [x] Concealment piercing: `tuning.concealment.pierce` (Sniper 0.2, Scout 0.5): visibility
      becomes 1 − (1 − v) × (1 − pierce) (`pierced`, `visibilityFrom`'s `pierce`). Applies to
      AI sight, auto-aim, the renderer's fade of hidden enemies and the minimap.
- [x] Team reveal: a side sees a target as well as its best observer among itself and its
      Scouts within `ai.sightRange × concealment.scoutRevealRange` of the target
      (`sideVisibility`, `perceivedVisibility`; enemy Scouts share with their side). Scouts
      that stepped out (static) or died don't count. Tests: `scout.test.ts`.
- [x] Tank lost its hotkey: solved by PHASE27 (six classes and three vehicles fit keys 1–9).
- [ ] Playtest the Scout as a decoy and spotter (arena, Compound).

## 24-d Engineer and hidden mines ([D183])

- [x] Mines hidden for everyone until you're about to trigger one (a short warning radius).
- [x] The Engineer reveals mines it can see, for the whole team.
- [x] Sandbags: place a cover piece (recorded action); recharges like a reload ([D189]).
- [x] Engineer miniature sculpt, with allied and enemy paint.

## 24-e Mortar team and Medic ([D184], [D185])

- [x] Mortar: weak pistol on the move, slow, low HP; deploy like the MG; set up: long look reach
      and lobbed shells that clear cover (reuse the grenade arc), with a minimum range ([D190]).
- [x] Medic: weak gun; nearby soldiers, the Medic included, regen faster (`soldier.regen` × an
      aura); its own base regen a bit lower ([D191]). No revive.
- [x] Mortar and Medic miniature sculpts, with allied and enemy paint.

## Later ([D186])

Troop transports, aircraft + AA, and boats. The Logistics officer is parked.

## Notes from implementation

- Scout, Engineer, Mortar, Medic and SMG use their own sculpts in the shared miniature atlas.
  Sidecar motorcycle, plane and patrol boat concept sprites are in `docs/art/concepts/`.

- [D187] supersedes the next two notes: basic training's squads no longer hold their posts and
  have no `skill` overrides. Its tests now assert the lesson with redeploys allowed: R1C (more
  guns go down from beside the wall than from the path), R4 (Shields clear the corner within 2
  lives), R6 (Grenadiers get the parapet man within 5 lives; 4 today, and the rifle half of the
  lesson is gone). A `hunt` helper walks toward a moving target. Revisit when retraining roles.
- 24-a: the Shotgunner buff made basic training's R4 (Shield vs the corridor Shotgunner, then the
  MG nest) unwinnable. It was already razor-thin: before this phase the scripted Shield finished
  on 5 HP. Fixed by level design ([D157]): the R4 MG nest squad has `skill: { aimError: 0.12,
  burstPauseSeconds: 1 }` (only the Shield fights it); the Shield now finishes on ~3.5 HP. Worth
  a real playtest: a newcomer won't play R4 as cleanly as the script.
- A weaker corridor Shotgunner was tried first, but no setting kept both R4 lessons ("a Rifleman
  dies to it", "the Shield beats it").
- Grenadiers now outrange the old "outranged" distance in `ai-react.test.ts`: the test starts its
  Grenadier further away.
- 24-d: the Engineer (`roles.ts`, an SMG, $25) holds sandbags after **Q** (`SoldierState.building`,
  reusing the swap delay; auto weapon, so the AI and scripts, keeps the gun). Fire builds
  (`src/sim/entities/sandbags.ts`): an axis-aligned wall in front, across the aim, if it fits
  (map, solids, other walls, soldiers); `tuning.engineer`. Walls live in `state.built`; cover
  code reads them through `allCover`/`standingCover`, movement through `dynamicBlockers`. Event
  `coverBuilt` → recorded action `build` → echoes build from where they stand (blocked =
  `echoDivergence`). The view's `builtCover` is drawn like map cover; the HUD weapon icon is
  `sandbags`, its cooldown the recharge.
- Hidden mines: `tuning.mine.hidden` / `warnRadius`; `MineEntity.spotted` is latched by
  `spotMines` (Engineers of ours, line of sight, `engineer.mineSightRange` × `ai.sightRange`);
  `MineView.hidden` is skipped by the renderer. `knownThings` (respawn map) only lists mines
  that went off while hiding is on.
- The scripted driver has a `build` step.
- 24-e: the Mortar (`roles.ts`, pistol) has 'deployed' as its own stance (`ownStance`,
  `tuning.mortar.setupSeconds`); set up, `gunOf` is null and `stepMortar` (`weapons.ts`) launches
  a shell: a `GrenadeEntity` with `mortar: true` (`throwGrenade(..., mortar)`) that ignores
  every obstacle, goes off on landing and uses `tuning.mortar`'s blast. The `throw` action and
  `grenadeThrown` carry `mortar`; echoes replay it. The live view's ring shows the landing point
  and reload; the HUD weapon is `mortar`; camera `setUp` 3.2.
- The Medic: `stepRegen` (`damage.ts`) checks for a same-team live Medic within
  `tuning.medic.auraRadius` (itself included): × `regenMultiplier`, × `delayMultiplier` wait;
  outside an aura a Medic regens × `ownRegenMultiplier`. Nothing is drawn for the aura yet.
- The scripted driver has a `lob` step.

- Arena AI: the radar and the walk-to-the-middle are gone; both squads patrol `ARENA_RALLY` (an X of
  9 points), each soldier starting at a random one on its own half. Shared AI fixes found there:
  a soldier settling into a stance (Sniper going prone) stays engaged and keeps its target in sight
  until its first shot (`ai.setupShotSeconds`); the wounded flag clears once health is back above
  the retreat line + `ai.woundedRecoverMargin`, so survivors patrol again. Sniper mirrors still draw
  sometimes (both prone, both hidden), as do Scout fights.
- Campaign: a new campaign starts with 1 tech point (`campaign.techStart`), enough to buy the SMG
  (tech 1) or save. The PHASE24 roles had no tech cost, so they could never be bought; now
  scout/engineer/medic 2, mortar 3 (`campaign.roleTech`), and a test checks every locked role has a cost.

- The sidecar motorcycle is playable under [D186]. It uses the existing ally and enemy concept
  sprites, vehicle driving and tire marks, and an MG limited to the forward arc. The role costs
  $65 to deploy and 1 tech point to unlock in campaign.
