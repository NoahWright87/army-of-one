# Campaign autopilot

- [x] Offer an Autopilot checkbox alongside the campaign's Attack or Resume button.
- [x] Choose legal attacks, buy role unlocks with tech, and advance through the normal results screen.
- [x] Reuse the soldier AI with capture waypoints and record its inputs as a normal live soldier.
- [x] Prefer the latest saved soldier that is healthy enough for the danger around them ([D299]).
- [x] Use rally stops, cover, fallback and catch-up pacing. Randomize affordable classes by attempt.
- [x] Draw the live reticle from the bot's own aim and point at Back to campaign on the results card.
- [x] Report a blocking failure with the mission and the last deployment decision.
- [x] Continue at ordinary battle speed when the browser loses focus, with an explicit pause.
- [x] Add up to three Autopilot teammates from the multiplayer menu, including the option to pilot the primary player.
- [x] Run teammate participants through multiplayer's deployment, live input, recording and shared history flow.

## Notes from implementation

Autopilot runs at the browser's ordinary battle speed. The choice lasts while the campaign map
stays open across its embedded battles. After a page reload, check Autopilot again and resume the
campaign save. Autopilot follows the campaign map's shortest route toward the enemy HQ and goes
through the same results and carry-over flow as a player. Its private combat memory stays outside
the battle tape. A future teammate controller can supply waypoints to the same live-input driver.

The pilot uses the same approach for several fresh deployments so echoes can join at shared rally
points. Machine gunners hold longer to set up. Wounded soldiers can fall back to the previous
rally point. A stalled soldier has a short resume cooldown to give the next lives time to change
the fight. The watchdog allows 120 deployments per level, including resumes.

Standalone missions can be watched at normal speed with `?mission=mission-03&pilot=1&go=1&dev=1`.
The pilot plans via reachable gate and drawbridge levers when the direct route is blocked, then
issues the normal interact input. It shoots visible turrets and destructible objectives. The
pilot chooses a walkable firing position for a solid objective whose centre cannot be reached.
In a browser run of Breach with squads enabled, early riflemen dealt 159 damage at 42% combined
gun accuracy while a sniper and engineer dealt none. The pilot now weights general-purpose
fighters and checks the recorded battle for an overrun spawn before choosing its next entry.
With squads disabled to isolate navigation, the pilot opened the real gate and drawbridge.
The playtest exposed the solid Command Post centre problem. After adding firing positions, the
navigation run crossed the drawbridge and won with six soldiers, two rescues and 2:30 battle
time. The normal enemy-enabled run has not been verified to win.

After 13 fresh soldiers in the enemy-enabled run, the riflemen had dealt 345 damage at 21%
accuracy and had no kills. The waypoint brain still supplies the pilot's tactics and positioning.
Its live input is wrapped in the same AutoAimInput used by human players, which supplies the actual
aim, fire flag and reticle. The pilot uses ordinary movement, recoil, weapon spread and stance
rules. A regression compares its output to human auto-attack on the same battle views.

The live pilot has its own tactical courage and retreat tuning because it can build an army
over successive lives. It accepts more danger, rushes at lower odds and falls back on damage
below 25% health, returning at 65%. These thresholds apply only to Autopilot.

The pause menu's Soldier performance report groups allies and enemies by class and logs the current
battle's per-soldier metrics to the browser console. Accuracy uses resolved gun projectiles;
distance is estimated from battle tape samples.

Local Autopilots share the primary player's `Attempt` and world. Each teammate drives one soldier
through ordinary sim inputs and records its own movements and actions. Surviving teammates step
out when the primary life ends, and wait for the next primary deployment. They prefer a nearby
O healthy enough for the danger there at the same battle tick, otherwise the nearest available entry. Their new role
purchases are budgeted alongside the primary's purchases. Partial companion recordings are included
in the primary autosave. A local group supports up to four participants. An online party can include
the two existing human seats and up to two host-local Autopilots, whose inputs and recordings are
published by the host. Background battles use a timer when rendering is suspended, and campaign
transitions finish if the tab becomes hidden. Browser scheduling still governs how often a hidden
page can advance. Deployed Mortars acquire targets in their shell range.

Select the teammate count and optionally **Autopilot my player** in the Multiplayer menu in HQ
before starting a mission. The direct Breach test is `?mission=mission-03&pilot=1&partyBots=1&go=1`.

Local teammates that die can now rejoin while the primary remains alive, at a legal new entry
or a nearby resumable echo's recorded endpoint. Every replacement uses the shared economy and
separate recording. Autopilots share their own team's existing tactical heat field, report
sightings and give allied opportunity a larger weight. They assemble near the first waypoint,
keep a wave's approach when safe and slow down when teammates lag behind.

Role choices use the current battle tape's damage, kills and interactions, with a smoothed
performance score, an exploration preference for less-tested classes and an affordable
investment preference when funds accumulate. Captured forward spawn positions are checked
against movement terrain and repaired near the flag when blocked. Recorded echo poses remain
authoritative. Seeds 93544281 and 111777668 reproduce invalid forward arrivals and are regression
fixtures.

The arena's AUTOPILOT preset uses the same combat policy as campaign Autopilot (with the
arena's normal squad rally and combat controller). Its Autopilot tab edits the shared,
browser-local policy live, including the ally opportunity base and multiplier. The HQ campaign
table sign and campaign map toolbar open the same tuning panel. Campaign-only formation,
recovery, class selection and deployment controls are saved for subsequent battles. Individual
values and the entire profile can be reset to defaults.

The class picker takes the map's roster ([D240]): the six classes as configured and the vehicles,
minus what the money or the entry's arrival rules out. (It used to pick from the old roles, none of
which is in a roster of loadouts, so every life was the free Infantry.) Gear: `src/sim/ai/gear.ts`
decides when a frag grenade or Molotov is worth throwing (a foe staying put or in company, one that
just went out of sight, a turret; in reach, no wall between, no friend near), with numbers in
`tuning.ai.gear`; the AI's brain uses the same rules for any soldier that carries some. An Engineer
waiting in the open puts up sandbags. With a foe about, Shotgunners and Flamethrowers skip the
rally stops and close in.

Teamwork ([D299], `src/app/autopilot-teamwork.ts`): `bestResume` ranks echoes by battle time, with a
head start for one that can still save a friend; `fitToResume` weighs health against danger;
`casualtiesOf` reads from the tape who dies where and to whom, and the driver goes there first. A stepped-out
soldier is frozen (it can't fight or be hurt), so a group waiting for company (`Muster`) only works if its
members step out at about the same battle time: the next deployment is someone who can be there about then.
`ally-plans.ts` reads the forecast behind the player's dotted lines (`crowd*` knobs): it helps on open maps and
changes little in narrow lanes (Breach). `src/sim/bots/breach.ts` is the route search that goes through breakable cover, priced in seconds
(`breach*` knobs); `findPath` itself is unchanged, so echoes and enemies walk as before. `src/sim/ai/trade.ts` picks the good trades (`trade*` knobs, `tradeRadius` 0 turns it off). Unproven: in small
fights riflemen beat a foe behind a slit or window 32 of 60 times with it, 24 without; no change for the SMG
or in the open. `quietDanger` (same file, `quiet*` knobs) and `ordnance.ts` (`ordnance*` knobs) are on but
showed no gain: 50 short missions (Breach, Pegasus) gave 46 to 51 kills per setting with all, none or one of
the three on. That was before [D302]: enemies
ran from every grenade then. Since, it throws whenever it's worth it; holding out for a better moment did worse. In small fights riflemen
win 252 of 336 with it, 227 with the enemy AI's own throwing (`ordnanceSeconds` 0). Letting a Bazooka walk to a better trade, or pick grenades this way, made it worse. The odds count every foe seen in the last few seconds; a soldier can do it again only `musterAgainSeconds`
of battle later. Stepping out ends the battle for everyone in it, so it's off with teammates or in co-op. A resume that dies
at once for nothing, or never starts because history shifted, isn't tried again for a few deployments
(`stalledResumeCooldown`). The other step-out is the watchdog: 22 s without progress (being shot at counts as progress).
There is no limit on a life. With every flag ours and the mission not won, the goal becomes `hold`: it guards a
flag, and the watchdog waits until nobody anywhere has fired for `quietSeconds`.
In the AI's brain, `lastSeen.id` says who was seen, `forgetDead` drops them once the body is in sight, and
`felled` is the breather (`tuning.ai.breather`), for enemies too.
