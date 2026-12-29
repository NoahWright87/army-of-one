import type { GroundKind } from '../content/ground';
import type { EmoteId, ShotWeapon } from '../contracts/mission';
import type { Tick } from './core/time';
import type { SoldierId } from './entities/soldier';
import type { CaptureStage } from './world/map';

/**
 * Everything notable that happened during a tick, in order. Renderers turn these into effects
 * and sounds; later phases turn them into timeline markers. PHASE02-a emits most of these.
 */
export type SimEvent =
  | { kind: 'emote'; tick: Tick; by: SoldierId; emote: EmoteId }
  | { kind: 'soldierSpawned'; tick: Tick; id: SoldierId }
  | {
      kind: 'shotFired';
      tick: Tick;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
      hitX: number;
      hitY: number;
      hitId?: string;
      metal?: true;
      /** (PHASE12-a) The soldier weapon that fired it (recorded with the shot when it matters). */
      weapon?: ShotWeapon;
      /**
       * (PHASE17) A flying bullet ([D145]): `hitX`/`hitY` is the end of its range, not a hit;
       * the bullet is drawn from the view and hits when it gets there.
       */
      flying?: true;
      /** ([D237]) Silenced: no muzzle flash, heard from this share of the usual distance. */
      loudness?: number;
      /** Hit a damageable target immediately (for hitscan accuracy). */
      accuracyHit?: boolean;
    }
  /** ([D235]) A soldier started changing magazines (`empty`: it ran dry); for the chatter. */
  | { kind: 'reloading'; tick: Tick; by: SoldierId; empty?: true }
  /** (PHASE17) A flying bullet stopped: hit something, or `landed` spent ([D146]). */
  | {
      kind: 'bulletStopped';
      tick: Tick;
      by: string;
      x: number;
      y: number;
      landed?: true;
      metal?: true;
      /** ([D237]) From a silenced gun: the impact alarms this much less. */
      loudness?: number;
      /** Present on new tapes: whether a non-fragment projectile hit a damageable target. */
      accuracyHit?: boolean;
    }
  /** (PHASE17) A bullet whizzed close past an enemy soldier, fired from (fromX, fromY). */
  | { kind: 'nearMiss'; tick: Tick; target: string; by: string; fromX: number; fromY: number }
  | {
      kind: 'damaged';
      tick: Tick;
      target: string;
      amount: number;
      by?: string;
      /** (PHASE12-b) Armor stopped most of the hit (a ricochet, [D70]). */
      armored?: true;
      /** ([D308]) A headshot: extra damage. */
      critical?: true;
      /** (PHASE26) Burning: no blood, no thud. */
      burn?: true;
      /** Infantry impact at the time it happened, independent of later tape samples. */
      wound?: { x: number; y: number; angle: number; force: number; blast: boolean };
    }
  | { kind: 'soldierDied'; tick: Tick; id: SoldierId; cause: string; by?: string }
  | { kind: 'hazardDestroyed'; tick: Tick; id: string; by?: string }
  | {
      kind: 'mineDetonated';
      tick: Tick;
      id: string;
      x: number;
      y: number;
      radius: number;
      /** (03-a) Who set it off: a shooter's id, another mine's id, or its own id (proximity). */
      by?: string;
      crater?: true;
    }
  /** (07-c) A grenade left a soldier's hand ([D37]). Recorders turn this into a `throw` action. */
  | {
      kind: 'grenadeThrown';
      tick: Tick;
      id: string;
      by: SoldierId;
      fromX: number;
      fromY: number;
      angle: number;
      distance: number;
      /** (PHASE24, [D184]) A Mortar's shell. */
      mortar?: true;
      /** (PHASE26) A Molotov. */
      molotov?: true;
    }
  /** (PHASE26) A Molotov broke; its fire flies up to `radius` out. */
  | {
      kind: 'molotovBroke';
      tick: Tick;
      id: string;
      by: string;
      x: number;
      y: number;
      radius: number;
    }
  /** (PHASE26) One burst of a Flamethrower. Recorders turn this into a `shot` action. */
  | {
      kind: 'flameSprayed';
      tick: Tick;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
    }
  /** (PHASE26, [D226]) An oil drum went up. */
  | {
      kind: 'drumExploded';
      tick: Tick;
      id: string;
      by?: string;
      x: number;
      y: number;
      radius: number;
      crater?: true;
    }
  | { kind: 'grenadeBounced'; tick: Tick; id: string; x: number; y: number }
  /** (PHASE12-a) A Bazooka launched a rocket ([D62]). Recorders turn this into a `shot` action. */
  | {
      kind: 'rocketLaunched';
      tick: Tick;
      id: string;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
      /** (PHASE12-b) A tank shell rather than a rocket. */
      shell?: true;
    }
  /** (PHASE12-b) A cover piece was destroyed ([Q40]). */
  /** (PHASE24, [D183]) An Engineer built a sandbag wall centred on (x, y). */
  | {
      kind: 'coverBuilt';
      tick: Tick;
      id: string;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
      x: number;
      y: number;
    }
  | { kind: 'coverDestroyed'; tick: Tick; id: string; x: number; y: number; by?: string }
  /** (PHASE12-a) A rocket's blast. */
  | {
      kind: 'rocketExploded';
      tick: Tick;
      id: string;
      by: string;
      x: number;
      y: number;
      radius: number;
      crater?: true;
    }
  /** (07-c) Blast + fragments; `fragments` are the rays' end points, for the renderer. */
  | {
      kind: 'grenadeExploded';
      tick: Tick;
      id: string;
      by: string;
      x: number;
      y: number;
      radius: number;
      fragments: { angle: number; hitX: number; hitY: number }[];
      mortar?: true;
      /** A blast that scattered infantry remains leaves a crater even on paving. */
      crater?: true;
    }
  | {
      kind: 'groundTrack';
      tick: Tick;
      by: SoldierId;
      x: number;
      y: number;
      angle: number;
      style: 'boot' | 'tire' | 'tread';
      surface: GroundKind;
    }
  | { kind: 'turretWindup'; tick: Tick; id: string; targetId: string }
  | { kind: 'interacted'; tick: Tick; by: SoldierId; targetId: string }
  | { kind: 'gateChanged'; tick: Tick; id: string; open: boolean }
  /** ([D272]) A reserve squad has arrived; `vehicles`: with armour. */
  | { kind: 'reinforced'; tick: Tick; id: string; vehicles?: true }
  /** ([D294]) A guard starts getting its alarm flare out… */
  | { kind: 'flareDrawn'; tick: Tick; by: SoldierId }
  /** …and fires it from (x, y), to hang over (atX, atY). */
  | {
      kind: 'flareFired';
      tick: Tick;
      by: SoldierId;
      x: number;
      y: number;
      atX: number;
      atY: number;
    }
  /** ([D292]) Words over a thing on the map: a strings.ts key; `id` is the trigger's. */
  | { kind: 'said'; tick: Tick; id: string; key: string; x: number; y: number }
  | { kind: 'bridgeChanged'; tick: Tick; id: string; state: BridgeState }
  | { kind: 'objectiveDestroyed'; tick: Tick; id: string; by?: string }
  /**
   * (05-a) A capture point's contributor count changed (someone stepped in or out, or died):
   * capture started, sped up, slowed or stopped. Not emitted every tick; the view has progress.
   */
  | {
      kind: 'captureProgress';
      tick: Tick;
      id: string;
      stage: CaptureStage;
      /** 0..1 within the stage. */
      progress: number;
      contributors: number;
    }
  /** (05-a) A capture point reached a new stage ([D11]); `contributors` did it (id-sorted). */
  | {
      kind: 'captureStageChanged';
      tick: Tick;
      id: string;
      stage: CaptureStage;
      contributors: SoldierId[];
      /** (07-d) Enemy soldiers took it back a stage ([D45]). */
      lost?: true;
    }
  /**
   * (03-a) Debug: an echo skipped a recorded action because it was more than
   * `tuning.echo.actionTolerance` from the recorded origin (or an interact target was out of reach).
   */
  | {
      kind: 'echoDivergence';
      tick: Tick;
      id: SoldierId;
      action: 'shot' | 'interact' | 'throw' | 'build';
      distance: number;
    };

export type BlastEvent = Extract<
  SimEvent,
  { kind: 'grenadeExploded' | 'rocketExploded' | 'mineDetonated' | 'drumExploded' }
>;

export function isBlastEvent(event: SimEvent): event is BlastEvent {
  return (
    event.kind === 'grenadeExploded' ||
    event.kind === 'rocketExploded' ||
    event.kind === 'drumExploded' ||
    event.kind === 'mineDetonated'
  );
}

export type GroundTrackEvent = Extract<SimEvent, { kind: 'groundTrack' }>;

export function isGroundTrack(event: SimEvent): event is GroundTrackEvent {
  return event.kind === 'groundTrack';
}

export type ImpactEvent = Extract<SimEvent, { kind: 'damaged' | 'shotFired' | 'rocketLaunched' }>;

export function isImpactEvent(e: SimEvent): e is ImpactEvent {
  return (
    (e.kind === 'damaged' && !!e.wound) ||
    (e.kind === 'shotFired' && !!e.weapon) ||
    (e.kind === 'rocketLaunched' && e.shell === true)
  );
}

export type GroundEvent = BlastEvent | GroundTrackEvent | ImpactEvent;

export function isGroundEvent(event: SimEvent): event is GroundEvent {
  return isBlastEvent(event) || isGroundTrack(event) || isImpactEvent(event);
}

export type BridgeState = 'down' | 'raising' | 'up' | 'lowering' | 'destroyed';
