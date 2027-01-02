/**
 * The renderer contract: a read-only, plain-data view of the world for one tick.
 * Renderers (Phaser today, maybe 3D later) draw ONLY from this plus the static MapDef.
 *
 * Changes should be additive.
 */
import type { BoatView } from './entities/boat';
import type { FlareView } from './world/flare';
import type { VariantId } from '../content/loadouts';
import type { Tick } from './core/time';
import type { BridgeState, SimEvent } from './events';
import type { CaptureStage, MountedGunKind, Rect } from './world/map';
import type { CoverArc } from './world/cover';
import type { SightSettings, SmokeView } from './world/concealment';
import type { FireView } from './world/fire-view';
import type { RoleId } from '../contracts/mission';

/** What the live soldier's stance and weapon icons show. */
export interface LoadoutView {
  /** Sprinting and climbing are shown as stances too, though they're not chosen. */
  stance: 'standing' | 'braced' | 'prone' | 'deployed' | 'climbing' | 'sprinting';
  /** Settling into a stance: 0..1 while it takes its moment; absent otherwise. */
  settling?: number;
  /** The stance icon is shown: the class has a stance of its own, or cover is in reach. */
  canStance: boolean;
  /** Cover is in reach to brace against (the stance icon's outline pulses). */
  coverNear: boolean;
  /** …and it works now (not mid-climb, not driving). */
  stanceEnabled: boolean;
  /** The weapon in hand (a silhouette each). `cannon`: the tank's turret. */
  weapon:
    | 'rifle'
    | 'smg'
    | 'mg'
    | 'pistol'
    | 'sniper'
    | 'shotgun'
    | 'grenade'
    | 'rocket'
    | 'cannon'
    | 'sandbags'
    | 'mortar'
    | 'molotov'
    | 'flame';
  /** Time left until it can fire again, 0..1 (1 = just fired); absent when ready. */
  cooldown?: number;
  /** Rounds in the magazine and its size; absent: this weapon has none. */
  rounds?: { left: number; size: number };
  /** Reloading the magazine: 0..1; absent otherwise. */
  reloading?: number;
  /** Carries frag grenades: 0 ready … 1 just thrown. */
  frag?: number;
  /** Carries Molotovs: the same. */
  molotov?: number;
  /** The gun in hand is this variant (its name). */
  variant?: VariantId | 'lightCannon';
  /** Swapping weapons: 0..1; absent otherwise. */
  swapping?: number;
  /** The weapon button swaps guns (a Sniper's), or an Engineer's gun and sandbags. */
  canSwap: boolean;
  /** What a swap would put in hand. */
  other?: LoadoutView['weapon'];
  /** Which of the two is in hand: 1 the main weapon, 2 the other (keys 1 and 2). */
  slot?: 1 | 2;
  /** The stance's aim bonus applies right now (the silhouette and reticle turn cyan). */
  bonus: boolean;
}

/** 'enemy': an AI-driven soldier of the other team. */
export type SoldierRole = 'live' | 'echo' | 'static' | 'interrupted' | 'enemy';

export interface SoldierView {
  kind: 'soldier';
  id: string;
  ordinal: number;
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Terrain- and activity-adjusted visibility. 1 is normal. */
  visibility?: number;
  /** Last movement on ice, for continuing from a battle tape. */
  iceStep?: { x: number; y: number };
  /** Ground-mark cadence when continuing from a battle tape. */
  groundStride?: number;
  /** The bar over his head while he climbs (a ladder, a ledge, cover), 0..1. */
  climb?: number;
  /** Going over something: how far (0..1) and which way. */
  over?: { at: number; angle: number };
  role: SoldierRole;
  teammate?: boolean;
  /** In a lead-in: unkillable, shown with a shield ring. */
  leadIn: boolean;
  /** Dead soldiers only: what killed them ('turret', 'mine', 'vehicle', 'bridgeCollapse'). */
  deathCause?: string;
  /** Presentation only: corpse falls along this direction, away from the lethal hit. */
  deathDirection?: number;
  /** Killed by a headshot. */
  deathCritical?: true;
  deathTick?: Tick;
  blastRemains?: {
    tick: Tick;
    direction: number;
    force?: number;
    severity?: 1 | 2 | 3;
    havoc?: number;
  };
  /** Role; absent = 'rifleman'. */
  roleId?: RoleId;
  /**
   * AI soldiers only: how worked up it is, 1 uneasy / 2 contact / 3 alarm; absent when
   * calm. Drives the "?" / "!" and the chatter.
   */
  alert?: 1 | 2 | 3;
  /** Getting an alarm flare out: 0 … 1 (it fires). */
  flareDraw?: number;
  /** A Medic's aura is healing it right now (a faint ring and pluses). */
  healing?: boolean;
  /** On fire, 0..1; absent: not. */
  burning?: number;
  /** Lying down, or on the way there (any soldier; presentation only). */
  prone?: true;
  /** How far down he is, 0..1 (absent: standing), and leaning into a sprint: see `headOf`. */
  down?: number;
  leaning?: true;
  /** Any soldier, for his pose: braced on cover, or a Machine Gunner set up. */
  kneeling?: true;
  /** His own gun is put away for the sidearm (any soldier; presentation only). */
  sidearm?: true;
  /** Changing magazines: 0..1 (any soldier but an echo, whose reload is only an event). */
  reloading?: number;
  /** Grenadier winding up a throw: 0..1 of the ring. */
  windup?: number;
  /** While winding up: the aimed throw distance (where the ring's throw would land). */
  windupAim?: number;
  /** Live soldier only: current ± aim spread, radians (the reticle's size). */
  aimSpread?: number;
  /**
   * Live soldier: the weapon in hand now (a Sniper's pistol or rifle). The
   * camera looks further ahead with the rifle up; auto-aim uses its reach.
   */
  gun?: 'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun' | 'rocket' | 'shell' | 'flame';
  /** Live gun's full-damage reach in its current direction, including stance and cover. */
  maxDamageRange?: number;
  /** A vehicle's turret angle (its `facing` is the hull). */
  turret?: number;
  /** Live Machine Gunner: mount progress 0..1 while braced on cover. */
  mount?: number;
  /** Live Machine Gunner: mounted and aiming across the cover (the bonus applies). */
  mounted?: boolean;
  /** Live soldier, any class: braced on cover (aim bonus, looks further). */
  braced?: boolean;
  /**
   * Live soldier: settled into a stance (any: braced, prone, deployed). The camera
   * looks further and a scope zooms.
   */
  steady?: boolean;
  /** Live soldier braced on cover: the direction across it, to aim and look that way. */
  braceAim?: number;
  /** Live soldier: the stance and weapon icons. */
  loadout?: LoadoutView;
  /** On a mounted gun: which, where it stands, and how near and far it reaches. */
  mountedGun?: { id: string; kind: MountedGunKind; x: number; y: number; min: number; max: number };
  /** Live soldier with a mortar up: where it stands, and how near and far its shells land. */
  lob?: { x: number; y: number; min: number; max: number };
  /** Live soldier: a gun to take (`on`) or let go of, and where to say so. */
  gunInReach?: { x: number; y: number; on: boolean };
  /** Live soldier with a set-up gun: the arc it covers (centre, half width). */
  arc?: { center: number; half: number };
}

/** A grenade in flight. */
/** A rocket in flight. */
export interface RocketView {
  kind: 'rocket';
  id: string;
  x: number;
  y: number;
  angle: number;
  /** Presentation only: owner and allegiance for projectile readability. */
  by?: string;
  hostile?: boolean;
  /** Presentation metadata for the tank shell that shares the rocket simulation. */
  shell?: boolean;
}

export interface GrenadeView {
  kind: 'grenade';
  id: string;
  x: number;
  y: number;
  /** Height above the ground (draw higher = bigger, shadow offset). */
  z: number;
  /** 0 at the throw … 1 when it explodes. */
  fuse: number;
  /** A Molotov, its rag alight. */
  molotov?: true;
}

export type TurretState = 'idle' | 'tracking' | 'windup' | 'destroyed';
export interface TurretView {
  kind: 'turret';
  id: string;
  x: number;
  y: number;
  aim: number;
  state: TurretState;
  hp: number;
  maxHp: number;
  range: number;
  /** While state is 'windup': 0 at wind-up start … 1 when it fires. */
  windup?: number;
  /** The soldier it is tracking / winding up on, if any. */
  targetId?: string;
}

/** A gun anyone can man. */
export interface MountedGunView {
  id: string;
  gun: MountedGunKind;
  x: number;
  y: number;
  aim: number;
  wrecked: boolean;
  /** Somebody mans it. */
  manned: boolean;
  /** 0 cold to 1 red hot; `hot`: it has to cool down first. */
  heat: number;
  hot: boolean;
}

export type MineState = 'idle' | 'armed' | 'detonated';
export interface MineView {
  kind: 'mine';
  id: string;
  x: number;
  y: number;
  state: MineState;
  triggerRadius: number;
  blastRadius: number;
  /** Body radius (what a shot must hit to set it off). */
  radius?: number;
  /** Hidden from us: not drawn, not aimed at. */
  hidden?: boolean;
}

export interface VehicleView {
  kind: 'vehicle';
  id: string;
  /** Center position. */
  x: number;
  y: number;
  /** World-axis extents (not rotated): a horizontal lane's car has w = its length. */
  w: number;
  h: number;
  heading: number;
  /** 'stopped': halted in traffic behind a wreck; solid and harmless, can still be shot. */
  state: 'moving' | 'wreck' | 'stopped';
  hp: number;
  maxHp: number;
}

/** Gate and bridge x/y are the TOP-LEFT corner of their rect (like `Rect`). */
export interface GateView {
  kind: 'gate';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  open: boolean;
}

export interface LeverView {
  kind: 'lever';
  id: string;
  x: number;
  y: number;
  on: boolean;
  targetId: string;
}

export interface BridgeView {
  kind: 'bridge';
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  state: BridgeState;
  /** 0 = fully down (walkable) … 1 = fully up (impassable). */
  raised: number;
  /** Drawbridge (lever-operated) or destructible (shoot its charge). */
  bridgeKind?: 'draw' | 'destructible';
  /** Direction of travel across the bridge. */
  axis?: 'x' | 'y';
  /** Destructible bridges: the explosive charge to shoot (absent once blown). */
  charge?: { x: number; y: number; radius: number; hp: number; maxHp: number };
}

export interface ObjectiveView {
  kind: 'objective';
  id: string;
  x: number;
  y: number;
  radius: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  /** A practice target: not part of the win. */
  target?: true;
  /** …drawn as a bunker. */
  bunker?: true;
  /** (HQ range) 0…1 while a regenerating target refills. */
  regen?: number;
}

/** A capture point; a flag objective if `objective`. */
export interface CapturePointView {
  kind: 'capturePoint';
  id: string;
  /** Display name key (strings.ts). */
  nameKey: string;
  x: number;
  y: number;
  radius: number;
  stage: CaptureStage;
  /** 0..1 through the current stage (0 once ours). */
  progress: number;
  /** Soldiers in the circle counting toward the capture, id-sorted. */
  contributors: string[];
  /** Flag objective: capturing it is (part of) the mission. */
  objective: boolean;
  /** Forward spawn points this point opens once ours. */
  spawnPointIds: string[];
}

export type EntityView =
  | SoldierView
  | TurretView
  | MineView
  | VehicleView
  | GateView
  | LeverView
  | BridgeView
  | ObjectiveView
  | CapturePointView;

export interface WorldView {
  tick: Tick;
  soldiers: SoldierView[];
  smoke?: SmokeView[];
  /** What the clock counts down to (a strings.ts key), and whether it stands still. */
  countdown?: { key: string; ticks: Tick; paused: boolean };
  /** Gunboats, and their wrecks. */
  boats?: BoatView[];
  /** Alarm flares in the air. */
  flares?: FlareView[];
  /** What's burning, and what has burnt away. Absent: nothing ever did. */
  fire?: FireView;
  /** Same sight settings used by the simulation, for views without access to tuning. */
  sight?: SightSettings;
  turrets: TurretView[];
  /** Absent on a map without any. */
  mountedGuns?: MountedGunView[];
  mines: MineView[];
  vehicles: VehicleView[];
  gates: GateView[];
  levers: LeverView[];
  bridges: BridgeView[];
  objectives: ObjectiveView[];
  capturePoints: CapturePointView[];
  /** Enemies who must die to win (`SquadDef.objective`), those on the map so far. */
  targets?: { id: string; vehicle: boolean; dead: boolean }[];
  /** Grenades in flight. */
  grenades?: GrenadeView[];
  /** Optional so older fixtures still type-check. */
  rockets?: RocketView[];
  /** Sandbag walls built by Engineers, in build order. */
  builtCover?: { id: string; rect: Rect }[];
  /** Bullets in flight. */
  bullets?: {
    id: string;
    x: number;
    y: number;
    angle: number;
    hostile: boolean;
    /** Presentation only: distinguish the current soldier's fire from echoes. */
    by?: string;
    weapon?: string;
  }[];
  /**
   * Burning fuel in the air: `flown` is how far along its flight it is (0..1); `splash`
   * is a broken Molotov's (it arcs), the rest a Flamethrower's stream. Absent: none.
   */
  fireGlobs?: { id: string; x: number; y: number; flown: number; splash?: true }[];
  /** Ids of destroyed cover pieces. */
  coverDestroyed?: string[];
  /**
   * The live soldier's cover indicator: one arc per cover piece or wall close by,
   * pointing at it, darker for better cover. Only the live soldier gets these.
   */
  coverArcs?: CoverArc[];
  /** Events emitted during the most recent tick. */
  events: SimEvent[];
  missionComplete: { tick: Tick; by?: string } | null;
}
