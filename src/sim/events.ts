import type { GroundKind } from '../content/ground';
import type { EmoteId, ShotWeapon } from '../contracts/mission';
import type { Tick } from './core/time';
import type { SoldierId } from './entities/soldier';
import type { CaptureStage } from './world/map';

/**
 * Everything notable that happened during a tick, in order. Renderers turn these into effects
 * and sounds; later phases turn them into timeline markers.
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
      /** The soldier weapon that fired it (recorded with the shot when it matters). */
      weapon?: ShotWeapon;
      /**
       * A flying bullet: `hitX`/`hitY` is the end of its range, not a hit;
       * the bullet is drawn from the view and hits when it gets there.
       */
      flying?: true;
      /** Silenced: no muzzle flash, heard from this share of the usual distance. */
      loudness?: number;
      /** Hit a damageable target immediately (for hitscan accuracy). */
      accuracyHit?: boolean;
    }
  /** A soldier started changing magazines (`empty`: it ran dry); for the chatter. */
  | { kind: 'reloading'; tick: Tick; by: SoldierId; empty?: true }
  /** A flying bullet stopped: hit something, or `landed` spent. */
  | {
      kind: 'bulletStopped';
      tick: Tick;
      by: string;
      x: number;
      y: number;
      landed?: true;
      metal?: true;
      /** From a silenced gun: the impact alarms this much less. */
      loudness?: number;
      /** Present on new tapes: whether a non-fragment projectile hit a damageable target. */
      accuracyHit?: boolean;
    }
  /** A bullet whizzed close past an enemy soldier, fired from (fromX, fromY). */
  | { kind: 'nearMiss'; tick: Tick; target: string; by: string; fromX: number; fromY: number }
  | {
      kind: 'damaged';
      tick: Tick;
      target: string;
      amount: number;
      by?: string;
      /** Armor stopped most of the hit (a ricochet). */
      armored?: true;
      /** A headshot: extra damage. */
      critical?: true;
      /** Burning: no blood, no thud. */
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
      /** Who set it off: a shooter's id, another mine's id, or its own id (proximity). */
      by?: string;
      crater?: true;
    }
  /** A grenade left a soldier's hand. Recorders turn this into a `throw` action. */
  | {
      kind: 'grenadeThrown';
      tick: Tick;
      id: string;
      by: SoldierId;
      fromX: number;
      fromY: number;
      angle: number;
      distance: number;
      /** A Mortar's shell. */
      mortar?: true;
      /** A Molotov. */
      molotov?: true;
    }
  /** A Molotov broke; its fire flies up to `radius` out. */
  | {
      kind: 'molotovBroke';
      tick: Tick;
      id: string;
      by: string;
      x: number;
      y: number;
      radius: number;
    }
  /** One burst of a Flamethrower. Recorders turn this into a `shot` action. */
  | {
      kind: 'flameSprayed';
      tick: Tick;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
    }
  /** An oil drum went up. */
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
  /** A Bazooka launched a rocket. Recorders turn this into a `shot` action. */
  | {
      kind: 'rocketLaunched';
      tick: Tick;
      id: string;
      by: string;
      fromX: number;
      fromY: number;
      angle: number;
      /** A tank shell rather than a rocket. */
      shell?: true;
    }
  /** A cover piece was destroyed. */
  /** An Engineer built a sandbag wall centred on (x, y). */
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
  /** A rocket's blast. */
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
  /** Blast + fragments; `fragments` are the rays' end points, for the renderer. */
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
  /** `mounted`: the target is a mounted gun he got on (true) or off. */
  | { kind: 'interacted'; tick: Tick; by: SoldierId; targetId: string; mounted?: boolean }
  | { kind: 'gateChanged'; tick: Tick; id: string; open: boolean }
  /** A reserve squad has arrived; `vehicles`: with tanks. */
  | { kind: 'reinforced'; tick: Tick; id: string; vehicles?: true }
  /** A guard starts getting its alarm flare out… */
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
  /** Words over a thing on the map: a strings.ts key; `id` is the trigger's. */
  | { kind: 'said'; tick: Tick; id: string; key: string; x: number; y: number }
  | { kind: 'bridgeChanged'; tick: Tick; id: string; state: BridgeState }
  | { kind: 'objectiveDestroyed'; tick: Tick; id: string; by?: string }
  /**
   * A capture point's contributor count changed (someone stepped in or out, or died):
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
  /** A capture point reached a new stage; `contributors` did it (id-sorted). */
  | {
      kind: 'captureStageChanged';
      tick: Tick;
      id: string;
      stage: CaptureStage;
      contributors: SoldierId[];
      /** Enemy soldiers took it back a stage. */
      lost?: true;
    }
  /**
   * Debug: an echo skipped a recorded action because it was more than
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
