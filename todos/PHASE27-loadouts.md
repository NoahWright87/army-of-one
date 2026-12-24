# PHASE27 — Classes and loadouts

Issue #83, rulings [D227]–[D237]. The spawn picker's pile of specialists becomes six classes, each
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
- [x] Flamethrower and Molotovs ([D234]); eight guns that are a basic gun with other numbers
      ([D233]); reload lines ([D235]); Loadouts buttons on the HQ's signs ([D236]).
- [x] Vehicle loadouts: Soldiers / Vehicles tabs, body and weapon ([D239]).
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
  replay recorded shots and never stop to reload; a resumed soldier starts with a full magazine.
  `CLASSIC_TUNING` in the sim tests has them off.
- **New guns are variants** (`tuning.loadout.variants`, read through `src/content/gun-stats.ts`).
  The gun kind in the sim, recordings and drawing stays the basic one; the kit says which variant
  it is, so echoes fire the same bullets. To add one: an entry in `WEAPONS` or `SIDEARMS` with
  `variant`, its numbers, its strings, and a row in `armor.pierce` if it pierces. They use the
  basic gun's icon and figure until there's art.
- **`reloading` events** are for the chatter. Echoes count their recorded shots (`countEchoRound`)
  only to know when to say it. The Bazooka, Mortar and Flamethrower have no magazine and say nothing.
- **Pistol: 12 rounds.** With 10, basic training's Shield station (R4) took three lives, not two.
- **Rifle: 30 rounds.** It fires ~7 a second; the pacing bots (8 seed/difficulty pairs, first
  level, 30 lives) won 3 before magazines, 1 with 10 rounds. With 30 they win the same 3.
- **Not separate picks any more:** the Grenadier (frag gear) and the Scout (binoculars, boots).
  The roles still exist for enemies, old recordings and training.
- **Weapon lab** ([D238]): `?scene=weapons`. Metres and degrees on screen, the tuning's own units in
  the JSON. Variants still share bullet speed, loudness and set-up with their basic gun; the panel
  lists those numbers apart. Class prices (`loadouts.ts`) aren't in it.
- **Vehicle loadouts** ([D239]) are role ids as well: `kit:tank/lightCannon/light`. `parseRig` reads
  them (`parseKit` is for soldiers only and says null); `vehicleOf(id)` is the vehicle, plain or
  fitted, so never compare `roleId === 'tank'`. Drive numbers come from `driveOf`, the cannon's from
  `shellStats`. Each vehicle's start loadout plays exactly like the plain `truck` / `tank` /
  `sidecar`, which maps, enemies and old recordings still use. A seventh thing to drive: `VEHICLES`,
  its role in `roles.ts` and its row in `tuning.loadout.vehicles.bodies`.
