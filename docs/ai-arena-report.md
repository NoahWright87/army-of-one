# Arena findings and AI proposal (2026-12)

What the improved dev arena shows about the enemy AI, what a squad-tactics prototype changes,
and what I recommend. Everything here is reproducible:

```
npm run arena -- --runs 30 --stats                # every scenario, the current AI
npm run arena -- --runs 30 --stats --tactics both # every scenario, the tactics prototype
npm run arena -- --ab --runs 20 --presets easy,normal,hard  # prototype vs current, same squads
```

AI against AI is not a player, so win rates are a proxy. The behaviour numbers (what soldiers do
once in contact, how close they stand) are the more direct read on "does it look smart".
30 fights per scenario gives roughly ±9 % on a win rate; differences smaller than that are noise.

## What's new in the arena

- **Terrain** (one menu, mirrored so both halves match): open, 🌳 woods (bushes + boulders),
  🧱 rubble (lots of mixed low cover), 〰️ trenches, 🏘️ town (buildings with doors, windows and
  roofs), 🏢 indoors (one big building of rooms). Roofs are drawn see-through in the arena so you
  can watch fights inside.
- **Large field** (2600 × 1600, about 2.6× the ground) for long sight lines and room to flank.
- **💣 Minefield** per half (only the blue side sets mines off: the map's mines are the enemy's).
  Hidden mines are drawn in the arena so you can see the trap.
- **⛺ Dig in** per side: holds its ground behind a sandbag line in front of its start. For
  "attack into a position" tests (a minefield, an MG nest).
- **🧠 tactics** per side: the AI prototype below (off = the current AI).
- **🧪 Scenario** menu: 34 set-ups where one side *should* win (your list plus a few more); the
  ×20 batch button shows ✓/✗ against the expectation.
- `npm run arena` plays them all headless (about 3 minutes) with per-side stats.
- Fixed: the arena page opened two overlapping setup panels (and ran two auto-repeat timers).

## What the current AI does (baseline)

From `npm run arena -- --stats`, current AI on both sides:

- **It retreats a lot.** Once a foe is known, soldiers spend 20–45 % of their time retreating
  (5 v 5 riflemen: 23 %; the outnumbered side of 4 v 5: 44 %). Retreats sprint, and sprinting
  can't fire. Causes, in `brain.ts`: the "shaken" rule (visible threat ÷ nearby friends' threat
  over its bravery) fires constantly once friends are spread out; "outranged → fall back" sends
  Snipers/MGs away from their posts; "outnumbered → flee" counts heads.
- **It huddles.** In contact, a squadmate is within 1.5 m 30–40 % of the time in even fights, and
  60–95 % for the winning side as it pushes in. The main cause is *protect*: every squadmate
  near a hit soldier runs to the same point 55 units in front of it (15–30 % of all contact
  time). Wounded soldiers also retreat to the same "behind the nearest friends" spot.
- **Vehicles flee from riflemen.** "Outnumbered" counts heads, so a Tank alone sees 1 v 8 and
  retreats 67–80 % of the time (it still wins, but drives away from the fight). The **Gun truck
  loses to 4 riflemen in 100 % of fights**, retreating 83 % of the time.
- **Close-range roles plink at the edge of their reach.** A Shotgunner engages as soon as its
  target is within 95 % of its range (where its pellets are weakest), standing in the open.
- **Grenadiers and Mortars only fire at what they can see**, so cover they could lob over
  protects the enemy anyway. Grenadiers never throw on the run ([D180] allows it). The Mortar's
  AI thinks its range is its pistol's.
- **Nobody avoids mines**, even ones an Engineer has spotted, so an Engineer doesn't help an AI
  squad cross a minefield.
- **Difficulty barely shows AI vs AI**: Hard beats Normal only ~55–60 % with 5 riflemen each
  (Normal beats Easy ~70–80 %). Hard's edge is aim and reactions; it doesn't *play* differently.

## The prototype: `tuning.ai.tactics`

Built in `src/sim/ai/tactics.ts` plus switches in `brain.ts`, behind `tuning.ai.tactics.enabled`
(**false**: the campaign plays exactly as before; a test checks that). Per-difficulty knobs are
in `difficulty.ts`.

| Knob | What it does |
| --- | --- |
| `hunker` | Behind cover, a scare doesn't move it (it just stops advancing). In the open, a scare sends it to nearby cover rather than away. Outranged but covered, it stays and fires back. It withdraws walking and firing unless badly hurt or blind. **Anchors** (Sniper, MG, Mortar) keep firing from their spot until below `anchorRetreatHp` (an MG still digs in first, to mount). Indoors, anchors move like everyone else. |
| `spacing` (m) | In a fight, soldiers drift apart from squadmates closer than this, fan out into lanes when advancing, and form a line (not a pile) when covering a hit squadmate. Off indoors (no room; it shoved them through doorways). |
| `flank` | × each role's new `flank` keenness (Shotgun 1, SMG 0.7, Scout 0.6, Grenadier 0.5, Rifle 0.4, …). Flankers approach a point swung up to ~75° off the squad's line of advance, to the side they're already on. Close-range roles (keenness ≥ 0.7) don't stop at the edge of their reach: they sprint in and fire when close (the trigger ends the sprint, [D179]). |
| `coverHops` | Advancing, it moves cover to cover (spots beside cover or walls, hidden from the target) instead of walking straight in. |
| `coordinate` | Riflemen etc. advance in a screening Shield's lee; Medics stay just behind the most hurt squadmate, inside the aura, on the far side from the threat; anchors hold on overwatch while squadmates fight and change their minds 3× less often. |
| `threatNumbers` | Rush/flee ([D137]) weighs role `threat`, not heads: a Tank is a squad, a Medic isn't. |
| `lobUnseen` | Grenadiers and Mortars lob at where a foe was last seen (≤ 3 s ago, a squadmate's sighting counts), if no wall is in the way (grenades bounce off walls; shells fly over). Grenadiers throw on the run. The Mortar fights at its tube's range. |
| `avoidMines` | Steers round mines an Engineer has spotted (not the last-moment warning: that's for a person), and runs from armed ones. |

## Results

### Scenarios: current AI vs tactics (both sides), 30 fights each

| Scenario | Current AI (L / R / draw) | Tactics (L / R / draw) |
| --- | --- | --- |
| mirror | ✓ 53 / 47 / 0 | ✓ 47 / 50 / 3 |
| mirror-mixed-town | ✓ 47 / 30 / 23 | ✓ 40 / 43 / 17 |
| hard-vs-normal | ✗ 60 / 40 / 0 | ✗ 53 / 47 / 0 |
| normal-vs-easy | ✓ 67 / 33 / 0 | ✓ 83 / 17 / 0 |
| blob-vs-one | ✓ 100 / 0 / 0 | ✓ 100 / 0 / 0 |
| medics-not-invincible | ✓ 0 / 100 / 0 | ✓ 0 / 100 / 0 |
| medic-baseline | ✓ 3 / 97 / 0 | ✓ 10 / 90 / 0 |
| snipers-open | ✗ 63 / 0 / 37 | ✗ 47 / 0 / 53 |
| snipers-town | ✗ 73 / 17 / 10 | ✗ 27 / 7 / 67 |
| snipers-indoors | ✗ 37 / 40 / 23 | ✗ 7 / 30 / 63 |
| snipers-open-small | ✓ 0 / 100 / 0 | ✓ 0 / 80 / 20 |
| shotgun-vs-rifle-indoors | ✗ 30 / 67 / 3 | ✓ 87 / 13 / 0 |
| shotgun-vs-rifle-open | ✓ 10 / 90 / 0 | ✓ 27 / 70 / 3 |
| tank-vs-rifles | ✓ 100 / 0 / 0 | ✓ 97 / 0 / 3 |
| tank-vs-bazookas | ✗ 70 / 27 / 3 | ✗ 53 / 27 / 20 |
| bazookas-vs-rifles | ✓ 13 / 87 / 0 | ✓ 13 / 87 / 0 |
| truck-vs-rifles | ✗ 0 / 100 / 0 | ✗ 0 / 100 / 0 |
| mixed-vs-rifles | ✗ 20 / 80 / 0 | ✗ 40 / 60 / 0 |
| mixed-vs-shotguns | ✗ 53 / 40 / 7 | ✗ 23 / 60 / 17 |
| mixed-vs-mgs | ✗ 0 / 90 / 10 | ✗ 17 / 17 / 67 |
| grenadiers-open | ✓ 7 / 93 / 0 | ✓ 27 / 70 / 3 |
| grenadiers-trenches | ✓ 100 / 0 / 0 | ✓ 97 / 3 / 0 |
| mortars-trenches | ✓ 70 / 17 / 13 | ✓ 100 / 0 / 0 |
| mg-dug-in | ✓ 30 / 0 / 70 | ✓ 27 / 3 / 70 |
| shield-wall | ✗ 33 / 63 / 3 | ✗ 40 / 57 / 3 |
| scout-fog | ✗ 57 / 30 / 13 | ✓ 67 / 33 / 0 |
| scout-clear | ✓ 43 / 50 / 7 | ✓ 43 / 53 / 3 |
| mines-no-engineer | ✓ 7 / 20 / 73 | ✓ 27 / 3 / 70 |
| human-vs-hard | ✓ 97 / 3 / 0 | ✓ 93 / 7 / 0 |
| medic-helps | ✓ 20 / 80 / 0 | ✓ 37 / 63 / 0 |
| snipers-fog | ✓ 47 / 30 / 23 | ✓ 50 / 7 / 43 |
| grenadiers-rubble | ✓ 23 / 73 / 3 | ✗ 33 / 60 / 7 |
| mines-baseline | ✓ 73 / 0 / 27 | ✗ 37 / 10 / 53 |
| mines-engineer | ✗ 20 / 23 / 57 | ✗ 30 / 7 / 63 |
| **passed** | **21 / 34** | **21 / 34** |

Expectations are in `src/gen/arena-scenarios.ts` (L is the left/blue side). Big moves with tactics: Shotgunners indoors 30 → 87 %, Mortars in trenches 70 → 100 %, Scouts in fog 57 → 67 %, mixed vs riflemen 20 → 40 %, Medic helps 20 → 37 %. New failures are mostly more draws (soldiers holding cover): snipers in town/indoors, mines-baseline (73 → 37 % attacker wins, 53 % draws), grenadiers in rubble.

### Tactics AI vs current AI, same squads on both sides

1440 fights: 4 squad types × 6 grounds × 3 difficulties × 20 fights, each AI on each side half the time.
**Tactics won 673, current 634** (47 % vs 44 %, the rest draws): about even, which is the point:
it mostly changes *how* they fight, not how often they win.

| Split | Tactics – current (draws) |
| --- | --- |
| Easy | 217 – 219 (44) |
| Normal | 230 – 196 (54) |
| Hard | 226 – 219 (35) |
| 5 riflemen | 166 – 191 (3) |
| mixed squad | 155 – 135 (70) |
| shotguns + rifles | 204 – 143 (13) |
| support (MG, sniper, grenadier, medic, rifles) | 148 – 165 (47) |
| open (small + large) | 241 – 199 (40) |
| rubble | 104 – 117 (19) |
| town | 103 – 105 (32) |
| woods, fog | 108 – 110 (22) |
| indoors | 117 – 103 (20) |

Behaviour in contact (from `--stats`, share of time once a foe is known):

| | Current AI | Tactics |
| --- | --- | --- |
| Tank vs 8 riflemen: Tank retreating | 80 % | 0 % (engages 28 %) |
| 3 Snipers, large open field: Snipers holding / retreating | 36 % / 1 % | 69 % / 0 % |
| Mixed squads in town: retreating | 15–17 % | 9–10 % |
| Mixed squads in town: huddled (a squadmate within 1.5 m) | 29–33 % | 20–23 % |
| 5 v 5 riflemen: huddled | 32–37 % | 20–30 % |
| 5 v 5 riflemen: retreating | 23 % | 21–28 % |

The honest gap: **riflemen in the open still retreat about as much.** What's left is mostly
wounded soldiers falling back below `retreatHp` (to heal by regen, [D133]) and the outnumbered
side's flee rule, which the prototype only softens when there's cover nearby. On an open field
there isn't any. Lowering `retreatHp` per difficulty, or making a wounded soldier drop prone
instead, are the next knobs to try. Pure-rifle squads also lose a little: spacing spreads their
fire (below).

### What I learned tuning it

- **Spreading out costs firepower.** In this sim fights are won by concentrating fire (more guns
  on fewer targets). Against squads without explosives, every metre of spacing loses fights:
  2.5 m spacing turned an even match into ~40/60. It only pays against grenades, rockets,
  mortars and blind fire. So spacing is a *difficulty and feel* choice, not a free win. I set
  Normal to 1.5 m and Hard to 2.5 m.
- **Indoors is different.** Lanes, spacing pushes and anchors holding a room all hurt indoors;
  the prototype now turns them off under a roof. Indoors is also where the prototype's
  Shotgunners shine (4 v 4 against riflemen: 30 % → ~85 %).
- **Hunkering means fewer decisive attacks.** With tactics both sides draw more often (they sit
  behind cover and trade shots). For the campaign that's probably right for defenders, but an
  AI that has to *take* ground (the arena's attackers) gets more passive. If the enemy ever
  attacks in the campaign, it needs an "assault" order that switches hunkering down.
- **Single knobs interact.** Each knob alone was neutral; spacing + capping protectors together
  lost 70/30. Capping how many squadmates run to cover a hit soldier (the huddle's main cause)
  removes a strong counter-attack; I removed the cap and spread the protectors into a line
  instead.

## Recommendations

1. **Fix the clear bugs now, regardless of the rest** (small, low risk, each its own switch):
   rush/flee by threat (vehicles stop fleeing), the Mortar AI's range, Grenadiers throwing on the
   run. Then look at the **Gun truck** balance (it loses to 4 riflemen every time either way).
2. **Turn on `hunker` + anchors for every difficulty.** This is the "retreats frantically"
   complaint, and it barely changes win rates while making soldiers look like they're fighting
   from cover. Snipers and MGs stop running away.
3. **Make difficulty change behaviour, not just aim**:
   - *Easy*: hunker, but bunch up (no spacing), walk straight in (no flanking), no teamwork, no
     lobbing at unseen positions. Exploitable: a grenade into a cluster, a flank they don't
     cover.
   - *Normal*: 1.5 m spacing, some flanking (rifles rarely, shotguns usually), teamwork (Shield
     lee, Medics, overwatch), lobbing.
   - *Hard*: 2.5 m spacing, full flanking with cover hops; plus its sharper aim and reactions.
4. **Keep the arena scenarios as the AI's regression suite.** Several still fail, and they're
   useful findings rather than bugs in the suite:
   - *Snipers vs Shotgunners in town/indoors* end in draws: with tactics the Snipers hold and
     the Shotgunners never find them. Shotgunners need a "hunt" mode (search last-seen spots
     room by room) when they can't see anyone.
   - *Shield wall* (2 Shields + 4 v 6) still loses: the lee is only used while advancing.
     Shields probably need to lead the advance (move first, others follow), not just screen.
   - *Bazookas vs a Tank* loses: bazookas die to the Tank's shells before closing. They need to
     flank the Tank and fire from cover (give the Bazooka the flank keenness against vehicles).
   - *Mixed vs mono* rarely wins: a mixed squad isn't better *as AI*. Partly balance (8 MGs in
     rubble are very strong), partly that the AI doesn't use roles together (no "MG pins, rifles
     flank").
   - *An Engineer doesn't get a squad through a minefield*: the AI knows the spotted mines but
     the field leaves few gaps; a "clear a lane" (shoot spotted mines) behaviour would fix it.

## Round 2: riflemen (2026-12, after the owner's notes)

The first prototype only changed *when* soldiers moved, so on open ground it was a coin toss
against the current AI (50 % vs 49 %, 5 or 10 riflemen a side). Round 2 targets riflemen;
everything is still behind `tuning.ai.tactics`. `npm run arena -- --ab --squads rifles,rifles10
--grounds open,cover --presets normal,hard --runs 200 --stats` reproduces it ('cover' is the
open field with the sandbag, crate and brick barriers on, as in the owner's screenshot).

| Change | Effect (tactics vs current, rifles) |
| --- | --- |
| Retreat away from every known foe (never past one), just out of their reach, toward squadmates; nearby cover first | the biggest single gain on open ground (35–64 % → 57–70 %) |
| Covering fire: nothing in view, fire at what a squadmate is fighting or falling back from | 60 % → 63 % overall |
| First contact: cover a few steps away, walk into it firing, unless a squadmate already holds it | Normal on cover ground 48 % → 65–80 % |
| Courage by strength (role threat × health) | neutral for riflemen; it's what stops vehicles fleeing |
| Impacts and cries point back at the shooter, not the wall | fewer shots at nothing |
| Squad moves as one (roams behind a leader who waits; nobody walks into reach ahead) | within noise |
| Zig-zag when running back (Hard) | within noise |
| Focus fire (shoot what squadmates shoot, the wounded) | **lost fights** (54 % → 39–45 %): switching targets costs a reaction and a nearer foe is a better shot. Dropped |

Result: **tactics wins 67 % of rifle mirror fights** (200 a cell; every cell 57–80 %, open
ground 65–71 %). Other squads (mixed, shotguns, support; seven grounds; Easy/Normal/Hard):
58 % vs 33 % (was 47 % vs 44 %). Scenario suite with tactics on both sides: 24 of 34 (was 21);
**Hard now beats Normal 73 %** (was 53–60 %) and Normal beats Easy 93 %.

Still weak: support squads (MG, Medic, Shield) on cover, rubble and town at Hard (35–45 %);
snipers in town and indoors draw 90 %+ (both sides hold); bazookas vs a Tank.

Not built yet from the owner's list: pot shots from round a corner (peek and duck back), and
callouts as a sim event (today a squad shares a sighting instantly; a shout only adds heat).
Both are next if this direction is right.

Also fixed: friendly vehicles only hurt each other above `drive.friendlyRamMinSpeed`, tanks
take no ram damage ([D192]); AI vehicles give way to ours ahead (ten trucks used to deal ~35k
damage to each other in the first 10 s; now ~2k); arena starts are spread out.

## Round 3: set-up weapons, pot shots, bazookas vs a Tank

Arena A/B, Normal, 100 fights a cell, mg / mixed / support squads on open, cover, rubble and town.

| Change (knob in `tuning.ai.tactics`) | Effect |
|---|---|
| MG deploys by choice whenever it stops to fight, hold or take cover; reaches out to its mounted range | MG squad 51 % → 58 % |
| `mountedAimScale` 0.4: steadier aim on the tripod | MG on cover 54 % → 62 %, rubble 43 % → 53 % |
| `nestReach`: set up where it stands unless cover is 2 m away | no measurable effect (kept: it's what a player does) |
| `setupLingerSeconds` 2: set up and fired lately, stay set up (MG, Mortar, Sniper prone; not indoors) | **61 % → 67 %** vs 25 %; snipers in the open 70 % → 82 %. 4 s: 65 % |
| `potShots`: in cover, target ducked out of sight, step out ≤ 2 m, fire (one rocket, or 0.6 s), step back | neutral overall (59 % vs 60 % off); it fires in ~6 % of bazooka samples on cover |
| Rockets don't fire into a barrier in the way; a peek looks for a clear lane | rockets reaching the Tank on cover ground 45 % → 50 % |
| `seekSight`: in the open with a known foe in reach but unseen (or shot at by one), move, don't stand | bazookas vs Tank on cover 10 % → 18 % |
| A vehicle with tactics never takes infantry cover | no measurable effect |

All of it: **tactics 67 % vs current 25 %** on those squads (every cell positive; the MG squad
on cover 79 %).

Bazookas vs a Tank (3 Bazookas + 2 riflemen, tactics both): open 40–45 %, cover 18 %, rubble
~2 %. The fights are close (1000 HP Tank, ~200 per rocket; one survived on 4 HP), but the
Tank sees and fires first: shell range 800 vs rocket 700, both see ~600, and a Tank parked by a
barrier sees over it while the bazookas further back don't. Options in [Q73] (8).

Scenarios to re-calibrate: the minefield pair now fails (`seekSight` makes the attackers clear
the 3 dug-in defenders more often, minefield or not).

## Round 4: corners, slow guns

Why pot shots didn't help: they hardly ever happened (13 peeks in 20 rifle fights in town, none
on barrier ground). The AI's "cover" is only the low pieces (sandbags, crates, half walls,
trenches), which it sees and shoots over, so its target rarely ducks out of sight. Walls and rocks
were never cover.

| Change (knob in `tuning.ai.tactics`) | Effect |
|---|---|
| Peek only as far as it takes to see past the edge (0.3 m steps, straight sideways) | steps out ~0.4–0.6 m (was ~0.9) |
| `corners`: a wall's or rock's corner is cover; hidden there, pot shots past the edge | peeks 13 → 335 in town, but riflemen in town did worse (43 % → 32 %), 62 % vs 64 % overall: **off** for now |
| `dodgeGuns`: in front of a vehicle's turret turned toward it (within `dodgeArc`), keep moving across its line of fire, away from where it points | 3 Bazookas + 2 riflemen vs a Tank, open: 38 % → 81 % |
| A rocket stops for the shot (fired on the move it sprays into the rubble next to it) and needs room either side of its lane | rockets reaching the Tank in rubble ~35 % → 66 % |
| `leadSoldiers`: a Tank's shells lead a moving soldier (by its tracked velocity) | without it the riflemen dodged every shell: Tank vs 8 riflemen 0 % (85 % draws); with it 97 % |
| `jukeSeconds` 2.2: the dodge reverses for the last 40 % of every 2.2 s, so the lead guesses wrong | bazookas vs Tank in the open 57 % → 59 %; shorter jukes (0.8–1.4 s) and the Tank stops beating riflemen |
| `flankGuns` 0.5: half a squad flanks a vehicle or a set-up Machine Gunner, round the way its gun points away from | small: a lone dug-in MG vs 4 riflemen wins 21 % with it, 16 % without (100 fights, noise) |

Bazookas vs a Tank now: open ~59 %, barrier ground ~20–35 %, rubble ~12 %; the scenario 65 % (wants 70 %). Arena A/B on 5 squads × 4 grounds: tactics 63 % vs 31 % (unchanged overall). A lone dug-in MG
loses to 4 riflemen (~80 %); with 2 riflemen beside it, it wins 92–95 %.

Open: why corners hurt in town. Peeks trade about evenly (44 hits given, 38 taken in 20 fights)
and hit 5 % of their shots; my guess is the waiting at corners costs more firing time than the
half-cover saves.

## Round 5: the owner's rulings, and tactics by default (2026-12)

Built from the owner's decisions ([D193]–[D201] in `docs/DECISIONS.md`):

| Change | Effect |
|---|---|
| [D193] Blasts fall off to 35 % at the edge; cover in the way absorbs its share; a wall stops it (a near miss instead) | 3 Bazookas + 2 riflemen vs a Tank behind barriers 35 % → 41 %, in rubble 12 % → 21 % |
| [D194] A corner stops 80 % of shots that only clip it; one standing at it fires, throws and sees round it. `corners` back **on** (not for Shotgunners/SMGs, who close in) | A/B with corners 64 % vs 60 % without; riflemen indoors 33 % → 51 %. With Shotgunners on corners too, they fell 77 % → 35 % indoors: hence the exception |
| [D195] Rattled, not frozen: new target in a fight, near miss or hit widens the aim for a while (AI only) | |
| [D196] Leading by `leadShare` (Easy 0.2, Normal 0.6, Hard 0.9); touch auto-aim its own 0.9 | |
| [D197] Vehicles seen 1.6× (tank) / 1.3× (truck) further, engines always heard; heavy weapons go for vehicles and hunt heard engines; tank sides 97 %; blast weapons only hold for a friend within 75 % of the blast | 3 Bazookas + 2 riflemen vs a Tank (tactics both) 63 % → 85 % |
| [D198] A set-up MG / prone Sniper covers 90°; past it the mount turns 30 / 60 °/s while firing | |
| [D199] Rushing (stronger) soldiers follow a trail 10 s, up to 45 m from home; far from home, a nearby squad's rally points for 45 s | |
| [D200] Always ≥ 1 m apart (1.5 m in a fight; not behind a Shield); unwatched by a slow gun: press in; flankers swing 110° round it | small in the arena |
| [D201] Tactics on by default: campaign and arena (`--tactics none` / the 🧠 button for the old AI) | |

Now: tactics AI vs the old one **66 % vs 29 %** (980 fights, 5 squads × 7 grounds); the scenario
suite with tactics on both sides passes **24 / 34** (20 fights each).

Still failing with tactics: Tank vs 8 riflemen (55 % win, 40 % timeouts: the riflemen dodge and
hide), Gun truck vs 4 riflemen (0 %, as before, [Q73] (5)), mixed vs 8 MGs in rubble (0 %: set-up
MGs got strong in rounds 3–4, as asked), shield wall (10 %), snipers in town/indoors (draws),
Scout in fog, medic-helps, mines-engineer (draws). None of these moved when I switched this
round's spacing, attention or corners off (60 fights each), so they come from earlier rounds or
from the scenarios' own set-ups.

Campaign pacing (`npm run sim -- --scenario pacing --seeds 11,42 --levels 2`, Normal; bot lives
to win): tactics 19 / 97 and 41 / no win in 120; the old AI 19 / 98 and 60 / no win. About the
same for the bots (seed 42's level 2 is unwinnable for them either way).

Basic training with tactics on: R5 (MG), R6 (grenadiers) and R7 (sniper) fail in the headless
naive-player tests (with tactics off, R4 and R5 fail). Left for the owner, as agreed.

## Round 6: the battlefield field (2026-12, [D202])

Each side keeps what it knows (foes seen, shots and noises heard) and every half second builds a
grid of danger and opportunity from it (`src/sim/ai/field.ts`, `tuning.ai.tactics.field`). The
arena's 🌡 per side draws it. Soldiers fight from the best spot nearby; the nearly dead fall back
to one out of known fire; half-hurt soldiers keep fighting; squads focus fire.

Rifle 10v10, tactics vs the old AI (100 fights each):

| Ground | Field on | Field off |
|---|---|---|
| open | 85 % | 69 % |
| woods | 95 % | 85 % |
| rubble | 55 % | 48 % |
| trenches | 59 % | 64 % |
| indoors | 46 % | 55 % |
| town | 34 % | 42 % |

What it took (the first version lost rubble 15 % vs 40 %):

- A soldier that can already hit its target stays put unless its spot is hot: walking to a
  better spot mid-fight cost more shots than the spot gained.
- Safe spots must have no known danger, be farther from the nearest known foe, and be at least
  15 m from every one (else the old fall-back). "Out of sight" alone got the wounded killed in
  town (safe spots alone: town 42 % → 19 %). Reaching one counts as having fallen back.
- Shotgunners and SMGs don't use spots (indoors 80 % → 58 % with them); rushing soldiers neither.
- Skipping spots while out of range dropped the open from 88 % to 56 %: spots on the way in are
  where the field helps most.
- Focus fire: no clear difference either way.

Not solved: walled ground (town, indoors, trenches) loses 5–10 points. Keeping a covered soldier
in place (`field.stayCovered`) didn't help. Idle soldiers don't settle by the field yet; Easy/Hard
field settings are untested. The arena sim runs about 30 % slower with the field.

Overall: tactics vs the old AI **65 % vs 29 %** (980 fights; was 66 / 29); the scenario suite
**24 / 34**, as before.

## Round 7: cover, bracing and incoming fire (2026-12, owner feedback on [D202])

From a 1v1 with sandbags: the rifleman stood in the open between the bags instead of a step
behind them, and the map showed the same danger on both sides.

- **Shielded side, exactly.** The grid (2 m cells) is too coarse for a thin row of sandbags, so a
  fighting soldier now *tucks in*: within `tuckMeters` it looks along cover it can fire over for
  the nearest walkable point that cover shields from the nearest known foe. Cells whose centre is
  inside cover are judged from an open point in them instead of being dropped.
- **Bracing is opportunity.** Cover it can fire over, facing the foe, multiplies opportunity by
  1 + `braceOpportunity` (a braced aim is steadier, [D160]). Braced soldiers use the field too
  (before, only standing ones did).
- **Bullets in flight are danger.** Each bullet that whizzes past or hits one of a side's
  soldiers leaves a lane from its shooter through where it passed and 8 m on, 1.5 m wide each
  side, fading over 2 s, `fireDanger` (0.15) each: a hail of fire adds up. Walls stop a lane;
  cover by the cell shields it. The 🌡 shows them.
- Tried and dropped: a step to a better spot while already shooting (open 80 → 71 %, indoors
  50 → 24 %; `shortStepMeters` is 0) and counting fire past a gun's range (open 84 → 75 %;
  `pastRange` is 0).
- Fixed on the way: the grid was built from the live world whenever first asked for, so a run
  resumed from a snapshot could build a slightly different one. It is now built from what was
  frozen (cells near the side's soldiers and their walkability, mines, cover). Also a save bug:
  a new tape with the same length and span as the saved one was not saved.

1v1 rifle with sandbags: shielded share of fighting time 7 % → 44 %; wins 45 % → ~52 %.

Rifle 10v10, tactics vs the old AI (100 fights each; Round 6 in brackets):

| Ground | Now | Round 6 |
|---|---|---|
| open | 81 % | 85 % |
| woods | 93 % | 95 % |
| rubble | 56 % | 55 % |
| trenches | 59 % | 59 % |
| indoors | 44 % | 46 % |
| town | 55 % | 34 % |

Fire lanes on or off made no clear difference to win rates (within ±5 points everywhere): they
change where soldiers stand under heavy fire more than who wins.

Overall: tactics vs the old AI **67 % vs 28 %** (980 fights; Round 6: 65 / 29).

## Round 8: a heat map written by the battle (2026-12, owner's design for [D202])

The map is no longer worked out from what a side knows every half second. Each team has one,
kept in the battle state (snapshots carry it, so a resumed run plays like the re-simulation),
**written by what happens** and fading by a share per second (half a second's worth: 50 %/s), so
spikes drop fast, traces linger, and anything steady levels off:

- every soldier, always: danger where it could hit and opportunity where it could be hit from,
  into the other team's map (threat by class, set-up guns +50 %, turret and set-up arcs, walls
  stop it, cover by a cell shields it, bushes, smoke and mist soften it; weak sides +50 %
  opportunity, bracing on cover facing it +40 %); a little danger where friends stand and a
  little off around them;
- bullets in flight: their remaining damage × 0.01 in every cell they cross;
- noises (gunfire, blasts, impacts, footsteps, engines): a patch a quarter of their audible range;
- spotting: the enemy and a line of danger to it in the team's shared layer;
- calls for help: opportunity around a badly hurt soldier, in the shared layer.

A soldier reads its team's map within its class's sense radius (its sight), through walls; the
shared layer anywhere.

Two fixes it needed: a soldier with a clear shot now stays unless its cell is very hot
(`stayShootingDanger` 0.6 → 2.5 units; the bullets aimed at it made it leave its cover), and a
soldier falling back never counts as "staying to shoot". Softening a soldier in a trench (not only
bushes and smoke) cost trenches 59 → 53 %, so only bushes, smoke and mist do. Then, at the
owner's word, a trench counts like cover: a cell in one takes off the trench's dodge share of
danger and can brace on the rim (+40 % opportunity), and an enemy in a trench is that much harder
to hit: trenches 53 → 65 % (200 fights).

Rifle 10v10, tactics vs the old AI (100 fights each):

| Ground | Round 8 | Round 7 |
|---|---|---|
| open | 85 % | 81 % |
| woods | 97 % | 93 % |
| rubble | 72 % | 56 % |
| trenches | 65 % | 59 % |
| indoors | 50 % | 44 % |
| town | 60 % | 55 % |

1v1 rifles with sandbags: shielded share of fighting time 39 % (Round 7: 44 %).
Overall: tactics vs the old AI **68 % vs 25 %** (980 fights; Round 7: 67 / 28).
Not done yet: soldiers moving on the map's say when idle (investigating a trail, hugging cover on
patrol), danger-weighted paths, and folding the per-soldier hearing heat into the map.

## Round 9: soldiers act on the heat map (2026-12, owner's design, [D203])

- **Least exposed way.** A path step costs `1 + pathDanger × danger ÷ unit` (capped), and danger
  above the soldier's courage costs the most. The pathfinder takes an extra cost per cell, and its
  smoothing never cuts a corner through hotter ground than it skips. Easy walks straight; Hard
  weighs danger 1.5× Normal.
- **Courage** = `field.courage` × bravery ÷ 2.5 × (0.35 + 0.65 × health) × (1 + 0.15 per friend
  within 8 m, up to 3). Measured first: a rifleman in contact stands in danger ÷ unit of about
  0.27 (median), 1.0 (90th percentile) and 2 (97th); a lone, healthy rifleman's courage is 1.5.
  - Standing somewhere hotter than its courage, it goes to a spot no hotter than its courage and
    at most 60 % as hot as where it stands, sprinting when the way there is under half its
    courage.
  - With no such spot, it hunkers down and keeps shooting (pot shots too).
  - Spot picking never moves it to a cell hotter than its courage, so it doesn't go back and forth.
- **Investigating.** With no target and nothing remembered, it looks at the danger it senses
  within its sense radius, skipping cells near its friends (they write their own crowd danger).
  Above 0.5 ÷ unit, and no hotter than 2 × its courage, the danger-weighted middle of it becomes
  a remembered position. It then closes in the way it does after losing sight of someone.
  Measured: with no target, the hottest such cell is about 0.15–0.26 (median), 0.55–1.07 (90th
  percentile).
- **Basic training.** R1C's MG crews take the least exposed way now and outlast its scripted
  player (it dies with 3 of 5 left). Skipped with R5–R7 (issue #68).

Rifle 10v10, tactics vs the old AI (100 fights each):

| Ground | Round 9 | Round 8 |
|---|---|---|
| open | 91 % | 85 % |
| woods | 98 % | 97 % |
| rubble | 79 % | 72 % |
| trenches | 60 % | 65 % |
| indoors | 46 % | 50 % |
| town | 83 % | 60 % |

Each feature off in turn, trenches / indoors: no investigating 58 / 46 %, no path cost 54 / 47 %,
no courage 58 / 53 %. All within the noise of 100 fights (±5 %), so the defaults stay.
Overall: tactics vs the old AI **79 % vs 16 %** (980 fights; Round 8: 68 / 25). Only Shotgunners
in town (7–13) and indoors (10–10) don't win; they were about even in earlier rounds too.

## Round 10: walk and shoot, heavy-gun lanes, supporting fire (2026-12, owner, [D204])

Measured at 30 fights per ground from now on (the owner's call: enough to see a trend, quick to
try variants).

- **Walking and shooting.** On the move a rifleman fires when its cone is within 3× what it waits
  for standing. With a target in sight and in reach it walks at half pace, so the cone stays
  tight. Shotgunners and SMGs keep their old rule: with the looser cone they fired sooner, which
  ended their sprint in, and lost indoors.
- **Return fire off.** Firing at a guessed bearing started volleys at empty walls. Supporting
  fire now only joins what a squadmate is shooting at right now (seen within 10 ticks; it used to
  include a retreating squadmate's 2-second-old sighting).
- **Heavy-gun lanes.** Spotting a vehicle, a set-up MG or a prone Sniper writes danger down its
  lane, tapering with distance and stopped by walls. Spotting a rifleman writes no line.
- **Falling back** (outnumbered, not hurt) only moves to spots farther from its foes. Before,
  the line from every spotting had been pushing such soldiers off; without it, they stood still.
- **Arena 🌡:** danger and opportunity drawn as 8 red and blue stripes per cell.

Rifle 10v10, tactics vs the old AI (30 fights each):

| Ground | Before | All on | Walk-and-shoot off | Return fire on | Full pace while shooting | Final* |
|---|---|---|---|---|---|---|
| open | 93 % | 100 % | 90 % | 100 % | 97 % | 100 % |
| woods | 97 % | 100 % | 100 % | 97 % | 100 % | 100 % |
| rubble | 87 % | 100 % | 83 % | 100 % | 80 % | 100 % |
| trenches | 67 % | 60 % | 63 % | 57 % | 67 % | 63 % |
| indoors | 57 % | 67 % | 47 % | 60 % | 70 % | 67 % |
| town | 73 % | 93 % | 90 % | 90 % | 93 % | 87 % |

\* Final: with the falling-back fix and the Shotgunner/SMG exception.

Overall, every squad: tactics vs the old AI **84 % vs 12 %** (490 fights, 10 per match-up; Round
9: 79 / 16). Only Bazookas on the large open field (5–5) don't win; Shotgunners in town and
indoors do now.

**Each team's map by its own settings.** What the battle wrote into a team's map always used the
world's settings, never the team's own (its difficulty, the arena CLI's `--tac`). So Easy's "arcs
as circles" never reached the map, and an earlier self-danger test came out identical both ways.
Now each team's map uses its first squad's skill on top of the world's. Normal plays exactly
as before (same results to the fight).

**Self-danger** (`field.crowdDanger`: a soldier adds a little danger where it stands), rifle
10v10, 30 fights per ground:

| Ground | vs old AI: on | off | off, and friends' relief off | vs itself: off | both off | same (seat check) |
|---|---|---|---|---|---|---|
| open | 100 % | 100 % | 100 % | 9–20 | 18–12 | 14–16 |
| woods | 100 % | 100 % | 100 % | 10–20 | 14–15 | 14–13 |
| rubble | 100 % | 90 % | 100 % | 12–17 | 17–12 | 19–9 |
| trenches | 63 % | 73 % | 63 % | 18–12 | 19–11 | 14–16 |
| indoors | 67 % | 53 % | 67 % | 19–11 | 16–14 | 16–14 |
| town | 87 % | 83 % | 97 % | 12–10 | 11–16 | 14–11 |

"vs itself": the variant (left) against the default (right). Against the old AI the differences
are within the noise and three grounds are at the ceiling. Against itself, dropping self-danger
alone clearly loses in the open and the woods (9–20, 10–20). It is what spreads soldiers out;
friends' relief on its own pulls them together. Behind trenches and indoors it costs a little.
Dropping both is about even (95–80 in total, against 91–79 for identical sides). Kept as is.

## Round 11: cover's worth by what it stops (2026-12, owner)

- **Bracing bonus scaled by the cover.** Opportunity where a soldier can brace on cover facing an
  enemy is now × (1 + the share of bullets the cover stops): sandbags ×1.5, a fence ×1.1, a half
  wall ×1.6. It used to be a flat ×1.4 for any cover. A trench's rim works the same by its dodge
  (×1.55), and a sandbag on a trench rim multiplies: ×2.3.
- **An always-on bonus** (cover worth a little even with no enemy about, `field.coverOpportunity`)
  is built but off by default; tests switch it on to check it.

Rifle 10v10, 30 fights per ground. Mirror rows: the new rule (left) against a variant (right).
Open and woods have no cover, so their mirror rows match the same-rule row.

| Ground | vs old AI: before | with always-on 0.15 | scaling only | mirror vs always-on off | mirror vs old flat bonus | same rule both sides |
|---|---|---|---|---|---|---|
| open | 100 % | 100 % | 100 % | 14–16 | 14–16 | 14–16 |
| woods | 100 % | 100 % | 100 % | 14–13 | 14–13 | 14–13 |
| rubble | 100 % | 90 % | 97 % | 19–10 | 19–11 | 14–14 |
| trenches | 63 % | 60 % | 47 % | 17–13 | 20–10 | 14–16 |
| indoors | 67 % | 57 % | 70 % | 11–18 | 11–19 | 16–14 |
| town | 87 % | 83 % | 87 % | 9–16 | 10–16 | 13–14 |

The mirror rows were run with the always-on bonus at 0.15 on the left. It helps in rubble and
trenches and loses indoors and in town, where windows face any way and pull soldiers to the
wrong side. Hence it's off. Scaling by block share barely changes things against the old flat
bonus (×1.5 against ×1.4 for sandbags). With sandbags, crates, half walls and fences on both
halves: 93 % (was 97 %). A 1v1 behind sandbags: 16 of 30 won (was 13), braced and shielded 31 %
of fighting time (was 28 %). Trenches at 47 % against the old AI are within the noise of 30
fights; the mirror there favours the new rule.

## Round 12: moving as a squad ([D205])

Walking in (sprint only out of danger), slower squads (60 % with a wounded squadmate falling
behind) and a second rank (wounded, healed to 40 %, two healthy squadmates near: 5 m behind
them, shooting). Rifle 10v10, 30 fights per ground.

| Ground | vs old AI: before | all three (rank from any hp) | second rank off | all three (rank from 40 %) |
|---|---|---|---|---|
| open | 100 % | 100 % | 100 % | 100 % |
| woods | 100 % | 100 % | 100 % | 100 % |
| rubble | 97 % | 90 % | 97 % | 90 % |
| trenches | 47 % | 57 % | 63 % | 67 % |
| indoors | 53 % | 53 % | 53 % | 53 % |
| town | 80 % | 67 % | 100 % | 93 % |

Tagging along at any health lost town: the hurt stayed in the fight at 20 % and died instead of
falling back, healing and coming back. From 40 % it holds level.

Mirror, the new rules (left) against themselves with one change off (right); the same-rule seat
check was 14–16, 14–13, 19–9, 14–16, 16–14, 14–11:

| Ground | walking in off | slower squads off | second rank off | all three off |
|---|---|---|---|---|
| open | 20–10 | 21–8 | 17–12 | 19–11 |
| woods | 19–11 | 18–10 | 13–11 | 15–15 |
| rubble | 16–14 | 17–10 | 16–11 | 19–10 |
| trenches | 18–12 | 14–16 | 9–21 | 17–13 |
| indoors | 13–17 | 13–16 | 16–14 | 12–18 |
| town | 13–9 | 12–9 | 15–9 | 10–11 |

Second rank in trenches looked bad (9–21), but 30 more fights on other seeds gave 14–16 against
12–18 and 15–15 for the same rules on both sides: noise. Indoors leans slightly to the old
movement in every column. Shotgunners indoors vs old-AI riflemen: 17–9 (tactics off: 15–15);
the test there now plays 16 fights, 8 was too noisy.

## Round 13: out of combat, directional cover, the Tuning tab ([D206])

Roaming soldiers pick their spot near each waypoint from the heat map (cover facing the threat,
away from squadmates), and cover's standing bonus (0.15) counts only cover facing foes the team
spotted lately.

Soldiers waiting at a waypoint, rifle 8v8, 4 fights per ground (share of samples):

| Ground | within 1.5 m of a squadmate: before | after | mean nearest squadmate: before | after | near cover: before | after |
|---|---|---|---|---|---|---|
| rubble | 76 % | 31 % | 1.7 m | 2.8 m | 52 % | 58 % |
| town | 76 % | 13 % | 1.5 m | 3.6 m | 84 % | 67 % |
| trenches | 79 % | 22 % | 1.4 m | 2.7 m | — | — |
| woods | 72 % | 29 % | 2.1 m | 2.7 m | — | — |

("Near cover" counts any cover in any direction; in town they now pick the side facing the
threat, which that count doesn't reward.)

Rifle 10v10 vs the old AI, 30 fights per ground:

| Ground | before | out-of-combat spots off | all of round 13 |
|---|---|---|---|
| open | 100 % | 100 % | 100 % |
| woods | 100 % | 100 % | 100 % |
| rubble | 90 % | 100 % | 97 % |
| trenches | 67 % | 63 % | 80 % |
| indoors | 53 % | 67 % | 70 % |
| town | 93 % | 87 % | 87 % |

Mirror (left the defaults before the cover bonus, right a variant): spots off 18–12, 12–15,
18–10, 18–12, 10–20, 9–7; cover bonus facing the threat 14–15, 20–8, 14–14, 11–19, 12–17,
12–12; any direction 14–15, 20–8, 14–16, 14–16, 17–13, 13–7. Woods has no cover, so its 20–8
is the same rules on both sides: the seat noise at 30 fights is that large. None of these is a
clear win or loss on its own; the cover bonus facing the threat no longer loses indoors and in
town as the any-direction one does.

## Round 14: auras, cover and concealment values ([D207])

The crowd danger is now a per-role aura (same numbers); "support" is gone. Beside cover a cell
gets 0.15 × the bullet share more opportunity and less danger; in a bush, trench, outcrop or smoke
0.1 (mist and fog 0.05) × how much it hides.

Rifle 10v10, 30 fights per ground: vs the old AI 100 / 100 / 97 / 83 / 57 / 93 % (round 13:
100 / 100 / 97 / 80 / 70 / 87). Mirror, the new defaults (left) against a variant (right):

| Ground | cover danger and hiding values 0 | no cover values at all | support back, as opportunity (0.1 → 0 over 6 m) |
|---|---|---|---|
| open | 15–15 | 15–15 | 12–18 |
| woods | 16–13 | 15–12 | 7–22 |
| rubble | 14–13 | 11–16 | 17–13 |
| trenches | 19–11 | 17–13 | 16–13 |
| indoors | 19–11 | 20–10 | 19–11 |
| town | 10–8 | 10–6 | 13–6 |

The new values come out ahead overall (93–71 against them off). An opportunity aura round friends
won big in the open and in woods (open ground: staying together pays) and lost where there's
cover; it's left at 0 for the owner to try in the Tuning tab.

## Round 15: cover and concealment as multipliers ([D208]); arena maps in the editor ([D209])

No table per kind any more. Cover: × (1 + `opportunityPerCover` × share stopped) on opportunity,
× (1 + `dangerPerCover` × it) on danger, per foe (1 and −1: the old brace and shield). Concealment:
1 − how visible a soldier there would be, from anything that hides (bushes, trenches, outcrops,
smoke, raised ground against; mist, fog and rain over 20 m toward the threat): danger × (1 − it),
opportunity × 1 (`opportunityPerConcealment` 0). Out of combat a spot also scores how hidden it is.

Rifle 10v10, 30 fights per ground, vs the old AI: 100 / 100 / 100 / 80 / 57 / 90 % (round 14:
100 / 100 / 97 / 83 / 57 / 93). Mirror, the defaults (left) against one change (right):

| Ground | hiding takes no danger off | idle spots ignore hiding | hiding +0.5 opportunity | cover multipliers off |
|---|---|---|---|---|
| open | 15–15 | 15–15 | 15–15 | 15–15 |
| woods | 18–12 | 17–13 | 18–12 | 16–14 |
| rubble | 16–13 | 13–14 | 20–9 | 16–11 |
| trenches | 21–9 | 16–14 | 12–18 | 14–16 |
| indoors | 17–13 | 17–13 | 17–13 | 12–18 |
| town | 5–10 | 5–10 | 5–10 | 9–13 |

Hiding taking danger off wins clearly (woods, trenches). The town has nothing that hides, so the
first three columns play the same fights there. Opportunity for hiding is mixed (+ rubble,
− trenches): left at 0. With the cover multipliers off the defaults lose indoors (12–18) and in
town; that's within noise (about ±6 at 30 fights), and they are the owner's numbers, so they stay.

The arena's layouts are now arena maps in the editor too (they rebuild the same walls, cover,
bushes, trenches and roofs, checked by a test). Arena maps the owner draws will replace them as
the test grounds.

## Not tested

- Nothing here was played by a person: the arena is AI vs AI. I watched a few fights at ×4 in
  the browser (Shotgunners clearing a town, the indoor maze); everything else is numbers.
- The campaign by hand: tactics are on there now ([D201]); only the headless pacing bots played it.
- Vehicles with tactics beyond "doesn't flee"; boats, ladders and raised ground.
- Performance with 40 a side on tactics (the cover-hop search is the costliest part). It ran
  fine headless; not measured in the browser on a phone.
