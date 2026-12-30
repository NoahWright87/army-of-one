import type Phaser from 'phaser';
import type { ArrivalTicket, RoleId } from '../../contracts/mission';
import type { RideView } from '../run-in';
import type { Vec2 } from '../../sim/core/vec';
import type { SoldierInput } from '../../sim/entities/soldier';
import type { SoldierId, World } from '../../sim/sim';
import type { WorldView } from '../../sim/view';
import type { GroundEvent } from '../../sim/events';
import type { Beacon } from '../fog/fog-layer';
import type { CountdownOverlay } from '../../ui/hud/countdown-overlay';
import type { ChatRadial } from '../../ui/hud/chat-radial';
import type { InteractHint } from '../../ui/hud/interact-hint';
import type { AutoChoices } from '../input/loadout-controls';
import type { PauseOverlay } from '../../ui/hud/pause-overlay';
import type { DebugOverlay, Hud } from '../../ui/hud/hud';
import type { Forecast } from '../../timeline/forecast';
import type { DisplaySettings } from '../../ui/settings/display-settings';
import type { InputSource } from '../input/input-source';

/**
 * Everything the battle scene needs to run one attempt. PHASE04 builds these (fast-forwarded
 * world, live soldier id, input source) and starts the scene with
 *   game.scene.start('battle', { session })
 * When no session is passed, the scene asks `SceneServices.createSession()` for the default
 * sandbox (src/app/battle-setup.ts).
 */
export interface BattleSession {
  world: World;
  /** Soldier driven by `input`; the camera follows it and the HUD describes it. */
  liveId: SoldierId;
  makeInput(scene: Phaser.Scene): InputSource;
  /**
   * (PHASE04) Steps the battle instead of the scene: the game flow's attempt runner with its
   * lead-in. When present the scene never calls `step` on `world` itself.
   */
  driver?: SessionDriver;
  /** Scars in the recorded past and during pre-deployment fast-forward. */
  groundHistory?: { events: readonly GroundEvent[]; liveFrom: number };
  /** ([D219]) Moments of earlier lives on this battlefield: what was seen then stays known. */
  seenBefore?: () => Iterable<WorldView>;
  /** ([D267]) What the echoes' recordings say comes next. */
  forecast?: () => Forecast;
  /** A shared battle clock keeps running while either player is away. */
  sharedClock?: boolean;
  /** Local party participants must also run at the same battle speed. */
  partyClock?: boolean;
  /** A local Autopilot keeps running when focus leaves the game; manual pause still works. */
  backgroundPlay?: boolean;
  /** Nothing can hurt you here (the HQ): no pausing, by key, button or looking away. */
  noPause?: boolean;
  /** This session has the standard game toolbar. */
  partyMenu?: boolean;
  /** (PHASE18) Extra things drawn over the world (the HQ's signs and labels). */
  overlay?: SessionOverlay;
  /** ([D219]) Painted instructions and signs: lit even where nobody looks. */
  beacons?: readonly Beacon[];
  /** (PHASE18) While true the look-ahead holds still (an HQ sign is open: its buttons mustn't slide). */
  holdLookAhead?: () => boolean;
  cameraFrame?: () => { x: number; y: number; width: number; height: number } | null;
}

/** (PHASE18) Scene-side extras of a session: created with the scene, updated every frame. */
export interface SessionOverlay {
  /** `liveId`: the soldier this session drives. */
  create(scene: Phaser.Scene, liveId: string, display: DisplaySettings, world: World): void;
  /** After every sim step, with the new view (its events are that step's). */
  onStep?(view: WorldView): void;
  /** After the world is drawn: the live soldier's drawn position and this frame's input. */
  update(nowMs: number, live: Vec2 | null, input: SoldierInput): void;
  /**
   * While the scene is in respawn mode (no live soldier, the camera is free): each frame, with
   * the world rectangle the camera shows.
   */
  respawnUpdate?(
    nowMs: number,
    view: { x: number; y: number; width: number; height: number },
  ): void;
  /**
   * (PHASE19) Removes what `create` added: the scene carries on with the next run's session
   * (`BattleScene.adopt`) instead of shutting down.
   */
  destroy?(): void;
}

export interface PendingArrival {
  id: string;
  spawnPointId: string;
  spawnTick: number;
  roleId?: RoleId;
  team?: 'enemy';
  position?: Vec2;
  passenger?: number;
  /** (PHASE25) Their arrival ticket: drawn on their ride / at their spot by tick. */
  arrival?: ArrivalTicket;
}

/** What the scene needs from a driven battle (app/live-run.ts implements it). */
export interface SessionDriver {
  /** The input used by a synthetic pilot, when it controls this life. */
  readonly drivenInput?: SoldierInput | null;
  readonly drivenPointer?: Vec2 | null;
  /** One fixed step with the input read this tick. Returns true if the world advanced. */
  step(input: SoldierInput): boolean;
  view(): WorldView;
  /** Lead-in countdown ticks (≤ 0 = GO), or null for none. */
  countdown(): number | null;
  /** The next step applies input (false during the countdown and after the end). */
  readonly willHonorInput: boolean;
  /** The attempt is over: the scene shows the frozen last frame. */
  readonly ended: boolean;
  /** Camera position until the live soldier exists (its spawn point). */
  readonly cameraHome: Vec2;
  /** Units still to spawn: their entrances are rendered before they become interactive. */
  arrivals?: () => readonly PendingArrival[];
  /** (PHASE25) Every truck and boat ride at the spawn points ([D211]). */
  rides?: () => readonly RideView[];
  /** (PHASE25) The live soldier's arrival while they're still on the way. */
  liveArrival?: () => { spawnPointId: string; entryTick: number; arrival: ArrivalTicket } | null;
  /** Selected infantry sculpt for the live pre-spawn run-in. */
  readonly previewRoleId?: RoleId;
  /** (PHASE11) Money for the HUD; absent/null = not shown. */
  money?: () => { balance: number; rate: number } | null;
}

/** Commands a running scene exposes to app-level UI (settings panel buttons, hotkeys). */
export interface SceneCommands {
  playCountdown?: () => void;
  /** (PHASE24, [D181]) Step out of the live soldier; true if it happened. */
  stepOut?: () => boolean;
}

/** App-wide services handed to scenes at construction (built in src/app/main.ts). */
export interface SceneServices {
  display: DisplaySettings;
  /** Lead-in: draw a ghost arrow for held movement (default true). */
  leadInPreview?: () => boolean;
  /** Lead-in "get ready" hint under the countdown. */
  leadInHint?: { set(on: boolean): void };
  hud: Hud;
  /** What the minimap covers of the top right corner, in CSS pixels ([D292]). */
  takenCorner?: () => { width: number; bottom: number } | null;
  countdown: CountdownOverlay;
  /** Pause button + card (live battles). */
  pauseUi?: PauseOverlay;
  /** ([D264]) What your soldier can shout. */
  chat?: ChatRadial;
  /** ([D262]) The hint over a switch in reach. */
  interactHint?: InteractHint;
  /** ([D260]) Stance / gun choice left to the game (settings). */
  auto?: () => AutoChoices;
  partyUi?: { setAvailable(available: boolean, inMenu?: boolean): void };
  debug: DebugOverlay;
  createSession(): BattleSession;
  commands: SceneCommands;
  /** (05-b) Latest perf readout from the battle scene (stress checks read it via `__aoo`). */
  perf?: BattlePerf;
  /** ([D267]) How far ahead echoes' paths are drawn. */
  forecastTicks?: () => number;
  /** (06-c) Canvas render scale in use (display.renderScale); the camera zoom is multiplied by it. */
  renderScale?: () => number;
}

export interface BattlePerf {
  fps: number;
  stepMs: number;
  simFrameMs: number;
  renderMs: number;
  sprites: number;
  soldierArt?: { looks: number; bytes: number };
  culled: number;
  counts: Record<string, number>;
  /** (06-c) Mean frame interval / JS update ms per frame. */
  frameMs?: number;
  updateMs?: number;
}
