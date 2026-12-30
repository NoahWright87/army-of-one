import type { ArmorProfile } from '../sim/combat/armor';
import type { BaseRoleId, ClassId, VehicleRoleId } from '../contracts/mission';
import type { ArmorId, BodyId, VariantId, WeaponId } from './loadouts';
import type { CoverMaterial } from '../sim/world/map';
import type { GroundKind } from './ground';
import { meters } from './units';

/**
 * (2026-12) A gradient from `innerMeters` to `outerMeters` round a soldier: `inner` at the inner
 * edge, `outer` at the outer edge, in between on a straight line (per second, before ÷ unit).
 * Inner 0 makes a disc; outer 0 with inner > 0 fades out to the edge.
 */
export interface Gradient {
  innerMeters: number;
  outerMeters: number;
  inner: number;
  outer: number;
}

/** (2026-12) What a soldier writes round itself into its own side's map (`field.auras`). */
export interface Aura {
  danger: Gradient;
  opportunity: Gradient;
}

/** A foot soldier: a little danger close by (a crowd is a target), no opportunity. */
const FOOT: Aura = {
  danger: { innerMeters: 0, outerMeters: 1.5, inner: 0.6, outer: 0 }, // TUNE: the old crowd disc
  opportunity: { innerMeters: 0, outerMeters: 6, inner: 0, outer: 0 }, // TUNE
};
const aura = (opp: Partial<Gradient> = {}, danger: Partial<Gradient> = {}): Aura => ({
  danger: { ...FOOT.danger, ...danger },
  opportunity: { ...FOOT.opportunity, ...opp },
});
const NO_DANGER = { inner: 0 };

export const EMOTE_COUNTDOWN_BEAT_SECONDS = 1; // TUNE

/**
 * (07-c) A gun's spread ([D39]): every shot goes out at a random angle within ± the current
 * spread (half-angle, radians) = baseSpread + movingSpread × (share of full speed moved) + recoil.
 * Each shot adds `kick` to the recoil (capped at `maxRecoil`); it recovers at `recoveryPerSecond`.
 * Tapping stays accurate; holding the trigger sprays.
 */
export interface GunSpread {
  baseSpread: number;
  movingSpread: number;
  kick: number;
  maxRecoil: number;
  recoveryPerSecond: number;
}

/** (PHASE12-b) How a vehicle drives ([D64]). */
export interface VehicleDrive {
  /** Collision and hit circle. */
  bodyRadius: number;
  maxSpeed: number;
  reverseSpeed: number;
  /** Units/s² speeding up, and slowing down. */
  accel: number;
  brake: number;
  /** Hull turn rate, radians/s (the truck's needs it rolling: × speed / crawlSpeed). */
  turnRate: number;
  /** Tank: turns on the spot. Truck: false, it has to roll to turn. */
  turnInPlace: boolean;
  /** Truck: the speed it rolls at while turning. */
  crawlSpeed: number;
  /** Accelerates to full speed once within this many degrees of the wanted heading. */
  alignDegrees: number;
  turretTurnRate: number;
  /** Maximum aim angle in degrees to either side of the hull. */
  gunHalfArc?: number;
  /** For run-over and ram damage. */
  weight: number;
}

/** (Prototype) Squad tactics for the AI; see `ai.tactics`. */
export interface AiTactics {
  enabled: boolean;
  /**
   * Behind cover it stays and fights instead of retreating (it falls back only when badly hurt);
   * a scare sends it to cover, not away; it withdraws walking and firing, not sprinting blind.
   * Anchors (Sniper, Machine Gunner, Mortar) keep firing from where they are.
   */
  hunker: boolean;
  /** Anchors leave their spot only below this share of HP (and for grenades). */
  anchorRetreatHp: number;
  /** In a fight it keeps this far from squadmates, metres (0 = off: they bunch). */
  spacing: number;
  /** × each role's `flank` keenness: how far round the side it approaches (0 = straight in). */
  flank: number;
  /** Most it swings round a target when flanking, radians. */
  flankAngle: number;
  /** Advancing, it hops between cover (hidden from the target) instead of walking straight in. */
  coverHops: boolean;
  /** …at most this far apart (metres). */
  hopRadius: number;
  /**
   * Teamwork: soldiers advance in a Shield's lee, Medics stay just behind the hurt, anchors hang
   * back on overwatch (moving less), and only a couple of squadmates go to cover one who's hit.
   */
  coordinate: boolean;
  /** Grenadiers and Mortars lob at where a foe was last seen (behind cover), and throw on the run. */
  lobUnseen: boolean;
  /** Seconds a last sighting stays worth a lob. */
  lobMemorySeconds: number;
  /** Steers round mines its side knows of, and runs from armed ones. */
  avoidMines: boolean;
  /** Zig-zags when it runs back (0 off, 1 full swerves): harder to hit. */
  zigzag: number;
  /**
   * The squad moves as one: roams behind a leader who waits for it, and nobody walks into reach
   * ahead of the rest. `cohesionMeters`: how near counts as caught up.
   */
  cohesion: boolean;
  cohesionMeters: number;
  /** With nothing in view, fires at what a squadmate nearby is shooting at right now. */
  supportFire: boolean;
  /**
   * (2026-12) The old return fire: shot at by someone it can't see, it fires at where the shots
   * seemed to come from. Off: the heat map and supporting fire do this job.
   */
  returnFire: boolean;
  /**
   * (2026-12) Walking and shooting: on the move it fires when its cone at the target is within
   * `moveFireTolerance` × the usual, and slows to `moveFireSpeed` of its pace to keep it tight.
   */
  moveFire: boolean;
  moveFireTolerance: number;
  moveFireSpeed: number;
  /**
   * (2026-12) Walking in: it walks up to a fight and sprints only to get out of danger (a
   * grenade, a hot spot, close cover under fire, falling back). A Shotgunner or an SMG still
   * sprints the last stretch, once its target is within `rushInRanges` × its reach.
   */
  walkApproach: boolean;
  rushInRanges: number;
  /**
   * (2026-12) Slower squads: with a hurt squadmate (wounded) within `squadPaceMeters` falling
   * behind, it moves at `squadPaceSpeed` of its pace.
   */
  squadPace: boolean;
  squadPaceMeters: number;
  squadPaceSpeed: number;
  /**
   * (2026-12) Second rank: a wounded soldier with `secondRankHealthy` healthy squadmates within
   * `secondRankJoinMeters` follows `secondRankMeters` behind them (still shooting, still backing
   * off what it can't take) instead of falling back alone, once it has healed to
   * `secondRankMinHp` (below that it gets out and heals first).
   */
  secondRank: boolean;
  secondRankMinHp: number;
  secondRankMeters: number;
  secondRankJoinMeters: number;
  secondRankHealthy: number;
  /** A set-up Machine Gunner (on its tripod) aims this × steadier than on foot. */
  mountedAimScale: number;
  /** A Machine Gunner with a target in reach sets up where it stands unless cover is this near (metres). */
  nestReach: number;
  /**
   * Pot shots: in cover with its target ducked out of sight, it steps out (up to `peekMeters`) to
   * where it can see it, fires (one rocket / shell / grenade, or `peekBurstSeconds` of bullets),
   * and steps back. At most every `peekRestSeconds`; a peek gives up after `peekMaxSeconds`.
   */
  potShots: boolean;
  /** (2026-12, [D197]) Holds a blast only for a friend within this share of its radius. */
  friendlyBlastShare: number;
  /**
   * (2026-12, [D199]) Chasing: a stronger side (rushing) follows a lost foe's trail for
   * `trailSeconds` and up to `leashMeters` from home (or twice its leash, if more). Far from home
   * with nothing to fight, it takes up the nearest friendly squad's rally points for
   * `borrowSeconds`, then heads back.
   */
  chase: { trailSeconds: number; leashMeters: number; borrowSeconds: number };
  /** (2026-12, [D200]) Out of a fight, soldiers still keep this far apart (metres). */
  spacingCalm: number;
  /** (2026-12, [D200]) How far round flankers go about a slow gun (radians), encircling it. */
  encircleAngle: number;
  /**
   * (2026-12, [D200]) Attention: more than `attentionArc` radians off where a slow gun points, a
   * soldier presses in (approach scored at least `attentionApproach`). 0: off.
   */
  attentionArc: number;
  attentionApproach: number;
  /**
   * (2026-12, [D202]) The battlefield field (`src/sim/ai/field.ts`): a grid of danger and
   * opportunity per side, from what it knows; soldiers pick their spot from it.
   */
  field: {
    enabled: boolean;
    /** Grid cell size, metres. */
    cellMeters: number;
    /** Soldiers write their presence (and spotters what they see) this often. */
    everySeconds: number;
    /** Share of danger / opportunity that fades each second (a share, not a flat amount). */
    dangerFade: number;
    oppFade: number;
    /** Danger and opportunity are compared in these units (what a rifleman near you adds). */
    unit: number;
    /** Each enemy soldier per second: danger where it could hit, opportunity where it's hittable. */
    presenceDanger: number;
    presenceOpportunity: number;
    /** A set-up gun (deployed MG, prone Sniper, a turret) is this much more dangerous. */
    setUpDanger: number;
    /** Opportunity on an enemy's weak side (behind a slow gun's arc, behind a Shield), × 1 + this. */
    weakSide: number;
    /** Outside a slow gun's arc its danger is this share (`cones` off: circles). */
    cones: boolean;
    coneOutside: number;
    /** Danger and opportunity fall off with distance: × (1 − this × distance / reach). */
    rangeFalloff: number;
    /** A bullet in flight adds its remaining damage × this to every cell it crosses. */
    bulletDanger: number;
    /** A noise adds its `senses` heat × `noiseDanger`, over its audible range × `noiseSpread`. */
    noiseDanger: number;
    noiseSpread: number;
    /**
     * A spotted enemy, written into the team's shared layer per second; a heavy gun's lane
     * (`spotLine` × its threat, tapering with distance) down where it points.
     */
    spotDanger: number;
    spotOpportunity: number;
    spotLine: number;
    /** A badly hurt soldier's call for help: opportunity per second within `helpMeters`. */
    helpOpportunity: number;
    helpMeters: number;
    mineDanger: number;
    /**
     * (2026-12) What each soldier writes round itself into its own side's map, per second, by
     * role: danger (a crowd is a target) and opportunity ("it's got my back": a Sniper's wide
     * ring, a Shield's tight one). See `Aura`.
     */
    auras: Record<BaseRoleId, Aura>;
    /** Near a Shield, this share of the danger is gone. */
    shieldShare: number;
    /** Near an ally who just fired a loud weapon (Sniper, MG, rocket, shell): more danger. */
    revealedSeconds: number;
    revealedMeters: number;
    revealedDanger: number;
    /** Picking a spot: how often, how far, and the costs. */
    repickSeconds: number;
    searchMeters: number;
    travelCost: number;
    /** Danger on the way there counts this much (0: ignored). */
    routeWeight: number;
    /** Teammates' picked spots are worth `claimCost` less (they spread into a crossfire). */
    claims: boolean;
    claimCost: number;
    /** It only moves for a spot this much better than where it stands (× 1 + 2 × danger there). */
    moveGain: number;
    /** With a clear shot it stays put unless the danger where it stands (÷ `unit`) is above this. */
    stayShootingDanger: number;
    /** Already shooting: it still takes a step this long (m) to a better spot (0: it stays, tucking in). */
    shortStepMeters: number;
    /** It tucks in behind cover it can fire over within this (m) of its spot (0: off). */
    tuckMeters: number;
    /**
     * (2026-12, [D208]) Cover and concealment are multipliers on what is at a cell. Cover: the
     * share of bullets that cover beside the cell stops (a trench's dodge counts), facing each
     * foe that writes there: opportunity × (1 + `opportunityPerCover` × it), danger × (1 +
     * `dangerPerCover` × it). Sandbags stopping half: opportunity ×1.5 at 1, danger ×0.5 at −1.
     * Concealment: 1 − how visible a soldier there is (`placeVisibility`: bushes, trenches,
     * outcrops, smoke, raised ground (negative), and mist, fog and rain over `concealMeters`
     * toward the threat), the same way with `…PerConcealment`. Never below 0.
     */
    opportunityPerCover: number;
    dangerPerCover: number;
    opportunityPerConcealment: number;
    dangerPerConcealment: number;
    concealMeters: number;
    /** Covered from its target already: it stays there too (and peeks round), not off to a spot. */
    stayCovered: boolean;
    /** The field only picks where a soldier goes once it means to move anyway (fighting). */
    onlyWhenMoving: boolean;
    /** A safe spot this dangerous (÷ `unit`) or worse isn't one: it falls back the usual way. */
    safeMaxDanger: number;
    /** A safe spot is at least this much farther (m) from the nearest known foe than where it is. */
    safeAwayMeters: number;
    /** …and at least this far (m) from every known foe: out of sight alone isn't safe. */
    safeFoeMeters: number;
    /** Hurt and looking for safety: opportunity still counts this much. */
    safeOpportunity: number;
    /** Outnumbered or scared (not badly hurt): it fights from a spot this much more cautious. */
    fleeCaution: number;
    /** Falls back below this health share; back in the fight from `returnHp`. */
    retreatHp: number;
    returnHp: number;
    /** Target choice: 0 nearest; 1 strongly onto what squadmates are already shooting. */
    focus: number;
    /**
     * (2026-12, [D203]) Paths: walking a cell costs (1 + this × its danger ÷ unit) times its
     * length, at most (1 + `pathDangerCap`): soldiers take the least exposed way.
     */
    pathDanger: number;
    pathDangerCap: number;
    /**
     * (2026-12, [D203]) Courage, in danger ÷ unit: × the role's bravery ÷ 2.5, × (0.35 + 0.65 ×
     * health share), × (1 + `courageAllies` per friend within `courageAlliesMeters`, up to 3).
     * Where it stands is more dangerous than that: it gets out to a safer spot (sprinting when the
     * way there is safe); with nowhere safer it hunkers down and keeps shooting.
     */
    courage: number;
    courageAllies: number;
    courageAlliesMeters: number;
    /** Afraid: it sprints to its safe spot when the worst of the way there is under this × courage. */
    sprintSafeShare: number;
    /**
     * (2026-12, [D203]) No target: danger it senses (not near friends) above this ÷ unit is
     * looked into, if no more than `investigateCourage` × its courage. Checked every
     * `everySeconds`.
     */
    investigate: boolean;
    investigateDanger: number;
    investigateCourage: number;
    /**
     * (2026-12) The out-of-combat spots count only cover facing the threat
     * (foes the team spotted within `threatMemorySeconds`; out of combat with none, the way it
     * faces). Off: any cover, any direction.
     */
    coverDirectional: boolean;
    threatMemorySeconds: number;
    /**
     * (2026-12) Out of combat (roaming, holding), every `idleEverySeconds` a soldier picks the
     * best spot within `idleMeters` of its waypoint: cover facing the threat × `idleCover`, minus
     * danger (friends' crowding included) × `idleDanger`. It moves only for a spot `idleGain`
     * better than where it stands.
     */
    idleSpots: boolean;
    idleEverySeconds: number;
    idleMeters: number;
    idleCover: number;
    /** (2026-12, [D208]) …plus how hidden a soldier there would be × this. */
    idleHidden: number;
    idleDanger: number;
    idleGain: number;
  };
  /** A wall's or rock's corner counts as cover (hidden, then pot shots past the edge). */
  corners: boolean;
  /**
   * Slow guns (a vehicle's turret; a set-up Machine Gunner): in front of one turned toward it,
   * keep moving across its line of fire (`dodgeGuns`, within `dodgeArc` radians of where it
   * points); and at least this share of a squad flanks it (`flankGuns`, 0..1).
   */
  dodgeGuns: boolean;
  dodgeArc: number;
  flankGuns: number;
  /** Dodging a slow gun, it reverses for the last 40 % of every this many seconds (0: never). */
  jukeSeconds: number;
  /** In the open with a known foe in reach but out of sight (or shot at by one): move, don't wait. */
  seekSight: boolean;
  /** Set up (deployed / prone) and fired within this many seconds: it stays set up. */
  setupLingerSeconds: number;
  peekMeters: number;
  peekBurstSeconds: number;
  peekRestSeconds: number;
  peekMaxSeconds: number;
}

/**
 * Every gameplay number lives here. Values marked `// TUNE` are first guesses meant to be
 * adjusted by feel. The sim receives a `Tuning` object explicitly (never imports a global), so
 * tests, headless tools and the in-game settings panel can all run with different values.
 *
 * Booleans/enums here are design options the product owner wants to try by feel. Each says what
 * the alternatives do.
 *
 * Units: distances in world units (≈ px at zoom 1), speeds in units/second, times in seconds
 * unless the name says Ticks, angles in radians.
 */
/**
 * (PHASE26, [D223]–[D225]) Fire is heat (0..`maxHeat`) on a grid of small cells. It adds up, dies
 * down (slower on what burns well), is fed by burnable objects while they last, and hops to a
 * neighbouring cell now and then. Flammability is 0 (never catches) to 1 (tinder).
 */
export interface FireTuning {
  enabled: boolean;
  /** Cell size, world units (two to a ground tile). */
  cell: number;
  maxHeat: number;
  /** Below this a cell goes out. */
  outBelow: number;
  /** How often the fire moves on (heat, damage, stamping). */
  pulseSeconds: number;
  /** Heat lost per second on ground that doesn't burn, and on tinder. */
  decay: { bare: number; tinder: number };
  /** Extra heat lost per second out in the wet. */
  wet: { rain: number; snow: number; spreadShare: number };
  spread: {
    /** Each burning cell tries one random neighbour this often. */
    seconds: number;
    minHeat: number;
    /** Chance to tinder from a full blaze (× flammability, less from a smaller fire). */
    chance: number;
    /** Share of its heat that moves over. */
    share: number;
  };
  ground: Record<GroundKind, number>;
  /** Under a roof (no painted floor), and burnt-out bush. */
  indoor: number;
  ash: number;
  /** A burning object adds this much heat per second at flammability 1. */
  feedPerSecond: number;
  /** How well a bush burns. */
  bush: number;
  /** Seconds of full blaze that burn a patch of bush away. */
  bushFuelSeconds: number;
  /** Cover: how well it burns, and the damage per second a full blaze does to it. */
  cover: Record<CoverMaterial, { flammability: number; damagePerSecond: number }>;
  /** To turrets, objectives, charges and traffic standing in a full blaze. */
  hazardDamagePerSecond: number;
  soldier: {
    /** Standing in a full blaze. */
    damagePerSecond: number;
    /** On fire (burning level 1), wherever they are. */
    burnPerSecond: number;
    /** How fast a full blaze sets them alight, and how fast they go out after. */
    catchPerSecond: number;
    fadePerSecond: number;
    /** They go out this much faster in rain or snow. */
    wetFade: number;
    /** Vehicles take this share (before armor) and never catch fire. */
    vehicleShare: number;
    /** Added to a soldier's visibility while fully alight. */
    visibilityBonus: number;
    damageEverySeconds: number;
  };
  light: {
    /** How far a full blaze lights, world units. */
    radius: number;
    /** Share of fog, mist, rain and snow a well-lit target shows through. */
    clears: number;
    /** Cells per side of the patches light is worked out from. */
    patch: number;
    /** Heat (in full-blaze cells) that makes a patch shine at full strength. */
    fullCells: number;
  };
  /** Ordinary explosions leave a few small flames: how many, and how hot on tinder. */
  blast: Record<'grenade' | 'mortar' | 'rocket' | 'shell' | 'mine', { bits: number; heat: number }>;
  /** An oil drum going up ([D226]). */
  drum: {
    fuseSeconds: number;
    blastRadius: number;
    blastDamage: number;
    /** An engineer's charge (`CoverDef.charge`) to a soldier right on it. */
    chargeDamage: number;
    hazardDamage: number;
    poolRadius: number;
    poolHeat: number;
  };
  /** AI soldiers steer clear of heat above this. */
  aiAvoidHeat: number;
}

/** ([D233]) A basic gun's numbers, replaced: `tuning.loadout.variants`. */
export interface GunVariant extends GunSpread {
  damage: number;
  range: number;
  cooldownSeconds: number;
  rounds: number;
  reloadSeconds: number;
  /**
   * ([D237]) A silencer: no muzzle flash, the shot is heard from `loudness` of the basic gun's
   * distance, and its bullets (in flight and landing) put `danger` × as much on the AI's heat map.
   */
  silencer?: { loudness: number; danger: number };
  /** Partial cover stops this share of what it stops of other bullets. Default 1. */
  coverShare?: number;
}

export interface ShellTuning extends GunSpread {
  speed: number;
  range: number;
  cooldownSeconds: number;
  directDamage: number;
  blastRadius: number;
  blastDamage: number;
  hazardDamage: number;
  vehicleDamage: number;
  soldierAimError: number;
}

export interface Tuning {
  /** Optional player-pilot policy, carried with the battle settings. */
  autopilot?: AutopilotTuning;
  /**
   * (PHASE17) Soldiers' gun shots fly as bullets ([D145]) at these speeds (units/s) instead of
   * hitting at once, so they can be dodged. Off: hitscan (the scripted tests' world).
   */
  bullets: {
    enabled: boolean;
    speed: {
      rifle: number;
      smg: number;
      mg: number;
      pistol: number;
      sniper: number;
      shotgun: number;
    };
    /**
     * (PHASE17) Past its range a bullet slows by this share per second (exponentially), its
     * damage falling with its speed, until it's below `minSpeedShare` of full and lands
     * ([D146]). Bigger = drops sooner. 0 = stops dead at range.
     */
    drag: {
      rifle: number;
      smg: number;
      mg: number;
      pistol: number;
      sniper: number;
      shotgun: number;
    };
    minSpeedShare: number;
  };
  soldier: {
    maxHp: number;
    /**
     * (PHASE16) Slight health regeneration for our soldiers ([D133]): after `delaySeconds`
     * without damage, `perSecond` HP back, up to max. perSecond 0 = off (Hard). Not vehicles,
     * not enemies.
     */
    regen: { perSecond: number; delaySeconds: number; enemies: boolean };
    /** Walking speed, units/second. */
    speed: number;
    /** Visual size of the sprite ([D14]: largest). */
    spriteRadius: number;
    /** Damage hitbox ([D14]: a bit smaller than the sprite). */
    hitboxRadius: number;
    /** Tiny soldier-vs-soldier blocker so soldiers can't fully overlap ([D14]). */
    blockerRadius: number;
    /** Radius used against walls and other static geometry. */
    wallRadius: number;
    /**
     * (07-e) Sprint ([D49]): speed × this while sprint is held and the soldier moves. Can't fire
     * or throw while sprinting.
     */
    sprintMultiplier: number;
  };
  /**
   * (PHASE27, [D231]) Magazines: every gun on foot, ours and theirs, fires `rounds` and then
   * reloads for `reloadSeconds`. Ammunition itself is unlimited. Rockets, shells and grenades
   * already reload after each shot; vehicles' belts don't run out.
   */
  magazine: {
    enabled: boolean;
    guns: Record<
      'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun',
      { rounds: number; reloadSeconds: number }
    >;
    /** The Infantry's SMG takes a drum. */
    drumRounds: number;
    /**
     * The AI and autopilots top up a part-used magazine after this long without firing (0: never);
     * a player reloads by hand ([D260]).
     */
    idleReloadSeconds: number;
  };
  /**
   * (PHASE27, [D227]–[D229]) What the pieces of a loadout do (`content/loadouts.ts` says who may
   * take what). HP and speed multiply; armor shares combine like layers (0.3 over 0.1 lets
   * 0.7 × 0.9 through).
   */
  loadout: {
    /** `sight` and `hearing`: how far this class sees and hears, × the usual ([D306]). */
    classes: Record<
      ClassId,
      { hp: number; speed: number; armor: number; sight: number; hearing: number }
    >;
    /** ([D233]) Guns that are a basic gun with other numbers. */
    variants: Record<VariantId, GunVariant>;
    /** Walking speed × this: heavy weapons slow you down. */
    weaponSpeed: Record<WeaponId, number>;
    /** `visibility`: how visible you are × this (the ghillie suit). */
    armor: Record<ArmorId, { armor: number; speed: number; visibility: number }>;
    gear: {
      /** ([D261]) No shooting for this long after throwing gear. */
      throwSeconds: number;
      frag: { cooldownSeconds: number };
      molotov: { cooldownSeconds: number };
      /** Every reload × this: magazines, rockets, mortar shells. */
      bandolier: { reloadMultiplier: number };
      boots: { speed: number };
      /** See this much further, and through this share of concealment; reveals for the team. */
      binoculars: { sight: number; pierce: number };
    };
    /**
     * ([D239]) What a vehicle's loadout changes. The other choice of each is the plain vehicle
     * (`drive`, `armor.roles`, `mg`, `shell`), which is also what enemies drive.
     */
    vehicles: {
      /** `speed`: driving speed and acceleration × this. `armor`: added on every side. */
      bodies: Record<VehicleRoleId, Record<BodyId, { speed: number; armor: number }>>;
      lmg: GunSpread & { damage: number; range: number; cooldownSeconds: number };
      lightCannon: ShellTuning;
    };
  };
  /** The soldier's hitscan rifle. (07-c) Spread and recoil: see `GunSpread` ([D39]). */
  rifle: {
    damage: number;
    /** Max shot distance. Longer than the turret's range, so a turret can be out-ranged. */
    range: number;
    /** Minimum time between shots while fire is held. */
    cooldownSeconds: number;
  } & GunSpread;
  /** (PHASE24, [D178]) The SMG: a free, faster, weaker, shorter-ranged rifle. */
  smg: GunSpread & { damage: number; range: number; cooldownSeconds: number };
  /**
   * (07-c) The Machine Gunner's MG ([D40]): fast fire, big recoil, unless mounted. Standing still
   * next to non-solid cover for `mountSeconds` mounts it; while mounted and firing across that
   * cover, `mounted` replaces the spread numbers. Moving unmounts it at once.
   */
  mg: {
    damage: number;
    range: number;
    cooldownSeconds: number;
    /** (PHASE20) Seconds to deploy ([D160]); no firing meanwhile. */
    mountSeconds: number;
    /** Fire counts as "across the cover" if the aim ray enters a braced piece this close. */
    braceReach: number;
    mounted: Pick<GunSpread, 'baseSpread' | 'kick' | 'maxRecoil'>;
    /** (PHASE18) Firing across cover (mounted), range × this ([D158]), like the Sniper's. */
    coverRangeMultiplier: number;
  } & GunSpread;
  /** (PHASE12-a) The Shield's sidearm, and the Sniper's while moving or setting up ([D59], [D60]). */
  pistol: {
    damage: number;
    range: number;
    cooldownSeconds: number;
  } & GunSpread;
  /**
   * (PHASE12-a) The Sniper's rifle ([D59]): standing still for `setupSeconds` swaps the pistol
   * for it, with or without cover. Set up next to non-solid cover and firing across it, the
   * spread and range improve further. Moving swaps back to the pistol at once.
   */
  /**
   * ([D308]) A headshot, with any gun, by anyone: a bullet through a soldier's head does
   * × `damageMultiplier`. The head is where the picture has it, helmet and all ([D313],
   * `soldier-heads.ts`), × `headScale`. Not on vehicles; not from turrets or fragments.
   */
  critical: { headScale: number; damageMultiplier: number };
  sniper: {
    damage: number;
    range: number;
    cooldownSeconds: number;
    /** (PHASE20) Seconds to go prone ([D160]); no firing meanwhile. */
    setupSeconds: number;
    /** Braced on cover, firing across it: spread × this, range × `coverRangeMultiplier`. */
    coverSpreadMultiplier: number;
    coverRangeMultiplier: number;
    /** Fire counts as "across the cover" if the aim ray enters a piece this close. */
    braceReach: number;
    /**
     * ([D304]) Marksman: a shot in line with a foe hits them, not the cover they're behind.
     * `aiMarksmen`: AI Snipers too (off: a player behind sandbags would be no safer than in the open).
     */
    aiMarksmen: boolean;
    /**
     * Aim error against a moving target, × its speed (a walk = 1), radians: for AI snipers on
     * top of `ai.movingTargetError`, and for the player's auto-aim ([D59]).
     */
    movingTargetAimError: number;
    /** Camera look-ahead × this while the rifle is up (render only). */
    lookAheadMultiplier: number;
  } & GunSpread;
  /**
   * (PHASE12-a) The Shotgunner's shotgun ([D61]): `pellets` hitscan pellets per shot, each at
   * its own hashed angle within ± `pelletSpread` around the (spread-rolled) aim. Each pellet is
   * recorded as its own shot. Damage falls off with distance to `falloffTo` × at full range.
   */
  shotgun: {
    pelletDamage: number;
    pellets: number;
    pelletSpread: number;
    range: number;
    falloffTo: number;
    cooldownSeconds: number;
    /** (PHASE24, [D179]) Pulling the trigger mid-sprint ends the sprint and fires that tick. */
    fireCancelsSprint: boolean;
  } & GunSpread;
  /**
   * (PHASE12-a) The Bazooka's rockets ([D62]): fire launches at once (PHASE18, [D159]), then
   * `cooldownSeconds` to reload. A rocket flies straight, explodes on what
   * it hits (passing through its own side) or at full range. The blast hurts everyone in it,
   * our own soldiers too.
   */
  rocket: {
    speed: number;
    range: number;
    cooldownSeconds: number;
    /** A direct hit on a soldier, on top of the blast. */
    directDamage: number;
    blastRadius: number;
    blastDamage: number;
    /** To turrets, objectives, charges in the blast. */
    hazardDamage: number;
    /** To vehicles in the blast (what it's for). */
    vehicleDamage: number;
    /**
     * Aim error against soldiers, radians, for AI and auto-aim ([D62]: very inaccurate against
     * people, accurate against vehicles and structures).
     */
    soldierAimError: number;
  } & GunSpread;
  /**
   * (PHASE12-b) Unified armor ([D70]): damage taken = hit × (1 − max(0, armor − pierce)).
   * Armor by direction (front / side / rear, arcs in degrees); pierce by damage kind (the death
   * cause, or 'fragment' for grenade shrapnel). Kinds not listed pierce 0.
   */
  armor: {
    roles: Record<
      BaseRoleId,
      { front: number; side: number; rear: number; frontArc: number; rearArc: number }
    >;
    pierce: Record<string, number>;
  };
  /**
   * (PHASE12-b) The Tank's cannon ([D63], [D72]): like the Bazooka (fire, then reload),
   * slow to reload so there's a window to kill the tank.
   */
  shell: ShellTuning;
  /**
   * (PHASE12-b) Vehicles ([D63]–[D68]): one unit you drive. Compass controls: the stick says
   * which way to go; the vehicle turns to face it first ([D64]). Pulling within `reverseArc`/2
   * of straight behind reverses. Run-over damage = `crushDamage` × weight × speed (units/s),
   * once per `crushRepeatSeconds` per target, through armor with 100 % pierce ([D66]); a vehicle
   * ramming another takes `ramSelfShare` of what the other's weight would deal.
   */
  drive: {
    /** [D68]: vehicles count toward capturing points. */
    canCapture: boolean;
    reverseArc: number;
    crushDamage: number;
    crushRepeatSeconds: number;
    /** Below this speed (units/s) a vehicle hurts nobody. */
    crushMinSpeed: number;
    /** [D192]: below this speed (units/s), a vehicle doesn't hurt a vehicle on its own side. */
    friendlyRamMinSpeed: number;
    ramSelfShare: number;
    truck: VehicleDrive;
    tank: VehicleDrive;
    sidecar: VehicleDrive;
  };
  /** (PHASE12-a) Per-role HP and walking-speed multipliers (sprint multiplies on top). */
  roleStats: Record<BaseRoleId, { hp: number; speed: number }>;
  ladder: {
    reach: number;
    /** (2026-12) Slides you over to a ladder you're walking at but aren't lined up with. */
    assist: { reach: number; probe: number; minPush: number };
    visibility: number;
  };
  /** ([D304]) High ground (`src/sim/world/elevation.ts`). Bonuses grow with height up to `full`. */
  elevation: {
    /** World units: how high a hill's top and raised ground (a tower) are, and what counts as all. */
    hill: number;
    raised: number;
    full: number;
    /** ([D311]) How high one step of painted height is. */
    step: number;
    /** ([D311]) Eyes, guns and heads are this far over the ground: a higher hill hides who's behind it. */
    eyes: number;
    /** A hill rises over this far from its edge. */
    slope: number;
    /** ([D309]) × speed straight up a slope, on foot and on wheels alike. Down it: no difference. */
    uphillSpeed: number;
    /** × how far you see, and × how far guns reach. */
    sight: number;
    range: number;
    /** Cover below you (sandbags, a trench, rocks) stops this × what it usually would. */
    cover: number;
    /** You see through this share of what bushes, smoke, mist… below you hide. */
    pierce: number;
    /** × how visible you are up there. */
    visibility: number;
    /** ([D311]) Seconds to climb a whole step up, and to let yourself down one. */
    climbSeconds: number;
    dropSeconds: number;
  };
  concealment: {
    /**
     * (PHASE24, [D188]) Concealment piercing by the observer's role: the share of what bushes,
     * trenches, smoke, mist and fog would hide that this role still sees through. A bush that
     * hides XX from everyone hides (1 − pierce) × XX from this role.
     */
    pierce: Partial<Record<BaseRoleId, number>>;
    /** (PHASE24, [D182]) What a Scout sees, its whole team sees, out to `ai.sightRange` × this. */
    scoutRevealRange: number;
    minVisibility: number;
    /**
     * (PHASE21) Lying prone (settled) makes a soldier this much × as visible: a little harder to
     * see, nothing like a bush. Braced and deployed don't change visibility.
     */
    proneVisibility: number;
    /** (2026-12, [D197]) Vehicles are seen this many times further away. */
    vehicleVisibility: { truck: number; tank: number };
    sprintBonus: number;
    firingBonus: number;
    firingSeconds: number;
    aimError: number;
    mistAttenuation: number;
    fogAttenuation: number;
    bush: { visibility: number; bullet: number; entryDepth: number; entrySpeed: number };
    outcrop: { visibility: number; bullet: number; speed: number };
    trench: { visibility: number; dodge: number; rimDepth: number; climbSpeed: number };
    smoke: { visibility: number; seconds: number; radiusMultiplier: number };
  };
  /**
   * (PHASE18) Bracing ([D158]): any soldier with a gun standing still right by cover for
   * `seconds` steadies its aim when firing across it (the Machine Gunner's mount and the Sniper's
   * cover bonus are their own, stronger versions).
   */
  brace: {
    seconds: number;
    /** (PHASE20) Per-class override of `seconds` ([D160]). */
    secondsByRole: Partial<Record<BaseRoleId, number>>;
    /** Base spread and kick × this. */
    spreadMultiplier: number;
    /** Fire counts as "across the cover" if the aim ray enters the piece this close. */
    reach: number;
  };
  /**
   * (PHASE20) Stances ([D160]): what a soldier does by choice (the stance button) rather than by
   * standing still. Braced on cover and Deployed (Machine Gunner) are set up by the numbers
   * above; these are the rest.
   */
  /** (PHASE24, [D184], [D190]) The Mortar, set up: lobbed shells that clear cover. */
  /**
   * (PHASE26, [D222]) The Molotov: thrown like a grenade, but the bottle breaks where it lands
   * (or on whatever stops it) and spills burning fuel.
   */
  molotov: {
    throwWhileSprinting: boolean;
    minRange: number;
    maxRange: number;
    cooldownSeconds: number;
    throwSpeed: number;
    movingSpread: number;
    movingDistanceSpread: number;
    /** The spot it breaks on: radius, the heat at its centre, the share of that at its edge. */
    centerRadius: number;
    centerHeat: number;
    edgeShare: number;
    /**
     * Burning globs thrown outward, each in its own direction: how many, how far (from, to), how
     * long they fly, the heat each lands with, and how much it sets a soldier alight (0..1).
     */
    globs: number;
    globFrom: number;
    globTo: number;
    globSeconds: number;
    globHeat: number;
    globCatch: number;
  };
  /** (PHASE26, [D222]) The Flamethrower: a burst every `cooldownSeconds` while fire is held. */
  flame: {
    range: number;
    /** Half the stream's spread, radians. */
    halfAngle: number;
    cooldownSeconds: number;
    /** Globs of burning fuel per burst, and how long each flies (the far ones are faster). */
    globs: number;
    flightSeconds: number;
    /** The slowest land at this share of the range. */
    shortestShare: number;
    /** Per glob: damage and setting alight (0..1) if it hits a soldier; heat where it lands. */
    globDamage: number;
    globCatch: number;
    globHeat: number;
    /** The AI opens fire within this share of the range: past it, few globs arrive. */
    aiRangeShare: number;
  };
  /** (PHASE26, [D223]–[D225]) How fire behaves (`src/sim/world/fire.ts`). */
  fire: FireTuning;
  mortar: {
    /** Seconds to set up (deploy) and pack up. */
    setupSeconds: number;
    /** Shells land no closer than this, no farther than `maxRange` ([D190]). */
    minRange: number;
    maxRange: number;
    cooldownSeconds: number;
    /** Horizontal shell speed (slower than a throw: a high arc). */
    shellSpeed: number;
    /** Scatter: ± radians and ± share of the distance. */
    spread: number;
    distanceSpread: number;
    blastRadius: number;
    blastDamage: number;
    hazardDamage: number;
    fragments: number;
    fragmentRange: number;
    fragmentDamage: number;
  };
  /** ([D299], [D300]) The fixed guns of a `SquadDef.heavyGuns`: what is different from the ordinary ones. */
  heavyGuns: {
    mg: {
      /** × `mg.range`. Bullets carry on past it, slower and weaker. */
      range: number;
      sight: number;
      /** It swings its fire ± this far across a target, once every `sprayWaveSeconds`. */
      sprayDegrees: number;
      sprayWaveSeconds: number;
      /** Cover this close in front of someone hides them, unless they're within `nearSight`. */
      hideDistance: number;
      nearSight: number;
      /** Out of sight: it goes on this long, this far to either side of where they were. */
      searchSeconds: number;
      searchRadius: number;
    };
    mortar: { minRange: number; maxRange: number; spread: number; distanceSpread: number };
  };
  /** (PHASE24, [D185], [D191]) The Medic's aura. */
  medic: {
    /** Our soldiers this close to a live Medic (the Medic too) regen faster. */
    auraRadius: number;
    /** × `soldier.regen.perSecond` inside the aura (a few Medics don't stack). */
    regenMultiplier: number;
    /** …and the aura's regen starts this much sooner after a hit (× `delaySeconds`). */
    delayMultiplier: number;
    /** The Medic's own base regen, outside any aura: × `soldier.regen.perSecond`. */
    ownRegenMultiplier: number;
  };
  /** (PHASE24, [D183], [D189]) The Engineer's sandbags and mine spotting. */
  engineer: {
    /** A sandbag wall's length (across the aim) and thickness. */
    sandbagLength: number;
    sandbagThickness: number;
    /** How far in front of the Engineer the wall's centre goes. */
    buildDistance: number;
    /** Recharge between walls, like a reload ([D189]). */
    sandbagCooldownSeconds: number;
    /** × `ai.sightRange`: how far an Engineer spots hidden mines (concealment still applies). */
    mineSightRange: number;
  };
  stance: {
    /** Seconds to swap a Sniper's pistol and rifle; no firing meanwhile. */
    swapSeconds: number;
    /**
     * Prone (Sniper) and Deployed (Machine Gunner) with no cover to fire across: this share of
     * the full cover bonus (spread, recoil and range), 0..1.
     */
    noCoverShare: { prone: number; deployed: number };
    /** Chance a shot at a soldier in this stance misses it, like a trench ([D70]). */
    dodge: { prone: number; deployed: number };
    /** Prone, a Sniper crawls at this × walking speed. */
    proneMoveMultiplier: number;
    /** Snapping to cover: units per second the soldier slides to the cover's edge. */
    snapSpeed: number;
    /** …and how close to the edge (beyond the body's radius) it ends up. */
    snapGap: number;
    /**
     * (2026-12, [D198]) A deployed Machine Gunner and a prone Sniper cover a fixed arc
     * (`degrees` wide, centred where it aimed on settling); aiming past it turns the mount this
     * many degrees per second (it keeps firing). The Mortar is free.
     */
    arc: { enabled: boolean; degrees: number; mgTurnDegrees: number; proneTurnDegrees: number };
  };
  /** (2026-12, [D196]) The player's auto-aim leads a moving target by this share of its velocity. */
  aimAssist: { leadShare: number; retainDamageShare: number };
  /**
   * (2026-12, [D193]) Blasts (rockets, shells, grenades, mines): damage falls off linearly from the
   * centre to `edgeShare` of it at the edge; cover in the way absorbs its `bullet` share; walls
   * and rocks stop it.
   */
  blast: {
    edgeShare: number;
    mineEdgeShare: number;
    /** ([D301]) A rocket or shell ignores the cover it hits if that stops less than this (0: never). */
    hitCoverBelow: number;
  };
  /** (07-c) Real-time cover ([D32]–[D34]). */
  cover: {
    /**
     * Share of straight shots / lobbed objects each material stops, 0..1. (PHASE12-b) `hp`: how
     * much damage destroys a piece (0 = unbreakable); `armor`: the unified armor ([D70], [Q40]).
     */
    materials: Record<CoverMaterial, { bullet: number; lobbed: number; hp: number; armor: number }>;
    /** A shooter this close (to the cover's nearest edge) fires over cover below `fireOverBelow`. */
    fireOverDistance: number;
    /**
     * (2026-12, [D194]) Wall and rock corners: a ray that only clips a corner (in and out within
     * `reach` of it) passes for one standing within `standReach` of that corner (shots, rockets,
     * sight); anyone else's shot is stopped `bullet` of the time; sight passes.
     */
    corner: { reach: number; standReach: number; bullet: number };
    /** Cover strictly below this value can be fired over from close up (1 = anything not solid). */
    fireOverBelow: number;
    /** Cover cuts sight past it: remaining sight × (1 − cover) ([D33]). false: cover is see-through. */
    obscuresSight: boolean;
    /** The live soldier's cover arcs show for cover and walls this close ([D34]). */
    indicatorRadius: number;
  };
  /**
   * (07-c) The Grenadier's frag grenade ([D37]). Hold fire to wind up (a ring fills); the aimed
   * distance sets the wind-up time, and releasing early throws shorter. Flight has a height, so it
   * bounces off the ground and off cover, rolls, then explodes on its fuse: a small blast plus
   * fragments that fly like bullets. Hurts everyone, your own soldiers included.
   */
  grenade: {
    /** (PHASE24, [D180]) The Grenadier may throw while sprinting (no slowdown). */
    throwWhileSprinting: boolean;
    /** Throws land no nearer than this, and no farther than `maxRange`. */
    minRange: number;
    maxRange: number;
    /** Wind-up = base + perUnit × aimed distance (a longer throw takes longer to wind up). */
    /** After a throw, before the next wind-up can start. */
    cooldownSeconds: number;
    /** From the throw. */
    fuseSeconds: number;
    /** Horizontal speed at release; the arc is set so the first landing is at the throw distance. */
    throwSpeed: number;
    /** Downward acceleration, units/s². */
    gravity: number;
    /** Share of vertical speed kept on a ground bounce. */
    groundRestitution: number;
    /** Share of horizontal speed kept on a ground bounce. */
    groundFriction: number;
    /** Below this vertical speed a landing stops bouncing and starts rolling. */
    minBounceSpeed: number;
    /** Rolling friction: horizontal deceleration on the ground, units/s². */
    rollDeceleration: number;
    /** Share of speed into a wall/cover kept on a bounce (along the wall it keeps `wallSlide`). */
    wallRestitution: number;
    wallSlide: number;
    /** Below this height the grenade is rolling, and any cover stops it (no lobbing over). */
    groundedHeight: number;
    /** Spread of a throw at a full run: ± radians and ± share of the distance. */
    movingSpread: number;
    movingDistanceSpread: number;
    /** The central blast. */
    blastRadius: number;
    blastDamage: number;
    /** Damage to turrets, vehicles, charges and objectives in the blast. */
    hazardDamage: number;
    /** Fragments: hitscan rays in a ring, rolling against cover like bullets. */
    fragments: number;
    fragmentRange: number;
    fragmentDamage: number;
  };
  /**
   * ([D219], [D220]) What a soldier sees: a cone the way it looks, clear in the middle and dim at
   * the edges. The same rules for enemy soldiers and for the player's fog of war.
   */
  /** ([D296]) A retreat off the map. */
  retreat: {
    /** This close to the end of its way out, a soldier is gone. */
    exitRadius: number;
    /** The same for a vehicle: several leave at once, side by side. */
    vehicleExitRadius: number;
    /** After this long, whoever hasn't made it slips away, once ours are this far from it. */
    giveUpSeconds: number;
    unseenDistance: number;
  };
  /** ([D295]) Gunboats. Distances in world units, speeds in units per second. */
  boat: {
    length: number;
    beam: number;
    hp: number;
    /** By direction, like everyone's ([D70]). */
    armor: ArmorProfile;
    /** The share of shots at the crew that its sides stop (rockets: all), and of blasts outside. */
    stops: number;
    /** Coming in, with the crew shooting; and getting away. */
    speed: number;
    leaveSpeed: number;
    accel: number;
  };
  /** ([D294]) The alarm flare a guard fires. Distances in world units. */
  flare: {
    /** It gets the flare out for someone it sees this close: near enough for a rifle to stop it. */
    spotRange: number;
    /** From then to the shot: the time you have. */
    drawSeconds: number;
    /** How far it flies at most, how long it takes to get up there, and burns (rise included). */
    range: number;
    riseSeconds: number;
    burnSeconds: number;
    /** It goes out over this long. */
    fadeSeconds: number;
    lightRadius: number;
    /** Added to how visible anyone under it is, at full light. */
    visibilityBonus: number;
    /** Everyone of its side this close gets this much heat (`senses.heat.wake` wakes them). */
    wakeRadius: number;
    wakeHeat: number;
  };
  vision: {
    /** Off: everyone sees all round, and there is no fog of war. */
    enabled: boolean;
    /** Full width of the clear cone, degrees. */
    coneDegrees: number;
    /** Full width of the dim cone (the corner of the eye), degrees. */
    edgeConeDegrees: number;
    /** The dim cone (and the far end of the clear one) reaches this × the sight range. */
    edgeReach: number;
    /** All round, whichever way it looks, a soldier notices things this close (world units). */
    nearRadius: number;
    /** An enemy that spots you only at the edge of its sight reacts this × slower. */
    edgeReactScale: number;
    /** Our soldiers' sight range (× the class's `sight`; never less than its weapon's reach). */
    range: number;
  };
  /**
   * (PHASE21, step 2) Enemy hearing and heat ([D161], [Q71]; `src/sim/ai/senses.ts`). Distances
   * here are metres (`src/content/units.ts`). Every sound has an audible range and a heat; a
   * soldier within range gains heat × (1 − distance / range). Heat fades; it wakes sleepers,
   * sends idle soldiers to investigate and, very high, alarms the squad.
   */
  senses: {
    /** Off: the AI hears nothing (it still reacts to hits and near misses). */
    enabled: boolean;
    /** Everyone's hearing range × this (a difficulty knob). */
    hearingScale: number;
    /** Seconds from hearing something to acting on it. */
    reactSeconds: number;
    /** ([D305]) Noises take time to reach an ear: this fast. */
    soundMetersPerSecond: number;
    /** ([D305]) Seconds before a muzzle flash gives the shooter away to the AI. */
    flashNoticeSeconds: number;
    /** How long after last seeing a foe a soldier still counts as in contact (shows a "!"). */
    contactSeconds: number;
    /** Where a sound seemed to come from: ± this many radians, plus this much per metre, capped. */
    bearingErrorBase: number;
    bearingErrorPerMeter: number;
    bearingErrorMax: number;
    sounds: Record<
      | 'rifle'
      | 'smg'
      | 'mg'
      | 'pistol'
      | 'sniper'
      | 'shotgun'
      | 'rocket'
      | 'shell'
      | 'flame'
      | 'explosion'
      | 'impact'
      | 'shout'
      | 'footsteps'
      | 'engine',
      { audibleMeters: number; heat: number }
    >;
    /** (2026-12, [D197]) Vehicles' engine noise: how often, and how loud idling / from a truck. */
    engine: { everySeconds: number; idleShare: number; truckShare: number };
    heat: {
      /** From this much heat a soldier shows unease (a "?" and a word), well below acting on it. */
      uneasy: number;
      /** A dormant soldier wakes at this much heat. */
      wake: number;
      /** An idle soldier goes to look at where it heard something at this much heat. */
      investigate: number;
      /** At this much it raises its whole squad. */
      alarm: number;
      /** Heat lost per second. */
      decayPerSecond: number;
      /** Heat gained for each foe it sees, at every decision. */
      seenPerThink: number;
      /** A soldier woken by heat won't go back to sleep until it has cooled to this. */
      sleepBelow: number;
    };
  };
  /** (07-d) Enemy soldier AI ([D44]–[D47]). Role personalities live in roles.ts (`ai`). */
  ai: {
    /** Spawn the maps' enemy squads (tests of older stories turn this off). */
    enabled: boolean;
    /** A dormant enemy wakes when one of our soldiers comes this close… */
    wakeRadius: number;
    /** …and goes dormant again (back at its post) once none is within this. */
    sleepRadius: number;
    /** How often an awake soldier re-decides (staggered per soldier). */
    thinkSeconds: number;
    /** Max distance it can spot one of ours (cover cuts it further, [D33]). */
    sightRange: number;
    /** ([D221]) How fast a soldier on foot turns, degrees per second (0: at once). */
    turnDegreesPerSecond: number;
    /** Remembers a target's last seen position this long. */
    memorySeconds: number;
    /** ([D240]) Throwing the frag grenades and Molotovs in a loadout: the autopilot and the AI. */
    gear: {
      /** Never closer than this: fragments fly far. */
      minRange: number;
      /** None of its own side within the blast plus this. */
      friendMargin: number;
      /** At where a foe was last seen, if that was this recent. */
      memorySeconds: number;
      /** A lone foe moving faster than this share of its speed would walk out of it. */
      stillFrac: number;
      /** Between a grenade and a Molotov. */
      betweenSeconds: number;
      /** ([D241]) Share of AI Riflemen (enemies; both sides in the arena) who carry frag grenades. */
      riflemanFragShare: number;
    };
    /** Clearance (world units) at which an AI vehicle starts easing off for one of ours ahead. */
    vehicleGiveWay: number;
    /**
     * Delay between first seeing a target and firing at it. (2026-12, [D195]) Only on first
     * contact (no contact for `contactSeconds`): in a fight, a new target costs accuracy instead
     * (`shake`).
     */
    reactionSeconds: number;
    contactSeconds: number;
    /**
     * (2026-12, [D195]) Shaken: extra ± aim error (`aimError` radians at full) that fades over the
     * seconds each thing adds: switching target, a near miss (or a blast a wall took), being
     * hit. It stacks up to `maxSeconds`; a full second or more left is full error.
     */
    shake: {
      aimError: number;
      switchSeconds: number;
      nearMissSeconds: number;
      hitSeconds: number;
      maxSeconds: number;
      /** Shots closer together than this rattle like one (a shotgun's pellets, a machine gun). */
      everySeconds: number;
    };
    /**
     * (2026-12, [D196]) Leading: share of the target's (tracked) velocity it aims ahead by,
     * 0..1; the shot's grouping is `aimError` and friends.
     */
    leadShare: number;
    /** (2026-12, [D197]) Seconds a heavy weapon keeps going after an engine it heard. */
    huntEngineSeconds: number;
    /** ± aim error (radians) on top of the gun's own spread; re-rolled each decision. */
    aimError: number;
    /**
     * ([D303]) After the last foe it knew of went down: back to cover (within `coverRadius`) for
     * `seconds` (`hurtSeconds` under `hurtHp` of its health) to reload and start healing. The
     * danger that foe left on the team's map (`ghostRadius`, `ghostSeconds`) isn't looked into.
     */
    breather: {
      seconds: number;
      hurtSeconds: number;
      hurtHp: number;
      coverRadius: number;
      ghostRadius: number;
      ghostSeconds: number;
    };
    /** Sticks with a behaviour at least this long unless something urgent comes up. */
    commitSeconds: number;
    /** Looks for cover this far away. */
    coverSearchRadius: number;
    /** Scatters from a grenade this close. */
    evadeRadius: number;
    /**
     * ([D302]) It notices a grenade this long after it lands, and up to `overwhelmed` later the
     * more fire it's under: rattled by near misses and hits (all of `shake.maxSeconds`), or this
     * much `danger` where it stands. Not the autopilot.
     */
    grenadeReactSeconds: { calm: number; overwhelmed: number; danger: number };
    /** Enemies of ours within this count toward its danger; allies within `allyRadius`. */
    dangerRadius: number;
    allyRadius: number;
    /** Checks at most this many nearest candidates for line of sight per decision. */
    maxCandidates: number;
    /** Re-plans a path at most this often. */
    replanSeconds: number;
    /**
     * (07-e) Extra ± aim error (radians) against a moving target, × how fast it moves (1 = a
     * walk, sprinting is more) ([D50]). Re-rolled every tick, so moving targets get missed.
     */
    movingTargetError: number;
    /**
     * (PHASE16) Extra ± aim error (radians) per 500 units to the target ([D132]), re-rolled
     * every tick: the AI misses more at range than the player does.
     */
    distanceAimError: number;
    /**
     * (PHASE16) Guns fire in bursts of this many seconds, then pause ([D132]). 0 = no pauses.
     * Each soldier's cycle is offset, so a squad doesn't pause together.
     */
    burstSeconds: number;
    burstPauseSeconds: number;
    /** ([D256]) Raking a squad's `fireZone`: a Machine Gunner's sweep, and its bursts. */
    zone: {
      sweepDegrees: number;
      sweepSeconds: number;
      burstSeconds: number;
      pauseSeconds: number;
    };
    /**
     * ([D300]) A Mortar shells what anyone on its side has seen this recently.
     */
    spotterSeconds: number;
    /**
     * (PHASE16) Many weaker enemies ([D136]): enemy soldiers' max HP × this, and the damage
     * they deal to ours × `enemyDamageScale`. Turrets and mines are unchanged.
     */
    enemyHpScale: number;
    enemyDamageScale: number;
    /**
     * (PHASE17) Numbers ([D137]): an enemy counts awake allies within `numbersRadius` (+1 for
     * itself) against our soldiers within it of its target; at `rushRatio`× or more it rushes
     * in, at `fleeRatio`× fewer it flees.
     */
    numbersRadius: number;
    rushRatio: number;
    fleeRatio: number;
    /** (PHASE17) Sprint to cover only when it's this close; else walk there shooting. */
    coverSprintRadius: number;
    /** (PHASE17) Cover may be at most this much closer to the shooter than you are. */
    coverAdvance: number;
    /** (PHASE17) A retreat's rally point must be this much further from the threat. */
    retreatMargin: number;
    /** (PHASE17) With nowhere better, a retreat goes this far straight away. */
    retreatDistance: number;
    /**
     * (PHASE17) Covering fire ([D146]): shot at within `suppressSeconds`, it fires back at where
     * the shots came from (± `suppressAimError` rad) when that's within `suppressReach` × its
     * weapon's range; behind cover it holds and shoots out to that reach instead of chasing.
     */
    suppressSeconds: number;
    suppressReach: number;
    suppressAimError: number;
    /**
     * Senses, step 1 (see `todos/PHASE21-senses.md`). A bullet passing within `nearMissRadius`
     * (world units; `meters()` in tuning.ts) of a soldier is "shot at" even if it was never seen.
     */
    nearMissRadius: number;
    /**
     * Seconds between a stimulus and the soldier reacting to it: taking damage (it felt it), a
     * bullet whizzing past, or a squadmate alerting it. Whole ticks, never 0.
     */
    hurtReactSeconds: number;
    nearMissReactSeconds: number;
    /**
     * A sound gives a direction, not a position: the guessed spot is off by up to this many
     * radians at the soldier's end (so farther shooters are guessed worse). 0: exact.
     */
    nearMissBearingError: number;
    /** (PHASE17) How far a Machine Gunner looks for cover to dig in at. */
    digInRadius: number;
    /** (PHASE17) A Shield screens friends within this radius, this far ahead of the front one. */
    screenRadius: number;
    screenAhead: number;
    /**
     * (PHASE17) Regroup ([D138]): a wounded soldier healed back to `regroupHp` joins the best
     * squad within `regroupRadius` (more living soldiers; one holding a point counts extra).
     */
    regroupHp: number;
    regroupRadius: number;
    /** (07-e) AI soldiers sprint to cover under fire, away from grenades and when retreating. */
    sprints: boolean;
    /** (PHASE13) Rally points ([Q54]): soldiers keep about this far apart when they settle. */
    roamSpacing: number;
    /** A rally point counts as under attack while a soldier there was hurt this recently. */
    attackedSeconds: number;
    /** Asleep (far from us), a roaming soldier re-decides this often (ticks): cheap idling. */
    sleepRoamTicks: number;
    /** After being shaken, a soldier doesn't advance again for this long. */
    cautiousSeconds: number;
    /**
     * (PHASE24) A wounded soldier is well again once its HP is back above its retreat share +
     * this: it stops hanging back and roams / fights as before.
     */
    woundedRecoverMargin: number;
    /**
     * (PHASE24) A soldier that started setting up to fire (Sniper prone, MG or Mortar deployed)
     * keeps engaging until it has fired once, for at most this long (a grenade still sends it off).
     */
    setupShotSeconds: number;
    /** Squadmates within this of a hurt ally may come to protect it. */
    protectRadius: number;
    /** A squad below this share of its strength (HP of everyone it started with) routs… */
    routStrength: number;
    /** …and joins the nearest squad still above this share. */
    healthyStrength: number;
    /**
     * Squad tactics (prototype, see `src/sim/ai/tactics.ts`): hunker behind cover instead of
     * retreating, keep spread out, flank, and work together. `enabled` is off by default, so the
     * campaign plays the PHASE24 AI; the dev arena switches it on per side. The other knobs are
     * what each difficulty would use (`src/content/difficulty.ts`).
     */
    tactics: AiTactics;
  };
  /** Soft soldier-vs-soldier separation ([D14]): spring-like, capped, never a hard stop. */
  separation: {
    /** Fraction of the blocker overlap resolved per tick (0..1). */
    stiffness: number;
    /** Max distance a soldier is pushed per tick by separation. */
    maxPushPerTick: number;
  };
  interact: {
    /** Max distance from a soldier to an interactable (lever) to use it. */
    reach: number;
  };
  turret: {
    maxHp: number;
    /** Body radius: hit circle for shots. Its movement blocker is the bounding square. */
    radius: number;
    /** Detection and firing range. */
    range: number;
    /** Rotation speed, radians/second. */
    turnRate: number;
    /** How close the aim must be to the target before the wind-up starts, radians. */
    aimTolerance: number;
    /** Telegraph before each shot (readability). */
    windupSeconds: number;
    /** Pause after each shot before the next wind-up can start. */
    cooldownSeconds: number;
    damage: number;
    /**
     * true: keeps rotating toward its target during the wind-up and fires straight at it, so the
     * only escape is breaking line of sight. false: the aim freezes when the wind-up starts and
     * the shot goes where it was pointing, so sidestepping can dodge.
     */
    trackDuringWindup: boolean;
    /** (07-c) Turrets have recoil too ([D39]); `movingSpread` is unused (they don't move). */
  } & GunSpread;
  mine: {
    /** Body radius, for shots. */
    radius: number;
    /** An eligible soldier this close arms the fuse. */
    triggerRadius: number;
    fuseSeconds: number;
    /** Fuse for a mine set off by another mine's blast. */
    chainFuseSeconds: number;
    blastRadius: number;
    /** Damage to soldiers inside the blast. */
    blastDamage: number;
    /** Damage to turrets, vehicles, charges and objectives inside the blast. */
    hazardDamage: number;
    /** Whether blasts damage hazards/objectives at all (soldiers are always hurt). */
    damagesHazards: boolean;
    /** [D183] Mines are hidden from everyone until spotted by an Engineer or almost stepped on. */
    hidden: boolean;
    /** A player-side soldier this close sees a hidden mine (a little beyond `triggerRadius`). */
    warnRadius: number;
  };
  vehicle: {
    maxHp: number;
    /** Default lane speed (a lane may override). */
    speed: number;
    /** Size along the lane direction. */
    length: number;
    /** Size across the lane. */
    width: number;
    /** Default spawn interval per lane (a lane may override). */
    intervalSeconds: number;
    /** Damage per tick to a soldier touching a moving vehicle. */
    contactDamage: number;
    /** Wrecks and stopped vehicles block shots and line of sight, i.e. they're cover. */
    wreckBlocksShots: boolean;
    /**
     * What a moving vehicle does when a wreck or stopped vehicle is ahead in its lane.
     * 'stop': it stops behind it, traffic backs up, and the road downstream of the wreck goes quiet.
     * 'passThrough': it drives through wrecks as if they weren't there.
     */
    blockedBehavior: 'stop' | 'passThrough';
    /** Bumper-to-bumper gap kept when stopping behind a blocker. */
    stopGap: number;
    /** true: each lane starts full at tick 0, as if traffic had always run. false: empty road. */
    prewarm: boolean;
  };
  bridge: {
    /** Time for a drawbridge to fully raise or lower. */
    raiseSeconds: number;
    /** Whether a raised (or moving) drawbridge blocks shots and line of sight. */
    raisedBlocksShots: boolean;
    /** HP of a destructible bridge's explosive charge. */
    chargeHp: number;
    chargeRadius: number;
    /** Damage to soldiers on a bridge when it's blown up (the lead-in HP floor still applies). */
    collapseDamage: number;
  };
  objective: {
    maxHp: number;
    /** Default radius when the map doesn't give one. */
    radius: number;
    /** (HQ range) Regenerating practice targets: quiet time, then the refill. */
    regen: { waitSeconds: number; fillSeconds: number };
  };
  /** (05-a) Battlefield 2-style capture points ([D10]–[D12]). */
  capture: {
    /** Default capture radius when the map doesn't give one. */
    radius: number;
    /** Seconds for ONE soldier to complete one stage (lower the enemy flag, or raise ours). */
    stageSeconds: number;
    /**
     * More soldiers capture faster ([D10]): rate = (1 / stageSeconds) × min(n, maxContributors)^
     * contributorExponent. With 0.6: 2 soldiers ≈ 1.5×, 3 ≈ 1.9×, 6 ≈ 2.9×.
     */
    contributorExponent: number;
    /** Soldiers beyond this many don't speed the capture up further. */
    maxContributors: number;
    /**
     * Empty-circle decay ([D12]), progress per second: decayBasePerSecond × (1 + decayAccel ×
     * emptySeconds²). Defaults: a 0.5 s step-out loses ≈ 3 %, 1 s ≈ 8 %, 2 s ≈ 32 %, 3 s ≈ 90 %.
     */
    decayBasePerSecond: number;
    decayAccel: number;
  };
  nav: {
    /** Walkability grid cell size. */
    cellSize: number;
    /** findPath snaps a blocked start/goal to the nearest walkable cell within this many cells. */
    snapRadiusCells: number;
  };
  /** (03-a) How echoes follow their recorded schedule ([E1], [E8], [D24]). */
  echo: {
    /**
     * Max speed multiplier for an off-schedule echo catching up (it may "cheat" a little, [E1]).
     * It's never early: it moves at min(remaining path / ticks left, speed × catchUpFactor).
     */
    catchUpFactor: number;
    /**
     * An echo snaps to its scheduled pose when that pose is within this distance and the straight
     * move there is unobstructed. Also how far it may be off before it counts as off schedule.
     * (PHASE19) A floor: the limit used is at least one tick of the soldier's fastest move
     * (sprint or vehicle) plus a separation push, so a recording never falls off its own path.
     */
    snapDistance: number;
    /** A straight move counts as unobstructed if collision moves the end by at most this much. */
    blockEpsilon: number;
    /** Off schedule, the echo pathfinds toward where it should be this far ahead. */
    lookaheadSeconds: number;
    /** Off schedule, it replans at least this often (and whenever it reaches its lookahead). */
    replanSeconds: number;
    /** Lag (ticks it would arrive late at its lookahead point) tolerated without counting. */
    lateToleranceSeconds: number;
    /** Lag beyond tolerance for this long (or no path in time for this long) interrupts it. */
    lateGraceSeconds: number;
    /** A recorded shot/interact replays only if the echo is this close to the recorded origin. */
    actionTolerance: number;
    /**
     * How an echo replays a recorded lever press ([Q8]). 'toggle': it presses the lever again,
     * whatever state the gate/bridge is in now (a literal replay: if someone already opened the
     * gate, the echo closes it). 'restoreState': it only presses if that brings the target to
     * the state the original press produced (if the gate is already open, it leaves it open).
     */
    replayInteract: 'toggle' | 'restoreState';
    /**
     * (07-b) How echoes of auto-aimed lives replay ([Q22]). 'recorded' (the only value for now):
     * they fire the recorded shots like any echo ([E1]). A future 'retarget' would re-aim at
     * whatever is valid now.
     */
    autoAimReplay: 'recorded';
  };
  /** (03-a) Attempt runner and background resolve passes. */
  attempt: {
    /** World snapshots ([E4]) are taken every this many ticks. */
    snapshotIntervalTicks: number;
    /** A resolve pass ([D23]) reports partial observations every this many ticks. */
    resolveProgressIntervalTicks: number;
    /**
     * (05-b) Snapshot thinning: snapshots more than this far behind the newest one are kept
     * only every `snapshotSparseEveryTicks`. Saves memory with big armies; costs a longer
     * fast-forward (≤ the sparse interval) when deploying into old battle time. 0 = keep all.
     */
    snapshotDenseWindowTicks: number;
    snapshotSparseEveryTicks: number;
    /**
     * (PHASE19) The battle tape records a frame of the whole world every this many ticks
     * (events in between ride on the next frame); playback blends between frames.
     */
    tapeFrameEveryTicks: number;
  };
  /** (04) New-soldier spawning and the deploy lead-in ([D7], [D5], [D25]). */
  spawn: {
    /** Gap between successive new soldiers at the same spawn point ([D7]). */
    intervalSeconds: number;
    /** Countdown before control on every deploy ([D5], [D25]). */
    leadInSeconds: number;
    /**
     * (PHASE12-d) A saved soldier is offered for resume only with at least this share of max HP
     * left where their recording ends ([D76]). 0 = any.
     */
    minResumeHp: number;
  };
  /** (04) Real-time pause on the frozen battlefield with a "KIA" caption after the live soldier dies. */
  deathBeatSeconds: number;
  /** (04) Battle time between in-progress autosaves while a life is played ([D6], [D20]). */
  autosaveIntervalSeconds: number;
  /** Size of the world's recent-events ring buffer. */
  eventLogCapacity: number;
  /**
   * (06-b) Revealed map ([D29]): what the soldiers have seen in the current truth. UI only (the
   * sim never reads it); used by the respawn-screen map and the in-game minimap.
   */
  reveal: {
    /** A soldier reveals everything within this distance of where it was alive. */
    radius: number;
    /** Fog grid cell size (world units). Smaller = finer edges, more work. */
    cellSize: number;
    /**
     * false: a plain radius (basic map). true: static walls block the reveal (line of sight on
     * the fog grid, so thin walls are approximate).
     */
    occludeByWalls: boolean;
    /** Recordings are sampled every this many ticks (gaps are interpolated). */
    sampleTicks: number;
    /**
     * Minimap: an enemy shows (red) only while the live soldier or an ally has it in sight within
     * this distance (walls and roofs block; concealment applies). World units.
     */
    enemySight: number;
    /** Minimap: seconds an enemy's dot takes to fade after it drops out of sight. */
    enemyFadeSeconds: number;
  };
  /**
   * (PHASE11) Money on the timeline ([D51]–[D54]). UI and flow only: the sim never reads it.
   * Maps may override the start and base income (`map.economy`) and each capture point's
   * income (`capturePoint.income`). Role prices are `cost` in roles.ts.
   */
  economy: {
    /** Off: every role is free and no money is shown. */
    enabled: boolean;
    startMoney: number;
    /** Income per second of battle time, whatever happens ([D52]). */
    baseIncomePerSecond: number;
    /** Extra income per second while a capture point is ours. */
    captureIncomePerSecond: number;
    /** One-time bounty per enemy loss ([D53]). */
    bounty: {
      rifleman: number;
      smg: number;
      grenadier: number;
      gunner: number;
      sniper: number;
      scout: number;
      engineer: number;
      mortar: number;
      medic: number;
      shield: number;
      shotgun: number;
      bazooka: number;
      molotov: number;
      flamethrower: number;
      truck: number;
      tank: number;
      sidecar: number;
      turret: number;
      vehicle: number;
      mine: number;
    };
  };
}

const NONE = { front: 0, side: 0, rear: 0, frontArc: 0, rearArc: 0 };
const all = (a: number) => ({ front: a, side: a, rear: a, frontArc: 360, rearArc: 0 });

/**
 * How fast each kind of ground is (× speed): [on foot, on wheels, on tracks]. Not listed: 1.
 * Vehicles (issue #67): fast on roads, slower on grass, slower still in mud, very slow on rocks,
 * where a truck only crawls and a tank grinds through. The AI drives round slow ground
 * (`groundCost` in `src/sim/world/ground.ts`).
 */
export const TERRAIN_SPEED = {
  indoor: [1.05, 1.05, 1.05], // TUNE
  R: [1.06, 1.16, 1.16], // TUNE: road
  C: [1.04, 1.08, 1.08], // TUNE: concrete
  D: [1, 1, 1], // TUNE: dirt
  H: [1, 0.95, 0.97], // TUNE: dry ground
  G: [1, 0.85, 0.92], // TUNE: grass
  U: [0.97, 0.75, 0.88], // TUNE: under bushes
  S: [0.95, 0.7, 0.85], // TUNE: sand
  N: [0.92, 0.7, 0.85], // TUNE: snow
  I: [0.98, 0.8, 0.85], // TUNE: ice
  M: [0.88, 0.5, 0.7], // TUNE: mud
  O: [0.9, 0.2, 0.45], // TUNE: broken rock ([D266])
} as const;

export const BLAST_CASUALTY = {
  mangledRatio: 1.8, // TUNE
  mangledDamage: 75, // TUNE
  fragmentedRatio: 4, // TUNE
  fragmentedDamage: 140, // TUNE
  directShellLaunchScale: 1.5, // TUNE
  /** A blast this close is a direct hit: it leaves pieces. A little further, it takes limbs off. */
  directReach: meters(1.1), // TUNE
  nearReach: meters(1.8), // TUNE: someone who runs over a mine gets about this far
  /** How each adds to the havoc (0 to 1): the harm beyond what killed, how near, how big. */
  havoc: { overkill: 0.45, near: 0.45, big: 0.35, bigDamage: 300 }, // TUNE
};

export const GROUND_MARKS = {
  footSpacing: meters(0.54), // TUNE
  vehicleSpacing: meters(0.32), // TUNE
  pavedSpacing: meters(1.45), // TUNE
  footOffset: meters(0.12), // TUNE
  sidecarOffset: meters(0.26), // TUNE
  truckOffset: meters(0.43), // TUNE
  tankOffset: meters(0.56), // TUNE
  maxStep: meters(0.85), // TUNE: ignore discontinuous movement
  lifetimeSeconds: 24, // TUNE
  pavedLifetimeScale: 0.4, // TUNE
  rainLifetimeScale: 0.48, // TUNE
  snowLifetimeScale: 0.32, // TUNE
};

/**
 * ([D245], [D305]) How fast sound travels, for the player's ears and the enemies'. A rifle's bullet
 * (`bullets.speed`) is faster: it gets there before its bang.
 */
export const SOUND_METERS_PER_SECOND = 40; // TUNE

export const DEFAULT_TUNING: Tuning = {
  bullets: {
    enabled: true,
    // TUNE [D145]: a rifle bullet takes ~0.25 s to its full range; a sprinter can step out of it
    speed: { rifle: 2100, smg: 1800, mg: 2300, pistol: 1600, sniper: 6000, shotgun: 1500 },
    // TUNE [D146]: about how much further each carries past its range before landing:
    // rifle ~490, MG ~640, pistol ~220, sniper ~840, shotgun ~130
    drag: { rifle: 3, smg: 6, mg: 2.5, pistol: 5, sniper: 3, shotgun: 8 },
    minSpeedShare: 0.3, // TUNE [D146]
  },
  soldier: {
    maxHp: 100, // TUNE
    regen: { perSecond: 2, delaySeconds: 5, enemies: true }, // TUNE [D133], [D138]
    speed: 190, // TUNE
    spriteRadius: 16, // TUNE
    hitboxRadius: 11, // TUNE
    blockerRadius: 4, // TUNE
    wallRadius: 10, // TUNE
    sprintMultiplier: 1.9, // TUNE [D144]: worth it (was 1.6)
  },
  magazine: {
    enabled: true,
    guns: {
      rifle: { rounds: 30, reloadSeconds: 1.4 }, // TUNE: about 4 s of fire; with 10 or 20 the pacing bots lost levels they used to win
      smg: { rounds: 40, reloadSeconds: 1.6 }, // TUNE
      mg: { rounds: 100, reloadSeconds: 3.5 }, // TUNE: a belt
      pistol: { rounds: 12, reloadSeconds: 1.2 }, // TUNE
      sniper: { rounds: 5, reloadSeconds: 2.2 }, // TUNE
      shotgun: { rounds: 6, reloadSeconds: 2 }, // TUNE
    },
    drumRounds: 60, // TUNE
    idleReloadSeconds: 2, // TUNE
  },
  loadout: {
    classes: {
      infantry: { hp: 1, speed: 1, armor: 0, sight: 1, hearing: 1 }, // TUNE
      heavy: { hp: 1.25, speed: 0.88, armor: 0.1, sight: 1, hearing: 1 }, // TUNE: tougher, slower
      support: { hp: 1.05, speed: 1, armor: 0, sight: 1, hearing: 1 }, // TUNE
      engineer: { hp: 1.1, speed: 1, armor: 0, sight: 1, hearing: 1 }, // TUNE
      demolitions: { hp: 1, speed: 1, armor: 0, sight: 1, hearing: 1 }, // TUNE
      recon: { hp: 0.9, speed: 1.05, armor: 0, sight: 1.25, hearing: 1.5 }, // TUNE [D306]
    },
    // Damage, range and spread are in the basic guns' units: compare with `rifle`, `mg`, `pistol`
    // and `sniper` below. What pierces armor also has a row in `armor.pierce`.
    variants: {
      // Between the rifle and the SMG.
      assaultRifle: {
        damage: 19, // TUNE
        range: 420, // TUNE
        cooldownSeconds: 0.13, // TUNE
        baseSpread: 0.015, // TUNE
        movingSpread: 0.11, // TUNE
        kick: 0.035, // TUNE
        maxRecoil: 0.16, // TUNE
        recoveryPerSecond: 0.3, // TUNE
        rounds: 30, // TUNE
        reloadSeconds: 1.6, // TUNE
      },
      // Hits like a rifle, shorter reach, easy on the move.
      carbine: {
        damage: 23, // TUNE
        range: 400, // TUNE
        cooldownSeconds: 0.24, // TUNE
        baseSpread: 0.005, // TUNE
        movingSpread: 0.06, // TUNE
        kick: 0.035, // TUNE
        maxRecoil: 0.1, // TUNE
        recoveryPerSecond: 0.2, // TUNE
        rounds: 20, // TUNE
        reloadSeconds: 1.2, // TUNE
      },
      // Fires on the move and through some armor; slower and smaller than the MG.
      lmg: {
        damage: 16, // TUNE
        range: 500, // TUNE
        cooldownSeconds: 0.1, // TUNE
        baseSpread: 0.03, // TUNE
        movingSpread: 0.08, // TUNE: the MG's is 0.25
        kick: 0.04, // TUNE
        maxRecoil: 0.2, // TUNE
        recoveryPerSecond: 0.45, // TUNE
        rounds: 60, // TUNE
        reloadSeconds: 2.6, // TUNE
      },
      // Quick follow-up shots, half a sniper rifle's punch.
      scopedRifle: {
        damage: 42, // TUNE
        range: 760, // TUNE
        cooldownSeconds: 0.5, // TUNE
        baseSpread: 0.012, // TUNE
        movingSpread: 0.15, // TUNE
        kick: 0.04, // TUNE
        maxRecoil: 0.1, // TUNE
        recoveryPerSecond: 0.12, // TUNE
        rounds: 10, // TUNE
        reloadSeconds: 2, // TUNE
      },
      silencedSniper: {
        damage: 68, // TUNE: a headshot (`critical`) just kills
        range: 760, // TUNE
        cooldownSeconds: 1.5, // TUNE
        baseSpread: 0.012, // TUNE
        movingSpread: 0.15, // TUNE
        kick: 0.06, // TUNE
        maxRecoil: 0.06, // TUNE
        recoveryPerSecond: 0.08, // TUNE
        rounds: 5, // TUNE
        reloadSeconds: 2.4, // TUNE
        silencer: { loudness: 0.25, danger: 0.3 }, // TUNE
      },
      // Through armor (`armor.pierce`) and most cover, but very slow.
      antiTankRifle: {
        damage: 130, // TUNE
        range: 900, // TUNE
        cooldownSeconds: 2.6, // TUNE
        baseSpread: 0.025, // TUNE
        movingSpread: 0.25, // TUNE
        kick: 0.1, // TUNE
        maxRecoil: 0.1, // TUNE
        recoveryPerSecond: 0.08, // TUNE
        rounds: 3, // TUNE
        reloadSeconds: 3.2, // TUNE
        coverShare: 0.35, // TUNE
      },
      revolver: {
        damage: 38, // TUNE
        range: 360, // TUNE
        cooldownSeconds: 0.6, // TUNE
        baseSpread: 0.015, // TUNE
        movingSpread: 0.12, // TUNE
        kick: 0.1, // TUNE
        maxRecoil: 0.2, // TUNE
        recoveryPerSecond: 0.3, // TUNE
        rounds: 6, // TUNE
        reloadSeconds: 2.2, // TUNE
      },
      silencedPistol: {
        damage: 50, // TUNE [D296]: two hits, like a Welrod
        range: 300, // TUNE
        cooldownSeconds: 0.9, // TUNE [D296]
        baseSpread: 0.02, // TUNE
        movingSpread: 0.12, // TUNE
        kick: 0.05, // TUNE
        maxRecoil: 0.15, // TUNE
        recoveryPerSecond: 0.3, // TUNE
        rounds: 6, // TUNE [D296]
        reloadSeconds: 1.2, // TUNE
        silencer: { loudness: 0.2, danger: 0.3 }, // TUNE: heard from 4 m, not 20
      },
    },
    weaponSpeed: {
      rifle: 1, // TUNE
      assaultRifle: 1, // TUNE
      carbine: 1, // TUNE
      smg: 1, // TUNE
      mg: 1, // TUNE
      lmg: 1, // TUNE
      shotgun: 1, // TUNE
      sniper: 1, // TUNE
      scopedRifle: 1, // TUNE
      silencedSniper: 1, // TUNE
      shield: 0.9, // TUNE
      bazooka: 0.85, // TUNE
      mortar: 0.88, // TUNE
      flamethrower: 0.95, // TUNE: heavy tanks; it still has to get close
      antiTankRifle: 0.88, // TUNE
    },
    armor: {
      light: { armor: 0, speed: 1.08, visibility: 1 }, // TUNE
      medium: { armor: 0.12, speed: 1, visibility: 1 }, // TUNE
      heavy: { armor: 0.35, speed: 0.86, visibility: 1 }, // TUNE
      ghillie: { armor: 0, speed: 1, visibility: 0.6 }, // TUNE
    },
    gear: {
      throwSeconds: 0.5, // TUNE
      frag: { cooldownSeconds: 12 }, // TUNE: the old Grenadier threw all the time
      molotov: { cooldownSeconds: 14 }, // TUNE
      bandolier: { reloadMultiplier: 0.65 }, // TUNE
      boots: { speed: 1.1 }, // TUNE
      binoculars: { sight: 1.6, pierce: 0.4 }, // TUNE: what the Scout had
    },
    vehicles: {
      bodies: {
        truck: {
          light: { speed: 1, armor: 0 }, // the plain Gun truck
          heavy: { speed: 0.8, armor: 0.15 }, // TUNE: 75 % armor
        },
        tank: {
          light: { speed: 1.3, armor: -0.12 }, // TUNE: 87 / 85 / 78 % armor
          heavy: { speed: 1, armor: 0 }, // the plain Tank
        },
        sidecar: {
          light: { speed: 1, armor: 0 }, // the plain motorcycle
          heavy: { speed: 0.8, armor: 0.25 }, // TUNE: 40 % armor
        },
      },
      // Compare with `mg`: about two thirds of its damage, a much tighter cone.
      lmg: {
        damage: 13, // TUNE
        range: 560, // TUNE
        cooldownSeconds: 0.1, // TUNE
        baseSpread: 0.012, // TUNE
        movingSpread: 0.07, // TUNE
        kick: 0.02, // TUNE
        maxRecoil: 0.1, // TUNE
        recoveryPerSecond: 0.45, // TUNE
      },
      // Compare with `shell`: about half the punch, nearly twice the shots.
      lightCannon: {
        speed: 900, // TUNE
        range: 800, // TUNE
        cooldownSeconds: 2.5, // TUNE
        directDamage: 60, // TUNE
        blastRadius: 55, // TUNE
        blastDamage: 45, // TUNE
        hazardDamage: 120, // TUNE
        vehicleDamage: 220, // TUNE
        soldierAimError: 0.05, // TUNE
        baseSpread: 0.01, // TUNE
        movingSpread: 0.06, // TUNE
        kick: 0, // TUNE
        maxRecoil: 0, // TUNE
        recoveryPerSecond: 1, // TUNE
      },
    },
  },
  rifle: {
    damage: 25, // TUNE
    range: 520, // TUNE
    cooldownSeconds: 0.22, // TUNE [D178]: was 0.15; the SMG is the fast gun now
    baseSpread: 0, // TUNE: a tap from a standing rifleman is exact
    movingSpread: 0.1, // TUNE: about ±6° at a full run
    kick: 0.04, // TUNE
    maxRecoil: 0.12, // TUNE
    recoveryPerSecond: 0.15, // TUNE: held fire blooms slowly; a tap every 0.3 s stays exact ([D178])
  },
  /** (PHASE24, [D178]) The SMG: fast, sprays, short reach, falls off fast past its range. */
  smg: {
    damage: 14, // TUNE
    range: 340, // TUNE: well under the rifle's 520
    cooldownSeconds: 0.08, // TUNE: ~12 shots/s
    baseSpread: 0.03, // TUNE
    movingSpread: 0.12, // TUNE: fine on the move
    kick: 0.03, // TUNE
    maxRecoil: 0.18, // TUNE
    recoveryPerSecond: 0.5, // TUNE
  },
  mg: {
    damage: 14, // TUNE
    range: 560, // TUNE
    cooldownSeconds: 0.07, // TUNE: ~14 shots/s
    baseSpread: 0.03, // TUNE
    movingSpread: 0.25, // TUNE: firing on the move sprays
    kick: 0.05, // TUNE
    maxRecoil: 0.32, // TUNE
    recoveryPerSecond: 0.4, // TUNE
    mountSeconds: 0.5, // TUNE (PHASE20): deploying the tripod
    coverRangeMultiplier: 1.15, // TUNE (PHASE18): mounted, it outranges a rifleman's eyes
    braceReach: 60, // TUNE
    mounted: {
      baseSpread: 0.005, // TUNE
      kick: 0.006, // TUNE
      maxRecoil: 0.04, // TUNE
    },
  },
  pistol: {
    damage: 15, // TUNE: a weak sidearm
    range: 340, // TUNE
    cooldownSeconds: 0.3, // TUNE
    baseSpread: 0.02, // TUNE
    movingSpread: 0.12, // TUNE
    kick: 0.05, // TUNE
    maxRecoil: 0.15, // TUNE
    recoveryPerSecond: 0.3, // TUNE
  },
  critical: { headScale: 1, damageMultiplier: 1.5 }, // TUNE [D308]
  sniper: {
    damage: 80, // TUNE: two hits kill, or one through the middle
    aiMarksmen: false, // [Q93]
    range: 900, // TUNE: well past the rifle's 520
    cooldownSeconds: 1.2, // TUNE
    setupSeconds: 0.25, // TUNE (PHASE20): going prone
    baseSpread: 0.012, // TUNE: prone, a headshot lined up lands at full range ([D308]); braced is tighter still
    movingSpread: 0.15, // TUNE (PHASE20): the rifle on the move is a wild guess
    kick: 0.06, // TUNE
    maxRecoil: 0.06, // TUNE
    recoveryPerSecond: 0.08, // TUNE: settles by the next shot
    coverSpreadMultiplier: 0.12, // TUNE [D59]: braced on cover, spread × this (prone gets a share)
    coverRangeMultiplier: 1.15, // TUNE [D59]: and a little more range
    braceReach: 60, // TUNE
    movingTargetAimError: 0.12, // TUNE [D59]: ~±7° at a walking target, more at a sprint
    lookAheadMultiplier: 1.8, // TUNE
  },
  shotgun: {
    pelletDamage: 18, // TUNE: 8 × 18 = 144 point blank; was 14 before rifles got headshots ([D308])
    pellets: 8, // TUNE
    pelletSpread: 0.16, // TUNE: ±9°
    range: 300, // TUNE: useless at long range [D61]
    falloffTo: 0.15, // TUNE: useless far away [D61]
    cooldownSeconds: 0.8, // TUNE
    fireCancelsSprint: true, // [D179]
    baseSpread: 0, // TUNE
    movingSpread: 0.05, // TUNE
    kick: 0.08, // TUNE
    maxRecoil: 0.1, // TUNE
    recoveryPerSecond: 0.2, // TUNE
  },
  rocket: {
    speed: 700, // TUNE: units/s
    range: 700, // TUNE
    cooldownSeconds: 3, // TUNE (PHASE18, [D159]): fires at once, then a long reload
    directDamage: 60, // TUNE
    blastRadius: 70, // TUNE
    blastDamage: 60, // TUNE
    hazardDamage: 150, // TUNE
    vehicleDamage: 400, // TUNE
    soldierAimError: 0.2, // TUNE [D62]: ±11° at people
    baseSpread: 0.03, // TUNE
    movingSpread: 0.15, // TUNE
    kick: 0, // TUNE
    maxRecoil: 0, // TUNE
    recoveryPerSecond: 1, // TUNE
  },
  armor: {
    roles: {
      rifleman: NONE,
      smg: NONE,
      grenadier: NONE,
      gunner: NONE,
      sniper: NONE,
      scout: NONE,
      engineer: NONE,
      mortar: NONE,
      medic: NONE,
      shield: { front: 0.8, side: 0, rear: 0, frontArc: 135, rearArc: 0 }, // TUNE [D60], [D70]
      shotgun: all(0.3), // TUNE [D70], [D179]: 0.1 → 0.2 → 0.3, a breacher
      bazooka: NONE,
      molotov: NONE,
      flamethrower: NONE,
      sidecar: all(0.15), // TUNE [D186]
      truck: all(0.6), // TUNE [D70]: 50–75 %
      // TUNE [D70]; [D197]: side 0.99 → 0.97, a rifle's few hundred hits on its flank do tell
      tank: { front: 0.99, side: 0.97, rear: 0.9, frontArc: 180, rearArc: 90 },
    },
    pierce: {
      // Every gun has a row, variants too, so the weapon lab can change it ([D238]).
      rifle: 0, // TUNE
      assaultRifle: 0, // TUNE
      carbine: 0, // TUNE
      smg: 0, // TUNE
      mg: 0, // TUNE
      shotgun: 0, // TUNE
      pistol: 0, // TUNE
      revolver: 0, // TUNE
      silencedPistol: 0, // TUNE
      sniper: 0.05, // TUNE [D70]
      scopedRifle: 0.05, // TUNE
      silencedSniper: 0.05, // TUNE
      lmg: 0.15, // TUNE [D233]
      antiTankRifle: 0.6, // TUNE [D233]
      grenade: 0.5, // TUNE [D71]: the blast itself
      fragment: 0, // TUNE [D71]: shrapnel
      rocket: 0.5, // TUNE [D70]
      shell: 0.5, // TUNE [D70]
      mine: 0.5, // TUNE
      drum: 0.5, // TUNE
      fire: 0.1, // TUNE: flames get in a little
      burn: 1, // cover burning up: `fire.cover` has the real number
      crush: 1, // [D66]: armor doesn't stop being run over
      vehicle: 0, // traffic cars: armor applies (a tank shrugs them off)
      bridgeCollapse: 1,
    },
  },
  shell: {
    speed: 900, // TUNE
    range: 800, // TUNE
    cooldownSeconds: 4.5, // TUNE [D72]: fires slow, a window to kill the tank ([D159]: no aim)
    directDamage: 120, // TUNE
    blastRadius: 80, // TUNE
    blastDamage: 90, // TUNE
    hazardDamage: 250, // TUNE
    vehicleDamage: 450, // TUNE
    soldierAimError: 0.05, // TUNE: a cannon, not a rifle
    baseSpread: 0.01, // TUNE
    movingSpread: 0.06, // TUNE
    kick: 0, // TUNE
    maxRecoil: 0, // TUNE
    recoveryPerSecond: 1, // TUNE
  },
  drive: {
    canCapture: true, // [D68]
    reverseArc: 90, // TUNE [D64]: stick within ±45° of straight behind → reverse
    crushDamage: 0.1, // TUNE [D66]: truck at full speed ≈ 78, tank ≈ 110
    crushRepeatSeconds: 0.5, // TUNE
    crushMinSpeed: 12, // TUNE
    friendlyRamMinSpeed: 130, // TUNE [D192]: half a truck's top speed
    ramSelfShare: 0.5, // TUNE
    truck: {
      bodyRadius: 26, // TUNE
      maxSpeed: 260, // TUNE
      reverseSpeed: 110, // TUNE
      accel: 220, // TUNE
      brake: 420, // TUNE
      turnRate: 2.2, // TUNE
      turnInPlace: false, // [D64]
      crawlSpeed: 70, // TUNE
      alignDegrees: 20, // TUNE
      turretTurnRate: 4, // TUNE
      weight: 3, // TUNE
    },
    tank: {
      bodyRadius: 32, // TUNE
      maxSpeed: 110, // TUNE
      reverseSpeed: 70, // TUNE
      accel: 90, // TUNE
      brake: 200, // TUNE
      turnRate: 1.1, // TUNE
      turnInPlace: true, // [D64]
      crawlSpeed: 0,
      alignDegrees: 25, // TUNE
      turretTurnRate: 1.4, // TUNE
      weight: 10, // TUNE
    },
    sidecar: {
      bodyRadius: meters(0.39), // TUNE
      maxSpeed: meters(7.5), // TUNE
      reverseSpeed: meters(2), // TUNE
      accel: meters(7.5), // TUNE
      brake: meters(11), // TUNE
      turnRate: 3.4, // TUNE
      turnInPlace: false,
      crawlSpeed: meters(1.4), // TUNE
      alignDegrees: 24, // TUNE
      turretTurnRate: 6, // TUNE
      gunHalfArc: 38, // TUNE [D186]
      weight: 0.75, // TUNE
    },
  },
  roleStats: {
    rifleman: { hp: 1, speed: 1 },
    smg: { hp: 1, speed: 1.05 }, // TUNE [D178]: light
    grenadier: { hp: 1, speed: 1 },
    gunner: { hp: 1, speed: 1 },
    sniper: { hp: 1, speed: 1 }, // TUNE
    scout: { hp: 0.55, speed: 1.3 }, // TUNE [D182]: very weak, fast
    engineer: { hp: 1, speed: 0.95 }, // TUNE [D183]: carries sandbags
    mortar: { hp: 0.75, speed: 0.85 }, // TUNE [D184]: slow, low HP
    medic: { hp: 0.9, speed: 1 }, // TUNE [D185]
    shield: { hp: 1.2, speed: 0.9 }, // TUNE: heavy
    shotgun: { hp: 1.8, speed: 1 }, // TUNE [D61], [D179]: was 1.5; it has to survive the run in
    bazooka: { hp: 1, speed: 0.8 }, // TUNE [D62]: bazookas are heavy
    molotov: { hp: 1, speed: 1 }, // TUNE
    flamethrower: { hp: 1.4, speed: 0.9 }, // TUNE: heavy tanks, padded; it has to get close
    sidecar: { hp: 1.6, speed: 1 }, // TUNE [D186]
    truck: { hp: 4, speed: 1 }, // TUNE (driving speed is `drive.truck`)
    tank: { hp: 10, speed: 1 }, // TUNE (driving speed is `drive.tank`)
  },
  ladder: {
    reach: 12, // TUNE: distance from either landing that accepts movement toward the ladder
    assist: {
      reach: meters(1.6), // TUNE: how far to the side
      probe: meters(0.7), // TUNE: how close to the wall it starts
      minPush: 0.4, // TUNE: share of your movement that must be toward it (diagonals count)
    },
    visibility: 1.3, // TUNE: raised occupants are easier to spot
  },
  elevation: {
    hill: meters(3), // TUNE
    raised: meters(3), // TUNE
    full: meters(3), // TUNE
    step: meters(1), // TUNE [D311]: +3 is as good as a tower
    eyes: meters(0.9), // TUNE [D311]: just under a step, so a +1 hill hides
    slope: meters(2.5), // TUNE
    uphillSpeed: 0.5, // TUNE [D309]
    sight: 1.25, // TUNE [D304]
    range: 1.2, // TUNE [D304]
    cover: 0.4, // TUNE [D304]: sandbags stopping 50 % stop 20 %
    pierce: 0.6, // TUNE [D304]
    visibility: 1.3, // TUNE [D311]: as on a tower
    climbSeconds: 0.8, // TUNE [D311]
    dropSeconds: 0.4, // TUNE [D311]
  },
  concealment: {
    pierce: { sniper: 0.2, scout: 0.5 }, // TUNE [D188]: 0.8× and 0.5× what concealment hides
    scoutRevealRange: 1.6, // TUNE [D182]: the Scout's own sight (`roles.ts` ai.sight)
    minVisibility: 0.1, // TUNE
    proneVisibility: 0.75, // TUNE [D161]: a bush is 0.28, a trench 0.55
    vehicleVisibility: { truck: 1.3, tank: 1.6 }, // TUNE [D197]
    sprintBonus: 0.3, // TUNE: added to the terrain-adjusted visibility
    firingBonus: 0.65, // TUNE
    firingSeconds: 0.8, // TUNE
    mistAttenuation: 0.0022, // TUNE: sight loss per world unit through one coat
    fogAttenuation: 0.0019, // TUNE: sight loss per world unit through one bank
    aimError: 0.22, // TUNE: radians of error scaled by how well the target is concealed
    bush: {
      visibility: 0.28, // TUNE
      bullet: 0.08, // TUNE
      entryDepth: 26, // TUNE: world units
      entrySpeed: 0.45, // TUNE
    },
    outcrop: {
      visibility: 0.8, // TUNE: partial concealment
      bullet: 0.55, // TUNE: low rock cover
      speed: 0.65, // TUNE: infantry movement on broken ground
    },
    trench: {
      visibility: 0.55, // TUNE
      dodge: 0.55, // TUNE: incoming bullets pass overhead
      rimDepth: 58, // TUNE: equivalent climb effort in world units, about 1.2 seconds for a rifleman
      climbSpeed: 0.25, // TUNE
    },
    smoke: {
      visibility: 0.15, // TUNE: fresh smoke
      seconds: 3.5, // TUNE
      radiusMultiplier: 1.15, // TUNE: relative to blast radius
    },
  },
  brace: {
    seconds: 0.3, // TUNE (PHASE18, PHASE20)
    secondsByRole: {}, // TUNE (PHASE20): e.g. { sniper: 0.4 }
    spreadMultiplier: 0.6, // TUNE
    reach: 60, // TUNE
  },
  molotov: {
    throwWhileSprinting: true, // like the Grenadier ([D180])
    minRange: 60, // TUNE
    maxRange: meters(9), // TUNE: shorter than a grenade's
    cooldownSeconds: 2.2, // TUNE
    throwSpeed: 520, // TUNE: a lazier arc than a grenade
    movingSpread: 0.08, // TUNE
    movingDistanceSpread: 0.1, // TUNE
    centerRadius: meters(0.8), // TUNE
    centerHeat: 75, // TUNE
    edgeShare: 0.6, // TUNE
    globs: 12, // TUNE
    globFrom: meters(0.8), // TUNE
    globTo: meters(2.8), // TUNE
    globSeconds: 0.4, // TUNE
    globHeat: 45, // TUNE
    globCatch: 0.25, // TUNE
  },
  flame: {
    range: meters(7.15), // TUNE [D222]: was 5.5 (owner: +30%)
    halfAngle: 0.1, // TUNE [D222]: was 0.2 (owner: half)
    cooldownSeconds: 8 / 60, // TUNE [D222]: 7.5 bursts a second, was 10 (owner: -25%)
    globs: 2, // TUNE
    flightSeconds: 0.5, // TUNE
    shortestShare: 0.4, // TUNE
    globDamage: 4, // TUNE: a burst that all hits does what one did before
    globCatch: 0.12, // TUNE
    globHeat: 40, // TUNE
    aiRangeShare: 0.8, // TUNE
  },
  fire: {
    enabled: true,
    cell: 32, // TUNE
    maxHeat: 100, // TUNE
    outBelow: 3, // TUNE
    pulseSeconds: 0.1, // TUNE
    decay: { bare: 20, tinder: 6 }, // TUNE: a full blaze lasts 5 s on concrete, 8 s on grass
    wet: { rain: 60, snow: 35, spreadShare: 0.15 }, // TUNE
    spread: { seconds: 1, minHeat: 12, chance: 0.9, share: 0.35 }, // TUNE
    ground: {
      G: 0.5, // TUNE: grass
      H: 0.85, // TUNE: dry ground
      U: 0.5, // TUNE: under the bush (the bush itself is `bush`)
      T: 0.15, // TUNE: trench
      D: 0.12, // TUNE: dirt
      O: 0.05, // TUNE: broken rock
      S: 0.03, // TUNE: sand
      M: 0.03, // TUNE: mud
      R: 0.02, // TUNE: road
      C: 0.02, // TUNE: concrete
      B: 0.6, // TUNE: a plank bridge
      N: 0.02, // TUNE: snow
      I: 0, // ice, water, rock and wall never burn
      W: 0,
      K: 0,
      X: 0,
    },
    indoor: 0.1, // TUNE
    ash: 0.03, // TUNE
    feedPerSecond: 34, // TUNE
    bushFuelSeconds: 7, // TUNE
    cover: {
      crate: { flammability: 0.8, damagePerSecond: 32 }, // TUNE: wood, ~8 s in a blaze
      sandbags: { flammability: 0.25, damagePerSecond: 20 }, // TUNE [Q76]: they smoulder
      drum: { flammability: 0.3, damagePerSecond: 60 }, // TUNE: over a second in a blaze
      fence: { flammability: 0, damagePerSecond: 0 }, // chain link
      halfWall: { flammability: 0, damagePerSecond: 0 },
      window: { flammability: 0, damagePerSecond: 0 },
      bunkerWindow: { flammability: 0, damagePerSecond: 0 },
      picketFence: { flammability: 0.7, damagePerSecond: 30 }, // TUNE: dry painted wood
      tree: { flammability: 0.6, damagePerSecond: 15 }, // TUNE [D268]: slow to burn through
      furniture: { flammability: 0.7, damagePerSecond: 32 }, // TUNE: wood and cloth
    },
    bush: 0.95, // TUNE
    hazardDamagePerSecond: 45, // TUNE
    soldier: {
      damagePerSecond: 50, // TUNE
      burnPerSecond: 16, // TUNE
      catchPerSecond: 1.2, // TUNE
      fadePerSecond: 0.45, // TUNE
      wetFade: 3, // TUNE
      vehicleShare: 0.5, // TUNE
      visibilityBonus: 0.8, // TUNE
      damageEverySeconds: 0.25, // TUNE
    },
    light: { radius: meters(6), clears: 0.8, patch: 4, fullCells: 3 }, // TUNE
    blast: {
      grenade: { bits: 3, heat: 24 }, // TUNE
      mortar: { bits: 4, heat: 28 }, // TUNE
      rocket: { bits: 5, heat: 30 }, // TUNE
      shell: { bits: 5, heat: 30 }, // TUNE
      mine: { bits: 4, heat: 26 }, // TUNE
    },
    drum: {
      fuseSeconds: 0.12, // TUNE: a row of them goes up one after another
      blastRadius: meters(2.2), // TUNE
      blastDamage: 110, // TUNE
      chargeDamage: 45, // TUNE [D270]: hurts, doesn't kill
      hazardDamage: 150, // TUNE
      poolRadius: meters(2.4), // TUNE
      poolHeat: 95, // TUNE
    },
    aiAvoidHeat: 12, // TUNE
  },
  mortar: {
    setupSeconds: 1.2, // TUNE
    minRange: meters(9), // TUNE [D190]
    maxRange: meters(30), // TUNE: past the sniper's reach
    cooldownSeconds: 3.5, // TUNE
    shellSpeed: 420, // TUNE
    spread: 0.06, // TUNE
    distanceSpread: 0.08, // TUNE
    blastRadius: 80, // TUNE
    blastDamage: 90, // TUNE
    hazardDamage: 120, // TUNE
    fragments: 10, // TUNE
    fragmentRange: 110, // TUNE
    fragmentDamage: 15, // TUNE
  },
  heavyGuns: {
    mg: {
      range: 1.4, // TUNE: Omaha's boats are 31 m from the nearest pillbox
      sight: meters(62), // TUNE: past the boats, with the stakes and tank traps in between
      sprayDegrees: 3.5, // TUNE: ±2 m at the boats
      sprayWaveSeconds: 1.1, // TUNE
      searchSeconds: 15, // TUNE
      hideDistance: meters(1.8), // TUNE
      nearSight: meters(12), // TUNE
      searchRadius: meters(2), // TUNE
    },
    mortar: {
      minRange: meters(35), // TUNE: the boats are in reach, the trenches aren't, unless it's far off
      maxRange: meters(51), // TUNE
      spread: 0.1, // TUNE: ±4 m at the boats: near misses, now and then a hit
      distanceSpread: 0.12, // TUNE
    },
  },
  medic: {
    auraRadius: meters(4), // TUNE
    regenMultiplier: 4, // TUNE [D185]
    delayMultiplier: 0.5, // TUNE
    ownRegenMultiplier: 0.6, // TUNE [D191]: a bit lower
  },
  engineer: {
    sandbagLength: meters(1.6), // TUNE: covers a soldier and a half
    sandbagThickness: meters(0.45), // TUNE
    buildDistance: meters(0.9), // TUNE: just in front
    sandbagCooldownSeconds: 6, // TUNE [D189]: not spammable
    mineSightRange: 0.6, // TUNE: mines are small; ~6.5 m
  },
  stance: {
    swapSeconds: 0.2, // TUNE (PHASE20)
    noCoverShare: { prone: 0.7, deployed: 0.6 }, // TUNE (PHASE20)
    dodge: { prone: 0.05, deployed: 0.05 }, // TUNE (PHASE20)
    proneMoveMultiplier: 0.35, // TUNE (PHASE20)
    snapSpeed: 240, // TUNE (PHASE20)
    snapGap: 1, // TUNE (PHASE20)
    arc: { enabled: true, degrees: 90, mgTurnDegrees: 30, proneTurnDegrees: 60 }, // TUNE [D198]
  },
  aimAssist: {
    leadShare: 0.9, // TUNE [D196]: like Hard
    retainDamageShare: 0.4, // TUNE: keep firing at the same target until bullet power falls to 40%
  },
  blast: {
    edgeShare: 0.35, // TUNE [D193]
    hitCoverBelow: 0.9, // TUNE [D301]
    mineEdgeShare: 1, // TUNE [D193]: a mine is lethal to its edge (levels are built round it)
  },
  cover: {
    materials: {
      fence: { bullet: 0.1, lobbed: 0.5, hp: 120, armor: 0.5 }, // TUNE: chain link: bullets go through, grenades bounce
      sandbags: { bullet: 0.5, lobbed: 0.15, hp: 400, armor: 0.95 }, // TUNE: half cover, easy to lob over
      halfWall: { bullet: 0.6, lobbed: 0, hp: 600, armor: 0.97 }, // TUNE: a thrown grenade always clears it
      window: { bullet: 0.3, lobbed: 0.4, hp: 0, armor: 1 }, // TUNE: an opening in a wall (frame + sill)
      bunkerWindow: { bullet: 0.9, lobbed: 0.7, hp: 0, armor: 1 }, // TUNE: a narrow armored slit
      crate: { bullet: 0.75, lobbed: 0.3, hp: 250, armor: 0.85 }, // TUNE
      drum: { bullet: 0.7, lobbed: 0.3, hp: 75, armor: 0 }, // TUNE [D226]: three rifle hits set it off
      picketFence: { bullet: 0.3, lobbed: 0.3, hp: 100, armor: 0.3 }, // TUNE [D251]: between chain link and sandbags
      // TUNE [D251]: the trunk stops bullets; [D268]: it can burn down
      tree: { bullet: 1, lobbed: 0.9, hp: 150, armor: 1 },
      furniture: { bullet: 0.4, lobbed: 0.2, hp: 160, armor: 0.5 }, // TUNE: a sofa isn't a sandbag
    },
    fireOverDistance: 30, // TUNE: about a soldier's width from the edge
    corner: { reach: 18, standReach: 34, bullet: 0.8 }, // TUNE [D194]: 80 % cover at a corner
    fireOverBelow: 1, // TUNE: anything that isn't solid
    obscuresSight: true, // TUNE
    indicatorRadius: 30, // TUNE: same as fireOverDistance
  },
  grenade: {
    throwWhileSprinting: true, // [D180]
    minRange: 60, // TUNE
    maxRange: 560, // TUNE [D180]: was 420; now past the rifle's 520
    cooldownSeconds: 1.3, // TUNE (PHASE18, [D159]): the reload after a throw (no wind-up)
    fuseSeconds: 1.4, // TUNE [D180]: was 2.2, too easy to walk away from
    throwSpeed: 760, // TUNE (PHASE18: was 480; [D180]: was 640, for the longer throw and fuse)
    gravity: 900, // TUNE
    groundRestitution: 0.3, // TUNE
    groundFriction: 0.25, // TUNE (PHASE18: was 0.45; grenades skidded well past the cursor)
    minBounceSpeed: 70, // TUNE
    rollDeceleration: 1800, // TUNE (PHASE18: was 520; grenades rolled well past what you threw at)
    wallRestitution: 0.5, // TUNE
    wallSlide: 0.7, // TUNE
    groundedHeight: 3, // TUNE
    movingSpread: 0.08, // TUNE: about ±5° (PHASE18: was ±9°)
    movingDistanceSpread: 0.1, // TUNE (PHASE18: was 0.2)
    blastRadius: 60, // TUNE [D71]: small area, decent damage, 50 % pierce (PHASE18: was 40)
    blastDamage: 90, // TUNE
    hazardDamage: 120, // TUNE
    fragments: 20, // TUNE [D71]: many …
    fragmentRange: 240, // TUNE [D71]: … reaching a lot further …
    fragmentDamage: 18, // TUNE [D71]: … a little damage each, 0 % pierce
  },
  retreat: {
    exitRadius: meters(2.5), // TUNE
    vehicleExitRadius: meters(5), // TUNE
    giveUpSeconds: 100, // TUNE: a tank takes over a minute to get out
    unseenDistance: meters(20), // TUNE
  },
  boat: {
    length: meters(12), // TUNE
    beam: meters(3.4), // TUNE
    hp: 110, // TUNE: a rocket and a half (one does 72 to its side, 84 to its bow); 44 rifle shots
    armor: { front: 0.8, side: 0.9, rear: 0.8, frontArc: 60, rearArc: 60 }, // TUNE
    stops: 0.6, // TUNE
    speed: meters(1), // TUNE
    leaveSpeed: meters(5), // TUNE
    accel: meters(1.5), // TUNE
  },
  flare: {
    spotRange: meters(12), // TUNE: a rifle reaches 11.8 m
    drawSeconds: 2.2, // TUNE
    range: meters(25), // TUNE
    riseSeconds: 0.7, // TUNE
    burnSeconds: 9, // TUNE
    fadeSeconds: 1.5, // TUNE
    lightRadius: meters(10), // TUNE
    visibilityBonus: 0.5, // TUNE
    wakeRadius: meters(60), // TUNE
    wakeHeat: 0.5, // TUNE: over `heat.wake`, under `heat.investigate`
  },
  vision: {
    enabled: true,
    coneDegrees: 50, // TUNE [D219]
    edgeConeDegrees: 90, // TUNE [D219]
    edgeReach: 1.2, // TUNE [D219]
    nearRadius: meters(1.5), // TUNE: about an arm's length and a step
    edgeReactScale: 2, // TUNE [D220]
    range: 600, // TUNE: like `ai.sightRange` on Normal
  },
  senses: {
    enabled: true,
    hearingScale: 1, // TUNE
    reactSeconds: 0.25, // TUNE [D161]: a sound takes a beat to register
    soundMetersPerSecond: SOUND_METERS_PER_SECOND,
    flashNoticeSeconds: 0.25, // TUNE [D305]
    contactSeconds: 0.6, // TUNE [D161]
    bearingErrorBase: 0.1, // TUNE [D161]: about ±6° right next to it…
    bearingErrorPerMeter: 0.012, // TUNE [D161]: …and 0.7° worse for every metre
    bearingErrorMax: 1.2, // TUNE [D161]: about ±70°: "somewhere over there"
    sounds: {
      // TUNE [D161]: how far each can be heard (metres) and how suspicious it is up close.
      rifle: { audibleMeters: 40, heat: 0.12 },
      smg: { audibleMeters: 30, heat: 0.1 },
      mg: { audibleMeters: 50, heat: 0.1 },
      pistol: { audibleMeters: 20, heat: 0.08 },
      sniper: { audibleMeters: 70, heat: 0.25 },
      shotgun: { audibleMeters: 35, heat: 0.15 },
      rocket: { audibleMeters: 60, heat: 0.3 },
      shell: { audibleMeters: 80, heat: 0.35 },
      explosion: { audibleMeters: 70, heat: 0.4 },
      flame: { audibleMeters: 25, heat: 0.08 }, // TUNE: a roar, ten times a second
      impact: { audibleMeters: 12, heat: 0.04 },
      shout: { audibleMeters: 15, heat: 0.12 },
      // A sprinting soldier is heard three times a second ([D161]): only a runner close by gains more than the heat fades.
      footsteps: { audibleMeters: 12, heat: 0.08 },
      // [D197] A tank's engine at full throttle; heard and known for a vehicle.
      engine: { audibleMeters: 45, heat: 0.05 }, // TUNE
    },
    engine: { everySeconds: 0.5, idleShare: 0.55, truckShare: 0.8 }, // TUNE [D197]
    heat: {
      uneasy: 0.08, // TUNE [D161]: one shot close by is enough for a "?"
      wake: 0.35, // TUNE [D161]
      investigate: 0.6, // TUNE [D161]
      alarm: 0.85, // TUNE [D161]
      decayPerSecond: 0.1, // TUNE [D161]: full heat cools in ten seconds
      seenPerThink: 0.1, // TUNE [D161]
      sleepBelow: 0.1, // TUNE [D161]
    },
  },
  ai: {
    enabled: true,
    wakeRadius: 900, // TUNE: about a screen and a half
    sleepRadius: 1300, // TUNE
    thinkSeconds: 0.25, // TUNE
    sightRange: 600, // TUNE [D137]: past the rifle's 520 again
    turnDegreesPerSecond: 360, // TUNE [D221]: right round in half a second
    memorySeconds: 4, // TUNE
    breather: {
      seconds: 2.5, // TUNE [D303]
      hurtSeconds: 8, // TUNE: past `soldier.regen.delaySeconds`, so it does start healing
      hurtHp: 0.6, // TUNE
      coverRadius: meters(5), // TUNE
      ghostRadius: meters(6), // TUNE
      ghostSeconds: 20, // TUNE
    },
    gear: {
      minRange: meters(5.5), // TUNE: out of its own fragments' reach
      friendMargin: meters(1), // TUNE
      memorySeconds: 3, // TUNE
      stillFrac: 0.35, // TUNE
      betweenSeconds: 3, // TUNE
      riflemanFragShare: 0.25, // TUNE [D241]: about 1 in 4
    },
    vehicleGiveWay: meters(2.5), // TUNE
    reactionSeconds: 0.35, // TUNE: [D47] beatable on purpose; [D137] quicker again
    contactSeconds: 5, // TUNE [D195]
    shake: {
      aimError: 0.2, // TUNE [D195]: about ±11° at full
      switchSeconds: 0.6, // TUNE
      nearMissSeconds: 0.6, // TUNE
      hitSeconds: 1, // TUNE: longer than a near miss
      maxSeconds: 2, // TUNE
      everySeconds: 0.15, // TUNE
    },
    leadShare: 0.6, // TUNE [D196]
    huntEngineSeconds: 8, // TUNE [D197]: heavy weapons go after an engine heard this recently
    aimError: 0.05, // TUNE: about ±3°
    commitSeconds: 0.8, // TUNE
    coverSearchRadius: 260, // TUNE
    evadeRadius: 140, // TUNE
    grenadeReactSeconds: { calm: 0.15, overwhelmed: 1, danger: 4 }, // TUNE [D302]
    dangerRadius: 500, // TUNE
    allyRadius: 260, // TUNE
    maxCandidates: 6, // TUNE
    replanSeconds: 1, // TUNE
    movingTargetError: 0.12, // TUNE: ±7° at a walk, ±11° at a sprint
    distanceAimError: 0.02, // TUNE [D132], [D137]: ±1.1° more at 500 units
    burstSeconds: 1.5, // TUNE [D132]
    burstPauseSeconds: 0.4, // TUNE [D137]
    zone: {
      sweepDegrees: 70, // TUNE [D256]
      sweepSeconds: 5, // TUNE
      burstSeconds: 1.6, // TUNE
      pauseSeconds: 0.5, // TUNE
    },
    spotterSeconds: 3, // TUNE [D300]
    enemyHpScale: 1, // TUNE [D136], [D137]: full strength again
    enemyDamageScale: 1, // TUNE [D136], [D137]
    numbersRadius: 450, // TUNE [D137]
    rushRatio: 2, // TUNE [D137]: twice as many rush
    fleeRatio: 2, // TUNE [D137]: half as many flee
    coverSprintRadius: 140, // TUNE [D137]
    coverAdvance: 30, // TUNE
    retreatMargin: 80, // TUNE
    retreatDistance: 300, // TUNE
    digInRadius: 520, // TUNE
    suppressSeconds: 5, // TUNE [D146]
    suppressReach: 1.8, // TUNE [D146]: about where its bullets land
    suppressAimError: 0.12, // TUNE [D146]: ±7°, firing at a place, not a person
    nearMissRadius: meters(0.9), // TUNE [D161]: was 70 units (1.6 m)
    hurtReactSeconds: 0.15, // TUNE [D161], [D305]: it felt it, so sooner
    nearMissReactSeconds: 0.25, // TUNE [D161], [D305]: a whizz takes a beat to register
    nearMissBearingError: 0.35, // TUNE [D161]: about ±20°
    screenRadius: 500, // TUNE
    screenAhead: 70, // TUNE
    regroupHp: 0.9, // TUNE [D138]
    regroupRadius: 2000, // TUNE [D138]
    sprints: true, // TUNE
    roamSpacing: 70, // TUNE
    attackedSeconds: 3, // TUNE
    sleepRoamTicks: 20, // TUNE
    cautiousSeconds: 8, // TUNE
    woundedRecoverMargin: 0.25, // TUNE
    setupShotSeconds: 2.5, // TUNE: prone/deploy + the swap + a shot
    protectRadius: 450, // TUNE
    routStrength: 0.4, // TUNE
    healthyStrength: 0.6, // TUNE
    tactics: {
      enabled: true, // [D201]: the default AI everywhere (the arena can still turn it off per side)
      hunker: true,
      anchorRetreatHp: 0.2, // TUNE
      spacing: 1.5, // TUNE: metres (wider costs firepower: see [Q73])
      flank: 0.6, // TUNE
      flankAngle: 1.3, // TUNE: about 75°
      coverHops: true,
      hopRadius: 7, // TUNE
      coordinate: true,
      lobUnseen: true,
      lobMemorySeconds: 3, // TUNE
      avoidMines: true,
      zigzag: 0, // TUNE (Hard: on)
      cohesion: true,
      cohesionMeters: 8, // TUNE
      supportFire: true,
      returnFire: false, // (2026-12) owner: the heat map replaces it
      moveFire: true, // (2026-12) owner: volume of fire
      moveFireTolerance: 3, // TUNE
      moveFireSpeed: 0.5, // TUNE
      walkApproach: true, // (2026-12) owner: run to get out of danger, not into it
      rushInRanges: 2, // TUNE
      squadPace: true, // (2026-12) owner: slow down for the hurt
      squadPaceMeters: 15, // TUNE
      squadPaceSpeed: 0.6, // TUNE
      secondRank: true, // (2026-12) owner: the hurt tag along behind a healthy group
      secondRankMinHp: 0.4, // TUNE
      secondRankMeters: 5, // TUNE
      secondRankJoinMeters: 25, // TUNE
      secondRankHealthy: 2, // TUNE
      mountedAimScale: 0.4, // TUNE
      nestReach: 2, // TUNE
      potShots: true,
      friendlyBlastShare: 0.75, // TUNE [D197]: was a flat 110 units; blasts fall off now
      chase: { trailSeconds: 10, leashMeters: 45, borrowSeconds: 45 }, // TUNE [D199]
      spacingCalm: 1, // TUNE [D200]: metres, about two soldiers' widths
      encircleAngle: 1.9, // TUNE [D200]: about 110°, round to its flanks
      attentionArc: 0.6, // TUNE [D200]: about 35°
      attentionApproach: 0.8, // TUNE [D200]
      field: {
        enabled: true, // [D202]
        cellMeters: 2, // TUNE
        everySeconds: 0.5, // TUNE
        dangerFade: 0.5, // TUNE: half gone each second
        oppFade: 0.5, // TUNE
        unit: 2, // TUNE
        presenceDanger: 0.3, // TUNE
        presenceOpportunity: 0.3, // TUNE
        setUpDanger: 0.5, // TUNE
        weakSide: 0.5, // TUNE
        cones: true,
        coneOutside: 0.3, // TUNE
        rangeFalloff: 0.75, // TUNE: at full reach a hit counts a quarter
        bulletDanger: 0.01, // TUNE: a rifle bullet (25) adds 0.25 per cell
        noiseDanger: 1, // TUNE
        noiseSpread: 0.25, // TUNE: a rifle shot: a 10 m patch
        spotDanger: 0.2, // TUNE
        spotOpportunity: 0.2, // TUNE
        spotLine: 0.2, // TUNE
        helpOpportunity: 0.5, // TUNE
        helpMeters: 6, // TUNE
        mineDanger: 4, // TUNE
        // TUNE (2026-12): opportunity off; the owner tries rings in the arena's Tuning tab.
        auras: {
          rifleman: aura(),
          smg: aura(),
          grenadier: aura(),
          gunner: aura(),
          sniper: aura({ innerMeters: 6, outerMeters: 14 }),
          scout: aura(),
          engineer: aura(),
          mortar: aura(),
          medic: aura(),
          shield: aura({ innerMeters: 0.5, outerMeters: 2 }),
          shotgun: aura(),
          bazooka: aura(),
          molotov: aura(),
          flamethrower: aura(),
          truck: aura({ innerMeters: 3, outerMeters: 6 }, NO_DANGER),
          tank: aura({ innerMeters: 3, outerMeters: 7 }, NO_DANGER),
          sidecar: aura({ innerMeters: 2, outerMeters: 5 }, NO_DANGER),
        },
        shieldShare: 0.6, // TUNE
        revealedSeconds: 3, // TUNE
        revealedMeters: 3, // TUNE
        revealedDanger: 0.5, // TUNE
        repickSeconds: 0.75, // TUNE: Easy 1.5, Hard 0.4
        searchMeters: 12, // TUNE: Easy 6, Hard 20
        travelCost: 0.4, // TUNE
        routeWeight: 0.5, // TUNE: Easy 0, Hard 1
        claims: true, // Easy: off (they bunch)
        claimCost: 0.3, // TUNE
        moveGain: 0.3, // TUNE: relative to the field's peak; ×(1 + 2 × danger here)
        stayShootingDanger: 2.5, // TUNE: ÷ the unit (bullets aimed at it count: 0.6 made it leave cover)
        shortStepMeters: 0, // TUNE (a step mid-fight cost wins: open 80→71%, indoors 50→24%)
        tuckMeters: 3, // TUNE
        opportunityPerCover: 1, // TUNE [D208] (owner): sandbags stopping 50% → ×1.5
        dangerPerCover: -1, // TUNE [D208]: what gets through
        opportunityPerConcealment: 0, // TUNE [D208]
        dangerPerConcealment: -1, // TUNE [D208] (owner): hidden 50% → danger ×0.5
        concealMeters: 20, // TUNE: mist, fog and rain between a cell and who's looking
        stayCovered: false, // TUNE: true lost ground in town and rubble
        onlyWhenMoving: true, // TUNE
        safeMaxDanger: 0.15, // TUNE: ÷ the unit (nothing fades to exactly 0)
        safeAwayMeters: 3, // TUNE
        safeFoeMeters: 15, // TUNE
        safeOpportunity: 0.8, // TUNE: safe but still in the fight
        fleeCaution: 2.5, // TUNE
        retreatHp: 0.3, // TUNE [D202]: nearly dead only
        returnHp: 0.55, // TUNE [D202]: half health still fights
        focus: 0.5, // TUNE: Easy 0, Hard 1
        pathDanger: 2, // TUNE [D203]
        pathDangerCap: 4, // TUNE
        courage: 1.5, // TUNE [D203]: a lone, healthy rifleman; ÷ the unit
        courageAllies: 0.15, // TUNE
        courageAlliesMeters: 8, // TUNE
        sprintSafeShare: 0.5, // TUNE
        investigate: true, // [D203]
        investigateDanger: 0.5, // TUNE: ÷ the unit
        investigateCourage: 2, // TUNE
        coverDirectional: true, // (2026-12) owner: try cover facing the threat
        threatMemorySeconds: 10, // TUNE
        idleSpots: true, // (2026-12) owner: spread out and hug cover out of combat
        idleEverySeconds: 3, // TUNE
        idleMeters: 4, // TUNE
        idleCover: 1, // TUNE
        idleHidden: 0.5, // TUNE [D208]: × how hidden there (a deep bush: 0.72)
        idleDanger: 2, // TUNE
        idleGain: 0.1, // TUNE
      },
      corners: true, // TUNE: [D194] corners stop 80 % of bullets; with them on the tactics AI won indoors 51 % (was 33 %)
      dodgeGuns: true,
      dodgeArc: 0.5, // TUNE: radians, ~30°
      flankGuns: 0.5, // TUNE
      jukeSeconds: 2.2, // TUNE: shorter and a Tank can't kill riflemen at all
      seekSight: true,
      setupLingerSeconds: 2, // TUNE: err on staying set up too long
      peekMeters: 2, // TUNE
      peekBurstSeconds: 0.6, // TUNE
      peekRestSeconds: 1.5, // TUNE
      peekMaxSeconds: 2.5, // TUNE
    },
  },
  separation: {
    stiffness: 0.35, // TUNE
    maxPushPerTick: 1.2, // TUNE
  },
  interact: {
    reach: 48, // TUNE
  },
  turret: {
    maxHp: 200, // TUNE
    radius: 22, // TUNE
    range: 420, // TUNE
    turnRate: Math.PI, // TUNE: 180°/s
    aimTolerance: 0.15, // TUNE
    windupSeconds: 0.5, // TUNE
    cooldownSeconds: 0.45, // TUNE
    damage: 40, // TUNE: 3 hits kill a full-HP soldier
    trackDuringWindup: true, // TUNE
    baseSpread: 0, // TUNE
    movingSpread: 0,
    kick: 0.03, // TUNE: recovers fully between its shots at the default timings
    maxRecoil: 0.1, // TUNE
    recoveryPerSecond: 0.2, // TUNE
  },
  mine: {
    radius: 10, // TUNE
    triggerRadius: 40, // TUNE
    fuseSeconds: 0.6, // TUNE
    chainFuseSeconds: 0.15, // TUNE
    blastRadius: 90, // TUNE
    blastDamage: 150, // TUNE
    hazardDamage: 100, // TUNE
    damagesHazards: true, // TUNE
    hidden: true, // TUNE [D183]
    warnRadius: meters(1.4), // TUNE [D183]: just outside the trigger radius (40)
  },
  vehicle: {
    maxHp: 100, // TUNE
    speed: 420, // TUNE
    length: 110, // TUNE
    width: 60, // TUNE
    intervalSeconds: 2.5, // TUNE
    contactDamage: 1000, // TUNE: kills outright
    wreckBlocksShots: true, // TUNE
    blockedBehavior: 'stop', // TUNE
    stopGap: 12, // TUNE
    prewarm: true, // TUNE
  },
  bridge: {
    raiseSeconds: 1.5, // TUNE
    raisedBlocksShots: false, // TUNE
    chargeHp: 50, // TUNE
    chargeRadius: 12, // TUNE
    collapseDamage: 1000, // TUNE: kills outright
  },
  objective: {
    maxHp: 600, // TUNE
    radius: 40, // TUNE
    regen: { waitSeconds: 2, fillSeconds: 5 }, // TUNE
  },
  capture: {
    radius: 110, // TUNE
    stageSeconds: 2.45, // TUNE [D128]: one soldier takes ~4.9 s for both stages (PHASE18: 25 % quicker)
    contributorExponent: 0.6, // TUNE
    maxContributors: 6, // TUNE
    decayBasePerSecond: 0.05, // TUNE
    decayAccel: 1.667, // TUNE: ~3 s empty drains a 90 % bar ([D12])
  },
  nav: {
    cellSize: 16, // TUNE
    snapRadiusCells: 2, // TUNE
  },
  echo: {
    catchUpFactor: 1.25, // TUNE
    snapDistance: 4, // TUNE
    blockEpsilon: 0.05, // TUNE
    lookaheadSeconds: 0.5, // TUNE
    replanSeconds: 0.25, // TUNE
    lateToleranceSeconds: 0.75, // TUNE
    lateGraceSeconds: 1, // TUNE
    actionTolerance: 12, // TUNE: about a hitbox radius
    replayInteract: 'restoreState', // [D74]: opening only opens, closing only closes
    autoAimReplay: 'recorded',
  },
  attempt: {
    snapshotIntervalTicks: 60, // TUNE: 1 s of battle time [E4]
    resolveProgressIntervalTicks: 60, // TUNE
    snapshotDenseWindowTicks: 3600, // TUNE: last 60 s of battle time stay at 1 s density
    snapshotSparseEveryTicks: 300, // TUNE: older battle time every 5 s (0 = no thinning)
    tapeFrameEveryTicks: 3, // TUNE (PHASE19): 20 frames per second of battle time
  },
  spawn: {
    intervalSeconds: 2, // TUNE [D7]
    leadInSeconds: 2, // TUNE [D5], [D128]
    minResumeHp: 0.1, // TUNE [D76]
  },
  deathBeatSeconds: 0.6, // TUNE (06-c: was 1; [D28] cut the waits)
  autosaveIntervalSeconds: 5, // TUNE
  eventLogCapacity: 512, // TUNE
  reveal: {
    radius: 480, // TUNE: about half a screen at zoom 1
    cellSize: 64, // TUNE
    occludeByWalls: false, // TUNE
    sampleTicks: 30, // TUNE: 0.5 s; the gaps between samples are interpolated
    enemySight: meters(13.6), // TUNE: ~ai.sightRange
    enemyFadeSeconds: 3, // TUNE
  },
  economy: {
    enabled: true,
    startMoney: 100, // TUNE [D51] (owner's example)
    baseIncomePerSecond: 1, // TUNE [D51]
    captureIncomePerSecond: 2, // TUNE [D51]
    bounty: {
      rifleman: 5, // TUNE
      smg: 5, // TUNE
      grenadier: 8, // TUNE
      gunner: 10, // TUNE
      sniper: 12, // TUNE
      scout: 6, // TUNE
      engineer: 8, // TUNE
      mortar: 12, // TUNE
      medic: 10, // TUNE
      shield: 10, // TUNE
      shotgun: 10, // TUNE
      bazooka: 12, // TUNE
      molotov: 8, // TUNE
      flamethrower: 12, // TUNE
      sidecar: 24, // TUNE
      truck: 60, // TUNE
      tank: 120, // TUNE
      turret: 20, // TUNE
      vehicle: 5, // TUNE
      mine: 2, // TUNE
    },
  },
};

/** Deep-merges partial overrides onto a tuning object (used by tests and the settings panel). */
export function withTuning(base: Tuning, overrides: DeepPartial<Tuning>): Tuning {
  return deepMerge(base, overrides) as Tuning;
}

/** `base` with `over` merged in, deeply (a fresh copy; `base` is untouched). */
export function mergeDeep<T>(base: T, over: DeepPartial<T> | undefined): T {
  return deepMerge(base, over) as T;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

function deepMerge(base: unknown, over: unknown): unknown {
  if (over === undefined) return structuredClone(base);
  if (typeof base !== 'object' || base === null || typeof over !== 'object' || over === null) {
    return over;
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) {
    out[k] = deepMerge((base as Record<string, unknown>)[k], v);
  }
  return out;
}

/**
 * (PHASE13-a) Map blocks ([D80]). Not part of the sim's `Tuning`: a block becomes a plain
 * `MapDef` before any sim starts, so these never change mid-battle.
 */
export const BLOCK_TUNING = {
  /** World units per painted cell; a 15-cell block is 960 units (about two rifle ranges). */
  cellSize: 64, // TUNE [Q48]
  /** Empty grass strip under a played block, where the player's spawns go. */
  stagingCells: 3, // TUNE
  /** Map edge walls around a played block. */
  borderThickness: 24, // TUNE
  /**
   * Buildings traced from real floor plans (`src/gen/floorplan.ts`). A little larger than life
   * (1 ft would be 13.4 units, `UNITS_PER_METER`): rooms sized for furniture are tight to fight in.
   */
  floorPlan: {
    unitsPerFoot: 16, // TUNE: 4 ft to a tile
    wallFeet: 1, // TUNE
    minDoorFeet: 4, // TUNE: narrower doors are widened to this
  },
  /**
   * (PHASE13-b) What things cost the enemy's budget ([D85], [D86]). Unit prices follow the
   * player's balance, but nothing is free for the enemy (the player's Rifleman is). Priority 0
   * is always free whatever it is.
   */
  threat: {
    role: {
      rifleman: 10, // TUNE
      smg: 10, // TUNE
      grenadier: 15, // TUNE
      gunner: 20, // TUNE
      sniper: 20, // TUNE
      scout: 8, // TUNE
      engineer: 12, // TUNE
      mortar: 18, // TUNE
      medic: 14, // TUNE
      shield: 15, // TUNE
      shotgun: 15, // TUNE
      bazooka: 20, // TUNE
      molotov: 15, // TUNE
      flamethrower: 20, // TUNE
      sidecar: 24, // TUNE
      truck: 60, // TUNE
      tank: 120, // TUNE
    },
    turret: 30, // TUNE
    mine: 3, // TUNE
    cover: {
      sandbags: 3, // TUNE
      crate: 3, // TUNE
      halfWall: 5, // TUNE
      fence: 1, // TUNE
      window: 0, // TUNE
      bunkerWindow: 0, // TUNE
      drum: 0, // TUNE: as dangerous to them as to us
      picketFence: 1, // TUNE
      tree: 0, // TUNE
      furniture: 0, // TUNE
    },
  },
  /** (PHASE13-b) A generated level: blocks across and up, and its enemy budget. */
  level: {
    /** (PHASE13) A level is about 10 blocks long and 2–3 wide (owner, 2026-11). */
    cols: 2, // TUNE
    rows: 10, // TUNE
    /** Default enemy budget per block of a random level ([D86]). */
    budgetPerBlock: 15, // TUNE [D131] (was 45)
    /** The top row gets (1 + ramp) × the bottom row's share: later is harder. */
    ramp: 2, // TUNE
  },
  /**
   * (PHASE13) Growing a board from both ends ([D102]): the enemy side's share of the turns
   * (0.5 = strict turns; lower keeps the base smaller and the open country bigger).
   */
  grow: {
    enemyShare: 0.34, // TUNE
    /** A cell nothing fits clears its neighbours and regrows them up to this many times… */
    repairsPerCell: 4, // TUNE
    /** …and at most this many repairs per cell of the board in all. */
    repairBudget: 2, // TUNE
  },
  /** (PHASE13-d, PHASE14) A random campaign across a world map ([D106], [D116]–[D126]). */
  campaign: {
    /** (PHASE23) A block set smaller than this gets a warning: too few to vary a world. */
    fewBlocks: 10, // TUNE
    /**
     * Enemy funds ([D119], [Q60]): a level's budget moves from its own toward its full budget
     * as campaign battle time adds up, reaching full after this many minutes.
     */
    minutesToFull: 30, // TUNE
    /** "Elite enemies" levels ([D121]): budget × this (capped at full). */
    eliteBudget: 1.5, // TUNE
    /** Levels tagged Income+ ([D121], [Q59]) per world. */
    incomeLevels: 3, // TUNE
    /** Base income per second each Income+ level taken adds for the rest of the campaign. */
    incomeBonus: 0.5, // TUNE
    /** Extra levels marked Elite at random (besides those holding big rewards), as a share. */
    eliteShare: 0.1, // TUNE
    /** (PHASE17) Tech points for taking a level ([D141]): base, + dead end, + elite. */
    /** Tech points a new campaign starts with. They buy nothing for now ([D230]). */
    techStart: 1, // TUNE
    techBase: 1, // TUNE
    techDeadEnd: 1, // TUNE
    techElite: 2, // TUNE (PHASE26: was 1; two more roles to unlock)
  },
  /** (PHASE13-d) Carving the world into levels by its terrain ([D107]–[D110], `gen/carve.ts`). */
  carve: {
    /** Each front (band of levels) is this many block rows deep, at random. */
    bandBlocks: [3, 6] as const, // TUNE [D127]: shorter levels (was 6–11)
    /** A level aims for this many blocks' worth of walkable ground ([D110]). */
    levelBlocks: 10, // TUNE [D127] (was 20)
    /** Less walkable ground than this joins a neighbouring level. */
    minLevelBlocks: 3, // TUNE
    /** A level with less ground than this merges into its neighbour ([D110]). */
    mergeBelowBlocks: 5, // TUNE
    /** A walled-off pocket joins a level up to this many tiles away. */
    orphanReach: 20, // TUNE
    /** Islands this big (tiles) get a bridge if one this long (tiles) reaches the mainland. */
    islandMinTiles: 80, // TUNE
    /** (PHASE17) Walled-in ground this big (tiles) gets a breach cut into it ([D143]). */
    pocketMinTiles: 60, // TUNE
    maxBridge: 12, // TUNE
    /** How far (blocks) a border may wander from its nominal line to find a narrow place. */
    borderSlack: 3, // TUNE
    /** Borders keep at least this many blocks apart. */
    minGap: 2, // TUNE
    /**
     * (PHASE16) Capture points at natural ingress points ([D130]): one every this many tiles
     * along the way from the entries, none within `ingressKeepAway` tiles of another, none
     * within `ingressEndMargin` tiles of the far end.
     */
    /**
     * (PHASE16, [D136]) Off: a level's only capture points are its exits (and island
     * outposts); blocks' own points and ingress points aren't made.
     */
    extraCapturePoints: false, // TUNE
    /** (PHASE16) A block holding an exit gets this much more of the level's budget ([D136]). */
    exitGuardWeight: 3, // TUNE
    /** (PHASE16) The nearest squad within this many units of an exit holds it ([D136]). */
    exitHoldRadius: 1500, // TUNE
    ingressEvery: 18, // TUNE: about 1.2 blocks
    ingressKeepAway: 10, // TUNE
    ingressEndMargin: 6, // TUNE
    /** Side-to-side splits move by up to ± half this many blocks at random. */
    splitJitter: 2, // TUNE
    /** Unwalkable spots (cover, walls, ponds) this close to a level count as inside it. */
    gapFill: 2, // TUNE
    /** Tiles of the neighbouring ground shown (and walkable) around a level's own ([D113]). */
    mapMargin: 8, // TUNE
    /** No enemies, turrets or mines start within this many tiles of an entry ([D114]). */
    safeEntry: 12, // TUNE
    /** A crossing narrower than this many tiles doesn't count. */
    minCrossing: 2, // TUNE
    /**
     * (PHASE23, [D171]) Blocks' entrance points: a level's ways in and out. Ground within this
     * many tiles of an entrance counts as "at" it: a seam there is a crossing.
     */
    entranceReach: 2, // TUNE
    /** Cutting a seam across walkable ground at an entrance costs this (open ground costs 1). */
    entranceCost: 0, // TUNE
    /** …and across walkable ground away from any entrance, this: seams avoid closed ground. */
    closedCost: 3, // TUNE
    /** An entrance must sit within this many tiles of its block's edge. */
    entranceEdgeTiles: 2, // TUNE
    /**
     * (PHASE23, [D175]) A level whose ways in and out are all within this many tiles of each
     * other joins a neighbour: crossing it would take seconds.
     */
    minWaySpread: 20, // TUNE
    /**
     * (PHASE23, [D175]) Two ways in or out of a level closer than this many tiles (they met at
     * one block's corner): only the one to the earlier level is kept.
     */
    minWayGap: 12, // TUNE
    /**
     * (PHASE23, [D172]) Blocks' own capture points are kept (all must be taken), but no two
     * closer than this many blocks: a seeded few go so there isn't one in every block.
     */
    captureSpacingBlocks: 2, // TUNE
    /**
     * (PHASE23, [D174]) …and none within this many tiles of a way in or out of a level (or the
     * HQ's flag): you don't spawn on top of one, and a level's flags spread through it.
     */
    captureFromWayTiles: 12, // TUNE
    /** Entries, exits and their flags keep this far from walls and water (world units). */
    wayClearance: 24, // TUNE: a soldier's radius and a nav cell; still fits a doorway
    /** Crossings between the same two levels within this many tiles are one. */
    mergeCrossings: 24, // TUNE
    /** Border line costs: per tile drawn, and per tile of straying from the nominal line. */
    stepCost: 0.05, // TUNE
    strayCost: 0.003, // TUNE
  },
  /** (PHASE13-c) The world map board ([D89]). */
  world: {
    /** About three levels side by side (several fronts to attack along). */
    cols: 8, // TUNE [D89]
    /** Six bands of levels: a campaign of 5–6 levels from the start to the base. */
    rows: 60, // TUNE
    /** Enemy budget per block in the first band and the last field band ([D86]). */
    budgetPerBlockFirst: 18, // TUNE [D131], [D136], [D137]: full-strength enemies again
    budgetPerBlockLast: 50, // TUNE [D131], [D136], [D137]
    /** The enemy base's band gets this much more per block. */
    baseBudgetBonus: 1.3, // TUNE
  },
} as const;

/** Campaign weather and its battle-clock effects on sight and hearing. */
export const WEATHER_TUNING = {
  fogChance: 0.32, // TUNE: share of newly launched campaign levels
  rainChance: 0.22, // TUNE
  thunderstormChance: 0.14, // TUNE
  rainAttenuationPerMeter: 0.019, // TUNE: lighter sight loss than fog
  snowChance: 0.14, // TUNE
  iceChance: 0.28, // TUNE: independent chance on clear or snowy levels
  snowAttenuationPerMeter: 0.011, // TUNE
  snowInitialDepth: 0.3, // TUNE
  snowFullSeconds: 45, // TUNE
  snowMaxSlowdown: 0.32, // TUNE
  iceSteering: 0.08, // TUNE: fraction of desired movement gained per tick
  rainHearing: 0.72, // TUNE: fraction of normal hearing range
  thunderHearing: 0.18, // TUNE: fraction of normal hearing range during the boom
  lightningSight: 1.55, // TUNE: visibility multiplier while the sky is lit
  lightningIntervalSeconds: 14, // TUNE: one strike per interval
  lightningJitterSeconds: 7, // TUNE: variation within an interval
  lightningFirstSeconds: 4, // TUNE: minimum wait before the first strike
  arenaOpeningStrikeSeconds: 1.5, // TUNE: showcase lightning in short arena fights
  lightningFlashSeconds: 0.65, // TUNE
  thunderMaskSeconds: 1.5, // TUNE
  bankSpacing: 460, // TUNE: world units
  bankRadius: 325, // TUNE: overlapping fog banks leave some clearer gaps
  driftRadius: 38, // TUNE: world units
  driftSeconds: 46, // TUNE: seconds per circuit
} as const;

export const GROUND_MIST_VISUAL_TUNING = {
  mineFarOpacity: 0.16, // TUNE: idle mines are faint before entering the chute
  mineVisibleAt: 230, // TUNE: fully visible well before trigger range
  mineFaintAt: 480, // TUNE: start to emerge as the player reaches the gate
} as const;

export const PROJECTILE_VISUAL_TUNING = {
  trailMs: 40, // TUNE
  trailMaxLength: 48, // TUNE world units
  pelletTrailMaxLength: 26, // TUNE
  trailSegmentLength: 12, // TUNE subdivision keeps fast rounds visibly tapered between ticks
  smokeMs: 90, // TUNE
  smokeMaxLength: 38, // TUNE
  minCorePixels: 2.4, // TUNE CSS pixels, independent of camera zoom/render resolution
  maxZoomCompensation: 3, // TUNE prevent oversized markers on very distant views
  historyTicks: 8, // TUNE bounded history covering the longest trail at 60 Hz
  snapDistance: 192, // TUNE discard jumps/teleports rather than drawing a line across the map
  grenadeShadowWidth: 12, // TUNE
  grenadeShadowHeightSpread: 0.1, // TUNE
} as const;

export const CAMPAIGN_AUTOPILOT = {
  // TUNE: leave enough time to see each screen and its automatic decision.
  mapMs: 1800,
  respawnMs: 1200,
  resultsMs: 3500,
  // TUNE: recovery limits in battle time, independent of pause and frame rate.
  stalledSeconds: 22,
  // [D303] Everything taken: it defends within this far of a flag, unless nobody anywhere has fired
  // for this long.
  guardRadius: meters(8),
  quietSeconds: 180,
  maxDeployments: 120,
  progressDistance: meters(0.75),
  safeEnemyDistance: meters(12),
  safeProjectileDistance: meters(4),
  safeDamageLookbackSeconds: 2,
  rallySpacing: meters(8),
  firstRallySpacing: meters(2.5),
  rolePriorLives: 2, // TUNE: smooth the first few role performance samples.
  roleExplorationWeight: 3,
  rolePerformanceFloor: 0.35,
  rolePerformanceCeiling: 4,
  roleKillCredit: 25,
  roleInteractionCredit: 25,
  roleSavingsCostMultiple: 3,
  // [D303] Each of the last `roleRepeatLives` soldiers of a class that costs money makes it this much less likely.
  roleRepeatLives: 4,
  roleRepeatWeight: 0.3,
  // A gun that can't reach across the ground here (looked at up to `roleOpenGround`) is picked less.
  roleOpenGround: meters(12),
  roleRangePower: 2,
  rallyArrival: meters(1),
  gunnerRallyArrival: meters(0.3),
  rallyCoverSearch: meters(3),
  rallySeconds: 3,
  rallyWithCompanySeconds: 1.25,
  supportSeconds: 7,
  catchUpDistance: meters(9),
  formationDistance: meters(2),
  infantryPace: 0.65,
  formationLeadPace: 0.4,
  shieldLeadPace: 0.65,
  // [D303] Resume rather than start over: after this many resumes in a row that died within
  // `quickDeathSeconds` for nothing, one new soldier.
  failedResumesBeforeFresh: 2,
  quickDeathSeconds: 8,
  // The later echo first; saving a friend counts as this many seconds later, full health as this many.
  resumeRescueSeconds: 15,
  resumeHealthSeconds: 5,
  // Health (share) against the danger there: this low, only with no danger near at all; otherwise it
  // needs this plus `resumeHpPerThreat` per foe its friends there don't make up for.
  resumeLowHp: 0.2,
  resumeHpPerThreat: 0.12,
  resumeHpCap: 0.7,
  resumeAllySupport: 0.5,
  // Backing each other up: a friend known to die within `rescueSeconds` that it can get to.
  rescueSeconds: 20,
  rescueSpeedShare: 0.6,
  rescueReach: meters(8),
  waitForFriendsSeconds: 4,
  // Facing `musterRatio` × our strength before any shooting, or `overwhelmedRatio` × at any time:
  // step out and bring another one, up to `musterMax` waiting. Foes seen lately count too.
  musterRatio: 3,
  overwhelmedRatio: 5,
  musterMemorySeconds: 8,
  musterAgainSeconds: 20,
  musterMax: 5,
  musterRadius: meters(10),
  musterQuietSeconds: 2,
  musterSlackSeconds: 8,
  // Not in a friend's footsteps: within `crowdRadius` of where one is about to walk, a route costs up
  // to this much more per metre (looking `crowdRouteSeconds` ahead), and a place to fight from is
  // worth up to this share less (`crowdSeconds` ahead).
  crowdRadius: meters(3),
  crowdRouteSeconds: 20,
  crowdRouteCost: 1,
  crowdSeconds: 5,
  crowdOpportunity: 0.6,
  // A way through something breakable counts as the seconds it takes to break, times this; never a
  // job longer than `breachMaxSeconds`. It breaks things from where at least this share of shots gets
  // to them, and with foes in sight only when it's quick.
  breachCost: 1,
  breachMaxSeconds: 45,
  breachClearShare: 0.3,
  breachReach: 0.6, // of the weapon's own reach: closer hits better
  breachUnderFireSeconds: 3,
  // Good trades: it goes where it puts a foe down for the least health, within `tradeRadius` (0: off),
  // if that saves `tradeGain` of its health and costs no more than `tradeMaxCost` of it.
  tradeRadius: meters(9),
  tradeClearShare: 0.5, // already this share of its shots gets to a foe: it stays and shoots
  tradeGain: 0.25,
  tradeMaxCost: 0.9,
  tradeFalloff: 0.75,
  tradeMovingHits: 0.5,
  tradeSlowTurnSeconds: 1.5,
  tradeMemorySeconds: 4,
  // Danger from a foe it knows is reloading or facing away drops by up to `quietRelief` at once: in
  // full when it needs `quietDelaySeconds` or more to shoot there again.
  quietRelief: 0.9, // 0: off
  quietDelaySeconds: 1,
  // Grenades and rockets go where they do the most: a grenade when it beats what the gun would do in
  // `ordnanceSeconds` by `ordnanceGain`, a rocket when it's worth `ordnanceMinDamage`. 0 seconds: off.
  ordnanceSeconds: 2,
  ordnanceGain: 0, // 0: whenever it's worth `ordnanceMinDamage` (waiting for a better one did worse)
  ordnanceMinDamage: 15,
  ordnanceFriend: 2, // hurting a friend counts this many times against it
  ordnanceCalm: 0.4, // ([D302]) a grenade at a foe that isn't under fire (it runs): this share of it
  ordnanceMoving: 0.4, // a foe on the move, or out of sight: this share of it
  approachThreatMargin: 1,
  // TUNE: a player has reinforcements and can take more risks than a finite enemy squad.
  fallbackHp: 0.25,
  regroupHp: 0.65,
  tactics: {
    retreatHpScale: 0.6,
    braveryScale: 2,
    courageScale: 2.5,
    allyOpportunityScale: 3,
    allyOpportunityBase: 0.25, // TUNE: player teammates attract allies even with zero authored aura.
    rushRatioScale: 0.65,
    fleeRatioScale: 2.5,
    healthyRetreatScoreScale: 0.45,
    preferredRangeScale: 0.75,
    shieldPreferredRange: 0.18,
    advanceScore: 1.05,
    shieldAdvanceScore: 1.45,
    shieldCourageScale: 2,
  },
  livesPerApproach: 3,
  stalledResumeCooldown: 4,
  idleAimDistance: meters(3),
  firingDistanceShares: [0.5, 0.8],
  firingSampleCount: 12,
  woundedFocus: 0.8,
};

export type AutopilotTuning = typeof CAMPAIGN_AUTOPILOT;

/** [D257] Walking between HQ areas: how close to an entrance starts the crossing, how far in you arrive. */
export const HQ_WALK = {
  triggerRadius: 48, // TUNE: world units
  arriveInset: 112, // TUNE: world units in from the edge
  /** A signpost this close to a road exit says where it goes. */
  signReach: meters(7), // TUNE
  /** [D260] A range's spawn sits this far in from its road's map edge (world units). */
  runInDepth: 160, // TUNE
  /** Half a 2-tile road: walking out anywhere across it leaves (world units). */
  roadHalfWidth: 72, // TUNE
} as const;

/** [D257] HQ NPCs (looks only): how fast they move and how often the range shooters fire. */
export const NPC_LIFE = {
  jogSpeed: meters(2.6), // TUNE: per second
  walkSpeed: meters(1.3), // TUNE: per second
  shotEveryMs: 1100, // TUNE
  shotShowMs: 70, // TUNE: how long the tracer shows
  size: meters(0.8), // TUNE: drawn across (a bit big, so the placeholder label reads)
} as const;

/** [D256] The HQ overview board. */
export const HQ_OVERVIEW = {
  /** Black border kept round the board, CSS px (the whole base always fits, like the campaign map). */
  margin: 16, // TUNE
} as const;

export const CAMPAIGN_CAMERA = {
  minFlightMs: 1700, // TUNE
  msPerDoubling: 440, // TUNE
  loadingProgress: 0.31, // TUNE how far the camera travels before the battle can render
  accelerationMs: 115, // TUNE
  registerMs: 320, // TUNE
  blendMs: 160, // TUNE fallback for views without a terrain projection
} as const;

/**
 * (PHASE25, [D210]–[D215]) How reinforcements arrive at an entrance: seats, gaps and how far
 * apart they land. An entrance's own settings (`SpawnPointDef.arrival`) override the defaults.
 * Distances are metres (`meters()`), times seconds.
 */
export const ARRIVAL = {
  truckSeats: 4, // TUNE [D212]
  boatSeats: 6, // TUNE [D212]
  gliderSeats: 28, // TUNE [D271]: a Horsa's
  gliderRank: 8, // TUNE [D271]: how many places by its door, two by two
  vehicleGapSeconds: 2, // TUNE [D211] default gap between trucks, boats and vehicles
  disembarkSeconds: 0.5, // TUNE [D211] default gap between soldiers getting off one ride
  parachuteRadiusM: 2.5, // TUNE [D213] default drop circle
  laneWidthM: 3, // TUNE [D213] default run-in / road / beach width
  soldierSpacingM: 1.1, // TUNE [D214] two arrivals are never closer than this
  vehicleSpacingM: 3.2, // TUNE [D214] between vehicles side by side
  boatSpacingM: 3.4, // TUNE [D214] between boats landing side by side
  truckSpacingM: 2.9, // TUNE [D214]
  stepOutM: 2.6, // TUNE with a drawn entry line: how far ahead of the stopped ride they land
  dropBackM: 2.5, // TUNE trucks and boats stop this far short of the spawn point
  pathLengthM: 12, // TUNE default entry line length when an entrance has none drawn
  departSeconds: 1.6, // TUNE cosmetic: an empty ride pulling away
} as const;

// TUNE: cosmetic entrance distances and timing within the deploy countdown.
export const ENTRANCE = {
  parachuteTouchdownFraction: 0.76,
  parachuteDiameter: 1.65,
  parachuteShadowOffset: 24,
  parachuteDrift: 15,
  truckUnloadFraction: 0.7,
  boatUnloadFraction: 0.65,
  boatLength: 240,
  truckJumpHeight: 14,
  truckLength: 220,
  gliderLength: 600, // [D271] about two thirds of a Horsa's 20 m
  gliderTouchdown: 0.8, // share of its way in the air; the rest it slides
  gliderHeight: 260, // how far off its shadow falls when it comes into view
  gliderZoom: 0.35, // and how much bigger it looks up there
  roadWidth: 120,
  vehicleArtScale: 2.25,
  passengerSpacing: 42,
} as const;

/** [D258] HQ chatter: NPCs say a line as you walk up to them. Render-only, never in the sim. */
export const HQ_CHATTER = {
  /** Come this close and they speak (once per approach). */
  sayRadius: meters(2.2), // TUNE
  /** Walk this far away and the next approach counts again. */
  rearmRadius: meters(3.4), // TUNE
  /** The same person waits this long before speaking again. */
  cooldownMs: 6000, // TUNE
  /** At least this long between any two lines (so a crowd doesn't all talk at once). */
  minGapMs: 700, // TUNE
  /** Standing this close to a station, they talk about it (`npcsay.station.<id>.*`). */
  stationNear: meters(3.2), // TUNE
} as const;
