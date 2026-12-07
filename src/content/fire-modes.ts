/**
 * Touch aim stick: when each weapon fires ([Q72]). 'push': as soon as the stick is pushed past
 * its fire ring (and keeps firing while it's there). 'release': aimed shots; push past the ring
 * to line up, let go to fire (come back inside the ring first to cancel).
 */
export type FireMode = 'push' | 'release';

export type WeaponKind =
  'rifle' | 'mg' | 'pistol' | 'sniper' | 'shotgun' | 'rocket' | 'shell' | 'grenade';

export const FIRE_MODES: Record<WeaponKind, FireMode> = {
  rifle: 'push', // TUNE
  mg: 'push', // TUNE
  pistol: 'push', // TUNE
  shotgun: 'push', // TUNE
  sniper: 'release', // TUNE
  rocket: 'release', // TUNE
  shell: 'release', // TUNE
  grenade: 'release', // TUNE
};

/** Fire on release holds the trigger this many ticks (shorter than any release weapon's cooldown). */
export const RELEASE_FIRE_TICKS = 6; // TUNE
