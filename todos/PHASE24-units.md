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
- [ ] SMG miniature sculpt (brief in `src/content/miniatures.ts`; then add `smg` to
      `INFANTRY_ROLES` and drop the borrowed Rifleman layers in `src/render/pilot-miniatures.ts`).
- [ ] Playtest: pacing sim (`npm run sim -- --scenario pacing`) and the dev arena (rifle vs SMG,
      Shotgunner rushes, sprint-throws).

## 24-b Step out ([D181]): do this next, it unlocks the setup roles

- [ ] An input + HUD button ("Step out"), keyboard key TBD, touch button.
- [ ] Ends the soldier's recording like a death, but the lane ends in a new **stepped-out O**
      (own look) that is resumable without a rescue.
- [ ] Before resume: the soldier is out of the fight (not targetable), like a dead, not-yet-resumed soldier.
      After resume: normal (stray fire can hit them).
- [ ] Flow: stepping out opens the in-world respawn like a death (no death slow-mo).
- [ ] Naive-player test: deploy, step out, resume at the next respawn, carry on.

## 24-c Scout ([D182])

- [ ] Role: low HP, tiny damage, fast, long sight; `concealmentPierce` 0.5 ([D188]; the Sniper
      0.2).
- [ ] Team-wide reveal: enemies the Scout sees are visible to (and targetable by auto-aim of)
      every soldier.

## 24-d Engineer and hidden mines ([D183])

- [ ] Mines hidden for everyone until you're about to trigger one (a short warning radius).
- [ ] The Engineer reveals mines it can see, for the whole team.
- [ ] Sandbags: place a cover piece (recorded action); recharges like a reload ([D189]).

## 24-e Mortar team and Medic ([D184], [D185])

- [ ] Mortar: weak pistol on the move, slow, low HP; deploy like the MG; set up: long look reach
      and lobbed shells that clear cover (reuse the grenade arc), with a minimum range ([D190]).
- [ ] Medic: weak gun; nearby soldiers, the Medic included, regen faster (`soldier.regen` × an
      aura); its own base regen a bit lower ([D191]). No revive.

## Later ([D186])

Sidecar bike, troop transport, aircraft + AA, boats. The Logistics officer is parked.

## Notes from implementation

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
