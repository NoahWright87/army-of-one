# Decision Log

Product-owner rulings that refine or override `army-of-one-product-design.html`. **This file
wins over the design doc where they disagree.** Agents: don't edit rulings. Add new questions
to "Open questions" and the product owner will move them up once answered.

Legend: **[D#]** = decided. **[Q#]** = open question. **[E#]** = engineering decision (agents may
revise with justification in a PR).

---

## Timeline & truth

- **[D1] Every attempt re-runs the battle from the world's start.** Enemies/hazards reset and react
  to the current world. Echoes replay alongside the live soldier.
- **[D2] The latest attempt is the truth.** Whatever happened in the most recent playthrough
  decides lane endpoints and respawn options. If a previously rescued soldier dies in the latest
  attempt, their lane shows an **X** at the new death time, and the rest of their recording is
  drawn as a **dashed/greyed line**. That tells you they once lived longer and will replay those
  actions if rescued again. A lane can have any number of these "you made it worse" segments.
- **[D3] You have to live long enough to see it through.** When the live soldier dies, the attempt
  ends. Truth updates **only for the battle time that was actually simulated** in that attempt.
  Battle time after the live soldier's death keeps its previously known truth for now. The
  player never has to *wait* for or *watch* the rest of the battle being resolved. Instead it's
  reconciled in the background while they're on the respawn screen ([D23]).
- **[D4] O = alive at end of recording.** No precalculation. If an echo reaches the end of its
  recording alive, it becomes **static** (noninteractive, flickering) for the rest of that
  attempt, and is offered as an **O** at the next respawn.
- **[D5] Resuming an O starts with a 5-second lead-in.** The battle loads ~5s of battle time before
  the O. The soldier plays out its recording while a countdown runs. The player can already be
  pressing move/aim/fire, and those inputs take effect the instant the countdown hits zero.
  During the lead-in the soldier is **unkillable** (may take damage, but HP can't drop below
  1).
- **[D5a] Every deployment gets the 5-second lead-in + countdown**, not just O resumes ([D25]).
- **[D6] Reloading mid-life resumes that soldier** with the same 5-second lead-in, from the last
  autosave. Exploitable ("reload to dodge death"), and the product owner doesn't care.

- **[D23] Background "scrubber" resolves stale history (was Q1).** While the player is on the respawn
  screen, the rest of the battle (everything after the attempt's last simulated tick) is re-simulated
  headlessly in the background. The timeline shows a **scrubber line sweeping across the remaining
  time**, updating lanes as it goes: greying out things that no longer happen, flipping X/O, and
  adding/removing spawn options. Deploying on something the scrubber hasn't reached yet still works:
  the deploy's own fast-forward is "seeing it through". If that fast-forward invalidates the choice
  (the soldier dies, or the capture never happens), bounce back to the respawn screen with a short
  "History shifted" notice.
- **[D24] Interrupted echoes (was Q2):** they stay killable, the freeze is permanent for that
  attempt (no recovery if the blocker clears), and an interrupted soldier is **not** a resumable
  respawn option.

## Spawning

- **[D7] Each spawn point has its own incrementing clock.** The Nth new soldier at a given spawn
  point enters at `pointOpenTick + (N-1) × spawnInterval` (start with 2s; tunable). Example: Beach
  A's 1st soldier enters at 0:00 and its 2nd at 0:02. Beach B's 1st soldier (maybe your 10th
  life overall) still enters at 0:00. A single road naturally becomes a line of soldiers running
  in. Choosing a spawn point is therefore also choosing an entry time. The respawn UI must show
  each point's next entry time.
- **[D8] Initial spawn points open at clock 0. Capture-point spawns open when and where the point
  was captured.** If a point was captured at 2:00, a soldier spawning there enters a battle that
  is already 2 minutes in.
- **[D9] Capture-point spawns are causal.** If the soldier who captured a point is killed earlier
  in a later attempt and never completes the capture, that spawn point is unavailable from then
  on. The captor's remaining timeline shows as interrupted until they're rescued again.

- **[D25] Every new soldier gets the same 5s lead-in as an O resume (was Q3)**, including the very
  first soldier at 0:00. For entries before battle time 5s, the part of the countdown before tick 0
  is a frozen pre-battle hold: nothing plays back if you're the first soldier on the field. The
  camera sits on the spawn point; the soldier appears when the countdown hits zero.
- **[D26] Soldiers from a lost capture point never spawn (was Q4).** If a capture no longer
  happens in the current truth (the scrubber or an attempt reveals it), soldiers who spawned
  there never spawn: their whole lane greys out. If the point is captured again (by their
  recorded spawn tick), they spawn and replay again. *(Interpretation: a soldier spawns at its
  recorded spawn tick if and only if its spawn point is ours at that tick.)*

## Capture points (Battlefield 2-style)

- **[D10] Any soldier standing inside the capture radius contributes.** More soldiers = faster.
- **[D11] Two stages:** lower the enemy flag fully → point becomes **neutral**; raise our flag
  fully → **we control it**. Reaching a stage boundary locks in that stage.
- **[D12] Interrupted progress decays, accelerating toward 0.** If nobody is capturing (everyone
  died or left), the point keeps its current stage, but progress within the stage decays back to
  0. Decay is much faster than capture but not instant, and it **accelerates the longer the circle
  is empty**. A brief step out loses very little. Staying out drains quickly.

## Combat & soldiers

- **[D13] No friendly fire.** Your soldiers' shots never hurt your soldiers.
- **[D14] Three soldier sizes:** sprite (largest) > damage hitbox (a bit smaller) > a *very small*
  movement-blocking radius. Soldiers can't fully overlap but stay "liquid" like RTS crowds: you can
  always squirm through a crowd. Separation must be soft enough not to wreck echo playback unless
  you deliberately pile many soldiers on one spot.
- **[D15] Phase-1 threats** are simple: mines, basic turrets, frogger-style traffic, or similar.
  Soldiers can alter them, mostly by shooting them.
- **[D16] Phase-1 interruption sources:** a gate that opens/shuts, a bridge that raises/lowers, or a
  bridge you can blow up. Something that blocks a route an echo originally used.

## Missions

- **[D17] Phase-1 win condition:** blow up an objective or capture a flag point.
- **[D18] No time cap.** Play however you want: one perfect life or 300 sacrifices. Later, missions
  get scored (speed, soldiers used, etc.), possibly with a radar chart of play style.

## Pacing & map design (playtest feedback on PHASE04/05)

- **[D27] The action travels in one direction.** Missions are linear: you enter at one end and push
  toward the objective at the other. On screen, **forward is up**. Side routes can exist, but
  nothing loops back or sprawls sideways. This keeps multi-soldier (and later multiplayer)
  orchestration readable.
- **[D28] Jump straight into what the game is.** Contact within a few seconds of spawning: a
  straight shot into turrets. People will die, and that's fine; respawning *is* the game.
  Minimise dead time everywhere: walking, menus, waits, transitions.
- **[D29] A basic map of what's been revealed so far.** Show the parts of the battlefield your
  soldiers have seen (in the current truth), plus spawn points and known threats. It lives on the
  respawn screen, so you know where you're spawning, and as a small in-game minimap.
- **[D30] "It's slow" means pace *and* performance.** Fix both: fast pacing per [D28], and the
  browser build should feel smooth (target 60 fps on an ordinary laptop).
- **[D31] Breach is the only mission, and the template for new ones.** mission-03 "Breach" is the
  one playable mission. It shows how a mission should look: mostly vertical, moving in one
  direction ([D27]), with contact within seconds ([D28]). mission-01 and mission-02 were removed
  because they were too big and slow. Old saves for them are ignored.

## Cover, roles and weapons (PHASE07-c, owner session 2026-11)

- **[D32] Real-time cover with two numbers.** Every cover piece has the share of **straight shots**
  (bullets, fragments) it stops and the share of **lobbed** objects (grenades) it stops, 0–100 %.
  Most things are 100 % or 50 %. Materials set both: chain-link fence 10 % / 50 %, sandbags
  50 % / 15 %, half wall 60 % / 0 % (was 15 %, [D292]), window 30 % / 40 %, crate 75 % / 30 %, bunker window
  90 % / 70 % (`tuning.cover.materials`; a map may override either number per piece). Solid walls
  are 100 % / 100 %. A bullet that crosses a cover piece is stopped with that probability. Cover
  is directional by nature: only shots that actually cross it are affected. Cover blocks movement
  like a wall. Breach's sandbags are 50 %.
- **[D33] Cover also hides you.** Cover blocks the same share of vision as of bullets: you see
  clearly up to the cover, and the rest of your sight range past it is cut by its value. After
  cover of value c at distance d, sight reaches `d + (range − d) × (1 − c)`. Example: 50 m sight,
  50 % cover at 30 m → the last 20 m become 10 m, so you see 10 m past the cover. So a turret can still shoot
  at a soldier hugging the far side of half cover, but won't spot one standing well back from it.
- **[D34] Cover indicator: arcs.** The soldier you control shows an arc toward each nearby piece
  of cover (or wall), darker and thicker for better cover: a solid wall to the east is a hard `)`,
  a fence to the west a faint `(`. Echoes don't show it.
- **[D35] Firing over cover, and accuracy.** A shooter standing right next to cover that isn't
  solid (below 100 %) fires over it: that piece doesn't stop their shots or their sight. There's
  no per-piece "can fire over" property. All soldiers are less accurate while moving (spread
  grows with speed; standing still is exact).
- **[D36] Roles.** Picked per new soldier on the respawn screen, no limits on how many of each.
  Each role has a spawn cost: the Rifleman is free, the others will cost something, but every cost
  is 0 for now and nothing spends them yet. A resumed soldier keeps their role; quick redeploy
  reuses the last role picked. **No Medic** (too easy to exploit). First roles: Rifleman and
  Grenadier.
- **[D37] Grenadier: frag grenades.** Hold fire to wind up (a ring fills); the further you aim,
  the longer the wind-up, and releasing early throws shorter. Throws scatter more while moving.
  Grenades have a simulated height: they arc, bounce off the ground and off cover (with speed
  carried from before the bounce), roll, and explode on a fuse. Explosions are a small central
  blast plus fragments that fly like bullets. **Grenades hurt your own soldiers too**, echoes
  included (an exception to [D13]: that's the risk/reward). Cover stops airborne grenades by its
  lobbed number; you can miss the window.
- **[D39] Spread and recoil for every gun.** Each shot goes out at a random angle within the
  gun's current cone: resting spread + a movement penalty + recoil. Every shot adds recoil and
  it recovers over time, so tapping stays accurate and holding the trigger sprays. Everything
  gets recoil (rifle, MG, turrets), all tunable (`tuning.rifle`, `tuning.mg`, `tuning.turret`).
  The MG's recoil is much larger than the rifle's, except when mounted. **The reticle is the
  cone:** the reticle itself grows to fit the current spread at its distance, so it grows when
  you aim further away, when you move, and during sustained fire ([D43]).
- **[D40] Machine Gunner.** _(PHASE20: mounting is now a chosen Deployed stance, [D160].)_ A third role with an MG: fast fire, big spread and recoil. Standing
  still right next to non-solid cover mounts it: a ring fills around the reticle (0.6 s), then
  the spread and recoil drop sharply and the reticle turns cyan. The bonus only applies when
  firing **across** the cover you're braced on. Moving unmounts at once. No ammo or reloading
  yet (they come later, for every gun).
- **[D41] Phone controls and auto-aim (PHASE07-b).** Touch devices default to touch controls
  plus auto-aim; desktop to keyboard/mouse with manual aim. Both are settings (Controls group).
  Touch: a floating move stick on the left, an aim stick on the right when auto-aim is off
  (pushed far, it fires), a fire button, an interact button only near a lever, a settings
  button. Auto-aim picks a target in weapon range with a clear line (a turret winding up on you
  first, then the nearest), sticks with it, and fires by itself or while you hold fire
  (setting). What's recorded is still the actual shot ([E1]).
- **[D43] One aim indicator, a calm camera.** The reticle is the only aim indicator: no range
  ring around the soldier, no separate spread circle, no target brackets. It grows with the
  spread ([D39]). With auto-aim it slides out along the line to the target and stops just short
  of it, which shows who's targeted. The MG mount ring and cyan tint stay ([D40]). Under
  auto-aim the camera's look-ahead eases toward the aim (~0.6 s) instead of snapping when the
  target changes.
- **[D42] Results screen with the whole mission replaying (PHASE07-a).** When a mission is won,
  the stats, a play-style radar and personal bests show over a replay of the whole battle with
  every life at once. The camera frames every soldier in action and zooms with the group. Play/
  pause, 1×/2×/4×, a scrub bar marked with deaths, captures, kills and the win, skip to end,
  Watch again, Play again. Quiet stretches fast-forward (setting).
- **[D44] Enemy soldiers are our soldiers, AI-driven (PHASE07-d).** Same roles, same stats,
  same code: an enemy soldier is a soldier on the other team whose input comes from an AI brain
  instead of a player (ready for human opponents later). **No respawns**: that's what makes the
  player different. You are vastly outnumbered: lots of enemies to slog through. Enemies far from
  any of our soldiers are dormant (cheap), so maps can hold a lot of them.
- **[D45] Enemy soldiers retake capture points.** Alone on a point, they take it back a stage at a
  time at the same rate we capture; anyone of both sides present contests it.
- **[D46] AI behaviour, by role.** One brain, a personality per role (`roles.ts` → `ai`): cover
  preference, preferred range, aggression, bravery (danger tolerance), retreat HP, **chase
  leash** (per role), burst discipline, and the threat it poses. It paths through the level,
  scatters from grenades, retreats/regroups when badly hurt or outnumbered, takes nearby cover
  (or keeps fighting if cover is far), stops to steady its aim in range, approaches targets out
  of range within its leash. Threat values make overwhelming danger (e.g. tanks later) scary.
- **[D47] Deliberately imperfect AI, tunable.** A reaction delay before firing at a new target
  and a small aim error on top of the gun's own spread (`tuning.ai`).
- **[D48] Traffic is a finite loop.** Each lane has a fixed pool of cars driving a big hidden
  loop (same rhythm as before); a destroyed car never comes back.
- **[D49] Sprint (PHASE07-e).** Hold Shift (touch: the RUN button) to move 1.6× faster. While
  sprinting you can't fire or throw, and your reticle blooms. Enemy soldiers sprint too (same
  rules): to cover while under fire, away from grenades, and on a retreat.
- **[D50] AI aim suffers against moving targets.** On top of its base aim error, an AI soldier's
  aim jitters by `ai.movingTargetError` × how fast its target moves (a walk = 1, a sprint more).
  Sprinting to cover, or sprinting across an MG's view to draw its fire, are real options.
- **[D38] An indoor mission as a cover proof of concept.** mission-04 "Compound": a yard with a
  fence, crates and sandbags, a building with windows, a door and half walls, and a bunker with
  an armored slit. A separate playable mission (more missions are coming); Breach stays the
  default and the template. Machine guns (steadied on cover), mortars and enemy soldiers come
  after cover.

## Economy, vehicles, generation, sharing (owner session 2026-11)

- **[D51] Money lives on the timeline.** Every level has a starting amount and a base income per
  second of battle time (both may come from campaign progress, [D57]). Capturing a point raises
  the income rate for as long as the point is ours in the current truth. Spending happens at a
  soldier's spawn tick. So the balance at battle time t is: start + income up to t + bounties up
  to t − spending up to t, in the latest truth ([D2]). Example: $100 start, $1/s, one spawn
  every 2 s; a $50 Machine Gunner as soldier #10 (18 s) leaves $68; a point captured at 60 s
  worth $2/s means $110 at 60 s and $3/s from then on. Free Riflemen keep [D18] intact: you can
  always throw another soldier in.
- **[D52] Income is pure battle time.** It doesn't depend on anyone of ours being alive. What
  earns money is capturing objectives and taking out enemies, not survival.
- **[D53] Bounties: every enemy death counts, once, at its tick.** An enemy soldier or structure
  that dies pays a one-time bounty at that point on the timeline, whatever killed it: our shot,
  an echo's grenade, or an enemy stepping on its own mine. It pays once in the truth, not once
  per attempt. If a later attempt changes when (or whether) it dies, the bounty moves (or goes)
  with it. Cheap early enemies and an early capture point should make players feel they're
  getting somewhere, and the money that piles up by later capture points is what pays for heavy
  units there.
- **[D54] Debt, not un-spawning.** A soldier you bought stays bought. If history changes and
  takes money away (a capture no longer happens, a bounty disappears), the balance may go
  negative; you can't buy anything that would need the missing money until it recovers.
  Soldiers never vanish for lack of money.
- **[D55] Vehicles are big units you drive.** A vehicle (a tank, say) may look like a crew, but
  it's just you driving it as the player: one live unit with its own controls, a bigger body,
  far more HP and firepower. Very expensive, very powerful. It records and replays like any
  soldier ([E1]).
- **[D56] Seeded generation of levels and the world map.** Generation builds both the levels
  and the meta/world map that connects them, from a seed, deterministically. There may be a
  hand-made campaign first (tutorial through to a final boss); after it, endless generated
  campaigns and missions. Same seed, same campaign, for everyone.
- **[D57] Campaign progress raises your income.** Between levels in a campaign, your income
  (and possibly starting money) goes up.
- **[D58] Sharing without multiplayer.** Seeds make runs comparable: a **weekly campaign** (one
  seed per week), leaderboards, high scores and watching each other's replays. Beyond that,
  **asynchronous co-op**: playing alongside another player's lives as echoes, which affect your
  playthrough like your own echoes do.

## More roles (PHASE12-a, owner session 2026-11)

- **[D59] Sniper.** _(PHASE20: the rifle/pistol swap and Prone are chosen, [D160].)_ A pistol while moving. Standing still swaps to a long rifle (after a short
  set-up, with or without cover) that aims further than average. Cover makes it even more
  accurate and adds a little range. Like the Machine Gunner's mount ([D40]), but it doesn't need
  cover. Balance: auto-aim (the player's and the AI's) is very bad against moving targets with
  the rifle, and the pistol is weak up close and on the move.
- **[D60] Shield (heavy).** Blocks a share of damage (80 %, tunable) coming from the 135° it
  faces. Only a basic pistol. Used to guard other troops.
- **[D61] Shotgunner.** The opposite of the Sniper: useless at long range, more HP than average,
  powerful up close. Fires a random spread of pellets, deterministic on replay: each pellet's
  trajectory is recorded.
- **[D62] Bazooka.** For blowing up vehicles. Takes longer to fire, very inaccurate against
  people, more accurate against vehicles (for auto-aim and the AI), friendly-fire damage from
  the blast. Slower than average: bazookas are heavy.

## Vehicles (PHASE12-b, owner session 2026-11)

- **[D63] Vehicles: a gun truck and a tank.** Both are driven by you as one unit ([D55]); enemies
  get them too ([D44]).
- **[D64] Simple compass controls, vehicle-style turning.** Push north, go north; push east, go
  east. The vehicle has to turn to face that way first. A **tank** turns on the spot and only
  accelerates once it points roughly the right way. A **truck** can't turn on the spot: it
  rolls forward slowly while turning, and reaches full speed once it points the right way.
- **[D65] Small arms do very little to vehicles,** through **one unified armor system** shared
  with soldiers (the Shotgunner, the Shield) and anything else: no per-unit special cases.
  (How it works: [Q39].)
- **[D66] Vehicles run people over,** ours included. The damage comes from speed and weight: the
  tank crushes slowly, the truck has to hit hard and only hurts at low speed.
- **[D192] Vehicles bumping each other (2026-12).** Vehicles on the same side only hurt each
  other when going fast (`drive.friendlyRamMinSpeed`), so a column of trucks can jostle without
  wrecking itself. Tanks aren't hurt by any vehicle running into them (nor by ramming one).
- **[D67] Vehicle wrecks block paths.**
- **[D68] Vehicles can capture points,** behind a setting so it can be turned off later.
- **[D69] Longer levels.** Missions need more room for vehicles and everything else. A new,
  longer mission shows vehicles off (Breach stays the short template): wider (1.5–2 phone
  screens), much taller, more enemy variety, several capture points (to test money too).
- **[D70] Unified armor (was Q39).** Armor reduces damage by a percentage and can be
  directional; some weapons pierce armor. One rule for everything:
  `damage taken = hit × (1 − max(0, armor from that direction − pierce))`. Shotgunner 10 %,
  Shield 80 % (front), truck 60 %, tank 99 % (front and sides; sides 97 % since [D197]) / 90 % (rear). Pierce: sniper
  5 %, rockets and tank shells 50 %, being run over 100 % (armor doesn't stop a tank running you
  over; a truck smashing into a tank damages the truck too).
- **[D71] Grenades have two damage sets.** The explosion: small area, decent damage, 50 % pierce
  (a Shield right next to it gets hurt). The shrapnel: reaches much further, many pieces, a
  little damage each, 0 % pierce (a grenade going off well in front of a Shield does little).
- **[D72] The tank has just a cannon,** for now. It fires slowly, giving people a chance to kill
  the tank. Vehicles reverse when you pull back.
- **[E12] Bullets through walls, later.** The armor rule can cover it (a wall's armor and a
  weapon's pierce; walls themselves stay unbreakable). Deferred; every damage path already goes
  through `src/sim/combat/armor.ts`, so it stays open.

## Respawn screen (owner session 2026-11)

- **[D73] A lean respawn screen that gets you back in fast.** No header (attempt number,
  soldiers used, time reached, objective), no "History changed" captions, the key behind an ℹ️
  button. Spawn points are the first timeline rows (short), with a marker at each point's next
  entry that moves right as soldiers spawn there; soldier rows show a role icon and number
  (placeholder icons, real ones from the owner later), and inert rows are shorter. One role
  button sits beside DEPLOY (same height, narrower) and opens a menu of roles; on an existing
  soldier it's locked (🔒) and DEPLOY reads REDEPLOY. The map runs full height beside the
  timeline. The screen opens on the quick-redeploy choice, so DEPLOY is one tap back in. (The
  role menu is where "certain roles only at certain spawn points" would go, if wanted later.)

## Owner playtest gripes (2026-11)

- **[D74] Doors are open-only (was Q8).** Opening only opens; closing is its own recorded action.
  If two soldiers open the same door, the second keeps it open. (`echo.replayInteract:
  'restoreState'`, now the default: an echo's replayed press only brings the door to the state
  its original press produced.)
- **[D75] No endless sideways traffic.** It wasted time. Roads get enemy gun trucks driving a
  patrol loop instead (an oval or a figure 8): Breach's road two, Mission 5's highway two and
  its service road one. (The traffic code stays for maps that want it; none use it now.)
- **[D76] Resume HP.** The respawn screen shows how much HP a saved soldier has where their
  recording ends (a bar under the O, and its tooltip). A soldier with less than 10 % left
  (`spawn.minResumeHp`) doesn't count as saved: their O shows dimmed and isn't offered.
- **[D77] The timeline groups soldiers under their spawn point,** with branch lines from the
  spawn row down to each soldier (like a git graph). Within a spawn point, soldiers you can
  resume come first, earliest resume first; the rest follow (by spawn time). Each spawn point
  can be folded: its soldiers become thin unlabeled lines with a dot for how they end.
- **[D78] Readable soldiers, safer rockets.** Every soldier wears its role icon on its circle.
  Rocket and tank-shell auto-aim go for vehicles first and lead moving vehicles (the AI too).
  Auto-aim never fires an explosive (rocket, shell, grenade) when one of ours would be in the
  blast. Auto-aim can be turned off per role (Controls settings), and on touch you can aim by
  hand: touch the battlefield where you want to aim and hold to fire (it overrides auto-aim
  while you hold it; the old aim stick is a setting).

## Sharing (owner session 2026-11)

- **[D79] Shareable replays, no server.** A run (finished or in progress) packs into a link:
  every recording plus the timeline, compressed into the URL after `#replay=` (a 3-life Breach
  win is ~3.5k characters; long runs make long links). Links point at the exact deploy they
  came from (Netlify's per-deploy URL), so updates never break them. Opening one plays the
  whole thing; a finished run offers "Play this mission", an in-progress one "Continue from
  here" (it becomes your save for that mission, after a confirm if you already have one). The
  title screen lists missions in progress (Watch / Share / Continue) and the last 3 wins per
  mission (Watch / Share), kept in localStorage. Short links via a server are for later
  (PHASE15).

## Map blocks, generation and the world map (owner session 2026-11, PHASE13)

These replace the PHASE13 sketch's "chunks along a vertical spine".

- **[D80] Levels are stitched from human-authored blocks.** Like Rogue Legacy, or better,
  Carcassonne: hand-made pieces of map with their fortifications and soldiers baked in, stitched
  together at random from a seed. A block is **15 × 15 paintable cells** (odd, so roads and
  gates centre). Wider blocks (30 × 15) may come later. Hand-made missions can be built from the
  same blocks.
- **[D81] Edges are named tags, and each tag paints its edge.** A small vocabulary (grass, road,
  stream, water, concrete, …). A tag fixes the cells along its side (the corners are free) and
  says whether that side can be crossed: an edge that is all water, mountain or wall blocks
  movement. Blocks join only where their tags match exactly; no fuzzy matching, so seams always
  line up. In the editor, picking a tag paints and locks that edge.
- **[D82] Rotating and flipping blocks is always allowed.** It's top-down, so nothing has an
  "up". A fortification that ends up facing away from you is a feature (you came round behind
  it).
- **[D83] Generation: frame first, then fill in scan order.** The frame decides the big shape:
  the enemy base (all-concrete edges) in the northern 2–3 rows, player entries (drop zones,
  beach landings) in the southern 1–2 rows, and a few impassable seams picked at random while
  keeping a continuous path (preferably several) from start to end, which creates branches and
  choice. The frame only says *barrier* or *open*; any barrier tag satisfies a barrier. Then blocks
  are placed in scan order, matching exact tags against neighbours already placed. Seam tags
  are **not** decided up front (owner: that over-constrains). Lakes, rivers and mountain
  ranges come from the blocks themselves. The editor groups blocks by edge layout, so gaps in
  coverage are visible.
- **[D84] Emergence over scripting.** Encounters aren't scripted: build a fortification, put
  soldiers in it, and the AI plus the player's echoes make the story. No timelines or bespoke
  paths per enemy (the toybox shmup's trap).
- **[D85] Overfilled blocks and a budget.** Every block lists far more than a reasonable
  number of enemies, barriers and structures. When a level is generated, each block gets a
  budget and spawns as much as it can afford. **Priority 0** is free and always spawns
  (terrain, structures, sniper perches, capture points, mandatory props like signs and lamp
  posts). **Priorities 1–5** spawn in order while the budget lasts (e.g. perimeter guards first,
  a second sniper or a tank's support troops last). **Groups:** members only spawn if the
  group's anchor did. Heavy cover can be low priority and/or high cost. Groups can be saved as
  templates and stamped into other blocks as copies. The budget is spent once, when the level
  is made, and never changes between attempts.
- **[D86] Budgets grow with the campaign.** Enemies gain funds as the campaign goes on, so later
  blocks are full and early ones much easier. A level can also get one budget spread across
  it, later parts harder. Enemy costs use the same units and balance as the player's, with a
  separate threat price where the player's price doesn't fit (the player's Rifleman is free).
- **[D87] Ground is painted; walls and buildings are placed.** Natural terrain is painted on the
  cell grid, Warcraft 2 map editor style, with a few basic ground kinds and placeholder gradient
  transitions. Water painting is impassable; other ground is visual only. Walls, buildings,
  cover, gates etc. are placed things, free of the grid.
- **[D88] The block editor is part of the game.** `?scene=editor`, desktop first. The owner's
  blocks become the official ones (download JSON, send it in, it's committed to the repo).
  Players get the same editor for custom blocks and missions, shareable with friends later. Play
  the block straight away in the real game.
- **[D89] The world map is a Carcassonne board.** 6–9 blocks wide (wider gives more options: you
  don't have to conquer the whole map), built as in [D83], then **carved** into levels along
  natural seams (beachhead up to the road, the road to a base, storm the base). The board is
  rectangular; a level can be an irregular shape with areas blocked off. The world map shows a
  low-detail view of the levels (their ground), so you know roughly what you're getting into.
- **[D90] Carve first, then make each level.** Once a level's blocks are known, the generator
  places its objectives and connections sensibly: entries where it borders the start or land
  you hold, objectives toward its far side (authors mark objective slots in blocks).
- **[D91] The world map has no memory of battles.** Each level is self-contained. The campaign
  passes in tuning values and unlocks: enemy funds grow over the campaign; capturing a fuel
  depot raises income or starting cash; factories may unlock units; which levels you've taken
  decides where you can go next and from which side (hold the land beside a base and you can
  attack it from either side).

## Squads and rally points (owner session 2026-11, PHASE13)

- **[D92] A squad is a roster plus rally points.** No placed soldiers and no routes: a block
  author places rally points and defines the squad that uses them (units with a role and a
  priority each). Every unit spawns at a random rally point of its squad (seeded). Turrets,
  mines, cover and walls are still placed things. Replaces [Q54]'s routes idea and the anchor of
  [D85]: no anchor units. The budget order gives the progression on its own (a tank at
  priority 1 with riflemen at 2: early levels get riflemen, later the tank, much later both).
- **[D93] The idle loop.** Loiter for a random time (min–max per unit type), then score every
  rally point of the squad, including the one it's at: distance from me (some units like to
  stay, others to travel), danger there (where fighting is), whether its side is under attack
  there (some run to help, others keep their distance), friends already there, cover there
  (snipers love it, trucks and tanks avoid it), plus random variance. Go to the best; walk when
  patrolling, sprint to reinforce. Repeat on arrival. Because it reacts to the player, enemies
  reinforce the side you attack, fall back when overwhelmed, and lead you into snipers and MGs.
- **[D94] Arriving means taking a position**, not standing on the point: near it, spaced from
  others, behind cover from the front, out of vehicles' way.
- **[D95] Retreat weighs position as well as health.** Behind cover with friends around:
  hold on until nearly dead. In the open, shot at by someone in cover: pull back early.
  Retreat to the best rally point (friends, away from the fight), spread out there.
- **[D96] Bases are alive before you arrive.** Soldiers far from us keep roaming between rally
  points (cheaply, without looking for targets) instead of sleeping in place.

## Tile matching (owner session 2026-11, PHASE13)

These replace the edge tags of [D81] and the frame of [D83] (the enemy base still grows from the
top, [D102]).

- **[D101] Edges match by tiles, no tags.** A block's edge is its outer row of tiles. Two blocks
  can touch when every tile on each side has a tile of the *same type* within one place on the
  other (straight across or diagonal). Types are exact: grass only meets grass, so every change
  of ground (grass → sand, grass → concrete) is a transition block, authored on purpose; harder
  zones (concrete) can be kept apart by having few transitions. Design blocks with features
  **crossing** edges (a road or river through the middle, a wall cutting across, a shore over
  half an edge), never running along one. Presets in the editor paint standard edges (grass,
  grass road, grass river, shore, ridge, concrete, base wall); they're conveniences, not rules.
- **[D102] Levels grow from both ends, then a path is cut if needed.** The enemy HQ goes in the
  top row and the player's start in the bottom row (blocks marked with those roles); then the
  two sides take turns placing matching blocks next to their own, the enemy taking about a third
  of the turns (`tuning.grow.enemyShare`). Concrete spreads from the HQ, grass from the start;
  they meet through transition blocks. No frame: lakes, rivers and ridges come from the blocks.
  If there's no way from the start to the HQ, one is cut (water → bridge, rocks → pass, wall →
  breach), only where it must; a cut is a natural choke point and level boundary.
- **[D103] Rocks and Concrete Wall are tile types**, solid for now: they block movement and
  shots. Later they'll get height (enemies shooting down from walls and cliffs). Placed walls
  stay for detail inside a block; edges are paint only.
- **[D104] Rarity comes from connections.** No rarity setting: a block's rarity is how many
  blocks it can sit next to. The connection graph (world viewer and editor library: "Block
  connections…") shows it: well-connected blocks in the middle, rare ones at the edge.
- **[D105] Bigger levels, bigger world.** A level is about 10 blocks long and 2–3 wide; a
  campaign is 5–6 levels from the start to the base, more when attacking along several fronts.
  The world board is 8 × 60 blocks (six bands of levels, about three fronts side by side).
  Enemy budgets are per block (`tuning.world.budgetPerBlockFirst/Last`, `tuning.level.budgetPerBlock`)
  so they scale with level size.
- **[D106] The main button starts a random campaign** (owner, 2026-11). It generates a world map;
  you pick which level to attack: any level of the first band, or one directly north of a level
  you hold (levels are still played attacking north). Winning takes the level, and every level
  taken raises the next levels' enemy budgets (`tuning.campaign.budgetGrowthPerLevel`, on top
  of the bands' own ramp). Taking the enemy HQ's level wins the campaign. One campaign at a
  time; nothing else carries over yet ([D91]). The handmade missions stay on the title screen
  under the campaign button. (PHASE14, [D116]–[D126], replaces the per-level growth with battle
  time and adds what carries over.)

## Levels cut to the terrain (owner session 2026-11, PHASE13-d)

The owner: rectangles cut before looking at the terrain made bad levels (a lake in the middle,
the objective in the lower third, no visible way on), and every level got the same grass strip of
spawns. Levels follow the terrain now, and the crossings between them decide spawns and
objectives.

- **[D107] Campaign battles keep the board's orientation (owner, 2026-11-23).** Attack zooms into
  toward the opening spawn while battle loads. Flat tiles and textured terrain stay aligned while
  the detail fades in. Back to the campaign ends the replay and reverses the zoom from its current
  view. (Owner, 2026-12:) maps never rotate, not even in the world playtester; the rotation code is
  gone, and old saves with a rotated (`-r<q>`) mission id are dropped. The map fills the screen, with Attack or Resume above the selected territory.
  Level symbols are explained by the info button. Campaign management is under the gear.
- **[D108] Every exit is an objective; entries are spawns.** A crossing into ground you don't hold
  is a capture point, and the level is won when every one is ours. A crossing from ground you hold
  (the start edge, or a level taken) is a place to spawn from the start. So the same crossing is
  an objective from one side and a spawn from the other. Taking an exit also opens a spawn point
  there straight away (owner, 2026-11).
- **[D109] Some ground is in no level.** Big water, rocks and walls between levels belong to no
  level (the ocean down one side, a lake): visible from the levels next to it and on the world
  map, never played. A level's map shows the ground around it, but only its own is walkable.
- **[D110] Levels are sized by ground, not by shape.** About 20 blocks of walkable ground each;
  long and thin or big and square, whatever the terrain gives. Levels under 10 blocks merge into
  a neighbour; a walled-off pocket (a yard entered from the start edge) joins the nearest level
  instead of being blacked out.
- **[D111] Islands near the shore get a bridge and an optional outpost** (owner suggestion).
  The outpost is a capture point that isn't needed to win: taking it gives a spawn point and
  income like other capture points. Islands too small or too far stay unplayable.

## Spawning in (owner session 2026-11, PHASE13-d)

- **[D112] Reinforcements arrive during the lead-in.** Infantry parachute onto the deployment
  point when there is no authored entrance. At a road reinforcement point a captured checkpoint
  opens the supply door, and a truck backs in to unload infantry. At an AA-controlled drop zone,
  destroying the defending guns secures the point. Capturing a beachhead opens a landing craft
  route to shore. These approaches start after the unlock.
  Trucks and tanks stay on the ground. Echoes use the same arrival animations. Troops become
  interactive at touchdown or dismount, when the countdown ends. The southern HQ range runs a
  repeatable reinforcement drill with enemy practice targets using the same three entrances.
- **[D113] Neighbouring ground on screen is walkable.** No invisible walls: a level's map shows
  some of the levels around it (with a light haze) and you can walk there; only ground beyond
  that margin is the map's edge. Levels on the start edge get a strip of ground beyond the board
  to run in across.
- **[D114] No enemies start near an entry.** Generated levels keep enemy soldiers' rally points,
  turrets and mines `carve.safeEntry` tiles from every entry.
- **[D115] You choose your first soldier.** A fresh mission opens on the respawn screen (role and
  spawn point); `flow.skipEmptyRespawn` is now off by default.

## Reacting to fire (owner session 2026-11, PHASE13)

- **[D97] Enemies react to being shot.** A hit tells the soldier where it came from (and wakes
  its squad). Near cover: it takes it. Just out of range: it gets in range. Can't see the
  shooter: it steps toward it to get a line of sight. Far out of range: it charges in or falls
  back to friends, by type and health (shields, shotgunners, riflemen and vehicles close in
  when healthy; grenadiers, snipers, gunners and bazookas fall back).
- **[D98] No yo-yo.** A badly hurt soldier is wounded for good: it falls back once, makes that
  spot its post and fights from there; it never advances again. After being shaken, a soldier
  stays cautious for a while (no advancing, no walking back to its post).
- **[D99] Squadmates protect each other.** When one is hit, nearby squadmates may step between
  it and the shooter (shields most of all), which is how shields cover allies.
- **[D100] A torn-up squad joins a healthy one.** Below `ai.routStrength` of its starting
  strength, a squad falls back to the nearest squad still above `ai.healthyStrength` and
  defends that squad's ground from then on, so tension builds toward strongholds.

## The campaign (owner session 2026-11, PHASE14)

The owner considered one continuous campaign (shared clock across levels, soldiers walking
between live levels, leaving a level mid-battle to take a neighbour) and parked it as a later,
larger effort. PHASE14 is the basics: levels are still fought one at a time, but money, enemy
strength and surviving soldiers carry over, and the world map tells the story between levels.

- **[D116] Taking the enemy HQ's level wins the campaign** (confirms [D106]). Other levels are
  optional: you take them for what they give. The final report counts how many you took.
- **[D117] Survivors become reserves.** When you win a level, every soldier of ours alive at the
  win, plus every rescued soldier (an O) never resumed, joins one campaign-wide pool of
  reserves. A reserve keeps its role (a surviving tank is still a tank) and is a **free spawn**:
  it enters at full HP from any entry at any time, like a new soldier you didn't pay for. A
  reserve who dies is gone; unused reserves stay in the pool. The pool is shown waiting at the
  edge of the level they came from, for show only.
- **[D118] Money carries over.** Your balance at the win is the next level's starting money
  (debt resets to $0). Some levels raise income: their bonuses add to your base income for the
  rest of the campaign, so later battles have a lot more money and are more dramatic.
- **[D119] Enemy strength grows with battle time.** A hidden campaign stat, the enemy's funds,
  grows with every minute of battle time you spend (the battle time of the levels you take).
  Each level's enemy budget moves from its own starting budget toward its full budget as it
  grows, so late levels are full. Replaces `budgetGrowthPerLevel` (per level taken). Quick wins
  mean weaker enemies later.
- **[D120] (Superseded by [D227].) Starting roster: Rifleman, Grenadier, Machine Gunner and Shield.** The other roles
  (Sniper, Shotgunner, Bazooka, Gun truck, Tank) are unlocked by taking levels that offer them.
  Every role must be unlockable in every world.
- **[D121] Level tags stay simple.** Enemies are all budget based, so the only threat tag is
  **Elite enemies** (a level with a higher budget than its neighbours). Rewards are **Unlocks:
  \<role\>** and **Income+**; income and cash come from objectives on the map (capture points,
  bounties), not from special spawn logic. Big rewards go together with elite enemies, and the
  best ones tend to sit at dead ends, off the way to the HQ. All levels' tags are visible from
  the start, so you can plan a route. The map shows what matters for your choice, not raw
  numbers (no block counts or budgets).
- **[D122] One level at a time; you can retreat.** Attacking a level makes it the campaign's
  active level. You can leave it for the map at any time (it keeps its save), but until it's won
  the only thing you can do there is resume it: other levels can be looked at, not attacked.
  Retreating costs nothing. A campaign can't be lost, only scored. A won level is locked: you
  can watch its replay, not change it. (Owner, 2026-11: one at a time keeps carry-over simple:
  money, reserves and enemy funds settle once, in order, and a level's held neighbours can't
  change under its save.)
- **[D123] The map tells the story between levels** (SMB3 overworld style). Back on the map
  after a win: the level gets a "taken" outline; enemy levels bolster ("+🔫", "+🛡️" pills float
  up and fade); the soldiers who fought pour into the level, the dead turn into ☠️, the
  survivors wait at its edge (the reserves); your income ticks up. WW2-style arrows show where
  you can attack from (the start edge or held ground). A final animation of soldiers moving
  across the map comes later.
- **[D124] Reports.** After a level: the existing results screen (same stats, radar, replay)
  extended with the campaign: reserves gained, money carried, income and unlocks gained, battle
  time; Continue goes to the map. After the HQ: a final report (money earned and spent, battle
  time and real time, soldiers spawned and lost, levels taken) that fits one screen without
  scrolling, so it's easy to screenshot.
- **[D125] The title screen is the campaign.** Start Campaign, plus Resume Campaign when one is
  saved; starting a new one while one is saved asks first. The editor, random levels and the
  hand-made missions move under "More…". One campaign at a time.
- **[D126] A campaign keeps its blocks.** It stores the blocks it was made from, so editing
  your blocks can't change a campaign in progress (answers that part of [Q58]).

## Pacing and difficulty (owner session 2026-11, PHASE16)

Playtest: the core loop is fun, but levels are a slog (Breach too; bigger maps make it worse),
especially on a phone. An hour in, no level was done.

- **[D127] Progress in a ~30-minute session.** Each level is much shorter (smaller levels, about
  half of today's); the world map stays the same size, so a campaign can still be long.
- **[D128] Shorter lead-in.** The countdown and run-in before each life go from 5 s to about 2 s:
  less waiting, and soldiers arrive closer together, so they're easier to coordinate and save.
  A flag stage takes 3–3.5 s (was 4).
- **[D129] Win a level by taking most of its exits.** Only exits into other levels count; you need
  a majority: ⌊n/2⌋ + 1 (1→1, 2→2, 3→2, 4→3, 5→3). The HQ (and the far-end flag of a level with
  no exits) is always needed. Taking the level takes all of it: every exit counts as yours
  afterwards (spawns from all of them in the next levels).
- **[D130] (Off for now, [D136].) More capture points, at natural ingress points.** Levels get capture points along the
  way (each a forward spawn), so you can jump further into the fight and spend what you've saved.
  They go on roads, clearings, corners and the edges of buildings; the middle of a field only when
  there's nothing else.
- **[D131] Unit strength is content.** No explicit tiers: blocks give heavy units (snipers,
  vehicles) low priority, so low early budgets buy simple troops. Enemy budgets start much lower.
- **[D132] Weaker enemies than you.** The AI is worse than the player: shorter sight than your
  rifle's range, slower to react, more misses (worse with distance), pauses between bursts.
- **[D133] Slight health regeneration** after a few seconds without being hurt, so unavoidable
  chip damage isn't permanent. Off on Hard. (Later: a Hospital capture point boosts it.)
- **[D134] Difficulty is chosen per campaign** (Easy / Normal / Hard), because it can change the
  world's generation. Presets set enemy budgets, AI handicaps, regeneration and starting money.
- **[D135] Pacing is measured.** A headless benchmark brute-forces generated levels (random-ish
  lives that lean toward the objectives; enemies that attack) and reports lives and battle time
  to win, so tuning has a target.
- **[D136] Many weaker enemies; only exits are capture points** (owner playtest, 2026-11: the
  first pass was too easy, with too few enemies and capture points everywhere). Levels have more
  enemies (higher budgets), each weaker than you (less HP, less damage, `ai.enemyHpScale` /
  `enemyDamageScale`), so fights have tension without being a slog. A level's capture points
  are its exits (plus optional island outposts, [D111]); no in-level forward points
  (`carve.extraCapturePoints` off; supersedes [D130] for now). Exits are guarded: blocks holding
  an exit get more of the budget, and the nearest squad holds and retakes each exit flag.
- Mines are fine as they are (owner). Later: concealment (bushes, trenches; running makes you
  visible, snipers start concealed) and a phone pass (zoom out, smaller minimap, keep the target
  on screen).

## Making fights matter (owner session 2026-11, PHASE17)

Playtest of a whole Normal campaign: most levels fell to one or two soldiers; the AI stood still,
ran back and forth without firing, and lost 6-v-1 fights; thousands of dollars and nothing to
buy. The echo loop only matters when one soldier can't win alone.

- **[D137] Enemies are competent and aggressive.** Undoes most of [D132]: sight at least the
  rifle's range, quick reactions, full HP and damage (`ai.enemyHpScale`/`enemyDamageScale` back
  to 1). They shoot back when attacked and sprint only to close in, escape or reach nearby cover.
  **Outnumbering you, they rush; outnumbered, they flee.** Players can lure them into traps and
  flank them with echoes. Difficulty presets still tune them.
- **[D138] Enemies regenerate and regroup.** Wounded enemies who get away heal like ours, and
  join a squad nearby (preferring one near objectives, with more living soldiers), then patrol
  there: escaped enemies reinforce what you still have to take.
- **[D139] A level is won by taking every objective, or killing every enemy soldier.** Objectives:
  every exit plus one prominent position (the centre of an open field, a corner of the map, the
  inner room of a fortress). Entries you hold are yours from the start (green flags). Replaces
  [D129].
- **[D140] The objective HUD is icons.** A row of flags that turn green when taken, and a 🪖×N
  counter of enemies left that becomes single helmets once ~10 are left. Glanceable while
  fighting; less text everywhere.
- **[D141] (Role buying superseded by [D230].) Tech points buy roles.** A secondary currency, a reward for taking a level (more for
  dead ends and harder levels). On the world map, the roles you don't have are greyed icons you
  buy with tech points. Replaces level unlocks ([D120]'s unlocks, [D121]'s "Unlocks:" tag).
  Money carries over in full; it must be worth spending (every soldier worth its cost; the free
  Rifleman is not the best).
- **[D142] A dev arena.** A footer "Dev" link opens tools, including a TABS-style arena: soldiers
  on each side (role, count), each side HUMAN / CPU EASY / CPU NORMAL / CPU HARD (the stats that
  setting gives), cover pieces to place, GO, see who wins. AI drives both sides. For balance.
- **[D143] Generated levels aren't trivially short.** No exit (objective) right next to an entry;
  walled bases are playable levels (elite ones, with rewards), not blacked out.
- **[D144] Touch controls:** the first finger anywhere is the movement stick; a second finger
  tapping fires at that spot. Pushing the stick out to an outer ring sprints (no separate
  button), and sprinting is faster.
- **[D145] Bullets fly.** Gun shots become fast projectiles (visible streaks; speed per gun), so
  sprinting and zig-zagging can dodge. Same simulation for fast-forward and live (determinism).
- **[D146] Bullet drop and covering fire** (owner, 2026-11). A gun's range is its range at full
  speed and damage; past it a bullet slows (per gun), does less damage with its speed, and lands
  when too slow (a puff where it lands). Soldiers shot at (a hit, or a bullet whizzing close past)
  know roughly where it came from: they scramble for cover and fire back toward it, even beyond
  their range or sight, for a few seconds. Behind cover with the enemy in sight and within their
  bullets' reach, they stay and shoot instead of chasing. Two soldiers spraying at each other from
  far off is a feature.
- Later: cover and concealment content (bushes, trenches, doors, windows), more tile types,
  owner-authored blocks, a Hospital point; then retune roles in the arena (Shotgunner,
  Grenadier and Machine Gunner need cover to shine).

## Words in the world (owner session 2026-11, PHASE18)

Onboarding should come from the world, not tutorial text: a tutorial mission that doesn't feel
like one, built from in-world text. Short, glanceable, never in the way of the action.

- **[D147] Signposts.** Readable objects in the world. Stand by one: a ring fills (like a
  grenade wind-up), then its frame grows up out of the post, as if you leaned in to read it; walk
  away or fire and it shrinks back into the post. Each kind of sign has its own frame (a wooden
  sign → a wooden frame, a clipboard → paper on a clipboard; a plain default), and any sign can
  name another frame. Text is a glance: a few words. Later: a hub of signs may replace the menu.
- **[D148] Speech is text over a soldier's head, no bubble.** Contrast (outline/shadow) keeps it
  readable on any ground; bubbles would hide the action. The words pop out of the soldier, so
  it's obvious who's talking, and follow them.
- **[D149] Speech markup.** Effects (shake, wave, colour, flying letters, …; easy to add more) and
  pacing in the line itself: a short shout appears at once, a longer sentence word by word, and
  one line can mix both ("INCOMING!!" then "Get behind something").
- **[D150] Chatter (barks) for character, within a noise budget.** Soldiers react: grenades,
  pinned down, low HP, a friend falling (by name), a kill, saving someone, the last enemy down,
  spawning. In a fight only informational lines (incoming grenade) and lines away from where the
  player is moving and aiming; when it's calm (fight over) they can be many.
- **[D151] Chatter is not recorded.** Echoes and live soldiers react to what happens in this run,
  so replays sound different (a different name mourned if a different soldier died). Nods to the
  game itself: an echo shooting where an enemy no longer is ("I could've sworn I saw
  something…"), an echo still shooting a corpse ("And stay dead!").
- **[D152] Every soldier has a random name and a rank that suits their role.** Lines use them:
  `{rankShort} is down!` → "Sarge is down!".

- **[D153] The HQ is the front door** (owner, 2026-11). A hub you walk around like a battle
  (Hades-style): a military headquarters. Signs show the options; signs can carry buttons. The
  lobby has the ARMY OF ONE banner (the title screen is a poster in the world). A skirmish room:
  a clipboard picks the mission (handmade or random), which opens a gate you walk out of to
  start; a TV shows skirmish replays. The war room: a big campaign table (continue / new), a
  projector with campaign replays, a trophy case with records. Out a door, the shooting range:
  a gun table picks your class on the spot, targets at several ranges, cover of each kind; die
  and you're straight back. Dev tools in a side room, open to all for now. Later: the first
  visit loads a tutorial mission, re-enterable from the HQ.

- **[D154] The camera centres on your soldier and pans toward your aim** (owner, 2026-11),
  not always north: action comes from every side (being shot from behind, the range). The pan
  grows with how far out the cursor is, up to the look-ahead distance (`display.cameraLookAhead`
  defaults to 'aim'; `AIM_PAN` in `src/render/camera-look-ahead.ts`). Replaces the 'upAim'
  default from 06-a.

- **[D155] Basic training is the tutorial** (owner, 2026-11). The first visit loads it; after you
  graduate the front door is the HQ (a lobby sign runs it again). Styled like early Medal of
  Honor / Call of Duty boot camp: one long course of stations, each with a gate that opens when
  its task is done (a mission rule any map can use: point captured / targets down / squad dead
  → gate opens). A drill sergeant walks behind a fence beside the course yelling directions
  (speech); signposts carry the bigger instructions; the respawn screen's coach dims everything
  but the control that matters. You can't fail: you respawn. Money is off, classes unlock as
  you go, enemies hold their posts and don't heal. Stations: the respawn screen (rifleman only)
  → run north (sprint) → the range (targets; fire over cover) → capture a flag (it becomes a
  spawn) → the MG nest and its minefield (die; respawn at the flag; shoot the mines; the Sarge
  has words if you shoot them on the first try) → a second flag (unlocks the Shield, opens the
  way round behind the nest) → the shotgunner surprise (respawn as the Shield; resume a saved
  life) → the lever → riflemen behind sandbags (unlocks the Machine Gunner: brace on cover;
  "walk it off" regen) → a rifleman behind a bullet-proof parapet (unlocks the Grenadier) →
  graduation flag → results → HQ.

- **[D156] Basic training is on rails** (owner, 2026-11). "Hand the player the winning formula
  and let them play it out": every station leaves one obvious way through and makes the
  intended outcome happen to a player who just does the obvious thing. A checkpoint flag right
  before each fight (you always respawn at the door); floor chevrons (`>>>`) show where to go,
  big red ones where to sprint; the MG chute is a walled lane with no way round, its gate opens
  a few seconds after Alpha is taken (time for the next soldier to get there and shoot the
  mines, saving the first); ambushes are close and deadly; the respawn screen always walks you
  back in at your newest flag. ~~Basic training's own tuning makes the lessons land (instant
  mines, a stronger Shield, a bigger grenade blast, quick flags).~~ Superseded by [D157].
- **[D157] Basic training uses the real game's stats** (owner, 2026-11): "I do NOT want bespoke
  stats for the tutorial." No tutorial tuning, no per-squad boosts. If a station doesn't work,
  either the real stat needs a tweak (then it changes everywhere) or the station is badly
  designed. Real tweaks made for it: grenades blast bigger (radius 60), throw faster and
  straighter and stop near where they land; flags take ~25 % less time. The minefield is
  simply dense: staggered rows from halfway up the chute to the wall past its exit, no gaps.
  Money: the map just starts you with $9,999,999 and no income.
- **[D161] Sarge is a ghost who shows you** (owner, 2026-11). Watching a first-time player
  (walked round the sandbags, thinking they blocked her shots) showed that yelling isn't
  enough. The drill sergeant now exists outside the timelines: translucent, can't be hurt,
  draws no fire, not in the sim or the tape, and he leaves the fence to share the course with
  you (he tags along behind you). When there's something to show he runs there and waits: in
  R1 he stands at the sandbags opposite the next target ("get right up to them, you shoot OVER
  them"). **The battle never pauses for him.** Ignore him and he heckles ("You got dirt in
  your ears, Private?!? I said GET OVER HERE!!!"). R1's sandbags run wall to wall (no way
  round) and the targets sit behind different cover (open, fence, crate, half wall), each
  named by Sarge. He reacts to the moment (a line marked urgent cuts him off mid-sentence) and
  sets things up ahead: at the start he runs to the door; after Alpha he waits at the gate,
  says it's about to open and to SPRINT, then runs ahead of you through it. When you die he
  laughs ("Happens to the best of us, kid"), and on the respawn view he walks to the spawn you
  should pick (never off screen), says what to do there (the first time: that's respawning, you
  come back and fix it), and heckles if you don't deploy ("Over here, numbnuts!"). The dimming
  coach is hidden in the in-world respawn view (`BT_COACH_IN_WORLD`, code kept); the old
  respawn screen still uses it. Instead the control to use next pulses (`ui/coach/pulse.ts`).
  Sarge runs the map's paths like a soldier (the sim's `findPath`, shut gates are walls) but
  touches nothing. Basic training only resumes on a reload mid-way (sessionStorage
  `aoo:bt:active`); leaving for the HQ or loading it any other way starts over. The first
  screen has him welcome you, introduce himself and tell you to hit DEPLOY.
  **The script is data** (`src/content/sarge-script.ts`, run by `src/app/sarge-engine.ts`):
  RULES (WHEN conditions → DO steps: say, wait, set/clear a flag), ZONES (rectangles; the ten
  rooms are zones already), FLAGS (yours, plus the game's own events as `had:` conditions),
  timers (`inFor`, `flagFor`, `firedFor`, `waited`, `quiet`), PREFS (where Sarge likes to
  stand: a spot, a zone, the sandbags by the next target, or near you) and his timing. Gate
  delays are in the script too (`gateDelays`, applied when the level loads): the designer times
  a gate against how long Sarge talks; the game doesn't make doors wait for speech. The editor
  is a separate page, `?scene=sarge` (`src/app/sarge-editor-main.ts`, `src/ui/sarge-editor/`):
  the course on a canvas where you draw zones and pin Sarge's spots, lines in a plain form
  (conditions as sentences; "Type it instead" shows the raw words), ▶ Play from here opens the
  game at a station (`?station=r3`, `content/maps/basic-training-stations.ts`) with "← Sarge
  editor" back. Your copy is kept in localStorage over the repo default (download it to commit).
  Exception to "all text in strings.ts": Sarge's words live in his script. Open: pacing (speech
  vs. how fast you move) and what he does when you outrun a line; tune these in the editor.
- **[D162] The range is three big stalls that zig-zag; Sarge never names a button** (owner,
  2026-11). The one-room range is replaced by three, using lots of space (the map is 2200 wide
  down there, 1400 above; "levels are way bigger than this"): (1) an open field you cross east,
  seven targets spread far out so none is in your face when the door opens (auto-fire on a phone
  would blast them at once); (2) a sandbag lane you walk north, sandbags wall to wall between
  the path and the targets, three mid-range targets and six far ones 800–870 out (far past the
  rifle's 520: bullets lose speed and damage, and held fire loses accuracy; 150 HP, six hits), so
  standing you mostly miss and braced on the bags you don't so you must come up to the bags, brace
  (a chosen stance now, [D160]; a painted BRACE mark teaches it) and aim; (3) live fire west
  along a long concrete wall with bushes, five machine guns spread beyond it, then north out of
  the far west door, which opens when they're dead. Stall doors open from mission rules; gate
  delays are in Sarge's script. "Walk it off" plays any time you're hurt. Instructions are
  painted on the ground (WASD, or a thumbstick on a touch screen; MOVE / SPRINT / FIRE / BRACE)
  instead of signs, and Sarge's lines stay in-universe and device-neutral. He charges ahead at
  spawn ("Follow me, trainee!") and nags every couple of seconds if you stand still; on the first
  screen he nags if you don't deploy. He only reacts to being shot at after *sustained* fire
  through him (six shots within four seconds), with varied lines: a stray shot, or auto-fire
  sweeping past, is nothing. Real stats ([D157]); the MG count, spots and the far targets'
  distance are the knobs.
- **[D158] How far you can look and aim** (owner, 2026-11; PHASE20 [D160] made bracing a chosen stance and dropped the mounted shuffle / scoped walk): every soldier braces on cover (still
  next to it: a tighter cone and a little more reach); standing still looks a bit further;
  the Machine Gunner further (mounted: further still, and its range grows ×1.15 firing across
  cover, like the Sniper's); the Sniper much further, most of all braced. Looking far out zooms
  in, per class (`src/content/camera.ts`: Sniper a lot, MG a little, the rest barely). A mounted
  MG can shuffle along its cover and stay mounted; a set-up Sniper can walk slowly and keep the
  rifle up (sprinting drops both). Phones zoom out so a rifleman's range fits on screen toward
  the aim. Touch (tap mode, the default): touch on or near the reticle grabs it and drags the
  aim; a touch anywhere else is the move stick. While moving, a second finger aims where it
  touches and fires while held (hold = full auto), as before; standing still with the reticle
  grabbed, another finger fires. No fire button. The reticle is always right under the finger
  (owner: anything else, by share of the screen or scaled, was "VERY difficult to aim"); the
  camera pans and zooms toward it, so holding near the edge looks further, up to the reach. The camera keeps the aim point on screen,
  and (except the Sniper's scope) the soldier too, zooming out when both don't fit; on phones
  the minimap is smaller and faded. In basic training this is taught by distance: R5's riflemen stand
  past auto-aim (and past their own sight) from the sandbags, so you mount the MG and aim it
  yourself; the gap in the bags lets a Shield walk up, into too many of them. The last room is
  a sniper range: snipers and machine gunners behind a fence far to the east, past auto-aim,
  guarding the graduation flag; sandbags by the door to brace on. Dying there unlocks the
  Sniper. (Owner, after a Grenadier walked up and grenaded them on auto-aim:) the guns are
  spread out so one grenade can't get two, a staggered minefield runs from the flag to their
  fence so nobody walks into throwing range, the flag sits inside the MG's reach, and enemy
  Snipers see further everywhere (`sight` 1.42 × `ai.sightRange`, ~850) so they open up well
  before you reach the flag. The sandbags by the door are heavy (they fire back at your shots).
- **[D159] No wind-ups: fire, then reload** (owner, 2026-11): "The wind up should be the reload
  *after* the weapon fires." Grenades, rockets and tank shells go the moment you press fire (a
  grenade to where you aim); the old wind-up time moved into the reload, and the ring fills while
  it reloads. Holding fire fires again each time it's ready. Gun users no longer get their
  shots off first just because they don't wind up.
- **[D160] Stances and the weapon swap are chosen, not automatic** (owner, 2026-11, PHASE20):
  "Snipers and MGs are both severely hampered by a lack of cover… the automatic transition from
  mounted to unmounted or scoped vs pistol is confusing and sometimes frustrating." Manual
  controls replace standing-still-to-mount and standing-still-to-scope ([D40], [D59], [D158]),
  which stay as an **auto** option. *(The controls below changed in [D260]: the icons, Q and
  long-press; the rules stand.)*
  - **Stance icon (bottom left)**, **Z** or a tap. Always shown: a white outline round a black
    fill that rises (green, orange, red) to your health. The outline turns blue and pulses slightly while cover is in
    reach to brace against, is cyan once settled, blue while settling, and is faint when the
    button can do nothing.
    Standing is the default. Press near cover: **Braced**: slide up to the cover (`stance.snapSpeed`),
    settle, and the camera leans across it. Machine Gunner anywhere: **Deployed**. Sniper with no
    cover: **Prone**. Another press stands up. Running and Climbing show in the icon but aren't chosen.
  - **Settling takes a moment and nobody fires meanwhile**, any class, any weapon: braced
    `brace.seconds` (per class in `brace.secondsByRole`), prone 0.25 s, deployed 0.5 s, a weapon
    swap 0.2 s. Moving lets go of braced and deployed (keyboard: just walk away). A prone Sniper
    crawls at 0.35 × speed; sprinting stands it up. Climbing (trench, ladder) drops any stance.
  - **What it gives**: braced, firing across its cover: the full cover bonus (spread/recoil for
    everyone, the MG's `mounted` numbers, the Sniper's `coverSpreadMultiplier`, range ×1.15 for
    Sniper and MG), nothing aimed off it. Prone: 70 % of the Sniper's bonus anywhere, plus a 5 %
    chance a shot at you misses (like a trench). Deployed with no cover at all: 60 % of the MG's
    bonus and 5 % dodge; on cover, the whole of it across the cover. (Numbers: `tuning.stance`.)
    Scope zoom, and the extra look reach, only while settled in a stance.
  - **Weapon icon (bottom right)**, **Q** or a tap: everybody has one, a Sniper swaps pistol ↔
    rifle with it (starts with the rifle; prone with the pistol is allowed). A readiness meter
    on every weapon: a white outline with a black fill (no box); after a shot the fill turns
    yellow and the black wipes down over it from the top as it reloads (grenades, rockets and
    shells too). An outline only lights up if its button can do something: the weapon's for a
    Sniper (swap; blue while swapping), the stance icon's when it can brace, go prone, deploy or
    stand up. Otherwise it's faint. Trucks show an MG, tanks a cannon. Placeholder silhouettes
    (`src/content/ui-icons.ts`), muzzle up.
  - **Auto**: right-click or long-press an icon: an **A** in its corner, remembered
    (`aoo:auto-stance`, `aoo:auto-weapon`). Auto is the old behaviour: still by cover (a Sniper
    anywhere) settles in, moving lets go; the Sniper carries the rifle while settled. The AI and
    scripted inputs are auto for now.
  - **Touch, twin sticks** (owner, 2026-12): walking lets go of braced and deployed, like on a
    keyboard, but "only if you tilt it significantly" (`TWIN.walkOffTilt`); a slighter tilt does
    nothing. Also in auto, and in the HQ, so walking away from a sign closes it.
  - **Touch, the older one-finger schemes**: braced or deployed can't walk, so the first finger is
    the reticle (aims, fires while held) and swings across the cover when you settle; the stance
    icon is how you leave. In auto (the icon does nothing) and in the HQ (an open sign hides it)
    a real push of the stick lets go there too.
  - Echoes replay the stance (a `stance` action in the recording) so range and who-hits-whom match.
- **[D161] Enemies sense, they don't read minds** (owner, 2026-11): "It's like shooting at
  Spider-Man: they dodge before anybody realistically could react." Reacting to a bullet isn't
  instant: taking damage ~0.05 s, a bullet whizzing past ~0.15 s (`tuning.ai.hurtReactSeconds`,
  `nearMissReactSeconds`); a whizz gives a direction, not a position (the guess is off by up to
  `nearMissBearingError`, so farther shooters are guessed worse); and the near-miss radius is
  smaller (0.9 m). Direction, longer term: a full senses system, sight and hearing, with
  things making noise (shots, impacts, shouts), soldiers hearing within a range, a "heat" that
  rises with suspicious/dangerous sights and sounds and fades over time, and visible chatter
  ("!", "whoa!") so the player can *see* what the AI is thinking. Plan: `todos/PHASE21-senses.md`.
  Built: step 1 (reaction delays, fuzzy direction, smaller radius) and steps 2–3 (sounds,
  hearing, heat; `src/sim/ai/senses.ts`, `tuning.senses`); step 4: soldiers say what they notice ("?", "!", "Contact!", "Whoa!", "Must have been nothing"), driven by an alert level in the view.
  **Distances are written in metres** (`src/content/units.ts`: 1 m = 44 world units, a soldier is
  ~0.5 m across); all gameplay numbers live in `src/content/tuning.ts`.
- **Player experience first** (owner, 2026-11): design and test for the player coming in cold:
  they won't read much, they want fun fast, they aren't perfect. See AGENTS.md.

## Art direction: collectible miniatures (owner session 2026-11)

Brief for the artist/image model: `docs/art/`. Data twin: `src/content/miniatures.ts`.

- **[A116] Pieces are collectible wargame miniatures, seen from straight above.** Soldiers and
  vehicles are painted miniature figures standing on gold or silver display bases, like pieces on a
  model war-room table. They slide; there is no walking animation. This replaces the placeholder
  "icon in a circle" look once the art lands. (WW2-ish, generic: no real insignia.)
- **[A117] Pieces are layers.** A soft shadow, a **base** that slides along and does not turn with
  the aim, and a **figure** that rotates on top of it to aim and shoot. Vehicles: the long base and
  hull turn with the heading and a separate **turret** turns to aim. Every layer shares one pivot (the
  image center) and faces +x. Layers make later animation easy (recoil, turn lag, tip-over, being
  "placed" at deploy), no frame animation needed.
- **[A118] Strictly top-down, and it must survive any rotation.** All art is an orthographic
  overhead view, with no baked directional light or cast shadow, so figures can aim at any angle and the
  camera itself can rotate. `npm run check:art` enforces what a script can.
- **[A119] The base's finish says whose piece it is.** Polished **gold** = the soldier you control;
  **tarnished gold** = your echoes; **silver** = enemies; **tarnished silver** = reserved for
  multiplayer / other players. The one thing that must always work: you can find your own soldier in a
  swarm of echoes. Soldier numbers (S1, S2) are **not** drawn on the pieces.
- **[A120] A handful of base shapes show the unit class at a glance.** Round for light infantry,
  angular for armored units (Shield, Shotgunner), long plinths for vehicles. The role-to-shape
  mapping is confirmed in [A122].
- **[A121] One sculpt per role, two paint schemes (ally, enemy).** The enemy is the same figure
  repainted. Art is delivered in tiers (pilot first, then the owner reviews the style before the rest
  is drawn).

- **[A122] Base shapes confirmed (owner, 2026-11-17).** Round = Rifleman, Grenadier, Sniper;
  octagon = Shield, Shotgunner; square = Machine Gunner, Bazooka; long plinths = Gun truck, Tank.
  Resolves AQ59.
- **[A123] Miniature states confirmed (owner, 2026-11-17).** Exhausted echoes use tarnished
  gold plus static/flicker. Dead soldiers use a fallen miniature on a dimmed base. X/O marks stay
  on the timeline; existing lead-in shield/live marker rings remain until restyled, and echo
  opacity stays a setting. Resolves AQ60.

- **[A124] Foot-sized bases and distinctive silhouettes (owner, 2026-11-17).** Infantry bases
  are small foot supports, mostly obscured by the figure; bodies can overhang. The pilot draws
  bases at 55% of their previous scale, with figures enlarged independently for legibility. Snipers wear shaggy ghillie
  suits; Shield units have noticeably heavier armor and shoulders. Roles must read by silhouette
  at gameplay size, not just by color or weapon length.
- **[A125] Soldiers fall off their bases on death (owner, 2026-11-17).** The base disappears
  (broken bases are an alternative for a later art pass). The unarmed, sprawled body is placed
  beside its former position, in the direction the lethal hit travels: a shot from north makes
  it fall south. Bodies may have restrained blood marks. This supersedes the dead-on-dimmed-base
  portion of A123 and the original no-blood art brief. This is presentation only: collision,
  damage, movement and timeline outcomes are unchanged. Directionless deaths use last facing.

- **[A126] Complete the distinctive infantry set (owner, 2026-11-17).** The pilot is approved
  to proceed with the other soldiers. Grenadier uses a classic toy-army-man throwing stance;
  Machine Gunner is visually a two-person crew with an ammo belt and bipod. Shotgunner has
  blocky armor and a short chunky weapon; Bazooka carries a tube projecting front and back.
  The crew remains one game unit, sharing the existing role's health and behavior. Infantry
  base scale is now 0.70× (up from A124's 0.55×); figure scale stays 1.6× for readability.

- **[A127] Animate explosion effects, keep character art static (owner, 2026-11-17).** Deliver
  separate small (grenade) and large (mine/rocket) explosion sheets. Rows are different variations;
  columns are successive frames. Strict overhead projection applies to every frame. Initial
  delivery: three variations × eight frames per size, native Phaser sprite-sheet playback.

- **[A128] Painted terrains choose their own transitions (owner, 2026-11-17).** The terrain
  editor should work like Warcraft II's: paint terrain types, and choose connecting edges,
  inner/outer corners and junctions automatically. The editor preview and game use the same
  transition rules. A broad colour gradient between flat tiles is not the intended result.
  This is a visual rule; tile passability, collision and the stored ground-letter format stay
  unchanged. Reusable masks may composite the existing textures; richer shore/cliff edge art
  can be supplied later without changing how maps are painted.

- **[A129] Projectile readability (owner, 2026-11-18).** Short fading trails and high-contrast
  cores make flying rounds readable. Enemy trails use a distinct colour; the current player and
  echoes share a colour family, with echoes subdued. Grenades retain ground shadows, strengthened
  to make their height/arc clear. Presentation only: projectile speed, collision and damage stay
  unchanged. First-pass colours/widths/durations are adjustable visual tuning.

- **[A130] Finish the remaining image content (owner, 2026-11-18).** Complete the remaining
  battlefield props/states, status/effect images and decorative title/UI/campaign artwork in one
  pass. Keep existing gameplay and interactions. Campaign art surrounds the real generated map;
  title text and controls remain native UI.

- **[A131] Remove unit base plates (owner, 2026-12-16).** Infantry and vehicles draw their
  painted figures and soft shadows directly on the battlefield. This supersedes the earlier
  display-base shape and finish decisions.

## Map editor and big blocks (owner session 2026-11, PHASE22)

- **[D163] One editor for blocks and scenarios.** A scenario is a block marked as a scenario: any
  size, starting spawns, no budget (everything spawns), never used to generate levels. Later it
  gets triggers. Blocks get the scenario pieces too (props, ladders, raised ground…).
- **[D164] Blocks come in whole level slots (15 × 15 tiles).** In Block mode the editor never
  asks for a tile size: you pick a number of slots, 1 to 4 each way (tied to how wide a campaign
  is). Scenarios are sized in tiles.
- **[D165] Big blocks turn and flip like small ones.** Everything is seen from straight above, so
  orientation doesn't matter for play and more of them means fewer dead ends.
- **[D166] Big blocks first.** A board places its HQ and start, then the biggest blocks, then
  smaller and smaller, then fills in with 1 × 1 blocks. Big blocks feel designed; that's why
  they go first. No system cap on how much of the board they cover: that's the designer's call.
- **[D167] Max copies per map.** Each block has a "max copies" setting (default 999: no limit).
  1 makes a unique place, once per campaign.
- **[D168] A big block stays in one level.** Carving never splits a big block between levels,
  so a designed 3 × 3 place is played as a whole.
- **[D169] Budget by area.** A 2 × 1 block's enemy budget is twice a 1 × 1's.
- **[D170] The board always gets built.** When nothing fits a slot, clear its neighbours and try
  again, up to a limit; then place the best match anyway (and cut a path through if needed).

## Entrances and capture points (owner session 2026-12, PHASE23)

- **[D171] Blocks say where you can get in.** Every block you can walk onto has at least one
  **entrance** on its edge (roads, bridges, gates: the obvious ways in). Playing a block, you
  deploy at its entrances. In a campaign, levels are still cut by terrain, but the seams between
  them run through entrances: an entrance on a seam is your way in when you hold the level next
  door, and the flag to take when you don't. Entrances inside a level are nothing. A side with no
  entrance is closed (a crossroads can be entered from one side only).
- **[D172] Blocks' capture points count, and are all needed.** A level is won by taking every flag
  (its exits and the blocks' capture points) or killing every enemy; there is no automatic key
  position any more. More flags means more places to spawn as you push on. So there isn't one in
  every block, no two capture points are closer than a couple of blocks (`carve.captureSpacingBlocks`)
  ; a point you can't walk to from the level's way in is dropped too.
- **[D174] Most blocks carry a capture point; the generator spaces them out** (after the first
  playtest of D172: a level whose only flag was its exit, steps from the entry, was over without
  a fight). After the board is cut into levels, a seeded few go: none within a couple of blocks
  of another (`carve.captureSpacingBlocks`), none within `carve.captureFromWayTiles` of a way in
  or out or the HQ's flag. There's no forced "deep" objective; spacing makes one most of the
  time, and a level that's a long slog from one side to the other is fine.
- **[D175] A level's ways in and out don't bunch.** A level whose ways are all within
  `carve.minWaySpread` tiles of each other joins a neighbour; two ways of one level closer than
  `carve.minWayGap` (met at one block's corner) keep only the one to the earlier level.
- **[D176] The seed tag.** Preview builds show the campaign seed and level (or a random level's
  seed) under the pause button (moved there 2026-12, clear of the HUD), to report exactly which map was played; off in the released
  game, F2 → Debug → "Show seed" either way.
- **[D177] A campaign's block set.** Picked on the campaign map before the first attack, like the
  difficulty: **Official**, **Official + mine** or **Only mine** (your saved blocks, copied into
  the campaign when picked). Only mine warns when the set has no Enemy HQ or Player start block,
  or few blocks. My blocks has **Export all** / **Import…**: every block in one file
  (`army-of-one-blocks`), which is also how a set of blocks is handed over to become the official
  ones.
- **[D173] The campaign always goes on.** If no entrance leads into a level (seams follow the
  terrain, so it can happen), its widest crossing is opened anyway, and the world viewer says
  where, so the block that needs an entrance can be fixed.

## More units and stepping out (owner session 2026-12, PHASE24)

- **[D178] Rifle and SMG, both free.** The Rifleman fires slower (`rifle.cooldownSeconds`
  0.15 → 0.22) and stays the accurate, longer-range default. The **SMG** is a second free role:
  fast fire, more spread, short range (`tuning.smg`), and its bullets fall off quickly past it.
- **[D179] The Shotgunner gets in close.** More HP and armor (`roleStats.shotgun`,
  `armor.roles.shotgun`). Pulling the trigger mid-sprint ends the sprint and fires on that tick
  (`shotgun.fireCancelsSprint`); there is no settle delay after a sprint.
- **[D180] Grenades reach and bite.** The Grenadier can throw while sprinting
  (`grenade.throwWhileSprinting`), throws further (`grenade.maxRange`) and the fuse is shorter
  (`grenade.fuseSeconds`). **No cooking** (holding to set the fuse): too fiddly, above all on
  mobile.
- **[D181] Step out.** A button stops playing the current soldier without dying. Their lane ends
  there, in an **O** (no rescue needed), and they can be resumed from that point at a later
  respawn, like a soldier who died and was saved. While stepped out, they're out of the fight like
  a dead, not-yet-resumed soldier: enemies don't target them. Once resumed, stray fire can hit
  them. You still control every soldier's actions; nobody continues on AI. **No abuse guard**:
  spawning already costs time on the timeline, and abusing the mechanics is half the fun (the
  end-of-run score/style graphs are the counterweight). The lane should look different from a
  saved O (it's a choice, not a rescue).
- **[D182] Scout.** Very weak (low HP, tiny damage), fast, with a much longer sight range. It sees
  through mist, fog and concealment better than others. **What it sees, the team sees** (it
  reveals enemies for every soldier). Also a decoy: running around and drawing fire.
- **[D183] Engineer.** Lays sandbags (placeable cover). **Mines become hidden for everyone**
  unless you're about to trigger one; an Engineer reveals the mines it can see to the whole team.
- **[D184] Mortar team.** A very weak pistol while moving, walks slowly, low HP. Sets up its tube
  like the MG deploys; set up, it looks far away and lobs shells over cover.
- **[D185] Medic.** Very weak weapon. Raises the health regen of nearby soldiers. **No reviving**
  (that's not how the game works), but regen during a replay can turn a past death into a
  survivor on low HP: a save made by healing. Pairs with the Shield (both fragile otherwise).
- **[D186] Vehicles.** The playable sidecar motorcycle is faster than the gun truck, with light
  armor and a forward-arc MG. Troop transports, aircraft with anti-aircraft weapons, and boats
  from water-only spawns are deferred. The Logistics officer (a negative-cost unit) is parked.

- **[D187] Basic training is the real game.** No special unit stats, held posts or hardwired
  behaviour, only Sarge's instructions (and the level itself). If you die, you die: redeploy.
  (The squads' `hold` posts were removed; `SquadDef.hold` is unused.) Basic training gets
  revisited later to teach the new roles.
- **[D188] Concealment piercing.** Like armor pierce, but for eyes: a unit's `concealmentPierce`
  cuts how much concealment (bushes, mist, fog) hides things from it. A bush that hides XX from
  everyone hides 0.8 × XX from a Sniper and 0.5 × XX from a Scout.
- **[D189] Sandbags recharge** like any weapon's reload: unlimited, but not spammable.
- **[D190] The mortar has a minimum range.**
- **[D191] The Medic's aura heals the Medic too.** To keep Medics from being oddly hard to kill,
  their own base regen is a bit lower.

## Combat and AI round (owner session 2026-12, PR #66)

- **[D193] Blasts fall off, cover absorbs them, walls stop them.** Rockets, shells and grenades
  do full damage at the centre, falling off to `blast.edgeShare` at the edge. Cover between the
  blast and a soldier absorbs its share (50 % cover takes 50 % off); a wall or rock in the way
  stops it entirely (the soldier is only rattled, like a near miss). Mines keep full damage to
  their edge.
- **[D194] Corners are 80 % cover, and can be fired round.** A shot that only clips a wall's or
  rock's corner is stopped 80 % of the time; one standing at that corner shoots, throws grenades
  and sees round it (the player too). Sight passes corners.
- **[D195] Reaction is accuracy, not freezing (AI only).** First contact: a short recognition
  pause. In a fight, switching targets, a near miss or a hit *rattles* the soldier: it keeps
  shooting, but wider, for a while (a hit longer than a near miss; harder difficulty = shorter).
  The player is never rattled: this is how the AI controller behaves, not a game rule.
- **[D196] Leading.** The AI aims ahead of moving soldiers by a share of their velocity (Easy
  0.2, Normal 0.6, Hard 0.9; grouping is the aim error). Touch auto-aim leads like Hard, as its
  own tuning value (`aimAssist.leadShare`).
- **[D197] Vehicles are seen and heard; heavy weapons hunt them.** Vehicles are seen from
  further away (tank 1.6×, truck 1.3×) and their engines are always heard, known for a vehicle.
  Bazookas, Grenadiers and Mortars go for vehicles first, and go after an engine they heard if
  nobody is shooting at them. Riflemen take pot shots at a tank when nothing better is in view:
  mostly a distraction, but its sides are now 97 % armor (was 99 %, [D70]), so a few hundred
  hits tell. A Bazooka fires past friends close by; it only holds for a friend well inside the
  blast. Rubble slowing vehicles is part of per-terrain speeds (issue #67, later).
- **[D198] Set-up guns cover a fixed arc.** A deployed Machine Gunner and a prone Sniper fire
  within 90° of where they set up; aiming past it turns the mount slowly (MG 30°/s, Sniper
  60°/s) and they keep firing meanwhile. The player sees the arc's edges as faint dotted lines.
  The Mortar is excluded.
- **[D199] Chasing.** A stronger side follows a lost foe's trail longer and further (with a
  limit, so it can be drawn into a trap). Far from home with nothing to fight (after a chase or
  a retreat), a soldier takes up the nearest friendly squad's rally points for a while, then
  heads home.
- **[D200] Spacing and attention.** Soldiers keep a soldier's width or two apart, always (wider
  in a fight; tucked in behind a Shield is the exception); vehicles a car length. A slow gun (a
  tank's turret, a dug-in MG) can only watch one way: the one it points at dodges, the others
  press in, and flankers circle round it.
- **[D201] The squad-tactics AI is the default.** `tuning.ai.tactics.enabled` is on everywhere,
  the campaign included (was arena-only, [Q73]).
- **[D202] The battlefield field (heat map).** Each side keeps what it knows: foes it has seen
  (for a few seconds) and fuzzy patches where shots came from or noise was heard (an engine
  shades a wide area). From that, a grid per side of **danger** (in reach of a known foe: cones
  for turned tanks, prone Snipers and set-up MGs; known mines; cover between takes off its share
  from that side; a wall stops it) and **opportunity** (where it could hit an exposed foe).
  Allies change it per soldier: too close adds danger, friends nearby take some off, a Shield's
  lee more, and a soldier near a loud weapon that just fired (Sniper, MG, rocket, shell) gets
  extra. Soldiers fight from the best nearby spot (opportunity against danger) and, nearly dead,
  fall back to a spot no known foe covers, farther away and well clear of them (none: the old
  fall-back); half-hurt soldiers keep fighting. They focus fire. One already shooting stays put
  unless its spot is hot; rushing soldiers, Shotgunners and SMGs don't use spots. Difficulty
  changes how well it is used (Easy: re-picks slowly, looks 6 m round, ignores danger on the
  way, bunches, circles instead of cones, no focus; Hard: re-picks fast, looks 20 m round,
  weighs the route). Debug only: the arena's 🌡 per side draws it. `tuning.ai.tactics.field`.
  Owner, 2026-12 (rework): the map is **written by the battle and fades by a share per
  second** (a spike drops fast, a trace lingers; steady additions level off), one per team,
  kept in the battle state. **Every soldier always emits**: danger where it could hit (threat
  by class; set-up guns more; a turret's or set-up gun's arc; walls stop it, cover near a cell
  shields it, a trench too (bullets pass overhead; its rim is a brace), bushes, smoke and mist
  soften it) and opportunity where it could be hit from (more on its
  weak side: outside a slow gun's arc, behind a Shield; cover facing it to brace on, more). A
  moving soldier leaves a fading trail. Friends add a little danger where they stand (a crowd is
  a target; standing still too long invites a sniper) and take a little off around them.
  **Bullets in flight** add danger to every cell they cross by the damage they would still do
  (tapering as they slow; cover that stops some stops their danger behind it). **Noises** add a
  patch of danger, wider the louder. **Seeing an enemy** writes it into the team's shared layer
  with a line of danger to it ("I see somebody!": scouts spot for the team). **A badly hurt
  soldier calls for help**: opportunity around it. A soldier senses the map within its class's
  sense radius (its sight), through walls; the shared layer anywhere. Fighting soldiers still
  tuck in behind cover they can fire over (exact, not by cell).
- **[D203] What soldiers do with the heat map** (owner, 2026-12). **Least exposed way**: a
  path costs more through danger the team senses (`field.pathDanger`), so soldiers go round a
  field of fire, along walls and behind cover, when the walk is worth it. **Courage**
  (`field.courage`: × the class's bravery, × health, more with friends close by): a soldier
  standing in more danger than that gets out to a clearly cooler spot within its courage,
  **sprinting** when the way there is safe; with nowhere cooler it **hunkers down** where it is
  and keeps shooting. Brave soldiers still go toward danger (they close in and pick hot,
  high-opportunity spots), but never to a spot hotter than their courage. **Investigating**: with
  no enemy known, danger it senses (not where its friends are) is looked into, if it isn't too
  hot for its courage; it walks there carefully, the way it would after losing sight of someone.
  Easy takes the straight way and doesn't go looking; Hard keeps to cover more and hunts hotter
  leads. Footprints and tyre tracks: later.
- **[D204] Volume of fire, lanes and supporting fire** (owner, 2026-12). **Walking and shooting**:
  the tactics AI fires on the move when its cone at the target is within 3× what it waits for
  standing (`tactics.moveFireTolerance`), and walks at half pace with a target in sight and in
  reach so the cone stays tight (`moveFireSpeed`): no ammo limit, so shooting more beats lining up
  the perfect shot. Shotgunners and SMGs keep their old rule (a shot ends their sprint in).
  **Return fire is off** for the tactics AI (`tactics.returnFire`): firing at a guessed bearing
  started volleys at empty walls. **Supporting fire** only joins what a squadmate is shooting at
  right now (not an old sighting, not a soldier falling back's), and it keeps walking while it
  does. **Spotting a heavy gun** (a vehicle's turret, a set-up MG, a prone Sniper) writes its
  lane into the team's shared map: danger down where it points, tapering with distance, less than
  its bullets add when it fires. Spotting anyone else writes no line. A soldier falling back
  while outnumbered only moves to spots farther from its foes. The arena's 🌡 draws danger and
  opportunity as alternating red and blue stripes (8 per cell).
  Each team's map is written by that team's own settings (its difficulty: Easy's map now treats
  guns' arcs as circles, as its spot picking already did).
  Cover's bracing bonus is × (1 + the share of bullets it stops): sandbags ×1.5, a fence ×1.1; a
  trench's rim by its dodge, and both multiply. An always-on bonus beside cover (no enemy
  needed) is built but off: it lost indoors and in town.
- **[D205] Moving as a squad** (owner, 2026-12). **Walking in**: the tactics AI walks up to a
  fight and sprints to get out of danger (a grenade, a hot spot, close cover under fire, falling
  back), not to go and help, guard a squadmate or reach a far spot (`tactics.walkApproach`). A
  soldier closing on a shooter that outranges it sprints only while it's being hit; a Shotgunner
  or an SMG sprints the last stretch (its target within 2× its reach, `rushInRanges`).
  **Slower squads**: with a wounded squadmate within 15 m falling behind, a soldier moves at 60 %
  (`squadPace*`). **Second rank**: a wounded soldier healed to 40 % (`secondRankMinHp`) with two
  healthy squadmates within 25 m follows 5 m behind the nearest of them (away from the threat),
  takes the safest spot a step from there, keeps shooting and still backs off what it can't take;
  it rejoins the front at 55 % as before. Below 40 % it gets out and heals first: tagging along
  straight away lost fights in town (the hurt died instead of coming back healed).
- **[D206] Out of combat, cover facing the threat, and tuning by hand** (owner, 2026-12).
  **Out of combat** a roaming soldier reads the heat map too: the spot it walks to at each
  waypoint, and every 3 s while it waits there, is the best within 4 m: cover facing the threat
  (where it last saw a foe, else foes its team spotted in the last 10 s, else the way it faces),
  minus danger (friends' crowding included), minus standing close to a squadmate or a spot one
  is headed for (`field.idle*`). Soldiers at a guard post stay where the level put them. **Cover's
  standing bonus** is back at 0.15, counting only cover between the spot and the foes the team
  spotted lately (`coverDirectional`); with none known it counts nothing. **Role rings**
  (`field.roleRings`, now part of the auras, [D207]): each soldier writes opportunity for its own
  side in a ring round it, by role; all 0 for now, for the owner to try. **The arena's 🎛 Tuning tab** changes every heat
  map, courage, spot, out-of-combat and tactics number (and the rings) for both sides or one,
  live in the running fight, saved with the setup and used by 🎲.

- **[D207] Auras, cover and concealment values, metres** (owner, 2026-12). **Auras**
  (`field.auras`, per role): what each soldier writes round itself for its own side, danger and
  opportunity, each a gradient from an inner to an outer radius with an amount at each edge. The
  old crowd danger is the default danger aura (0.6 at the soldier to 0 at 1.5 m); opportunity is
  0 for every role for now. The old "support" (a little danger off within 6 m of friends) is gone.
  **Cover and hiding places**: replaced by [D208] (multipliers, no per-kind table). **Every distance in the Tuning tab is in metres**
  (the tactics ones are stored in metres now too).
- **[D208] Cover and concealment multiply what is there** (owner, 2026-12). No bonus per kind
  of cover or hiding place: anything new that stops bullets or hides counts by itself. **Cover**:
  the share of bullets the cover beside a cell stops, facing each foe that writes there (a
  trench's dodge counts): that foe's opportunity × (1 + `opportunityPerCover` × it), its danger ×
  (1 + `dangerPerCover` × it). Defaults 1 and −1: sandbags stopping half make opportunity ×1.5 and
  danger ×0.5 (the old brace and shield, now named). **Concealment**: 1 − how visible a soldier
  there would be (`placeVisibility`: bushes by depth, trenches, outcrops, smoke by density; raised
  ground counts against), times what mist, fog and rain let through over `concealMeters` (20 m)
  toward the threat: danger × (1 + `dangerPerConcealment` × it) (−1: hidden half, danger halved),
  opportunity likewise (`opportunityPerConcealment`, 0 for now). Applied as the field is read, so
  smoke and weather count the moment they're there, and in paths and courage too (mines aside).
  Out of combat, a spot also scores how hidden it is (`idleHidden`). Never below 0.
- **[D209] Arena maps are edited in the editor** (owner, 2026-12). A third document type, **arena
  map** (`kind: 'arena'`): a scenario the dev arena fights on. Its ground and pieces are the
  battlefield; the arena brings both sides (blue left, red right, stepped off anything solid), its
  rally X and its barrier spots, scaled to the map's size; spawns, squads and objectives in it are
  ignored. The arena's six built-in layouts open in the editor as templates (File → Arena layouts,
  or ✏️ next to the arena's map list); **Fight on it in the arena** sends the draft to the arena;
  saved ones are listed in the arena as *My arena maps*. Ones the owner hands over go in
  `src/content/arenas/` (official; `npm run arena -- --map <id or file>`).

- **[D255] The HQ is an overview of areas you zoom into** (owner, 2026-12). `/` lands on the
  title and a board of the base's real maps, drawn like the campaign map (you see each map's
  outline before going in), split into areas: **Basic training**, the **Firing range**, the
  **Command post** (indoor HQ: launch skirmishes and campaigns) and the **Workshop** (map editor).
  Clicking an area shows a card (what it is, one button); the button flies into the area's map
  with the campaign's own camera flight (`CampaignFlight`; the page loads in an iframe and its
  first frame lines up with the board), and "← HQ" flies back out. The first
  visit still goes straight to basic training. Areas are data (`src/content/hq-areas.ts`); the page
  is `src/app/hq-main.ts`. For now the range and the command post are two entrances of the PHASE18
  HQ map; [D256] replaced that with one map per area.

- **[D256] The HQ is one base of five maps** (owner, 2026-12). The overview board
  is one military base, with roads between its areas: **Basic Training** (left, tall), the
  **Firing Range** (right, tall), and down the middle **Mission Command**, **Records** and the
  **R&D Lab**. Each area is its own map, and you swap maps by going back to the board. The maps
  are editor scenarios (`src/content/hq/*.json`) that the owner arranges by hand. They open in
  the editor's library, and a map must keep its size so it fits its slot on the board.
  - Every area starts you as a basic Rifleman and has an **EXIT** button back to the board.
  - **HQ stations** are a new map piece (editor Props tab: campaign table, mission table,
    projector, records desk, stats desk, lab terminal, build plaque, truck). Walk up to one and it
    opens like a sign.
  - **Mission Command:** picking a mission or the campaign opens the door at the top
    (`mission-door`). Climb into the truck's bed and a **5 s countdown** runs; stepping out
    resets it. In a party it only runs while everyone is in, and the truck says "1/2 players
    ready". Then the truck drives north and the mission or campaign loads.
  - **Records:** replays (projector), your records (desks) and stats ("COMING SOON").
  - **R&D Lab:** the tools.
  - **Firing Range:** a mission (`?mission=hq-range`) with the normal spawn screen. Its spawns are
    the long-gun, indoor and vehicle ranges. Every class is free, there's no money and no echoes:
    **Respawn** (or dying) starts over at the spawn screen. The tower and the wall walk are
    optional firing positions. Practice targets **regenerate**: after 2 s without damage (or
    lying down), a ring fills over 5 s and they're back at full health (`ObjectiveDef.regen`,
    `tuning.objective.regen`).
  - **The board** fills the screen like the campaign map: a small title, short one-word labels
    (TRAINING, MISSIONS, RECORDS, R&D, RANGE), and the info card only when you tap an area. On a
    phone it scrolls sideways, and a chip at the edge points to the areas off screen.
  - Ladder ends must sit clear of raised edges; the editor's problem list says so.
  - The PHASE18 walk-around HQ stays reachable at `?scene=hub&old=1`.

- **[D257] The HQ base is one piece, and it's lived in** (owner, 2026-12).
  - **The maps sit edge to edge and carry their own roads.** A road that leaves one map's edge
    meets the neighbour's, and an **entrance** where it leaves lets you walk across: a short
    flight out of one area and into the next, arriving on the neighbour's nearest entrance
    (`hqWalkTarget`, `hqArrival`; `tuning HQ_WALK`). Walking into a range (a mission) opens its
    spawn screen. The roads are a first draft for the owner to redraw.
  - **A vehicle range** across the bottom (`?mission=hq-vehicles`, its own map); the middle rooms
    and the firing range are smaller. Both ranges: no fog of war, and you run in at a spawn so
    vehicles can deploy.
  - **The logo** is its own picture above the board (`hq_logo`, a placeholder plate for now).
  - **HQ life:** friendly NPCs (desk clerk, officer, guard, jogger, patrol, shooter, mechanic,
    scientist, film tech; `src/content/npcs.ts`) are a map piece in the editor's Props tab. They are
    drawn only: never simulated, never shot. Joggers and walkers go to their set point and back,
    shooters fire tracers at theirs. Placeholders are labelled circles.
  - **Named props in the editor:** the Props tab stamps any named prop ([D251]) at its real size,
    with base furniture first (bunk, weapon rack, briefing board, projector screen, lab bench,
    servers, barrier, guard booth, flag, jeep, tank hulk, ammo, pull-up bars…).
  - **Mission Command's armory** opens the loadouts and the army flag; the campaign table has
    loadouts and the autopilot tuning too, and the R&D terminal lists the weapon and soldier labs.

- **[D258] Mission Command has character: obvious stations, chatty NPCs, you're the general**
  (owner, 2026-12). The owner's own layout of `hq-command`.
  - **One table** for missions and the campaign (a tab each). What you pick is written on the
    **orders board** (station `banner`), with the room code and player count in co-op.
  - **Comms desk** (station `comms`, beside the comms officer; radar and antenna props outside)
    opens the room controls: host or join.
  - **Flag stand** (station `flag`) opens the flag designer; your flag flies on the stand and on
    every flag pole on the base, and changes as soon as you save.
  - **Troopers** (NPC `trooper`) stand for your six classes in order (top row first, left to
    right), labelled with class and weapon; they react when the armory saves a change.
  - **Chatter** (`src/app/hq-chatter.ts`, lines `npcsay.*`, `tuning HQ_CHATTER`): walk up to
    someone and they say one line; an NPC by a station talks about it (the officer by the table
    asks "Where to, General?"), guards salute you in words, joggers grumble, troopers brag about
    their kit, and the mechanic sees the truck off. Render-only; a salute animation comes later.

- **[D259] Records and R&D in the same style** (owner, 2026-12). Same shell as Mission Command
  (dirt jogging tracks down the sides, a road through both doors, a cross road to the ranges,
  guards and flags at the doors).
  - **Records:** the theatre (screen, chairs, projector, film tech), the records and stats desks
    with clerks, and a board listing your best times.
  - **R&D:** one station per tool, each with someone who talks about it: map table (editor),
    weapon bench (weapon lab), war-game table (arena), mannequin (soldier lab); the terminal keeps
    the rest; the board shows the build.

- **[D260] The ranges split by direction; signs at the exits** (owner, 2026-12). The owner redrew
  Mission Command, Records and R&D (2-tile roads, more guards and joggers, fences where you can't
  leave; exits only on roads and dirt paths).
  - **East is the indoor range:** shoot houses full of targets. **South is the outdoor range:**
    long-gun lanes and the vehicle course. Their layouts are first drafts for the owner to redo.
  - A signpost near a road exit labels itself with where each nearby exit goes ("Records 🔽").
    It works on any map, so a new sign by a road needs no text.
  - NPCs near a prop with lines (`npcsay.prop.<prop>.*`) talk about it; the guard at R&D's guard
    shack sends you to the outdoor range ("Earplugs in!"). Guards, joggers, patrols and troopers
    never take on a station's lines.

## Arrivals (owner session 2026-12, PHASE25)

- **[D210] Entrances say how reinforcements arrive** (owner, 2026-12). Each entrance in the map
  editor has a type: **parachute** (the default), **run in**, **road** or **beach landing**, an
  **entry line** (where they come from; it may run off the block, which means the map's edge, not
  enemy ground) and a **width** (the drop circle's radius for parachutes, the lane's width
  otherwise). Campaign spawns are the blocks' entrances with these settings; a captured exit
  uses the settings of the entrance it sits on. Supersedes [D112]'s "parachute when there is no
  authored entrance": the unlocks it describes (supply door, AA, beachhead) stay as built on
  mission 5 and are not extended here. The old **objective** item is retired: capture points
  make spawns; destroyable objectives come later.
- **[D211] Rides run on two gaps** (owner, 2026-12). Each entrance has a **vehicle gap** (between
  trucks, boats and vehicles driving in) and a **disembark gap** (between soldiers getting off
  one ride). A soldier joins the earliest ride that still has a seat, filling it front to back;
  otherwise a new ride comes at the next vehicle slot. Example (2 s, 0.5 s): a Tank at 0:00; a
  soldier → truck at 0:02, off at 0:02; another → same truck, off 0:02.5; a sidecar at 0:04;
  another soldier → the same truck, off 0:03. A ride leaves after its last seat's turn, filled
  or not. Echoes never move: new soldiers fit around them. The plain spawn gap stays per
  entrance (default as before) for parachutes and run-ins.
- **[D212] Who can arrive how** (owner, 2026-12). Parachute: infantry only; vehicles are greyed
  out there ("Not available for airdrop"). Run in: soldiers on foot, vehicles drive themselves.
  Road: soldiers by truck (4 seats), vehicles drive themselves. Beach: soldiers by boat (6
  seats); a Gun truck or sidecar takes a boat to itself; a Tank can't land by boat. Control
  starts when the soldier is off the ride (or lands, or ends the run).
- **[D213] Arrivals spread out** (owner, 2026-12). Soldiers no longer all appear on one spot:
  parachutists land around the drop circle, run-ins and vehicles spread across the lane, and
  each new boat lands at its own place along the beach, then backs out.
- **[D214] Spread in a planned order** (owner, 2026-12). Spots are taken in a fixed order that
  jumps back and forth across the width (a 10-wide beach: 0, 7, 4, 1, 8, …), so it looks random
  but two arrivals close in time never share a spot and replays always match.
- **[D215] No enemy reinforcements** (owner, 2026-12). Arrival rules are for the player's side;
  battles don't respawn enemies (the HQ drill is a demo that will go).

## Twin-stick touch aiming (owner, 2026-12, issue #79)

- **[D216] Twin sticks are the default touch scheme** (owner, 2026-12). An option (F2 →
  Controls → Touch aiming: **Twin sticks**, the default; tap mode ([D158]) and the old aim stick
  stay as choices). The move stick floats on the left; the aim stick floats to a touch near the
  bottom-right corner. Inner ring: aim (the camera follows) without firing; outer ring: fire;
  a quick tap: one shot at the auto-aim target; letting go hands back to auto-aim. Auto-aim no
  longer fires by itself by default (`input.autoFire` defaults to "while you hold fire").
  Sprint and fire: whichever you started last wins (input-side, so [D49]'s "no firing while
  sprinting" still holds in the sim).
  A tap with an automatic gun fires a **burst** (owner: "so that quickly tapping lets you shoot
  quickly without needing one tap per shot"): 3 shots for the SMG, 5 for MGs (Machine Gunner,
  Gun truck, sidecar), `TAP_BURST` in `src/content/touch.ts`; a tap mid-burst adds another.
- **[D244] The aim stick always shows, faintly, and is as big as the move stick** (owner, 2026-12:
  "so you have a good idea of where to tap 'fire'"; "larger so we can aim more gradually"). It rests
  bottom right; a touch near it still centres it on the thumb. *(Changed in [D260]: at rest only
  its knob shows, where you left it.)* As big as the move stick with
  its sprint ring (it was a third smaller). Hidden in scope mode.
- **[D217] Throwables get buttons; the Grenadier's grenade is the first** (owner, 2026-12; where
  they sit and how the drag scales: [D261]):
  "assume that'll change. We're laying the foundations." One button per throwable
  (`THROWABLES` in `src/content/touch.ts`) above the aim stick: drag to aim (the camera centres
  on you and zooms out to the throw range; the target is clamped to it), release to throw; a
  tap throws at the auto-aim target, else along the last throw, else straight ahead (half the
  range out, the way the soldier faces; owner, was [Q74]). Unlimited, with a cooldown
  (the weapon's reload, [D159]) shown as a dial on the button.
- **[D218] The scope (👁️) is its own button, by the weapon icon** (owner, 2026-12). Sniper and
  Mortar (the Mortar keeps its pistol off the scope). Pressing it settles the soldier (prone,
  or set up; next to cover a Sniper braces, also still) and takes the rifle; the sticks go;
  dragging the field moves the reticle (relative drag) and a tap fires at it. Pressing it again
  stands up and brings the sticks back. Through a Sniper's scope everything outside a cone from
  the soldier is dimmed; the cone is as wide as a circle round the reticle (a fixed world size
  per scope, `SCOPE_RADIUS`, so it narrows the farther you aim) and runs on past it to the edge of
  the view (owner: through the magnification you see down the line, not round it).
  Outside the cone is also **blurred** (owner: "an option that can be disabled on poorly
  performing devices"): F2 → Display → "Blur outside the sniper scope", on by default, WebGL
  only. It turns itself off for the session if the frame rate stays under
  `SCOPE_LOOK.blurMinFps` while scoped. It's one extra filter pass over the camera's picture
  (blurred copy, masked to outside the cone), not a second draw of the world.

## Fog of war (owner, 2026-12)

- **[D219] You only see what your soldiers see** (owner, 2026-12: "right now you can see through
  walls and around corners"). While you play:
  - A 50° cone in front of you, out to your sight range, is **clear**. A 90° cone reaching 20%
    further is **dim** (40% dark): the corner of your eye, and the distance.
  - What an **ally** sees is dim too, and so is the ground within 1.5 m of any of our soldiers.
  - Ground seen before but not now is **80% dark**: terrain, buildings, turrets, bodies and mines
    show; living enemies and moving vehicles don't. Ground never seen is **black**.
  - Walls, closed gates, raised bridges and wrecks block sight; partial cover cuts it ([D33]);
    bushes, smoke, mist, fog, rain and snow shorten it. A bush hides what is past it, not itself: you
    see the first one in a line (owner, 2026-12). The sight range is the class's sight, and
    never less than its weapon's range.
  - The minimap's enemies and touch auto-aim follow the same rule. What earlier lives saw stays
    known. Basic training's painted instructions, chevrons and signs stay lit.
  - **Picking a spawn has fog too** (owner, 2026-12: "as is you can see *everything* before
    spawning"). It shows what our recorded soldiers see at the moment on the timeline (dim), what
    they ever saw (80% dark), and a small lit patch at each starting spawn; the rest is black.
  - Replays, the arena and the HQ have no fog.
  - Numbers: `tuning.vision` (what is seen), `src/content/fog.ts` (how it looks). F2 → Display →
    "Fog of war" turns the display off; it doesn't change what enemies see.
- **[D220] Enemies see the same way** (owner, 2026-12: "if a soldier is facing east, I should be
  able to sneak up from the west and surprise him"). Same cones, same walls. Something at the
  dim edge takes them twice as long to react to, they lose you once you're behind a wall, and
  only noise ([D161]), a hit, a near miss or coming within 1.5 m gives you away from behind.
- **[D221] Enemy infantry turn fast, not instantly** (owner, 2026-12: "right now an enemy facing
  due east can suddenly face west"). 360° a second (`ai.turnDegreesPerSecond`), so half a second
  to turn right round; they don't shoot until they're round, and their sight turns with them.
  The same for AI soldiers on our side in the arena. Vehicles and set-up machine guns and
  snipers keep their own turn speeds. A sleeping guard looks the way the map put it (it used to
  face east). Your own soldier still turns at once: aiming follows the mouse or stick.

- **[D242] The fog is soft and comes back slowly** (owner, 2026-12: "instead of the east
  immediately going dark, it could fade to dark and sighted enemies would slowly fade out of
  view"). Light comes on in 0.15 s and fades out over about 1.2 s, enemies with it; its edges are
  blurred. Display only: auto-aim, the minimap and what enemies see follow [D219] as before.
  Numbers: `src/content/fog.ts`.
- **[D243] You hear what you can't see** (owner, 2026-12: "we should be able to hear better").
  Noises in the fog make rings, drawn only over the fog, sized by how loud they are (a walker's
  hardly show, a tank's are big), as far as `tuning.senses.sounds` says they carry. Explosions and
  rocket or shell launches, anyone's, send a faint wide wave that travels to you, from up to 140 m
  (the far side of the map). F2 → Display → "Show sounds in the fog" turns it off.

- **[D245] Distant blasts are heard when their wave arrives** (owner, 2026-12: "only when the
  soundwave hits us"; "anything close enough to be visible should make sound immediately"). On
  screen: at once, as before. Off screen: explosions and rocket or shell launches sound muffled,
  deeper and quieter, when the wave ([D243]) reaches your soldier (40 m a second), from up to 140 m.
  Even with the fog or its rings turned off. Replays, the arena and the HQ are unchanged.

## Fire (owner, 2026-12, PHASE26)

- **[D222] Two fire classes, mainly to bring fire into the game** (owner). The **Molotov**
  throws a bottle that breaks into a pool of fire; the **Flamethrower** sprays a short cone while
  fire is held. Both make a LOT of fire. After playing it (owner, 2026-12):
  - The Flamethrower's stream is thinner and longer: half the angle, 30% more range, 25% fewer
    bursts. Its fuel flies at different speeds, so some lands close and some far, and it lights the
    ground only where it lands or hits something.
  - A Molotov makes less fire: a small spot where it breaks, and burning fuel thrown outward in
    random directions. It must look like fire blowing out from the impact, not a sudden circle.
- **[D223] How fire behaves** (owner). It lights the ground and adds up from several sources, to a
  maximum. It dies down by itself; road, concrete and sand hardly burn, grass and dry ground do.
  Flammable objects (bushes, crates; sandbags a little) feed it, can make it grow, and take
  damage; rock and concrete don't. Every so often it spreads at random to a neighbour: the better
  that burns the likelier, and what moves over is taken from where it came from. Soldiers catch
  fire: sprinting through a small one is fairly safe, standing in a blaze is deadly. Tanks stamp
  out what they roll over. Rain and snow put it out fast.
- **[D224] Existing explosions leave small bits of fire** (owner): grenades, mortars, rockets,
  shells, mines.
- **[D225] Fire gives light** (owner): it cancels some of the fog, rain and snow around it.
- **[D226] Oil drums explode if they take too much fire damage** (owner: "we could add").
  Some missions have them (owner): Breach, Compound and Armored Push.

## Classes and loadouts (owner, 2026-12, issue #83, PHASE27)

- **[D227] Six classes replace the specialists** in the spawn picker: Infantry, Heavy, Support,
  Engineer, Demolitions, Recon, plus the vehicles. Each carries a loadout: weapon, sidearm (only
  for weapons that need one), armor, gear. (Existing guns only at first; new ones
  since [D233].) Basic training and
  the enemies keep the old roles. (Supersedes [D120]'s starting roster.)
- **[D228] A soldier's loadout is part of who they are.** Recordings keep it, so an echo or a
  resumed soldier always has what it had.
- **[D229] Armor decides the gear slots:** light 3, medium 2, heavy fewer (1 for now). Recon wears
  a ghillie suit instead of heavy armor.
- **[D230] Flat cost per class;** some weapons or gear may add to it for balance (now: Shield +$5,
  Bazooka +$15). Infantry is free whatever it carries. Tech points buy nothing for now: upgrades
  to get during a campaign come later. (Supersedes [D141]'s role buying.)
- **[D231] Guns have magazines** and reload. Ammunition is unlimited. Enemies' too. (When the player's
  reload: [D260].)
- **[D232] Loadouts are locked per campaign:** picked before the first attack, then fixed.
- **[D233] New guns that work like the old ones with other stats:** LMG, anti-tank rifle, revolver
  and silenced pistol (owner's examples), and in the same way the assault rifle, carbine, scoped
  rifle and silenced sniper from issue #83. Placeholder art; the owner is having visuals made.
- **[D234] The Flamethrower and Molotovs are in the loadouts:** the first a weapon (Heavy,
  Demolitions), the second gear with its own button and cooldown, like frags.
- **[D235] Soldiers say so when they reload** ("I'm out!", "Reloading...", "Changing mags"): your
  own soldier nearly always, the others now and then, within the chatter's usual spacing.
- **[D236] The HQ's skirmish and campaign signs have a Loadouts button** too. For a campaign that
  has started it shows the locked loadouts.
- **[D237] Silencers hide the muzzle flash,** and silenced bullets generate less danger for the AI,
  in flight and where they land (`silencer` in `tuning.loadout.variants`).
- **[D238] A weapon lab for the owner's tuning:** a dev tool on the HQ's range to try every weapon,
  change its stats and copy the changes as JSON. The JSON the owner sends back becomes the official
  numbers in `tuning.ts`.
- **[D239] Vehicles have loadouts too:** the loadout screen has a Soldiers and a Vehicles tab (room
  for six vehicles, like the six classes). A vehicle picks a **body**, Light or Heavy (speed against
  armor), and a **weapon**: the machine gun or a weaker, more accurate LMG on the gun truck and the
  motorcycle; the cannon or a weaker, faster-firing one on the tank. No new graphics for now;
  more choices can come later. Saved and locked per campaign like the classes ([D232]).
- **[D240] The autopilot plays the whole roster:** it deploys every class and vehicle as configured
  (whatever it can afford and the spawn allows) and uses their gear, frag grenades and Molotovs
  included.
- **[D303] The autopilot plays as a team, and nobody chases the dead.** (Owner, 2026-12.)
  - It resumes rather than starting over, and prefers the **latest** echo. A new soldier comes when no echo
    is fit to resume or after a couple of resumes in a row died at once for nothing.
  - Health is weighed against the danger around the echo: at 20 % or less, only with no danger near.
  - Friends stick together and **save each other before pushing on** (leapfrogging): it knows who dies where
    next, goes there and faces the killer.
  - Outgunned 3:1 before the shooting starts, it **steps out** and brings another soldier nearby first.
    Outgunned 5:1, it steps out even in the middle of a fight. Otherwise, once the shooting has started, it fights.
  - A Shield closes in: up close it blocks more and its pistol reaches. A medkit doesn't stop it from leading.
  - Classes: not the same one over and over (each of the last four lives counts against its class), and
    short guns are picked less on open ground.
  - Demolitions only when there's something to blow up: an enemy vehicle, a turret or an objective to destroy
    (from then on in the battle, as far as it has been seen). No rocket when cover or a wall is in its way.
  - Not in a friend's footsteps: where friends are about to walk (the player's dotted lines) a route costs
    more and a place to fight from is worth less.
  - Wire, fences, crates and the like aren't dead ends: going through one costs the time this soldier's
    weapons need to break it, against walking round. An explosive beside it counts as a way to break it.
    With no way at all it gets as near as it can. Autopilot only; enemies still take open ways.
  - Good trades: when a foe's cover stops most of its bullets, it goes where it would put that foe down for
    the least health (up against the window, round the side, while the foe reloads). Being tried.
  - Danger from a gun it knows is reloading or facing away drops at once instead of fading. Being tried.
  - Grenades and rockets go where they do the most: grenades first at foes pinned by fire ([D302]), rockets at those beside
    something they go off against (a wall, a doorway, inside a room) rather than behind cover. Being tried.
  - Living long is never a reason to step out. With every flag taken and the battle still on, it defends them.
  - Nobody, enemies included, chases a foe they have seen die. After the last one they know of, they go back
    to cover, reload and start healing before moving on.
- **[D301] Cover a rocket goes off against doesn't shelter whoever is behind it.** (Owner, 2026-12.) Rockets
  and tank shells, everyone's; amends [D193]. Walls still stop the blast, and so does cover that stops 90 %
  or more of shots (a bunker's slit, a tree): `blast.hitCoverBelow`. Grenades are unchanged.

- **[D302] Fire overwhelms enemies: they notice a grenade late.** (Owner, 2026-12.) They used to run while it
  was still in the air. Now they notice it a moment after it lands, and up to a second later the more fire
  they're under (near misses, hits, the danger where they stand; `ai.grenadeReactSeconds`). So a grenade out
  of nowhere mostly flushes them out, and one after covering fire kills. The autopilot is never overwhelmed.
  Mortar shells and Molotovs, which go off as they land, are still dodged in the air.

- **[D241] About 1 in 4 enemy Riflemen carry frag grenades** (`ai.gear.riflemanFragShare`), a
  stand-in until loadouts shape enemy composition properly ([Q79]). Grenadiers still throw most.
- **[D248] Houses are part of the campaign, on their street.** (Owner, 2026-12.) Each floor plan is
  a map piece that includes a straight road along the front of the house, so houses turn up along
  roads and you fight through neighborhoods. Bigger pieces go in first and small ones fill in, as
  before ([D163]). The 4 × 4 limit on pieces may be raised if a building needs it (none has yet).
- **[D249] Military buildings come from the Air Force's standard designs, in chunks.** (Owner,
  2026-12.) Where it makes sense a building is cut into pieces whose edges line up, so random maps
  sometimes grow a huge one. An open end only fits another open end of the same hall.
- **[D250] Neighborhoods come from the edges, not from a rule.** (Owner, 2026-12; replaces [D248]'s
  "straight road" detail.) The road in front of a house is off-centre, along the block's edge, so
  lots only line up with other lots; transition pieces turn or T it into the ordinary centre road.
  Some lots have a hedge up the side that only matches another hedged lot.
- **[D251] Things in buildings are named placeholders** (owner, 2026-12): a box with "Desk" or
  "Sofa" on it. The owner finds models in asset packs and the 3D pipeline turns them into sprites.
  The list to shop from is `docs/art/PROPS.md`.
- **[D252] Neighborhoods have their own cover** (owner, 2026-12): picket fences stop less than
  sandbags and more than chain link, hedges hide you, tree trunks stop bullets.
- **[D253] You see into buildings.** (Owner, 2026-12.) A roof is cut away wherever your line of sight
  reaches under it: through a door, and partly through a window. The rest of the roof shows, in the
  fog, until you're inside. Being under a roof hides nobody by itself any more, on either side:
  walls and windows do. **While you're indoors, every roof is off** (owner, 2026-12), so connected
  rooms don't disappear one by one; the fog still hides what nobody sees.
- **[D254] Enemies nowhere near you just patrol, dumbly.** (Owner, 2026-12: "enemies in a house
  nowhere near any player character shouldn't be wasting many cycles".) Past `ai.sleepRadius` of
  every soldier of ours (echoes too) and not worked up by a noise, they walk their rounds: no
  looking, no thinking, no covering fire. They still go round mines and fire. It goes by where our
  soldiers are, never by the camera, so replays agree.
- **[D255] Missions modelled on real battles, Normandy first.** (Owner, 2026-12.) Laid out from
  historical maps and records: broadly accurate, not exact, and smaller (two or three bunkers for
  six). Normandy has a beach under machine-gun and mortar fire with tank traps for cover, a very
  scattered paradrop behind the lines, trenches and anti-aircraft guns to destroy, and a road that
  lets vehicles in, up to where the battle ended. Missing art is a placeholder. If it works, more
  famous battles follow. What is real and what isn't: `docs/history/normandy.md`. After playing the
  first version the owner asked for: **no turrets** there, just Machine Gunners who hold their
  bunker; paratroopers landing in fields away from the action and fighting their way in; a bigger
  map with several distinct fights ("don't be afraid of empty space"); a longer beach; and just
  "Normandy" as its name. You blow your own hole in the sea wall: it is mostly concrete, with some
  sandbag spots, oil drums behind them, where you're likelier to break through. Mines on the sand, as
  on the day.
- **[D256] Guns can keep a piece of ground under fire.** (Owner, 2026-12: the beach's machine guns
  and mortars should fire nonstop, without AI made for one mission.) Any squad can have a
  `fireZone`: while one of ours is on it, its Machine Gunners sweep it and its Mortars shell it, even
  with nobody in sight. Somebody in sight comes first, so one soldier can draw a bunker's fire off
  another. Nobody there: they're silent.

- **[D268] Historical missions open with a briefing.** (Owner, 2026-12: "telling the player about the
  goal of the missions similar to how a real soldier would be briefed".) A manila folder: a few short
  orders on the left, pictures on the right (real photos, the game, an annotated map), several pages,
  DEPLOY on the last one. Photos must be free for commercial use and are always credited: "Source: …" in
  the corner, and in the acknowledgements. The maps say what intelligence suspects, never where the
  enemy really is. First guesses: it shows on every new start, not when you carry on; DEPLOY leads to
  the usual choice of class and landing spot; co-op skips it (it's on the pause card).
- **[D269] The skirmish sign asks, like the campaign's.** (Owner, 2026-12: "it should show 'Continue XYZ'
  if you had one in progress and give options to pick another", with a warning before starting over.)
  "Continue <mission>" comes first, for the one you played last. Every mission keeps its own run, so
  picking another loses nothing; picking one that's in progress asks Continue or Start over, and
  Start over warns first. The missions table in Mission Command does the same. A mission you've won starts fresh. A link with `&new=1` starts over too.
- **[D270] D-Day is a series, one battle a mission. Omaha Beach first.** (Owner, 2026-12: "Doing it all
  at once is the bad idea, so let's break it up into sensible chunks.") A mission ends "where it stops
  being fun": where the real attack slowed and troops regrouped. Agreed: Omaha Beach (boats, wire,
  trenches up the bluff, the 88s, the road off the beach, the first village), then Brécourt Manor
  (paratroopers at night, hedgerows, the howitzers), then Pointe du Hoc (Rangers, the cliff), beside
  Pegasus Bridge. The combined Normandy mission goes once Omaha and Brécourt are both in; until then its
  title says "(deprecated)" (owner, 2026-12). Brécourt is issue #153. Later a
  campaign map links them: these are the first choices, and winning them unlocks more. What is real
  about Omaha and what isn't: `docs/history/omaha.md`. First guesses: [Q92].
- **[D271] Gliders.** A fifth way in: one glider seats 28, so life after life climbs out of the same
  one. It swoops in over the lead-in, slides to a stop and stays there. Foot soldiers only. The map
  editor offers it too.
- **[D272] Enemies can come later.** A squad marked `reserve` isn't on the map until a trigger calls it
  (a flag taken, something destroyed, a squad dead; with a delay). With an `advance` order it drives
  its route once, never sleeps and never turns back. A squad marked `objective` has to die to win;
  each member gets an icon on the HUD when it arrives.
- **[D273] Pegasus Bridge, a beta.** (Owner, 2026-12: "So we capture one side of the bridge, they roll
  tanks across to attack us afterwards?? Hell yeah, go for it".) Land by glider at night, take the inner
  end of both bridges, then hold them against what comes over. After playing, the owner reshaped it:
  - A glider for each bridge, and the land between shrunk so it's one defence.
  - The bridges are short, so machine guns fire across the water at each other, "*just barely* in reach".
  - More tanks than three, "a couple at a time, in intervals": twelve, in pairs. A half-track and
    raids come from the east.
  - It's called "Pegasus (beta)" until the rest is in: two timers (paratroopers arrive from the east,
    then commandos from the west and no more enemies; [D296]), a flare as the alarm, a radio in the captured
    camp that gives away what's coming, gunboats on the canal, roads you can take to stop
    reinforcements, and enemies who retreat off the map at the end (issues #144–#148).
  What is real and what isn't: `docs/history/pegasus-bridge.md`. First guesses: [Q91].
- **[D292] The captured radio** (issue #146). A radio by the canal bridge's flag reads out German
  messages, one short line each: what is coming, and to which bridge, a few seconds before it turns up.
  Only while you hold that flag, and never again once it's destroyed. Any map can do it
  (`MapTrigger.say`). It isn't chatter, so turning the chatter off keeps it.
- **[D293] Take their roads** (issue #148, first half). A flag where the tanks come in and one where
  the raids do. While you hold one, that side's waves stand still, and the flag tells you so. You don't need
  either to win, but with the tank road yours, only the tanks already on the map still have to die
  ([D291]). Any map can do it (`MapTrigger.unless`).
- **[D294] The alarm flare** (issue #145). At each bridge one guard of the pair that strolls out has a
  flare gun. When he sees you close by he stops, shouts "Flare gun!" and gets it out: a red ring fills
  round him. Kill him before it's full and there is no flare. If it goes up it hangs over you for a few
  seconds and lights the ground for both sides, wakes every enemy in earshot, and calls the gun crews
  and the reinforcements across the water ("ALARM! To the guns!"). They used to come when a trench
  fell. Each bridge has its own guard and its own alarm. For other maps: `flare: true` on a squad's
  member, `when: { flare: <squad> }` on a trigger; numbers in `tuning.flare`. First guesses: [Q91].
  With it, a squad made weak on purpose (`skill.enemyHpScale`) no longer counts as wounded: such
  soldiers used to run to the nearest healthy squad (the guards left their bridge within ten seconds)
  and healed to full health. That goes for Omaha's shaken men and basic training's ambusher too.
- **[D295] Gunboats** (issue #147). After you take the canal bridge, while the tanks are coming, a
  gunboat arrives from the sea's side; a second one comes later from the other side. The radio
  announces both.
  - It floats in slowly while its crew shoots: a machine gunner, a mortar with its normal range, two
    riflemen and an SMG. It stops short of the bridge.
  - Crew dead: it speeds up to get away. It never turns round, so on this canal it backs out the way it
    came. It does the same once the mission is over; you don't have to beat the boats to win.
  - The hull takes about a rocket and a half, and rifles do some damage. Sides are armored 90%, bow and
    stern 80%, by the same rule as tanks. Sunk, it takes everyone aboard with it.
  - Its sides stop some of the shots at the crew, and those shots damage the boat.
  - For other maps: `MapDef.boats` (path, crew squad, `stopAt`); without `stopAt` it sails the whole
    path and leaves ahead. Numbers: `tuning.boat`. First guesses: [Q91].
- **[D296] Hold until relieved** (issue #144, and the retreat of #148). Holding both bridges starts a
  clock, shown under the icons: "PARATROOPERS IN 1:30". Lose a bridge and it stands still, in red, with
  what to do about it; it goes on from there once both are yours again.
  - After 90 seconds, eight paratroopers of ours come from the east, over the river bridge.
  - After 180, eight commandos come from the west, through the village. From then on nothing more comes
    for the enemy. Everyone left runs for the road they came by, the boats too, and leaves the map. The
    mission is won when all are dead or gone.
  - Destroying all twelve tanks with both bridges yours still wins it early.
  - A squad of ours is played by the AI and isn't yours to take over. It guards flags but doesn't take them:
    cutting a road or taking a bridge back is the player's. Whoever is playing gets the win.
  - For other maps: `captured` with several flags, `countdown` and `theyRetreat` on a trigger,
    `MapDef.exits`, and a `reserve` squad with `team: 'player'`. Numbers: `tuning.retreat`. First
    guesses: [Q91].
- **[D297] Historical missions come with preset loadouts** (owner, 2026-12), so everyone has gear that
  fits and does the job: Pegasus Bridge the British airborne's, Utah and Omaha the US Army's
  (`src/content/army-loadouts.ts`). No flamethrowers, Molotovs or riot shields, and Demolitions always
  has a bazooka. Your own loadouts are for the other missions. A first step toward [D284]'s armies.
  Which gun for which class is a first guess: [Q91].
- **[D298] No trucks or tanks for us at Pegasus Bridge** (owner, 2026-12): they don't come out of gliders.
  They could drive in at a spawn from off the map if that were realistic; there is none, because the first
  vehicles came with the relief, and that ends the mission. At Omaha, Demolitions has a flamethrower
  instead of the bazooka (the owner's suggestion: bunkers, no armour) and Heavy keeps the machine gun.
- **[D299] Omaha's boats are under fire** (owner, 2026-12): stand where you landed and you die, get off the
  boat and move and you're fine. The pillboxes' machine guns and the mortars there have heavy mounts
  (`SquadDef.heavyGuns`) that just reach the boats; bullets are weak that far out. How they aim: [D300].
  Nobody dies as they spawn. No trucks, motorcycles or tanks land
  on a D-Day beach (Omaha or Utah); they come by road later. Guns you can man yourself: issue #152.
- **[D300] Heavy guns aim, and mortars shoot at what their side sees** (owner, 2026-12). Numbers:
  `tuning.heavyGuns`, `ai.spotterSeconds`.
  - The pillboxes' machine guns see as far as the boats (a property of the gun: other troops don't). They
    spray round their target, a little less accurate. Duck behind something and they lose you, and spray
    all round where they last saw you, for 15 seconds.
  - Every AI Mortar, on every map, can shell anyone its side has just seen, whoever saw them. None fires
    at random any more.
  - The long-range mortars scatter more, and more with range: stand still and shells keep landing round
    you, seldom on you. They can't hit anything nearer than 35 m, so not the trenches behind the wire.
  - It's meant to be hard: "It'd be kinda weird if you could make it to the pillbox unscathed."
- **Two gunboats at once is fine** (owner, 2026-12, on [D295]).
- **Playtesting is the owner's.** You can't lose: respawns are infinite, it's all degrees of winning. Agents
  check that things work, not whether a mission is winnable or fun.

## Controls and HUD overhaul (owner, 2026-12)

The owner's gripes: clunky on phones, reloads that interrupt you, throw buttons with no room to
drag, one button for reload and swap, a busy screen.

- **[D260] Sticks, stance, reload and swap.**
  - Both touch sticks **stay where you let go** of them ("most games let the sticks stay in their
    new location"), between lives too; touching elsewhere brings them to the finger. Turning the
    phone puts them back home. The rings only show while in use and fade away after; the knobs stay.
  - **A tap on the move stick is the stance button** (brace, prone, deploy, stand up), the same way
    a tap on the aim stick fires. It does nothing when there's nothing to do; the knob turns blue
    and pulses when there's cover to brace on. Keyboard: Z. The silhouette is no button any more.
    Auto stance and auto weapon swap ([D160]) are settings now ([D265]; the weapon's: F2).
  - **The player's gun never reloads by itself unless it's empty.** Otherwise press R or tap the gun.
    Enemies and autopilots still top up in a quiet moment.
  - **Reload and swap are two buttons**, bottom right: the gun in hand (tap: reload) and, smaller, the
    other one (tap: swap); the two silhouettes trade places. An Engineer's sandbags use the small
    spot. The scope's eye ([D218]) sits next to them. Keyboard: 1 and 2 pick the gun.
- **[D261] Throwing is aimed, and it's throwing or shooting, not both.**
  - Touch: the throwables sit in an arc left of the aim stick, follow it, and always keep room for a
    full drag in every direction. They're gone while the aim stick is held. About a thumb's length
    of drag is the full range. Dragging back to the start cancels; a quick tap still throws at the
    auto-aim target ([D217]).
  - Mouse: **hold** G or T, the landing spot and blast show at the mouse, let go to throw,
    right-click cancels.
  - No shooting while aiming a throw, nor for half a second after it ("dumb and unfair").
    It's a rule of the game, so the AI and autopilots have the half second too.
- **[D262] Switches: the hint is the button.** It pops up over the switch only while you can use it.
  Mouse and keyboard see the key (E); on touch you tap the hint itself. No separate USE button.
- **[D263] Where things are on screen.** Top left: pause and money. Top middle: the objective.
  Top right: clock, minimap, and the level under it in small type ("Level 4" as on the campaign map).
  Bottom left: your soldier's silhouette, filled by health, with the number on it and its **rank and
  name** underneath; no more health bar or "Soldier 3". Bottom middle: chat. Bottom right: weapons.
  Settings, multiplayer and the way back to the HQ or campaign are on the pause card (in the HQ and
  co-op, where time can't stop, it opens as a menu). On an upright phone the camera keeps
  your soldier above the bottom row.
- **[D264] Things to shout (issue #56):** "3 2 1 Go", "Cover me", "Hold here", "MEDIC!!", "Let's move!".
  Touch: press 💬, slide to one, let go (in the middle: nothing). Keyboard: hold Q, the lines open round
  your soldier, move the mouse, let go. Words only for now; nobody acts on them.
- **[D265] Players get a small settings screen; the long list is for development** (owner: "WAY too
  clunky for setting basic options"). Pause → Settings: **Aiming** (Manual / Auto-aim / Auto-aim +
  shoot) and **Stance** (Manual / Auto), and they count at once. Later: sound and music levels,
  reduced gore. The long list stays on F2, and behind a small "Dev settings…" in test builds.
- **[D266] Trucks crawl over broken rock,** they aren't stopped by it (owner: "sounds reasonable to me";
  was [Q83]). Solid rocks still stop everyone. Numbers: `TERRAIN_SPEED`.
- **[D267] The minimap shows what your echoes do next** (owner, 2026-12: "help you remember what your
  echoes are doing and when"). A faint, evenly dotted line ahead of each echo, as long as it gets in
  the next N seconds: N is the setting (0 = none, 5 by default, up to 30).
  - **Marks.** A filled dot is moving; an outline has stopped and can be resumed; an X is dead, or
    stuck off its route and can't be resumed. Where a lane ends within the forecast, the same mark
    is drawn dotted. Dead enemies leave no X.
  - **The same faint line on the ground** is a setting, off by default.
  - **The minimap zooms in round you** (a setting), with arrows on its edge to objectives. It is the
    same square on every map (owner: "a consistent area in the top-right", not "really tall on a tall
    map"); picking a spawn, the whole map is fitted into that square.
  - **Pausing shows the whole map, large**, with the forecast slider under it.
  - **Picking a spawn, the map stays in its corner** (owner: "every time I die while tapping to shoot
    I end up hitting the minimap and zooming across the battlefield"). It shows the whole map there,
    and ignores taps until you've stopped shooting.

## Boot camp (owner, 2026-12)

- **[D268] Fire spreads through trees and buildings.** (Owner, 2026-12: "I want teach that Molotov
  spreads through trees and buildings.") Trees catch fire and burn down (`tuning.fire.cover.tree`),
  in every battle; bushes, picket fences, crates and furniture already did. Brick walls still don't.
- **[D269] Basic training is a new course, drawn in the scenario editor.** (Owner, 2026-12.) A road
  in from the east, a lever, a shooting range, a flag, a target only Recon can reach, a walk through a trench under machine guns, a hallway with two machine guns
  at the end (Support's shield in front, then Infantry's grenade), a Molotov and a machine gun of your own
  (Heavy), then a big bunker (Demolitions, late, so rockets can't skip the shield lesson), a switch behind
  it, and an enemy camp with no more help from Sarge. The first soldier is always Infantry, on "Play
  again" too, and the class Sarge suggests is already picked.
  Only starter gear, always. Running past Sarge skips the basics. The layout, what opens each door
  and every line Sarge says are one scenario file the owner can edit (`boot-camp`). No step-out
  button here: the UI overhaul is separate; a hand points at the pause button, then at Step out.
  The owner then laid it out anew (2026-12): the stations run west along the south edge, back east through
  the middle, and end in an open "practice engagement" across the north with "everything you might
  encounter in a campaign, up to and including enemy trucks (no tanks in basic training)". Out there Sarge
  follows you and gives advice; nothing is tightly scripted.
- **[D292] Thrown grenades clear half walls, and drop onto practice targets.** (Owner, 2026-12: "sometimes the
  grenades bounce off the concrete half walls instead of going over.") In every battle, not just boot
  camp: a half wall's 15 % chance to stop a throw is gone. A practice target no longer bounces one back.
- **[D293] Ladders come to you.** (Owner, 2026-12: "if I'm moving in a direction and would otherwise be
  stopped but there's a ladder, my guy should get onto the ladder", and "make it hard for a player to fuck
  up accidentally".) Walk at a wall near a ladder and you slide over to it (`tuning.ladder.assist`), at either
  end. On it, any direction that is more or less up or down climbs at full speed. Players and echoes only;
  not if you're heading past it, or if it starts up on the far side of that wall.
- **[D294] Infantry starts with a frag grenade and a Molotov.** (Owner, 2026-12.) Everywhere, not only in
  boot camp. The bandolier (faster reloads) made way: medium armor has two slots.
- **[D295] The Heavy starts with a frag grenade and the bandolier again.** (Owner, 2026-12: "swap heavy to
  bandolier".) Infantry carries the Molotov now ([D294]). Answers [Q84].
- **[D296] Recon's starter sidearm is the silenced pistol.** (Owner, 2026-12, for boot camp's house: "swap to
  his silenced pistol and quietly take guys out".) At 13 damage it took eight hits, plenty of time to shout
  and shoot back, so it became a slow, quiet two-hit gun (tuning).
- **[D316] Boot camp is gentler.** (Owner, 2026-12: "it is a bit of a slog to get through it all".) A
  training course's enemies use Easy's AI (`TRAINING_TUNING` in `src/content/difficulty.ts`; the AI only, so
  stats stay the real game's, [D157]). The practice engagement up north has 20 enemies, not 28. The far
  scope target has 150 HP: two shots from the perch.
- **[D317] Hills and valleys in boot camp's north.** (Owner, 2026-12: a hill to snipe from in the northeast,
  a ridge around the enemy camp, "stuff like that".) Painted heights ([D311]): the hill (+3) slopes up from
  the south and has climbable ledges on the road side; the ridge (+2) hides the camp, with a gap in front of
  its gate; a ditch (-2) south of the road gets you west out of the trucks' sight. Roads stay level. The
  brush squad starts below the hilltop, so nobody has to storm it. Sarge has two lines about the hill.

## What the WW2 theme stands for (owner, 2026-12)

- **[D280] No Nazi symbols in this repo, ever.** (Owner, 2026-12: "I don't want any Nazi symbology in
  my repo, period.") No swastikas or other Nazi emblems in art, flags, photos, maps or copy, for the
  enemy, for a playable side and in historical pictures alike. The German side's flag can be black and
  red, maybe with an eagle, and no more than that. When the player is on that side, the story is that
  they are time travellers reenacting a historical battle, not actual Nazis.
- **[D281] If the game ever makes money, part of it goes to charity.** (Owner, 2026-12.) A share of
  the earnings must go to a charity that supports people such as Jewish communities, Holocaust
  survivors or war veterans. Which one and how much: to decide before anything is sold. WW2 is a
  convenient theme for a game; using it is no endorsement of the atrocities committed before, during
  and after the war, by any side.

## Story campaigns, veterans and spawn timers (owner session, 2026-12)

Agreed in conversation, not built yet: the work is in GitHub issues.

- **[D282] Story campaigns on a world map, beside the random ones.** You pick where to fight from pins on
  a world map. Only a few are open at first (the D-Day missions); winning opens more, and in time whole
  new fronts. You don't have to finish a front to open the next. Each mission has a briefing, and
  uniforms, flags and preset loadouts based on the real battle. Random campaigns stay and work the same
  way, without briefings and history; terrain, props, soldiers and guns made for the story make them
  better too. The HQ's campaign table offers the WW2 campaign or a random one, others later (bugs or
  aliens, an invaded California). One of each can be in progress at once.
- **[D283] Winning unlocks things.** A mission you've won in the campaign can be played as a skirmish, with
  any colors, loadouts and flag. Gear you come across in the campaign becomes available for your own
  classes. A setting tucked away where few will look unlocks everything, for testing.
- **[D284] Armies look the part, but vaguely.** Red uniforms and lots of high-capacity SMGs for the Soviets,
  green uniforms and strong rifles for the US in Europe, more flamethrowers in the Pacific. Flags are
  recognizable, not exact, the US one included (solid blue, a red stripe, a white star, say). See [D280].
- **[D285] Veterans.** Everyone alive when you win joins that front's roster and can be deployed by name in
  later missions; tapping a class shows the top one or two, with more behind them. They keep the gear
  they had. They gain experience for what they did, damage taken from enemies included (it counts less
  than damage dealt), and get promoted. Levels give small boosts to everything about the soldier: health,
  speed, reload time, vision and so on. Never damage: that's the gun. Bigger perks come later. Dead
  when you win is dead for good. Veterans don't move between fronts. They cost nothing and wait for the
  same timers as anyone else. Random campaigns have them too, instead of [D117]'s reserves. Don't guard
  much against farming experience: it ruins your grades.
- **[D286] The level-up screen shows everybody.** An MVP is featured; every other survivor is a bar filling
  up with a name and rank, however long the list; the fallen follow with grey bars.
- **[D287] Grades are for bragging.** A letter per mission, against a "par". What counts is how many
  soldiers you spawned in total, not how many died; time may count the same way. The exact rules are still
  open. A won campaign mission can't be replayed for a better grade. The map shows your best, perhaps
  with its replay; finishing a campaign shows a report with every grade.
- **[D288] Spawn timers replace money.** Each class has its own timer at each spawn point: common Infantry
  is as good as always ready, stronger classes take longer, vehicles longest. Units don't pile up: once
  ready, a class stays at one until you use it. Spawn points set their own timers and who can come (a highway
  brings vehicles faster; a factory makes tanks and no soldiers). Usually timers start fresh on a new map
  (no tanks in the first minute) and ready at a captured point; a mission or an entry point can say
  otherwise. Rides still group infantry ([D211]). Money, income, bounties and tech points go, in random
  campaigns too. (Supersedes [D51]–[D54], [D118], [D141] and [D230]'s costs.)
- **[D289] How the timers look.** A spawn point's letter sits on the timeline at its earliest entry. A
  class that's ready says NOW; one that isn't has a grey radial fill and "+00:05", and can still be
  picked: the timeline slides to when it would arrive and an arrow shows where.
- **[D290] Survival, and no losing.** Holding something until a timer runs out can be a mission's goal or a step
  in one (capture a point, hold it, and then tanks arrive or new entry points open). If what you're
  defending falls, that's like dying: you respawn or take over an echo and prevent it. There is no
  losing, only degrees of winning. This is one general system of "when this, then that", which the map
  editor should eventually be able to edit.
- **[D291] Enemies can get reinforcements** where a mission asks for it, by the same timer rules as you. They and the
  autopilot prefer the units with long timers. In "hold" missions they start close, keep coming, look for
  fights and join each other's. Taking or destroying where they come from speeds up the countdown or wins
  early. (Supersedes [D215].)

## Sniping, high ground and senses (owner, 2026-12)

- **[D304] A sniper's shot lands on who it's aimed at.** Lined up on a foe, it hits them, not the sandbags in
  front of them and not over their heads in a trench. Walls and solid cover still stop it. Through the middle it's
  a headshot ([D308]), enough to kill a full-health soldier. **High ground** helps
  anyone, not only snipers: you see and shoot further, and the cover, bushes and smoke of whoever is below you
  help them less. There was no elevation in the game before, so it's new: *hills* you walk up (`map.hills`, the
  editor's Build tab) and raised ground (towers) count.
- **[D305] Nobody reacts to a bullet before they could have seen or heard it** ("this isn't The Matrix"). Sound
  travels, slower than the bullet; a muzzle flash takes a moment to notice; the AI no longer senses where a
  sniper's rifle points. (Set-up machine guns and vehicles still are, [D202].)
- **[D306] Recon has better senses** than the other classes: sees further and hears from further.
- **[D307] Scoped touch controls.** To aim at range, use the scope. In it, dragging anywhere moves the reticle (a
  slow finger is finer) and never the move stick, and the aim stick is a plain FIRE button. A tap on the field no
  longer fires (changes [D218]). Out of it, a scoped rifle's aim stick only reaches close by, so it doesn't jump
  about.
- **[D308] Headshots are for everybody:** any gun, ours and theirs, the same rule: through the middle (a circle
  about the size of a helmet) a bullet does +50 %. "Snipers will just be better at it": a bolt-action rifle, prone,
  is steady enough to land one at its full range, and one kills. It shows: a sharp ping of its own, a burst of
  blood, and the helmet of whoever it kills goes flying.
- **[D309] Running uphill is slower** (half speed straight up the slope, less at a slant), on foot and on wheels.
  Down it and on top: no difference.
- **[D310] The reticle goes red on an enemy the shot would hit**, brighter and with a dot when lined up for a
  headshot, for every class. For someone running, that's ahead of them, where the bullet will be. It also holds on
  to them a little, as in most shooters: slower across them, and along with them as they move.
- **[D311] Heights get painted, tile by tile, apart from the kind of ground** (owner, 2026-12): from -2 to +3, half
  steps too. You walk up half a step (slowly), and climb a whole one, except in heavy armor or a vehicle. Hills
  affect sight: up there you see further and are easier to see, and nobody sees (or shoots) through one.
- **[D312] The sniper range and the elevation test map are one map** (owner, 2026-12), and it works like the HQ's
  firing range: dying, Respawn or another loadout starts it afresh, without echoes. `?mission=sniper-range&go=1`.
- **[D313] The headshot zone is the head you see** (owner, 2026-12; corrects [D308]'s "through the middle"): measured on
  the 3D model for every armor and pose, helmet and all, so a bigger helmet is a bigger target. The whole head can be
  hit, also where it sticks out of the body's hit circle (lying down, sprinting). The grip pulls toward the head.
  The body's hit circle is round the torso you see, too, measured the same way (it used to sit to its right).
- **[D314] The editor has a Height layer** (owner, 2026-12): paint -2 to +3 in half steps; every square shows its
  height as a number. Scenarios, arena maps and blocks ([D315]).
- **[D315] Blocks have heights, and join only where they're as high** (owner, 2026-12): a tile's height counts like its
  kind of ground in [D101]'s matching, one place of slack included. No official block has any yet; the owner will
  make some. Where a cliff too high to climb is the only way on, a ramp gets cut, as a pass is through rocks ([D102]).

## Platform & process

- **[D19] Stack:** Phaser 4 + TypeScript + Vite, Vitest, npm. Deployed by **Netlify** (owner configures
  it in Netlify's UI; repo provides `netlify.toml`). Keep as much as possible engine-agnostic:
  a 3D version may come later and Phaser doesn't do 3D.
- **[D20] Persist mission progress in localStorage.** Not every tick, but frequently enough that an
  accidental mobile pull-to-refresh loses little.
- **[D21] Placeholders for everything:** basic-shape PNGs, simple sounds, draft copy, all clearly
  named and listed in a manifest so Codex/GPT can swap in generated art later. Art direction is
  not a gate. Make a stab and move on.
- **[D22] Agents:** Claude and Codex work in parallel, guided by the owner. Conventions live in
  `AGENTS.md`.

## Engineering decisions

- **[E1] Echoes follow a recorded schedule, not raw inputs.** The live soldier's inputs drive the
  sim. What's recorded is the outcome: timed waypoints (position + facing) and discrete events
  (shots with origin + angle, interactions). Echoes pathfind to reach each waypoint **at its
  recorded time**. They are throttled so they never arrive early, even if an obstacle they once
  sidestepped is gone, and may "cheat" a little speed to catch up when late. Recorded shots fire
  from (close to) the recorded position at the recorded angle.
- **[E2] No randomness in the sim** (a seeded PRNG exists for emergencies). Determinism is needed so
  that unchanged history replays identically.
- **[E3] Damage and deaths are never replayed; they're simulated.** An echo dies in replay because
  the world kills it again, not because the recording says so. That is what makes rescues
  possible.
- **[E4] World snapshots** are taken periodically (e.g. every 1s of battle time) during attempts, so
  later attempts can start at a forward spawn or an O lead-in without simulating from 0.
- **[E5] The respawn timeline is a DOM/SVG overlay**, independent of Phaser.
- **[E6] Fixed 60 Hz sim tick**, render interpolated separately.
- **[E7] Recordings start lossless (every tick, quantized positions)** so unchanged history replays
  exactly. Thinning to sparse waypoints is a later, outcome-tested optimization (PHASE07-a).
- **[E8] On-schedule echoes are kinematic.** They push the live soldier (and off-schedule echoes)
  but aren't pushed themselves, which keeps replays exact. The live soldier squirms around them
  via soft separation.
- **[E9] Storage may move to IndexedDB** if a large army's recordings outgrow localStorage. Same
  intent as [D20].
- **[E10] Outcome rolls are hashes, not a random stream (PHASE07-c).** Each cover roll, moving
  spread and fragment ring rotation is `hash(shooter, tick, cover id …)`. The same shot through
  the same cover gets the same answer in every replay, however much else in history changed;
  a shared PRNG stream would reshuffle every later roll after any change. Recordings store the
  final shot angle and throw (angle + distance), so spread is never re-rolled for echoes ([E1]).
- **[E11] Seeds carry a version (PHASE13/15).** A seed fixes the map, but a recording replays
  correctly only on the same generator, sim and tuning. Every seed, save and shared recording
  stores a content version (generator + sim + tuning). A weekly challenge is locked to the
  version it shipped with; old generator versions stay runnable (or old builds stay hosted) so
  last week's recordings still replay.

- **[E13] Runtime maps (PHASE13-a).** Maps made at runtime (the editor's Play map, later
  generated levels) are registered with `registerMap` and found by id like the hand-made ones.
  The editor's Play map resolves on the main thread (the worker can't see it). Generated levels
  will be addressed by an id that carries their seed and inputs; per [E11] a save or replay of
  one needs the same generator version, or should carry the stitched map itself (custom blocks
  make the second necessary).

---

## Open questions

- **[Q82] Walking out of a range** (2026-12). The ranges are missions (spawn screen), so you leave
  them with EXIT, not by walking off a road; walking *into* them works. Should a range's roads
  also lead out on foot?

_Add new ones here as `[Q#]` entries (Q1–Q4 became D23–D26)._

- **[Q78] 3D soldiers in battle (2026-12).** Resolved by the owner: these are the way forward, and on
  by default for everyone (F2 → Soldiers still has the old art). Open, built as first guesses: (1) a prone or fallen soldier is drawn at his true
  size, about twice as long as the old art; hits are unchanged; (2) enemies' armor by role
  (`ROLE_LOOK` in `src/content/soldier-pack.ts`): Machine Gunner, Flamethrower and Shield heavy, SMG,
  Scout and Medic light, Sniper ghillie, the rest medium; (3) colors are per class for
  us and one set for the enemy, and soldiers without a class dress as Infantry; (4) the loadout screen's preview only does what the class can do in the game, so only
  Recon lies down; (5) a Mortar on foot has the sidearm out, and the mortar only once set up; (6) each kind of
  vehicle has its own colors, crew included, instead of a class's; (7) the
  nearer and bigger a blast and the more damage to spare, the more limbs come off, and at worst about
  half of them are only blood (looks only); pieces fly further than is realistic, to read from above;
  there is no setting to turn the gore down yet; (8) soldiers are drawn with the gun, not the head, on
  the aim line, so the body sits about 17 cm left of the spot that gets hit (9 cm when prone).
- **[Q77] Loadout details for the owner (PHASE27).** Built as first guesses:
  (1) who may carry which weapon and gear (`src/content/loadouts.ts`);
  (2) all class, armor and gear numbers (`tuning.loadout`) and magazine sizes (`tuning.magazine`);
  (3) vehicles are open from the start of a campaign, since tech points no longer buy them;
  (4) tech points are hidden but still counted, for the upgrades to come;
  (5) magazines also fill up by themselves after 2 s without firing, and vehicles have none;
  (6) skirmishes use the same loadouts, changeable any time at the HQ's gun rack;
  (7) in co-op campaigns the host's loadouts count for both players;
  (8) the new guns' numbers (`tuning.loadout.variants`), who gets them, and +$15 for the
  anti-tank rifle; the silenced pistol is Recon's only;
  (9) (Resolved: [D237].) A silenced bullet whizzing right past an enemy still alerts them;
  (10) Infantry, Heavy, Engineer and Demolitions can take Molotovs; one throw every 14 s;
  (11) echoes shout that they're reloading but, as before, never stop to do it;
  (12) vehicles ([D239]) start as today's, which is the Light body for the truck and motorcycle and
  the Heavy one for the tank; the other body's numbers, the LMG's and the light cannon's are in
  `tuning.loadout.vehicles`; no choice changes the price; enemies always drive the plain vehicles.
- **[Q82] (Resolved: [D241]; was a second [Q78].)** Should ordinary enemies carry grenades?
- **[Q88] Controls overhaul: first guesses ([D260]–[D264]).** (1) A quick tap on 💬 leaves the lines open
  to tap one; (2) the older touch schemes (F2 → Controls) also walk off cover with a firm push now;
  (3) a full throw is 80 px of drag (`TWIN.throwDragPx`); (4) names: every new life is a new soldier, a
  resumed one keeps its name, and the rank goes by class; (5) should the AI react to the shouts?
- **[Q83] (Resolved: [D266].) How rough is rough ground for vehicles (issue #67)?** First guesses, in `TERRAIN_SPEED`
  (`src/content/tuning.ts`), as a share of a truck's / a tank's speed: road 1.16 / 1.16, grass
  0.85 / 0.92, mud 0.5 / 0.7, broken rock 0.2 / 0.45. The motorcycle counts as a truck. So a truck
  *can* crawl over broken rock (solid rocks still stop everyone): should it be stopped instead?
  Enemy vehicles take the quickest way, so they keep to roads. Try it: the arena's "Roads and mud".
- **[Q81] Buildings from real floor plans: details ([D248], [D249]).** First guesses: rooms about
  20 % larger than life with doors at least 4 ft wide, doors always open, stairs and closets solid,
  furniture softer than sandbags. Open: (1) house floors need art (plain concrete now); (2) should doors
  open and shut? (3) how common should buildings be? Copies per campaign are capped: 3–4 of each big
  house, 6 of each small one, 2 big warehouses; depot halls are as likely as any small piece. (4) New blocks change what an existing campaign
  seed grows into. (5) Found on the way: campaign levels used to lose every piece of placed cover
  (sandbags, crates, half walls) when they were cut out of the board. They keep it now, so levels
  play with more cover than before: is the difficulty still right?
  (6) Enemies now see out of and into buildings by the same rule ([D253]).
- **[Q90] Echo forecast: first guesses ([D267]).** (1) In battle only the 8 echoes nearest you get a
  line; the pause and spawn-picking maps draw everyone's. (2) The line is what's on record: it still
  shows the X for someone you are about to save. (3) An echo that hasn't arrived yet has no line.
  (4) The zoomed minimap shows about 48 m,
  more in a very wide window. Numbers: `src/content/forecast.ts`.
- **[Q89] Normandy: first guesses ([D255]).** (1) It is Utah Beach, because the paratroopers dropped
  right behind it, though Omaha is the famous slaughter; the fire is turned up towards Omaha's.
  (2) All four objectives are needed, in any order: flak, Exit 2, the Brécourt battery,
  Sainte-Marie-du-Mont. Strongpoint WN5 isn't one, but it opens the causeway and lets tanks in.
  (3) The flak and howitzers don't shoot now that turrets are gone: should the howitzers shell the
  beach until they're silenced? (4) The blown culvert is a ford: should an Engineer bridge it?
  (5) The owner dislikes turrets altogether. Breach, missions 4 and 5 and eleven campaign blocks
  still have them. (Owner: later.)
- **[Q91] Pegasus Bridge: first guesses ([D273]).** (1) To win you need both bridges' flags and all
  twelve tanks dead. (2) The tanks are weak: two rockets each, where a full one takes about seventeen
  head-on. Is a bazooka too weak against tanks everywhere else? (3) While the enemy has a bridge back,
  the clock for its next waves stands still (all missions: `MapTrigger.delaySeconds`). Pause, or start
  over? (4) The gun crews across the water are asleep at first and run to their guns once a flare
  goes up: with them awake, nine riflemen never got near the canal bridge. (5) The café is a flag you don't
  need: it lets you land behind the tanks. (6) No night look yet, only the fog. (7) The hold is hard: 22 AI soldiers
  with nobody joining them lost the bridge after about three minutes, with 4–5 of the 12 tanks dead.
  (8) Take the tank road before the bridge and no tank ever comes, so both flags win it ([D293]). Fine for
  whoever pulls that off, or should the first pair always come? (9) You can't deploy at a road you took.
  (10) The radio says "canal bridge" and "river bridge", as you see them, not the flags' names.
  (11) No flare means no reinforcements, but the gun crews still run to their guns once the bridge's flag
  is ours ([D294]); otherwise the far bank would stay empty. Is that reward big enough? (12) Only seeing
  you makes a guard fire, not shooting he merely hears. (13) The gunboats come 60 and 140 seconds after
  the canal bridge falls, whether or not the first is still there, and stop about 5 m from the bridge
  ([D295]). (14) Their sides stop 60% of the shots at the crew. Rockets always hit the hull. (15) The
  relief clock pauses while a bridge is lost ([D296]); or should it start over? (16) The tank waves are
  closer together, so that all twelve come before the commandos do. (17) Enemies on the run don't
  shoot, except the boats' crews.
  (18) The preset loadouts ([D297]): the British Heavy has the LMG (a Bren), Support and Engineer the SMG
  (a Sten); the US ones a machine gun and carbines.
- **[Q92] Omaha Beach: first guesses ([D270]).** (1) To win: the beach road, Vierville and all three guns, in
  any order. The top of the bluff is only a place to land. (2) The 88s don't shoot; a machine gun
  beside each one rakes along the shingle. Should they fire? (3) Smoke hides the climb from Dog White
  and never clears. (4) Charges are already under the wire, so everyone can open a gap; a class that
  carries them could come later. (5) Taking the top of the bluff brings five men from the village.
- **[Q79] How should loadouts shape the enemy's side?** The owner wants to think this through
  properly later; until then [D241] stands in for it.
  The arena's side of this is issue #90.
- **[Q75] Fog of war details ([D219], [D220]), built as first guesses.** (1) (Resolved:
  picking a spawn has fog, [D219].) (2) Everyone notices what is within 1.5 m,
  even behind them (`vision.nearRadius`): keep it, or allow a sneak right up to touching? (3)
  Turrets still watch all round. (4) The Engineer still spots mines all round. (5) The minimap's
  terrain still fills in by distance, not by line of sight. (6) Muzzle flashes and bullets in the
  dark are drawn, 80% darkened, and can hint at an unseen shooter.
- **[Q80] Soft fog and sound rings ([D242], [D243]), built as first guesses.** (1) A fading enemy
  keeps moving while it fades, so you can follow it for about a second after losing sight; or
  should it fade where it was last seen? (2) Known ground that only smoke hides is 60% dark, not
  80%; enemies there stay hidden. (3) Rings are exactly where the noise is, though enemies only get
  a rough direction ([D161]). (4) Our own side's gunfire and footsteps make no rings, only its
  explosions and launches. (5) Only the soldier you control hears: no rings while picking a spawn.
- **[Q76] Fire details for the owner (PHASE26).** Built as first guesses, all in `tuning.fire`,
  `tuning.molotov`, `tuning.flame`: (1) Sandbags smoulder: they feed fire a little and slowly
  lose HP. Or not at all? (2) Bullets and blasts set off oil drums too, not just fire. (3) The
  Flamethrower never runs out of fuel. (4) Fire hurts everyone, your own soldiers, echoes and
  yourself included. (5) A burnt bush stays burnt for the rest of the attempt and hides nobody.
  (6) Drums are in the three missions, not in the campaign's blocks yet: which blocks
  get them? (7) Prices ($30 / $45) and tech (2 / 3); Elite levels now give 2 tech points instead of
  1, so a campaign can still unlock every role. (8) Bushes burn; the trees of [D252] don't yet;
  ammo buckets aren't built. (9) In random and campaign levels, enemies' squads don't include the
  two classes unless a block's roster names them. (10) Firelight sees through weather, bounded by
  the fog of war ([D219]): a fire beyond your sight range doesn't light up its surroundings for you.

- **[Q73] Enemy AI squad tactics (prototype, 2026-12).** The arena showed the AI retreating
  20–45 % of the time it's in contact, huddling (a squadmate within 1.5 m) 30–80 % of the time, and
  vehicles fleeing from riflemen. A prototype was built behind `tuning.ai.tactics.enabled`
  (**on by default since [D201]**); the arena's 🧠 button switches a side to the old AI. Details and
  numbers in `docs/ai-arena-report.md`. Questions: (1) turn it on for the campaign, and with which
  per-difficulty knobs (proposal: Easy hunkers but bunches and walks straight in; Normal adds
  1.5 m spacing, some flanking, teamwork; Hard 2.5 m spacing and full flanking)? (2) Spacing
  costs firepower: wider spacing loses even fights against squads without explosives. How much
  spread do you want vs. how hard the AI should be? (3) Fix the always-on bugs now, without the
  rest: vehicles fleeing (rush/flee counting heads, not threat), the Mortar AI fighting at pistol
  range, Grenadiers not throwing on the run? (4) Should the enemy AI build Engineer sandbags
  ([Q72])? (5) The Gun truck loses to 4 riflemen every time, with or without tactics: balance?
  (6) Round 2 (owner's notes, same day): courage by strength (role threat × health) and sounds
  that point back at the shooter are built, but **inside tactics**: switched on for everyone
  they made basic training's R1C and R4 stations harder (enemies find and press a wounded
  player sooner). Turning tactics on in the campaign brings them with it: basic training will
  need a look then. (7) The arena's HUMAN preset (an AI with a player's stats and no handicaps):
  rename it, or remove it and its scenario? (8) Bazookas vs a Tank: the Tank sees and fires
  first (shell range 800 vs rocket 700, both see ~600), so 3 Bazookas + 2 riflemen win only
  40–45 % in the open and less around cover. A single Bazooka is not meant to kill a Tank (owner,
  2026-12). Levers: vehicles easier to spot (a ×1.4 visibility on vehicles gave the bazookas
  +10 % in the open), rocket range nearer the shell's, or leave the Tank this strong. Later in
  2026-12: with dodging round the slow turret (and the Tank leading its shots) they win ~59 % in
  the open, less around cover; this lever may be enough. **Answered (owner, 2026-12):** (1)
  tactics on by default, campaign included ([D201]); (8) [D193] and [D197] (vehicles seen
  further, blasts through cover): 3 Bazookas + 2 riflemen now win ~80 % with tactics. Still
  open: (2), (5), (6) (basic training R4/R5 fail with tactics on; the owner will look at it), (7).

- **[Q72] PHASE24 details for the owner.** Built as first guesses: the Shotgunner has 1.8× HP
  (was 1.5×) and 30 % armor all round (was 20 %); grenades reach 560 (was 420, past the rifle)
  with a 1.4 s fuse (was 2.2 s). Roles are keys 1–9 and now **0** for the tenth (the Tank).
  The SMG borrows the Rifleman's miniature until its own sculpt exists. Answered by
  [D187]–[D191]. The Scout is built ($20, a pistol, 0.55× HP, 1.3× speed); with 11 roles the Tank has no
  number key. Step out is built as **X** and a **Step out** button on the pause card; its O still looks like a
  saved O (own look: open), and it isn't offered in multiplayer yet.
  The Engineer is built ($25, **an SMG**: open, 0.95× speed): **Q** swaps the gun for sandbags,
  fire builds a 1.6 m wall 0.9 m in front, across the aim (axis-aligned), every 6 s; walls are
  ordinary breakable sandbag cover. Open: its gun, the wall's size, whether walls should
  rotate with the aim, and whether the AI should build. Hidden mines: shown once one of ours is
  within 1.4 m (the trigger is 0.9 m), or once an Engineer of ours has seen one within ~6.5 m
  (it then stays shown). Open: between lives, the respawn map only lists mines that went off;
  should a spotted mine be remembered too?
  The Mortar is built ($45, 0.75× HP, 0.85× speed, a pistol): **Z** sets it up (1.2 s, anywhere;
  auto stance sets up when standing still), then fire lobs a shell to the cursor between 9 m and
  30 m ([D190]: closer aims land at 9 m). Shells fly over walls and cover and go off where they
  land (a grenade-like blast, a bit bigger). Set up, the camera looks ~3× further. Open: do shells
  clear *walls* too (now yes), and should the enemy AI use it (now only when it stands still).
  The Medic is built ($30, 0.9× HP, a pistol): our soldiers within 4 m of a live Medic, the
  Medic too, regen 4× faster and start 2× sooner; a Medic outside any aura regens at 0.6×
  ([D191]). Auras don't stack. Open: with regen off (Hard), the aura does nothing; should it?

- **[Q71] Senses (PHASE21, owner 2026-11-26, to promote).** Wall muffling of sound: later, not
  now. A distant gunshot wakes dormant soldiers only as the noise builds: more and closer fire
  raises their *heat* (suspicion), which fades over time; sights raise it too. The enemy shows
  what it senses with a "!" or a bark. Open: the exact heat thresholds and decay, which sounds
  count as "dangerous", and how loud each one is (all tuning, see the phase doc). Built as
  proposed: a rifle shot is heard out to 40 m, a sniper's 70 m, a pistol's 20 m, an explosion's
  70 m; heat wakes at 0.35, sends soldiers to look at 0.6, alarms the squad at 0.85, and fades
  in ten seconds. **Answered (owner, 2026-11-26):** prone gives the slight miss chance it already had
  (`stance.dodge.prone`) and makes a soldier a little harder to see (`concealment.proneVisibility`
  0.75, "not as much as a bush", which is 0.28); bracing against cover doesn't affect visibility
  and shouldn't (nor does deploying); sprinting is already more visible (`sprintBonus`) and is now
  also loud (`senses.sounds.footsteps`, a step sound three times a second).

- **[Q5] Traffic behind a wreck (PHASE02-a).** When a vehicle is shot into a wreck, what do the
  vehicles behind it do? Implemented as `tuning.vehicle.blockedBehavior`:
  `'stop'` (default: they stop bumper-to-bumper behind it; stopped vehicles are solid, harmless
  and shootable, traffic backs up to the lane start, and the road downstream of the wreck goes
  quiet, so shooting a car makes a safe crossing) or `'passThrough'` (they drive through wrecks).
- **[Q6] Can you dodge a turret's wind-up by sidestepping (PHASE02-a)?** `tuning.turret.trackDuringWindup`:
  `true` (default: it keeps tracking during the telegraph and the shot always hits if it still has
  line of sight, so the only escape is breaking LOS) or `false` (aim freezes at wind-up start, so a
  sidestep dodges).
- **[Q7] Is traffic already running at battle start (PHASE02-a)?** `tuning.vehicle.prewarm`:
  `true` (default: lanes start full, as if traffic had always run) or `false` (empty road at 0:00,
  first vehicle enters at each lane's offset).
- **[Q8] (Resolved: [D74], 'restoreState' is the default.)** How does an echo replay a lever press (PHASE03-a)? `tuning.echo.replayInteract`:
  `'toggle'` (default: it presses the lever again, so if a later soldier already opened the gate,
  the echo's replayed press *closes* it, possibly blocking itself) or `'restoreState'` (it only
  presses if that brings the gate/bridge to the state its original press produced; an
  already-open gate stays open).
- **[Q9] Lead-in protection in later replays (PHASE03-a).** During a resume lead-in the soldier
  can't drop below 1 HP ([D5]). When that life later replays as an echo there's no floor, so a
  hit the lead-in absorbed can kill the echo in a later attempt. Currently: no floor for echoes
  (damage is always simulated, [E3]). Alternative: echoes keep `minHp = 1` over their recorded
  lead-in windows.
- **[Q10] Can a background resolve finish the mission (PHASE04)?** If the scrubber ([D23])
  replays an echo destroying the objective, the lane shows ✓ and the respawn header says the
  objective is destroyed, but the mission does **not** complete: it completes only when a live
  attempt sees it happen ("you have to live long enough to see it through", [D3]). Any deploy
  that doesn't interfere will then reach it. Alternative: end the mission as soon as the truth
  says the objective falls.
- **[Q11] Death beat style (PHASE04).** Currently a freeze on the last frame plus a big "KIA"
  caption for `tuning.deathBeatSeconds` (1 s), while the scrubber already runs. Alternative: a
  slow-motion second (the battle keeps simulating after the death, which would also extend
  what the attempt "saw").
- **[Q12] Reload mid-life skips the title (PHASE04).** [D6] says reloading resumes that soldier;
  with setting `game.resumeOnReload` on (default) a reload with a life in progress goes straight
  into its resume lead-in, without the title screen. Off: the title shows first and Continue
  starts the lead-in. (Browsers block sound until the first click either way.)
- **[Q13] Maps with both kinds of objective (PHASE05-a).** [D17] says blow up an objective *or*
  capture a flag point. Implemented: the mission completes when **every** objective is done
  (all destroy targets destroyed and every flag point ours). mission-02 has only the HQ flag, so
  capturing it wins. Alternative: any one objective wins. No setting yet (no map mixes them).
- **[Q14] Forward-spawn slots when the capture time moves (PHASE05-a).** [D7] gives each spawn
  point its own clock from its open tick. If a re-capture happens at a different tick, the next
  new soldier there enters at `max(captureTick + N × interval, latest soldier there + interval)`,
  where N counts only soldiers who entered at or after the current capture tick (earlier ones now
  never spawn, [D26]). Alternative: keep counting every soldier ever spawned there.
- **[Q15] Do captured points ever revert (PHASE05-a)?** There are no enemy soldiers, so a point
  that is ours stays ours for the rest of the battle, and stage boundaries lock in ([D11]). Any
  soldier counts toward a capture, echoes included ([D10]), so echoes alone can (re)capture in
  replay; static figures don't count. Revisit when enemies that recapture arrive.
- **[Q16] Quick redeploy details (PHASE06-c).** R / Space on the death beat or the respawn
  screen deploys a **new soldier at the last-used spawn point's next slot** (a resumed soldier
  counts as their own spawn point). If that point isn't offered any more, it uses the first new
  soldier option, and it never picks an O resume while a new soldier is possible. From the death
  beat it skips the respawn screen, so a scrubber reveal (X → O) is only seen on the next screen.
  A press within 300 ms of the death is ignored (`flow.quickRedeployGuardMs`), because Space is
  also fire. Skipping the empty respawn screen (`flow.skipEmptyRespawn`) also applies to Play
  again and dev Reset (every brand-new mission). Alternatives: a quick key that prefers a fresh
  O resume, or always showing the respawn screen after the first death.
- **[Q17] Revealed map on a phone (PHASE06-b).** [D29] puts the map on the respawn screen. On a
  phone with a wide map (mission-01/02) there's no room for timeline, map and spawn list at once,
  so the map shares the timeline's area behind a **Map / Timeline** toggle (default: timeline,
  remembered while the page is open). Tall maps (a vertical strip) fit beside the spawn list, so
  they're always shown. Alternatives: default to the map on phones, or a smaller always-visible
  map that shrinks the timeline. Desktop shows all three. (`respawn.showMap` hides the map.)
- **[Q18] Fire over cover: who and how close (PHASE07-c)?** Implemented: anyone (soldiers and
  turrets) whose centre is within `cover.fireOverDistance` (30, about a soldier's width) of a
  piece below `cover.fireOverBelow` (1 = anything not solid) ignores it, for their shots and
  sight. Set `fireOverBelow` to 0.9 for the "≤ 90 %" variant. Grenade fragments never fire over.
- **[Q20] Grenade details (PHASE07-c).** Implemented: the Grenadier carries only grenades
  (unlimited, a 0.6 s cooldown, no rifle); the throw lands at the cursor (clamped to 60–420
  units); releasing early throws the wound-up share of that distance; the fuse runs from the throw
  (2.2 s); a **rolling** grenade is always stopped by cover (only airborne grenades get the lobbed
  roll); a grenade thrown from right next to cover clears it like a shot fires over it.
  Questions: a sidearm or limited grenades? Fuse from the throw or from landing ("cook" it by
  holding)? Should grenades set off when they hit a soldier?
- **[Q22] Auto-aim echoes (PHASE07-b).** An auto-aimed life replays its recorded shots like any
  echo (`echo.autoAimReplay: 'recorded'`, the only value). Design doc §05 floats the
  alternative: auto-aim echoes re-target whatever is valid now. Not built.
- **[Q23] Radar axes (PHASE07-a, [D18]).** Provisional, each 0–1: Speed (1 at ≤ 60 s battle
  time, 0 at ≥ 6 min), Economy (1 soldier → 1, 40+ → 0), Teamwork (rescues per soldier, 1 at ≥
  0.5), Aggression (hazards destroyed per life, 1 at ≥ 2), Survival (average life, 1 at ≥ 60 s),
  Tactics (captures + lever uses per life, 1 at ≥ 1). All in `src/ui/results/results-model.ts`;
  the radar can be turned off (`results.radar`). Redefine as you like.
- **[Q24] Replay framing (PHASE07-a).** The camera frames soldiers still following their
  recording (echoes); soldiers who already ended alive (O statics) aren't framed, so it follows
  the action. Deaths, captures and the win stay in frame for 1.5 s; the objective joins the
  framing in the last 3 s. A seek is a cut (no glide).
- **[Q25] Lost capture points in the timeline (PHASE07-d).** Enemy soldiers retake points in
  the sim ([D45]): the forward spawn closes then, and recorded soldiers due to spawn there after
  the loss never spawn ([D26]). The capture truth and the respawn screen don't show losses yet
  (they assume a captured point stays captured), so a forward spawn may still be offered after
  the point would be lost; deploying there bounces with "History shifted". Wanted: a "point
  lost at t" entry that closes the forward option from that tick. *(PHASE11: built; a forward
  spawn and its income now end when the point is lost. A point retaken later doesn't reopen
  yet.)*
- **[Q26] Dormancy is by distance, not camera (PHASE07-d).** "Inactive when far off camera" is
  implemented as "no soldier of ours (live or echo) within `ai.wakeRadius` (900)", sleeping
  again beyond `ai.sleepRadius` (1300). The camera isn't part of the sim, and background resolves
  (which have no camera) must agree with what you saw. Echoes far ahead wake enemies there too.
- **[Q27] Scripted dev stories and enemies.** The Breach autoplay stories and the older scripted
  tests were written before enemies; they run with `ai.enabled: false` (`&enemies=1` keeps the
  squads in autoplay). New stories with enemies would need new scripts.
- **[Q28] Sprint limits (PHASE07-e).** Sprint is unlimited for now. Options: stamina (a few
  seconds, then recover), a slower turn rate while sprinting, or louder (wakes enemies further).
- **[Q29] Turrets vs moving targets (PHASE07-e).** Only AI soldiers get the moving-target penalty
  ([D50]); turrets still track and hit perfectly (their telegraph is the counterplay). Should
  turrets miss moving targets too?
- **[Q30] What can you spend at time t (PHASE11)?** Built as proposed: the **lowest balance from t to
  the end of the mission**, not the balance at t. With a forward point, purchases aren't in
  time order: buy a $100 tank at 60 s, then a new beach soldier at 26 s sees $126 at that
  moment, but spending $50 there would leave the tank unpaid. So the respawn screen shows
  "$76 available" while the line reads $126. (Debt, [D54], still covers money lost to history
  changes.)
- **[Q31] Who pays for a soldier who never spawns (PHASE11)?** Built as proposed: you're only charged
  for soldiers who actually spawn in the current truth. A soldier from a lost capture point
  ([D26]) is refunded automatically, and charged again if the point is retaken in time.
- **[Q32] Money in the score (PHASE11/14).** Economy is part of scoring ([Q23]'s Economy axis),
  but how (money spent, left over, soldiers used) is still open. Owner: discuss later.
- **[Q33] Weekly challenge fairness (PHASE15).** Campaign progress raises income ([D57]), so two
  players on the same weekly seed aren't equal. Proposed: the weekly challenge has a fixed
  starting state that is part of the seed.
- **[Q34] Another player's echoes and your money (PHASE15).** In async co-op ([D58]), do their
  bounties and captures fund you? Do their purchases spend from your pool, or come free?
- **[Q35] Sniper set-up details (PHASE12-a).** Implemented: set-up takes 0.8 s of standing
  still; while it fills, the Sniper can fire its pistol; firing doesn't interrupt it; any
  movement drops back to the pistol at once. The rifle's camera looks 1.8× further ahead.
  Alternatives: no firing while setting up, or a slower turn rate with the rifle up.
- **[Q36] (Resolved by [D70]/[D71]: pierce decides; the `shield.blocksExplosions` flag is
  gone.)** Does the Shield block explosions (PHASE12-a)? [D60] says damage from the arc it
  faces; implemented literally, so a grenade or rocket going off in front is blocked too
  (`shield.blocksExplosions`, default on). Off makes explosives the counter to a Shield.
  The Shield only protects others by standing in the way (shots stop at the first soldier);
  a wider "moving cover" shield would be a new mechanic.
- **[Q37] Bazooka accuracy by target (PHASE12-a).** "Very inaccurate against people, accurate
  against vehicles" is implemented as aim error for the AI and auto-aim (`rocket.soldierAimError`
  against soldiers, none against vehicles/structures; auto-aim goes for vehicles first). A
  player aiming by hand gets the rocket's plain spread whatever the target. Rockets pass through
  our own soldiers; only the blast hurts them.
- **[Q38] Shotgunner "armor" (PHASE12-a).** Implemented as more HP (1.5×), not damage
  reduction. Say if you want armor as its own number (e.g. less damage from pistols/fragments).
- **[Q39] (Became [D70].)** Unified armor (PHASE12-b) — the first proposal, kept for history.
  One rule for everything that takes damage: `damage = max(hit − armor, hit × chip)`, where
  `armor` is a flat number per target (optionally higher in a front arc) and `chip` is a small
  share (e.g. 5 %) that always gets through. Soldiers 0, Shotgunner 3, Shield 20 front, truck
  ~10, tank ~35 (front 50), cover by material. Big single hits (sniper, rocket, shell, crush)
  punch through; many small ones (pistol, MG, pellets, fragments) barely scratch.
- **[Q40] Breakable cover (PHASE12-b) — built as proposed.** Cover pieces get HP and armor by material;
  bullets they stop and blasts damage them; vehicles crush light cover by driving into it; a
  destroyed piece is gone for the rest of that attempt. Walls and bunkers stay unbreakable.
- **[Q41] (Resolved: reverse, [D72].)** Reversing (PHASE12-b). Pulling the stick opposite to the vehicle's heading: turn
  all the way round ([D64] read literally), or reverse when it's nearly behind you?
- **[Q42] (Resolved: a new mission, [D69].)** Longer levels: extend Breach or add a mission? Extending Breach moves
  its objective (the scripted dev stories would need re-recording); a new, longer mission
  keeps Breach as the short template.
- **[Q43] "1.5–2 phone screens wide" (PHASE12-b).** At camera zoom 1 the view is as wide in
  world units as the screen in CSS pixels: a landscape phone shows ~850, a portrait one ~390.
  Mission 5 is 1800 wide (~2 landscape phone screens; Breach is 1600) and 12000 tall (Breach
  5450). Say if you meant something else; `M5_W` / `M5_H` in `mission-05.ts`.
- **[Q44] Vehicle details (PHASE12-b).** Implemented, all tunable: vehicles are round for
  collisions (truck r 26, tank r 32) and drawn as boxes; they spawn at the normal spawn points
  and cost $120 / $250 (Mission 5 starts with $150, so a truck early and a tank after a capture
  or two); traffic cars can't hurt a tank much (their contact damage goes through armor) and
  aren't hurt by being rammed; the enemy AI drives with the soldiers' pathfinding (it doesn't
  know a vehicle is wider, and it doesn't path through cover it has destroyed).
- **[Q45] Playtest-gripe details (PHASE12-d).** Implemented: tap-to-aim is the default touch
  aiming (`input.touchAim`), and the move stick shrinks to the bottom-left corner so the rest
  of the screen is "aim here"; folded soldiers can't be tapped to resume (unfold first); the
  friendly-fire guard counts our live soldier and echoes (not static figures) within the blast
  radius plus a soldier's width; patrols ignore their leash along their own route.
- **[Q21] Turret sight through partial cover in Breach.** Breach's turrets now see (and shoot) a
  soldier hugging the sandbags, with half their shots stopped; soldiers can fire over the bags.
  Breach's first turret line may feel easier or harder than before; tune `cover.materials` or the
  sandbag positions if so.
- **[Q46] What wins a carved level (PHASE13-c).** Proposed: a normal level is won by capturing
  an exit point in its far block (that marks it as yours on the world map and opens its
  neighbours); a bonus block's point (fuel depot, factory) is a side objective; the base
  level(s) are won by destroying the HQ. The editor's Play map already uses "capture the
  objective slot".
- **[Q47] (Resolved by [D92].)** A partly spawned group: the units bought of a squad are the
  squad; a squad named on a capture point holds it.
- **[Q48] Block size in world units (PHASE13-a).** `BLOCK_TUNING.cellSize` = 64, so a block is
  960 units (about two rifle ranges); two blocks side by side are a little wider than Breach.
  Tunable.
- **[Q49] The Play map's framing (PHASE13-a).** Implemented: the block sits above a 3-cell grass
  strip with three spawns (West / Centre / East); the first objective slot is a capture-to-win
  flag (top centre if there's none). Capture points open a forward spawn just south of them.
- **[Q50] Enemy threat costs (PHASE13-b).** Implemented as a separate table
  (`BLOCK_TUNING.threat`): unit prices near the player's balance, but riflemen cost 10 (free for
  the player), turrets 30, mines 3, cover 0–5. Priority 0 is always free. Tunable; or should
  enemy costs be the player's costs exactly, with a floor?
- **[Q51] Generated levels and custom blocks (PHASE13-b).** Implemented: `gen-<seed>` stitches
  the official blocks plus the player's own (valid) blocks. Same seed + same library → same map;
  a replay link of a generated mission opened by someone with different blocks gets a different
  map. Options: replays carry the stitched map ([E13]); or generated missions use official
  blocks only unless you ask for yours.
- **[Q52] A generated level's shape (PHASE13-b).** Until the world map exists: 2 blocks wide,
  4 tall, budget 360 by default, the top row getting 3× the bottom row's share
  (`BLOCK_TUNING.level`). Win by capturing the objective in the top row ([Q46]).
- **[Q53] The base in a random level (PHASE13-b).** Implemented: before the world map exists, a
  random level's top row is the enemy base (base blocks only, wall facing south) and the rest
  is filled top-down from it. With 1 base row the yard and HQ blocks don't appear yet (they need
  2+ base rows, which needs inner wall corners). Tunable (`BLOCK_TUNING.level.baseRows`).
- **[Q54] (Resolved: [D92]–[D96].)** Groups and movement (PHASE13). Owner's idea: instead of patrol
  routes, a group has **rally points**; idle soldiers wander between them (emptier points
  first), each role with its own temperament (gunners and snipers settle, riflemen float,
  trucks roam), vehicles maybe with their own points; arriving means taking a sensible spot
  *near* the point, not stacking on it; retreat weighs position as well as health. More AI,
  less map specification.
- **[Q55] Rally point details (PHASE13).** Implemented: "danger at a point" is our soldiers'
  threat near it (no heat map); "under attack" is an enemy soldier near it hurt in the last 3 s;
  the front is the bottom of the map (where we attack from). Role temperaments are first guesses
  in `roles.ts` (`ai.roam`). Not yet: separate rally points for vehicles, enemies standing on
  walls and cliffs (a slice of its own).
- **[Q56] World map carving and frame (PHASE13-c).** Implemented: rectangular levels (bands 2
  rows deep, chunks 2–3 wide); rivers only between bands (so a river is where levels meet, and
  every level has a crossing on its south edge); every seam the frame didn't mark is crossable.
  Levels are always attacked from the south for now. Open: irregular shapes, side entries.
- **[Q57] Irregular blocks (later, noted by the owner).** Since matching is per tile, blocks
  needn't be 1 × 1 or even rectangles: a long thin bridge, a cross-shaped base, a zigzag cliff.
  Place larger blocks first (start and HQ levels are the most authored), fill with smaller ones,
  and fill tiles nothing fits by extending what's around them (grass grows into grass, water
  surrounded by water becomes a lake). Planned as a second pass after 1 × 1 matching.

- **[Q58] (Resolved by [D116]–[D126].)** Campaign details (PHASE13-d): losing or abandoning a
  level, what carries over, and saved blocks edited mid-campaign.
- **[Q59] Where Income+ comes from (PHASE14).** Built (14-a): taking an Income+ level adds
  `campaign.incomeBonus`/s for the rest of the campaign (you capture its objectives to win it).
  First proposal, not built: a level's income objectives (capture
  points with `income`, e.g. island outposts [D111]) that are ours at the win add their income
  to your base income for the rest of the campaign; a level tagged Income+ is one that has them.
  "Unlocks: \<role\>" is a level reward with no map object (it doesn't change spawn logic).
- **[Q60] Enemy funds curve (PHASE14, [D119]).** Built as proposed (14-a): a level's budget = its own budget +
  (full − own) × min(1, battle minutes so far / `campaign.minutesToFull`), times the Elite
  multiplier, capped at full. Battle minutes count only levels taken.
- **[Q61] Text lab first picks (PHASE18).** The owner picks in `?scene=textlab`: speech font
  (Bangers / Black Ops One / Russo One / Oswald / system), sizes and timings (sliders; "Copy my
  settings" gives the numbers), whether enemies' words get a faint red tint (on), whether echoes'
  words are fainter (on, `echoAlpha`), and whether special entrances (`[fly]`, `[slam]`, `[drop]`)
  should still start from the speaker (now they don't; the default entrance does).
- **[Q62] Who may talk in a fight (PHASE18).** Built: the player's own soldier only shouts
  warnings and "I got you" (saves) during a fight; other flavour waits for calm. Limits per
  situation are in `CATEGORY_RULES` (src/render/worldtext/barks.ts) and `world-text.ts`.
- **[Q63] HQ details (PHASE18).** Built: picking a skirmish with a save for that mission
  continues it (like the old Continue); "New campaign" over one in progress asks first (the old
  menu's confirm). Touch has no auto-aim/auto-fire in the HQ (it kept closing the signs); tap to
  fire on the range. Watching a replay opens the old replay viewer (`?scene=title`), which ends
  on the old menu, not back in the HQ.
- **[Q64] In-world respawn (PHASE19, owner session 2026-11-21: answers given in chat, to promote).**
  One continuous view: no respawn screen; dying slows time and the battlefield becomes the
  respawn view (UI fades, camera free, time glides, never jumps). Spawn options are chevrons on
  the timeline, lettered A/B/C (Alpha, Bravo, Charlie), stacked at the same time, the last used
  highlighted; no big redeploy button; R / Space slide to the last spawn. Deploying glides back
  into the lead-in. The death slow motion stops at what's recorded. Fog of war while picking:
  built, [D219]. Built behind `flow.inWorldRespawn` (on).
- **[Q65] The battle tape is truth (PHASE19, owner 2026-11-21, to promote).** What played is
  recorded (every unit, human and AI) and is what replays and rewinding show; the past before
  the player takes control can't change; the lead-in is a replay for everyone and the sim takes
  over exactly at control (AIs may switch targets then). Saves carry the tape; old saves are
  dropped; share links are hidden until there's a backend; 3 replays kept in total.
- **[Q66] Invincibility only for brand-new soldiers (owner 2026-11-21, to promote).** Resumes,
  echoes and replays get none (was [D5]'s 1 HP floor in every lead-in, and [Q9]). New soldiers
  have none today either; a safer spawn may replace it. *(Implementation note: a resumed
  soldier's lead-in still floors HP at 1. That's not invincibility: the lead-in replays their
  own recorded life, which they survived, so the replay can't kill them. Without it a lead-in
  re-simulated without the tape (e.g. after a reload) could "shift history" on a valid resume.)* Also: [D5]'s "5-second lead-in" text is
  outdated, it's ~2 s since [D128].

- **[AQ59] Resolved** by [A122]: the owner accepted the proposed role-to-base mapping.
- **[AQ60] Resolved** by [A123]: the owner accepted the proposed miniature states.
- **[Q67] Should enemy AI choose stances (PHASE20)?** For now the AI is on auto ([D160]): it
  settles in by itself when still, as before. A real stance brain (go prone to snipe, deploy at a
  chokepoint, swap guns) is issue #46.
- **[Q68] The weapon readiness meter on fast guns (PHASE20).** Shown on every weapon ([D160]), so a
  rifle at ~7 shots/s flickers. Owner: wants to see it first; may restrict it to slow weapons.
- **[Q69] Basic training teaches the old auto mounting (PHASE20).** R5/R7 still work (training
  players are manual now, so they must press Z to mount); the lessons need rewriting for stances
  ([D160]: "we'll fix it later").
- **[Q70] (Resolved by the 3D soldiers, on by default, [Q78].)** A prone soldier looks standing
  (PHASE20). Only the old art (F2 → Soldiers) still does.
- **[Q93] Sniping and high ground: first guesses ([D304]–[D307]).** (1) Enemy Snipers don't get [D304]'s sure hit
  through cover (`sniper.aiMarksmen`: off), or no cover would save you from one. (Headshots: answered, [D308].) (2) (Hills hide what's behind
  them now, [D311].) (3) The AI uses the bonuses when it happens to be up high, but doesn't look for high ground. (4) No
  existing mission has a hill yet, only `?mission=sniper-range&go=1`: where should they go? (Blocks: the owner makes
  some, [D315].)
  (5) Enemy Snipers and Scouts don't get Recon's senses ([D306]); only the player's Recon class does.
- **[Q94] Painted heights ([D311]).** (1) (The look: "alright".) (2) Do trenches
  stay a thing of their own (they're cover, at any height), or does a painted ditch replace them? (3) (How blocks
  join: answered, [D315].) (4) Hopping down
  cliffs, over sandbags and through windows: one "climb" move for all of it, and not in heavy armor? First
  guess for cliffs only: you let yourself down a whole step in half the time it takes to climb one
  (`elevation.dropSeconds`); higher cliffs are walls both ways. No animation yet. (5) Grenades and mortar shells
  ignore heights so far, flames mostly do, and a tank's turret sees no further over a hill than a soldier.
- **[Q95] Who aims for the head ([D313])?** First guess: Snipers do, both the AI's and the player's auto-aim; everyone
  else aims for the middle of the body. (The body's hit circle: answered, [D313].) Seen from above, a standing
  soldier's head is right over the middle of the body, so a perfectly steady shot at the middle is a headshot as well.
- **[Q84] Who carries the Molotov?** Answered by [D294] and [D295]: Infantry.
- **[Q85] When does the new course replace the old basic training?** Answered (owner, 2026-12): now. The
  HQ's training sign and a player's first visit open the new one. Still open: the HQ board pictures the
  old map (the new one doesn't fit its slot).
- **[Q86] "Bunker" targets (boot camp).** A target can have armor, so bullets barely scratch it and
  explosives don't care. Only the course uses it. Should campaign levels have them?
- **[Q87] Must the last house be burned?** Fire opens its boarded front, but a machine gun alone also
  clears it. Should Sarge's way be the only way (more enemies, or no gun line until it burns)?
  Moot since the owner's new layout: that house is gone.
