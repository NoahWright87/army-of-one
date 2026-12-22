# PHASE27 — Classes and loadouts

Issue #83, rulings [D227]–[D232]. The spawn picker's pile of specialists becomes six classes, each
with a loadout picked before the campaign: weapon, sidearm (if the weapon needs one), armor, gear.

## Tasks

- [x] Data: classes, weapons, armor, gear, who may take what (`src/content/loadouts.ts`), what it
      does (`tuning.loadout`), and the not-yet-built equipment as `PLANNED_EQUIPMENT`.
- [x] A loadout is a role id (`KitId`), so recordings, saves, the tape and co-op carry it.
- [x] Magazines and reloading for every gun on foot (`tuning.magazine`).
- [x] Frag grenades as gear: own button and cooldown.
- [x] Loadout screen (`src/ui/loadout/`), from the campaign map and the HQ's gun rack.
- [x] Loadouts fixed at the campaign's first attack; old campaigns convert.
- [x] Spawn picker, reserves and HQ rack: six classes and the vehicles.
- [x] Tech points no longer buy anything (hidden, still counted).
- [ ] Follow-ups: everything in `PLANNED_EQUIPMENT`, campaign upgrades ([D230]), the owner's gear
      matrix ([Q77]), balance.

## Notes from implementation

- **Loadout = role id.** `kit:recon/sniper/pistol/ghillie/binoculars+boots` is a `RoleId`. Use
  `baseRole(id)` for how it behaves (its weapon's built-in role), `lookRole(id)` for how it
  looks, `hasGear(id, gear)` for equipment, `roleDef(id)` for name and cost. Tables are keyed by
  `BaseRoleId`, so the compiler points out a place that forgot. Never compare `roleId === 'gunner'`.
- **Two checks.** `isRoleId` accepts any well-formed kit, so an old recording still plays after the
  gear matrix changes. `isDeployable` / `isLegalKit` is for new soldiers; `legalLoadout` fixes a
  pick. Co-op swaps an illegal kit for the free class.
- **The roster is on the map** (`map.roles`): six kits + vehicles. A map without kits in its roles
  (basic training, tests, `?autoplay=`, `?stress=`) lists the built-in roles as before. Enemies,
  the editor and the arena still use built-in roles.
- **Reserves are counted by class** (`rosterKey`), so an old save's Riflemen and Grenadiers become
  Infantry.
- **Magazines** fill up by themselves after a pause, so nobody has to learn the reload key. Echoes
  replay recorded shots and don't count rounds; a resumed soldier starts with a full magazine.
  `CLASSIC_TUNING` in the sim tests has them off.
- **Pistol: 12 rounds.** With 10, basic training's Shield station (R4) took three lives, not two.
- **Rifle: 30 rounds.** It fires ~7 a second; the pacing bots (8 seed/difficulty pairs, first
  level, 30 lives) won 3 before magazines, 1 with 10 rounds. With 30 they win the same 3.
- **Not separate picks any more:** the Grenadier (frag gear) and the Scout (binoculars, boots).
  The roles still exist for enemies, old recordings and training.
