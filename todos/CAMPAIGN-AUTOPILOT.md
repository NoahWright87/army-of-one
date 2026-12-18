# Campaign autopilot

- [x] Offer an Autopilot checkbox alongside the campaign's Attack or Resume button.
- [x] Choose legal attacks, buy role unlocks with tech, and advance through the normal results screen.
- [x] Reuse the soldier AI with capture waypoints and record its inputs as a normal live soldier.
- [x] Prefer the newest eligible saved soldier above half health or clear of danger at their resume tick.
- [x] Use rally stops, cover, fallback and catch-up pacing. Randomize affordable classes by attempt.
- [x] Draw the live reticle from the bot's own aim and point at Back to campaign on the results card.
- [x] Report a blocking failure with the mission and the last deployment decision.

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
