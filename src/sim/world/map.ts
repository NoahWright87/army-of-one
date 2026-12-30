import type { HeightGrid } from './height-map';
import type { PropKey } from '../../content/props';
import type { Tick } from '../core/time';
import type { Vec2 } from '../core/vec';
import type { ClassId, RoleId, RosterKey } from '../../contracts/mission';
import type { ImageKey } from '../../content/assets';
import type { Tuning } from '../../content/tuning';

/** Axis-aligned rectangle; (x, y) is the top-left corner. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SpawnPointId = string;

export interface SpawnPointDef {
  id: SpawnPointId;
  /** Key into src/content/strings.ts for the display name. */
  nameKey: string;
  position: Vec2;
  /** Initial facing in radians. */
  facing: number;
  /**
   * 'initial' points open at tick 0 ([D8]). (05-a) 'capture' points belong to a capture point
   * (`capturePointId`) and are open only while that point is ours ([D8], [D26]).
   */
  kind: 'initial' | 'capture';
  /** (05-a) kind 'capture' only: the capture point that opens this spawn point. */
  capturePointId?: string;
  /** Enemy entrances omit player deployment markers. */
  team?: 'enemy';
  /** Authored transport route. Its final waypoint is the vehicle's drop-off. */
  transport?: { kind: 'truck' | 'boat'; path: Vec2[]; gateId?: string };
  /**
   * (PHASE25, [D210]) How reinforcements arrive here. Absent: `transport` if set (road for a
   * truck, beach for a boat), else a parachute drop. See `arrivalOf`.
   */
  arrival?: SpawnArrival;
}

/** (PHASE25, [D210]) The ways in: parachute, on foot (vehicles drive), road (truck), beach (boat);
 * ([D271]) glider: many seats, foot soldiers only, and it stays where it slides to a stop.
 */
export type ArrivalKind = 'parachute' | 'run' | 'road' | 'beach' | 'glider';

/** (PHASE25) An entrance's arrival settings. Times in seconds, lengths in world units. */
export interface SpawnArrival {
  kind: ArrivalKind;
  /**
   * The entry line, from where they come from to where it ends (not including the spawn point
   * itself): trucks and boats drive it and stop at its last point; run-ins follow it, then on to
   * the spawn. May start off the map. Absent: a straight line in from behind the spawn's facing
   * (rides stop just short of the spawn).
   */
  path?: Vec2[];
  /** Drop circle radius (parachute) or lane width (the rest). Absent: `ARRIVAL` defaults. */
  width?: number;
  /** Gap between new soldiers for parachutes and run-ins. Absent: `tuning.spawn.intervalSeconds`. */
  intervalSeconds?: number;
  /** ([D270]) No vehicles come this way. */
  onFoot?: true;
  /** [D211] Gap between rides (trucks, boats, vehicles driving in). */
  vehicleGapSeconds?: number;
  /** [D211] Gap between soldiers getting off one ride. */
  disembarkSeconds?: number;
}

/** (05-a) Capture stages ([D11]): lower the enemy flag → neutral; raise ours → ours. */
export type CaptureStage = 'enemy' | 'neutral' | 'ours';

/**
 * (05-a) A Battlefield 2-style capture point ([D10]–[D12]). Stats come from `tuning.capture`.
 * A spawn point of kind 'capture' with `capturePointId` = this id makes it a forward spawn.
 */
export interface CapturePointDef {
  id: string;
  /** Key into src/content/strings.ts for the display name. */
  nameKey: string;
  position: Vec2;
  /** Destroying every listed turret secures this point. */
  antiAirTurrets?: readonly string[];
  /** Overrides `tuning.capture.radius`. */
  radius?: number;
  /** Default 'enemy'. */
  initialStage?: CaptureStage; // (PHASE17) 'ours': an entry you hold ([D139])
  /**
   * Flag objective ([D17]): this point reaching 'ours' is a mission objective. The mission
   * completes once every objective (destroy targets and flag points) is done.
   */
  objective?: boolean;
  /**
   * (PHASE16) Objective flags with the same group count together: the mission needs
   * `map.objectiveGroups[group]` of them, not all ([D129]). Absent = this flag is needed.
   */
  group?: string;
  /**
   * (PHASE11) Extra income per second of battle time while this point is ours ([D51]).
   * Default `tuning.economy.captureIncomePerSecond`.
   */
  income?: number;
}

/** A fixed gun emplacement ([D15]). Stats come from `tuning.turret`. */
export interface TurretDef {
  id: string;
  position: Vec2;
  /** Initial aim, radians. */
  facing: number;
}

/** A proximity mine ([D15]). Stats come from `tuning.mine`. */
export interface MineDef {
  id: string;
  position: Vec2;
  /** This detonation leaves a temporary smoke cloud. */
  smoke?: boolean;
}

/**
 * A frogger-style traffic lane ([D15]). Vehicles spawn at `from` on a fixed schedule from tick 0,
 * drive to `to` at constant speed, and are removed past `to`. Lanes must be axis-aligned
 * (from/to share x or y). Put the ends off-map or inside walls so vehicles appear/vanish unseen.
 */
export interface TrafficLaneDef {
  id: string;
  from: Vec2;
  to: Vec2;
  /** Overrides `tuning.vehicle.speed`. */
  speed?: number;
  /** Overrides `tuning.vehicle.intervalSeconds`. */
  intervalSeconds?: number;
  /** First spawn time; later spawns follow every interval. Default 0. */
  offsetSeconds?: number;
}

/** A gate ([D16]): blocks movement and shots while closed. Toggled by a lever. */
export interface GateDef {
  id: string;
  rect: Rect;
  initiallyOpen: boolean;
}

/**
 * A bridge over water/chasm ([D16]). The author leaves a gap in `water` exactly where `rect` is;
 * the bridge rect itself is walkable only while the bridge is down.
 * - 'draw': raised/lowered by a lever; takes `tuning.bridge.raiseSeconds`.
 * - 'destructible': starts down; shooting its `charge` blows it up for good.
 */
export interface BridgeDef {
  id: string;
  rect: Rect;
  /** Direction of travel across the bridge; soldiers are pushed off toward its nearer end. */
  axis: 'x' | 'y';
  kind: 'draw' | 'destructible';
  /** Drawbridges only. Default false (down). */
  initiallyUp?: boolean;
  /** Destructible bridges only: where the explosive charge sits. */
  charge?: Vec2;
}

/** Interactable switch. Toggles a gate, or raises/lowers a drawbridge. */
export interface LeverDef {
  id: string;
  position: Vec2;
  targetId: string;
}

/** Destructible mission target ([D17]). */
export interface ObjectiveDef {
  id: string;
  position: Vec2;
  /** Overrides `tuning.objective.radius`. */
  radius?: number;
  /** Overrides `tuning.objective.maxHp`. */
  maxHp?: number;
  /** ([D255]) Drawn as this prop (a gun to blow up), its front toward `facing` (radians). */
  prop?: PropKey;
  facing?: number;
  /**
   * (PHASE18) A practice target (basic training): shot down like an objective, but never part
   * of winning the mission. Drawn as a target.
   */
  target?: true;
  /** A target drawn as a bunker. */
  bunker?: true;
  /** Share of each hit it stops, less the weapon's pierce (`tuning.armor.pierce`). Default 0. */
  armor?: number;
  /**
   * (HQ range) A practice target that comes back: after `tuning.objective.regen.waitSeconds`
   * without damage it refills over `fillSeconds`, then stands at full health again.
   */
  regen?: true;
}

/**
 * Something the drill sergeant does at a place on the map: placed and worded in the scenario
 * editor, run by `src/app/course.ts`. The sim never reads it.
 */
export interface CourseCue {
  id: string;
  rect: Rect;
  /**
   * enter: you walk in; stay: you've been in there `seconds` (again and again, once `of` is done, if given); hurt: you're
   * wounded in there; die: you die in there; respawn: picking where to go back in after a life that
   * ended in there; saved: the same, when a soldier you lost lives after all (`as`: when one of that
   * class can be picked up again, lost or not): he points at them; brace: you've set up (braced, lying or deployed) in there;
   * echoSet: an earlier soldier of yours (`as`: of that class) is set up in there, wherever you are; event: the flag, gate, target, cover or squad `of` is taken, opens, is destroyed or dies; spray: you
   * fire without bracing in there (once `of` is done, if given), at most every `seconds`; shoot: the
   * same, however you fire. Both work through `say` as you keep at it, then stay on the later lines. throw: you throw something in there; empty:
   * your gun runs dry in there. prone: you're lying down in there (again and again, every `seconds`, like shoot).
   */
  on: CueMoment;
  /**
   * `event`: what happens. Any other: not before this has. Several: all of them. Another cue: he's
   * said that one (an `echoSet`: they're set up now).
   */
  of?: string | string[];
  seconds?: number;
  /** One speech bubble each, in order (a `stay` cue says one a time, in turn). Speech markup. */
  say: string[];
  /** Says one of the lines, picked at random, instead of all of them. */
  one?: true;
  /** Who says it: an NPC on the map (default: the drill sergeant). */
  by?: string;
  /** Nothing more to say once this flag is taken, gate open, target down, cover gone or squad dead (several: all). */
  until?: string | string[];
  /** Where he runs to and waits. */
  stand?: Vec2;
  /** Chevrons on the floor from the middle of the area to where he stands. */
  arrows?: 'walk' | 'sprint';
  /** Controls painted on the floor in the middle of the area. */
  paint?:
    'move' | 'sprint' | 'fire' | 'brace' | 'grenade' | 'molotov' | 'reload' | 'swap' | 'stepOut';
  /** Shows this flag, gate or target through the fog, from when he gets to this until it's done. */
  light?: string;
  /** `die`, `respawn` and `saved` (which counts your deaths there): only from this time it happens (counting from 1) up to that one. */
  from?: number;
  to?: number;
  /** Only for a soldier of this class. */
  as?: ClassId;
  /** Not for a soldier of this class. */
  not?: ClassId;
  /** `saved`: whoever's last life ended where this other cue is, each time. */
  who?: string;
  /** Unlocks this class (its starter kit) and suggests it at the next respawn (`die`: every time). */
  offer?: ClassId;
}
export type CueMoment =
  | 'enter'
  | 'stay'
  | 'hurt'
  | 'die'
  | 'respawn'
  | 'saved'
  | 'brace'
  | 'prone'
  | 'echoSet'
  | 'event'
  | 'spray'
  | 'shoot'
  | 'throw'
  | 'empty';

/**
 * (07-c) A piece of partial cover ([D32]): blocks movement like a wall, but only stops a share of
 * shots. `material` picks the numbers from `tuning.cover.materials`; `bullet` / `lobbed` override
 * them (0..1: the share of straight shots / lobbed objects it stops). Solid walls stay in `walls`.
 */
export interface CoverDef {
  id: string;
  rect: Rect;
  material: CoverMaterial;
  bullet?: number;
  lobbed?: number;
  /** ([D255]) How much it takes to break it (default: its material's). */
  hp?: number;
  /**
   * ([D270]) Drums only: an engineer's charge. Breaks what a drum breaks, but there's no burning
   * fuel after it and it's easier on whoever stands by (`tuning.fire.drum.chargeDamage`).
   */
  charge?: true;
  /** Restrict firing over this cover and bracing to the protected side. */
  fireOverFrom?: Rect;
  /** ([D251]) What it is, drawn instead of its material; `facing`: its front, in degrees. */
  prop?: PropKey;
  facing?: number;
}

export interface PropPicture {
  prop: PropKey;
  rect: Rect;
  /** Where its front points, degrees clockwise from east. */
  facing: number;
}

export type CoverMaterial =
  | 'fence'
  | 'sandbags'
  | 'halfWall'
  | 'window'
  | 'bunkerWindow'
  | 'crate'
  /** (PHASE26, [D226]) Oil drums: cover until something sets them off. */
  | 'drum'
  /** ([D251]) Neighborhoods: wooden pickets, tree trunks, household furniture. */
  | 'picketFence'
  | 'tree'
  | 'furniture';

export interface ConcealmentArea {
  id: string;
  kind: 'bush' | 'trench' | 'outcrop';
  rect: Rect;
  /** Painted ground supplies the artwork for this section. */
  painted?: true;
}

export interface FogBank extends Vec2 {
  radius: number;
}

export type Weather =
  | { kind: 'fog'; banks: FogBank[] }
  | { kind: 'rain' | 'snow' }
  | { kind: 'thunderstorm'; seed: string; openingStrikeTick?: Tick };
export type WeatherKind = Weather['kind'];

/**
 * (07-d) A squad of enemy soldiers ([D44]): same roles and stats as ours, AI-driven. No
 * respawns. `order` is what it does when it isn't fighting; it chases within each member's
 * role leash of its post, falls back to `fallback` when beaten, and retakes `capturePointId`.
 */
export interface SquadDef {
  id: string;
  /** `flare` ([D294]): it fires an alarm flare once it spots someone, unless it's killed first. */
  members: { role?: RoleId; position: Vec2; facing?: number; flare?: true }[];
  /**
   * ([D272]) `advance`: along the route once, fighting on the way, then it guards the end. It never
   * sleeps on the march, so it comes whoever is near. Keep waypoints under 1000 units apart.
   */
  order: { kind: 'guard' } | { kind: 'patrol'; route: Vec2[] } | { kind: 'advance'; route: Vec2[] };
  /**
   * ([D272]) Not on the map at first: it appears when a trigger calls it (`MapTrigger.reinforce`).
   */
  reserve?: true;
  /** ([D272]) Every member must die for the mission to be won (icons on the HUD once it's here). */
  objective?: true;
  /** Retreat / regroup point (default: where the squad starts). */
  fallback?: Vec2;
  /** Hold (and retake) this capture point. */
  capturePointId?: string;
  /** (PHASE17) The arena ([D142]): a squad on our side (default: the enemy's). */
  team?: 'player';
  /** (PHASE17) AI skill on top of `tuning.ai` (the arena's HUMAN / CPU presets). */
  skill?: Partial<Tuning['ai']>;
  /** Arena squad uses the player autopilot's tactical policy. */
  autopilot?: boolean;
  /** (PHASE18) Members never move from their posts: they turn, aim and fire (a gun nest). */
  hold?: true;
  /** Its Riflemen never carry a frag grenade (else some do, [D241]). */
  noGrenades?: true;
  /**
   * ([D256]) Ground it keeps under fire: while anyone of the other side is on it and it sees nobody
   * to shoot at, its Machine Gunners sweep it. Someone in sight comes first.
   */
  fireZone?: Rect;
  /** ([D299]) Its Machine Gunners and Mortars have the heavy, fixed kind (`tuning.heavyGuns`). */
  heavyGuns?: true;
  /**
   * (PHASE13) Rally points ([Q54]): idle members wander between them (each role by its
   * `roam` temperament), retreat to the best of them, and chase within their leash of any.
   */
  rally?: Vec2[];
}

/** A solid wall face can sit below an adjacent raised firing surface. */
export interface WallDef extends Rect {
  fireOverFrom?: Rect;
}

export interface HillDef {
  rect: Rect;
  /** How high the top is (default `tuning.elevation.hill`). */
  height?: number;
}

export interface LadderDef {
  id: string;
  bottom: Vec2;
  top: Vec2;
}

/** ([D295]) A gunboat and the way it takes. */
export interface BoatDef {
  id: string;
  /** Its crew: it comes when they do (`SquadDef.reserve`). They stand on deck as placed at `path[0]`. */
  squad: string;
  /** Where its middle goes, bow first; two points or more, bends gentle ones. */
  path: Vec2[];
  /**
   * It stops this far along (world units) and stays there while its crew lives, then backs out the
   * way it came. Without it, it sails the whole path and out at the far end.
   */
  stopAt?: number;
}

export interface MapDef {
  /** Visual props drawn at their authored bounds. */
  scenery?: { image: ImageKey; rect: Rect }[];
  /** [D256] HQ stations (furniture you use); the sim ignores them, the HQ app reads them. */
  stations?: { id: string; station: string; rect: Rect }[];
  /** [D257] Friendly NPCs (HQ life): drawn only, never simulated. `to` in world units. */
  npcs?: { id: string; npc: string; at: Vec2; to?: Vec2; facing: number }[];
  /** ([D251]) Pictures of props that aren't cover (on solid walls, hedges). Looks only. */
  props?: PropPicture[];
  ladders?: LadderDef[];
  /** Walkable elevated surfaces, with a movement-only barrier at their perimeter. */
  raisedGround?: Rect[];
  /** ([D304]) High ground you walk up from any side (`elevation.ts`). `height`: world units. */
  hills?: HillDef[];
  /** ([D311]) Painted heights: slopes and cliffs (`height-map.ts`). */
  heights?: HeightGrid;
  /** A practice range, like the HQ's: every class free, and each deployment starts it afresh. */
  range?: true;
  id: string;
  nameKey: string;
  width: number;
  height: number;
  /** Solid walls: block movement and shots. */
  walls: WallDef[];
  /** Impassable for movement, transparent to shots. */
  water: Rect[];
  /**
   * (PHASE13-d) The edge of the map inside its rectangle ([D109]): ground too far from this
   * level to matter. Blocks movement like water, shots cross it; drawn dark.
   */
  bounds?: Rect[];
  /**
   * (PHASE13-d) Neighbouring levels' ground near this one ([D113]): walkable, drawn with a light
   * haze. Purely visual.
   */
  haze?: Rect[];
  /** (07-c) Partial cover ([D32]): blocks movement, stops a share of shots. */
  cover?: CoverDef[];
  /** Walkable cover. Infantry can stand inside these areas. */
  concealment?: ConcealmentArea[];
  /** Low visual mist that makes idle mines harder to pick out from a distance. */
  groundMist?: Rect[];
  /** Author-painted atmospheric layers. Overlapping areas add density. */
  mist?: Rect[];
  weather?: Weather;
  ice?: boolean;
  /** Explicit building footprints. Roofs hide their contents and shelter the ground below. */
  roofs?: Rect[];
  spawnPoints: SpawnPointDef[];
  // Entities (PHASE02-a). Optional so small test maps can leave them out.
  turrets?: TurretDef[];
  mines?: MineDef[];
  trafficLanes?: TrafficLaneDef[];
  gates?: GateDef[];
  bridges?: BridgeDef[];
  levers?: LeverDef[];
  objectives?: ObjectiveDef[];
  /** (05-a) Capture points ([D10]–[D12]); flag objectives ([D17]). */
  capturePoints?: CapturePointDef[];
  /** (07-d) Enemy soldiers ([D44]). */
  squads?: SquadDef[];
  /**
   * ([D296]) Ways out for a retreat (`MapTrigger.theyRetreat`), each from the battlefield to where
   * they leave the map. A soldier takes the one ending nearest to where its squad started. Points
   * less than 1000 units apart.
   */
  exits?: Vec2[][];
  /** ([D295]) Gunboats. */
  boats?: BoatDef[];
  /**
   * (PHASE13-a) Painted ground ([D87]): rows of ground letters
   * (`src/content/ground.ts`), each cell `cellSize` units square, from the map's top-left.
   * Water cells are drawn by `water`, which is what blocks movement.
   */
  ground?: { cellSize: number; rows: string[] };
  /** (PHASE11) Starting money and base income ([D51]); defaults in `tuning.economy`. */
  economy?: {
    startMoney?: number;
    baseIncomePerSecond?: number;
    /**
     * (PHASE14) Campaign reserves ([D117]): free spawns per role. The first ones of a role to
     * spawn (by tick) cost nothing.
     */
    reserves?: Partial<Record<RosterKey, number>>;
  };
  /** (PHASE17) The mission is also won by killing every enemy soldier ([D139]). */
  winByKillAll?: boolean;
  /** (PHASE16) How many objective flags of each group are needed ([D129]); absent = all. */
  objectiveGroups?: Record<string, number>;
  /**
   * (PHASE17) The dev arena's fight seed ([D142]): salts the AI's and guns' random rolls so
   * repeated fights differ. Absent everywhere else.
   */
  aiSeed?: number;
  /**
   * (PHASE18) Bump when the layout changes in a way old recordings can't replay on: saves made on
   * another revision are dropped instead of replayed ([D156]). Absent = 0.
   */
  rev?: number;
  /** (PHASE14) Roles open in this mission ([D120]); absent = all. Never read by the sim. */
  roles?: readonly RoleId[];
  /**
   * (PHASE18) Mission rules: when something happens (a point captured, targets shot down, a
   * squad wiped out), a gate opens. Checked every tick, so a replayed life that did it does it
   * again.
   */
  triggers?: MapTrigger[];
  /** The drill sergeant's cues (a scenario's). */
  cues?: CourseCue[];
  /** A training course: starter kits, unlocked by the cues; money is no object. */
  training?: true;
}

/**
 * (PHASE18) "When this happens, open that gate." ([D272]) Or: "that reserve squad arrives."
 * ([D292]) Or: "somebody says something."
 */
export interface MapTrigger {
  id: string;
  when:
    /** This point is ours, or all of these are at once. */
    | { captured: string | readonly string[] }
    | { destroyed: readonly string[] }
    /** Every soldier of the squad (or of all these squads) is dead. */
    | { squadDead: string | readonly string[] }
    /** ([D294]) Someone of this squad has fired an alarm flare. */
    | { flare: string };
  openGate?: string;
  /** ([D272]) The `reserve` squad that arrives. */
  reinforce?: string;
  /**
   * Happens once the condition has held for this many seconds in all (default at once): lose the
   * flag and the clock pauses, so waves don't pile up behind it.
   */
  delaySeconds?: number;
  /**
   * ([D293]) Not while this capture point is ours: the clock pauses, as if the condition were lost.
   * An `objective` squad that only such triggers could bring needn't come for the mission to be won.
   */
  unless?: { captured: string };
  /**
   * ([D296]) The HUD counts `delaySeconds` down from the moment the condition is first met: `key`
   * (strings.ts) says what comes at 0:00, `pausedKey` what to do while the clock stands still.
   * One countdown at a time, in map order.
   */
  countdown?: { key: string; pausedKey: string };
  /**
   * ([D296]) The other side gives up: no other trigger fires any more, its soldiers leave by
   * `MapDef.exits`, and the mission is won when they're all dead or gone.
   */
  theyRetreat?: true;
  /** ([D292]) A line of words over a thing on the map, never off screen. */
  say?: {
    /** strings.ts key (speech markup works). */
    key: string;
    /** Who says it: a cover piece (nothing once it's destroyed) or a capture point. */
    from: string;
    /** Only while this capture point is ours; otherwise nobody hears it, then or later. */
    whileCaptured?: string;
  };
}

/** Throws on authoring mistakes: duplicate entity ids, bad lever targets, bad lanes/bridges. */
export function validateMap(map: MapDef): void {
  const ids = new Set<string>();
  const all = [
    ...(map.turrets ?? []),
    ...(map.mines ?? []),
    ...(map.trafficLanes ?? []),
    ...(map.gates ?? []),
    ...(map.bridges ?? []),
    ...(map.levers ?? []),
    ...(map.objectives ?? []),
    ...(map.capturePoints ?? []),
    ...(map.cover ?? []),
    ...(map.ladders ?? []),
    ...(map.concealment ?? []),
    ...(map.squads ?? []),
  ];
  for (const e of all) {
    if (ids.has(e.id)) throw new Error(`${map.id}: duplicate entity id ${e.id}`);
    // Soldier ("S…"), enemy ("E…"), vehicle ("V…"), grenade ("G…") and rocket ("R…") ids are
    // runtime ids.
    if (/^[SEVGR]\d+$/.test(e.id)) throw new Error(`${map.id}: entity id ${e.id} is reserved`);
    ids.add(e.id);
  }
  for (const { id, bottom, top } of map.ladders ?? []) {
    const inside = (p: Vec2) => p.x > 0 && p.x < map.width && p.y > 0 && p.y < map.height;
    if (!inside(bottom) || !inside(top) || (bottom.x === top.x && bottom.y === top.y)) {
      throw new Error(`${map.id}: ladder ${id} needs two distinct in-bounds landings`);
    }
  }
  for (const l of map.trafficLanes ?? []) {
    if (l.from.x !== l.to.x && l.from.y !== l.to.y) {
      throw new Error(`${map.id}: traffic lane ${l.id} must be axis-aligned`);
    }
  }
  for (const b of map.bridges ?? []) {
    if (b.kind === 'destructible' && !b.charge) {
      throw new Error(`${map.id}: destructible bridge ${b.id} needs a charge`);
    }
  }
  for (const sp of map.spawnPoints) {
    if (
      sp.transport &&
      (sp.transport.path.length < 2 ||
        (sp.transport.gateId && !(map.gates ?? []).some((g) => g.id === sp.transport!.gateId)))
    ) {
      throw new Error(`${map.id}: invalid transport route for ${sp.id}`);
    }
    if (sp.kind !== 'capture') continue;
    if (!(map.capturePoints ?? []).some((c) => c.id === sp.capturePointId)) {
      throw new Error(`${map.id}: capture spawn ${sp.id} needs a known capturePointId`);
    }
  }
  for (const b of map.boats ?? []) {
    if (b.path.length < 2 || !map.squads?.some((q) => q.id === b.squad)) {
      throw new Error(`${map.id}: boat ${b.id} needs a path and a crew`);
    }
  }
  const called = new Set((map.triggers ?? []).flatMap((t) => t.reinforce ?? []));
  for (const id of called) {
    if (!(map.squads ?? []).some((q) => q.id === id && q.reserve)) {
      throw new Error(`${map.id}: a trigger calls ${id}, which is not a reserve squad`);
    }
  }
  for (const t of map.triggers ?? []) {
    if (t.theyRetreat && !map.exits?.every((way) => way.length > 0)) {
      throw new Error(`${map.id}: trigger ${t.id} has them retreat, but there is no way out`);
    }
  }
  for (const { id, when } of map.triggers ?? []) {
    if (!('flare' in when)) continue;
    if (!map.squads?.some((q) => q.id === when.flare && q.members.some((m) => m.flare))) {
      throw new Error(`${map.id}: trigger ${id} waits for a flare nobody has`);
    }
  }
  const isPoint = (id: string) => (map.capturePoints ?? []).some((c) => c.id === id);
  for (const { id, say, unless, when } of map.triggers ?? []) {
    const held = 'captured' in when ? [when.captured].flat() : [];
    const points = [...held, unless?.captured, say?.whileCaptured].filter((p) => p !== undefined);
    if (
      !points.every(isPoint) ||
      (say && !isPoint(say.from) && !(map.cover ?? []).some((c) => c.id === say.from))
    ) {
      throw new Error(`${map.id}: trigger ${id} names something that is not on the map`);
    }
  }
  for (const q of map.squads ?? []) {
    if (q.reserve && !called.has(q.id)) {
      throw new Error(`${map.id}: nothing calls reserve squad ${q.id}`);
    }
  }
  for (const cp of map.capturePoints ?? []) {
    if (
      cp.antiAirTurrets &&
      (!cp.antiAirTurrets.length ||
        cp.antiAirTurrets.some((id) => !(map.turrets ?? []).some((t) => t.id === id)))
    ) {
      throw new Error(`${map.id}: invalid AA turrets for ${cp.id}`);
    }
  }
  for (const lever of map.levers ?? []) {
    const gate = (map.gates ?? []).some((g) => g.id === lever.targetId);
    const bridge = (map.bridges ?? []).some((b) => b.id === lever.targetId && b.kind === 'draw');
    if (!gate && !bridge) {
      throw new Error(`${map.id}: lever ${lever.id} targets unknown gate/drawbridge`);
    }
  }
}

/** Parts of a rectangle that are outside every cutout (in stable order). */
export function uncoveredRects(rect: Rect, cutouts: readonly Rect[]): Rect[] {
  let pieces = [rect];
  for (const cutout of cutouts) {
    pieces = pieces.flatMap((r) => {
      const x = Math.max(r.x, cutout.x);
      const y = Math.max(r.y, cutout.y);
      const right = Math.min(r.x + r.w, cutout.x + cutout.w);
      const bottom = Math.min(r.y + r.h, cutout.y + cutout.h);
      if (x >= right || y >= bottom) return [r];
      return [
        { x: r.x, y: r.y, w: r.w, h: y - r.y },
        { x: r.x, y: bottom, w: r.w, h: r.y + r.h - bottom },
        { x: r.x, y, w: x - r.x, h: bottom - y },
        { x: right, y, w: r.x + r.w - right, h: bottom - y },
      ].filter(({ w, h }) => w > 0 && h > 0);
    });
  }
  return pieces;
}

/** How far inside `r` the point is, to its nearest edge (negative outside). */
export function depthInRect(p: Vec2, r: Rect): number {
  return Math.min(p.x - r.x, r.x + r.w - p.x, p.y - r.y, r.y + r.h - p.y);
}

export function rectContains(r: Rect, p: Vec2): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

/** Helper for map authoring: walls around the map edge, `t` units thick. */
export function borderWalls(width: number, height: number, t = 20): Rect[] {
  return [
    { x: 0, y: 0, w: width, h: t },
    { x: 0, y: height - t, w: width, h: t },
    { x: 0, y: 0, w: t, h: height },
    { x: width - t, y: 0, w: t, h: height },
  ];
}

/** Square rect centered on `p` with half-size `r`. */
export function squareAround(p: Vec2, r: number): Rect {
  return { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 };
}
