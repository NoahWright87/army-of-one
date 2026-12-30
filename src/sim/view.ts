/**
 * The renderer contract: a read-only, plain-data view of the world for one tick.
 * Renderers (Phaser today, maybe 3D later) draw ONLY from this plus the static MapDef.
 *
 * PHASE01 implements soldiers. The other entity views are defined now so PHASE02-b can render
 * them while PHASE02-a implements them. Changes should be additive.
 */
import type { BoatView } from './entities/boat';
import type { FlareView } from './world/flare';
import type { VariantId } from '../content/loadouts';
import type { Tick } from './core/time';
import type { BridgeState, SimEvent } from './events';
import type { CaptureStage, Rect } from './world/map';
import type { CoverArc } from './world/cover';
import type { SightSettings, SmokeView } from './world/concealment';
import type { FireView } from './world/fire-view';
import type { RoleId } from '../contracts/mission';

/** (PHASE20) What the live soldier's stance and weapon icons show ([D160]). */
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
  /** (PHASE27) Rounds in the magazine and its size; absent: this weapon has none. */
  rounds?: { left: number; size: number };
  /** (PHASE27) Reloading the magazine: 0..1; absent otherwise. */
  reloading?: number;
  /** (PHASE27) Carries frag grenades: 0 ready … 1 just thrown. */
  frag?: number;
  /** ([D234]) Carries Molotovs: the same. */
  molotov?: number;
  /** ([D233]) The gun in hand is this variant (its name). */
  variant?: VariantId | 'lightCannon';
  /** Swapping weapons: 0..1; absent otherwise. */
  swapping?: number;
  /** The weapon button swaps guns (a Sniper's), or an Engineer's gun and sandbags. */
  canSwap: boolean;
  /** ([D260]) What a swap would put in hand. */
  other?: LoadoutView['weapon'];
  /** ([D260]) Which of the two is in hand: 1 the main weapon, 2 the other (keys 1 and 2). */
  slot?: 1 | 2;
  /** The stance's aim bonus applies right now (the silhouette and reticle turn cyan). */
  bonus: boolean;
}

/** (07-d) 'enemy': an AI-driven soldier of the other team ([D44]). */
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
  /** Progress along the current ladder, 0..1. */
  climb?: number;
  role: SoldierRole;
  teammate?: boolean;
  /** In a lead-in ([D5]): unkillable, shown with a shield ring. */
  leadIn: boolean;
  /** (02-a) Dead soldiers only: what killed them ('turret', 'mine', 'vehicle', 'bridgeCollapse'). */
  deathCause?: string;
  /** Presentation only: corpse falls along this direction, away from the lethal hit. */
  deathDirection?: number;
  /** ([D308]) Killed by a headshot. */
  deathCritical?: true;
  deathTick?: Tick;
  blastRemains?: {
    tick: Tick;
    direction: number;
    force?: number;
    severity?: 1 | 2 | 3;
    havoc?: number;
  };
  /** (07-c) Role ([D36]); absent = 'rifleman'. */
  roleId?: RoleId;
  /**
   * (PHASE21) AI soldiers only: how worked up it is, 1 uneasy / 2 contact / 3 alarm; absent when
   * calm ([D161]). Drives the "?" / "!" and the chatter.
   */
  alert?: 1 | 2 | 3;
  /** ([D294]) Getting an alarm flare out: 0 … 1 (it fires). */
  flareDraw?: number;
  /** (PHASE24, [D185]) A Medic's aura is healing it right now (a faint ring and pluses). */
  healing?: boolean;
  /** (PHASE26) On fire, 0..1; absent: not. */
  burning?: number;
  /** Lying down, or on the way there (any soldier; presentation only). */
  prone?: true;
  /** ([D313]) How far down he is, 0..1 (absent: standing), and leaning into a sprint: see `headOf`. */
  down?: number;
  leaning?: true;
  /** (PHASE28) Any soldier, for his pose: braced on cover, or a Machine Gunner set up. */
  kneeling?: true;
  /** His own gun is put away for the sidearm (any soldier; presentation only). */
  sidearm?: true;
  /** Changing magazines: 0..1 (any soldier but an echo, whose reload is only an event). */
  reloading?: number;
  /** (07-c) Grenadier winding up a throw: 0..1 of the ring ([D37]). */
  windup?: number;
  /** (07-c) While winding up: the aimed throw distance (where the ring's throw would land). */
  windupAim?: number;
  /** (07-c) Live soldier only: current ± aim spread, radians (the reticle's size, [D39]). */
  aimSpread?: number;
  /**
   * (PHASE12-a) Live soldier: the weapon in hand now (a Sniper's pistol or rifle, [D59]). The
   * camera looks further ahead with the rifle up; auto-aim uses its reach.
   */
  gun?: 'rifle' | 'smg' | 'mg' | 'pistol' | 'sniper' | 'shotgun' | 'rocket' | 'shell' | 'flame';
  /** Live gun's full-damage reach in its current direction, including stance and cover. */
  maxDamageRange?: number;
  /** (PHASE12-b) A vehicle's turret angle (its `facing` is the hull) ([D63]). */
  turret?: number;
  /** (07-c) Live Machine Gunner: mount progress 0..1 while braced on cover ([D40]). */
  mount?: number;
  /** (07-c) Live Machine Gunner: mounted and aiming across the cover (the bonus applies). */
  mounted?: boolean;
  /** (PHASE18) Live soldier, any class: braced on cover (aim bonus, looks further, [D158]). */
  braced?: boolean;
  /**
   * (PHASE20) Live soldier: settled into a stance (any: braced, prone, deployed). The camera
   * looks further and a scope zooms ([D160]).
   */
  steady?: boolean;
  /** (PHASE20) Live soldier braced on cover: the direction across it, to aim and look that way. */
  braceAim?: number;
  /** (PHASE20) Live soldier: the stance and weapon icons ([D160]). */
  loadout?: LoadoutView;
  /** (2026-12, [D198]) Live soldier with a set-up gun: the arc it covers (centre, half width). */
  arc?: { center: number; half: number };
}

/** (07-c) A grenade in flight ([D37]). */
/** (PHASE12-a) A rocket in flight ([D62]). */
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
  /** (PHASE26) A Molotov, its rag alight. */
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
  /** (02-a) While state is 'windup': 0 at wind-up start … 1 when it fires. */
  windup?: number;
  /** (02-a) The soldier it is tracking / winding up on, if any. */
  targetId?: string;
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
  /** (02-a) Body radius (what a shot must hit to set it off). */
  radius?: number;
  /** (PHASE24, [D183]) Hidden from us: not drawn, not aimed at. */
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
  /** (02-a) 'stopped': halted in traffic behind a wreck; solid and harmless, can still be shot. */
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
  /** (02-a) Drawbridge (lever-operated) or destructible (shoot its charge). */
  bridgeKind?: 'draw' | 'destructible';
  /** (02-a) Direction of travel across the bridge. */
  axis?: 'x' | 'y';
  /** (02-a) Destructible bridges: the explosive charge to shoot (absent once blown). */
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
  /** (PHASE18) A practice target: not part of the win. */
  target?: true;
  /** …drawn as a bunker. */
  bunker?: true;
  /** (HQ range) 0…1 while a regenerating target refills. */
  regen?: number;
}

/** (05-a) A capture point ([D10]–[D12]); a flag objective if `objective` ([D17]). */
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
  /** ([D296]) What the clock counts down to (a strings.ts key), and whether it stands still. */
  countdown?: { key: string; ticks: Tick; paused: boolean };
  /** ([D295]) Gunboats, and their wrecks. */
  boats?: BoatView[];
  /** ([D294]) Alarm flares in the air. */
  flares?: FlareView[];
  /** (PHASE26) What's burning, and what has burnt away. Absent: nothing ever did. */
  fire?: FireView;
  /** Same sight settings used by the simulation, for views without access to tuning. */
  sight?: SightSettings;
  turrets: TurretView[];
  mines: MineView[];
  vehicles: VehicleView[];
  gates: GateView[];
  levers: LeverView[];
  bridges: BridgeView[];
  objectives: ObjectiveView[];
  /** (05-a) */
  capturePoints: CapturePointView[];
  /** ([D272]) Enemies who must die to win (`SquadDef.objective`), those on the map so far. */
  targets?: { id: string; vehicle: boolean; dead: boolean }[];
  /** (07-c) Grenades in flight. */
  grenades?: GrenadeView[];
  /** (PHASE12-a) Optional so older fixtures still type-check. */
  rockets?: RocketView[];
  /** (PHASE24, [D183]) Sandbag walls built by Engineers, in build order. */
  builtCover?: { id: string; rect: Rect }[];
  /** (PHASE17) Bullets in flight ([D145]). */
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
   * (PHASE26) Burning fuel in the air: `flown` is how far along its flight it is (0..1); `splash`
   * is a broken Molotov's (it arcs), the rest a Flamethrower's stream. Absent: none.
   */
  fireGlobs?: { id: string; x: number; y: number; flown: number; splash?: true }[];
  /** (PHASE12-b) Ids of destroyed cover pieces ([Q40]). */
  coverDestroyed?: string[];
  /**
   * (07-c) The live soldier's cover indicator ([D34]): one arc per cover piece or wall close by,
   * pointing at it, darker for better cover. Only the live soldier gets these.
   */
  coverArcs?: CoverArc[];
  /** Events emitted during the most recent tick. */
  events: SimEvent[];
  missionComplete: { tick: Tick; by?: string } | null;
}
