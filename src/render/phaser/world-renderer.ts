import { BREAK_STYLES, PROP_BREAK_SHEET, type BreakStyle } from '../../content/prop-destruction';
import type { BoatView } from '../../sim/entities/boat';
import { flagCanvas } from '../../ui/flags/flag';
import { vehicleOf } from '../../content/loadouts';
import type { SoldierView } from '../../sim/view';
import { aimWithinVehicleArc, driveOf } from '../../sim/entities/soldier';
/**
 * Draws a WorldView (+ the static MapDef) with pooled Phaser objects. Read-only with respect to
 * the sim: it never touches World, only views and events.
 *
 * Per sim step:   renderer.onStep(prevView, curView)   → effects/sounds from that tick's events
 * Per frame:      renderer.render({ alpha, nowMs, … }) → interpolated drawing
 */
import {
  DEFAULT_TUNING,
  ENTRANCE,
  GROUND_MIST_VISUAL_TUNING,
  PROJECTILE_VISUAL_TUNING,
  type Tuning,
} from '../../content/tuning';

import { ProjectileTrails, projectileStyle } from '../projectile-trails';
import { RUBBLE_IMAGES } from '../assets/startup-assets';
import { coverArtLayout, coverBreakStyle, propArtLayout } from '../cover-art';
import { bridgeDeckOpacity, structureArtLayout } from '../structure-art';
import { drawGround } from './terrain-ground';
import { drawRelief } from './relief-layer';
import { isPaintedRect } from '../terrain/transition-rules';
import { TERRAIN_ART } from '../../content/terrain-art';
import Phaser from 'phaser';
import {
  PROJECTILE_ART,
  bulletArt,
  IMPACT_SHEET,
  impactAnimationKey,
  impactRow,
  type ProjectileArt,
} from '../../content/combat-art';
import {
  EXPLOSION_SHEETS,
  explosionAnimationKey,
  explosionDurationMs,
} from '../../content/explosions';
import { ICON_ROLES, roleIconDocument } from '../../content/role-icons';
import type { BaseRoleId, KitId, RoleId, VehicleRoleId } from '../../contracts/mission';
import { lookRole } from '../../content/roles';
import { fitPx, type ImageKey } from '../../content/assets';
import { strDynamic } from '../../content/strings';
import { WorldSpeech } from '../worldtext/world-speech';
import { wrapAngle, type Vec2 } from '../../sim/core/vec';
import {
  rectContains,
  uncoveredRects,
  type CoverDef,
  type MapDef,
  type Rect,
} from '../../sim/world/map';
import { sideVisibility, viewScouts } from '../../sim/world/concealment';
import {
  fogBanksAt,
  isRaining,
  lightningAge,
  lightningLight,
  weatherHearing,
  roofAt,
  snowDepth,
} from '../../sim/world/atmosphere';
import { drawTrenchRims, type ConcealmentPainter } from '../terrain/concealment-art';
import type { VehicleView, WorldView } from '../../sim/view';
import { isExplosiveDeath } from '../../sim/entities/soldier';
import type { DisplaySettings } from '../../ui/settings/display-settings';
import { DEPTH } from '../depth';
import { ROOF_LOOK } from '../../content/fog';
import { BLOCK_TUNING } from '../../content/tuning';
import { hearingShare } from '../../sim/ai/senses';
import { PROPS, propImage, propPixels } from '../../content/props';
import { isNpcKey, npcImage, npcWalk, NPC_WALK_FRAMES, NPC_WORLD_SCALE } from '../../content/npcs';
import { NPC_LIFE } from '../../content/tuning';
import { npcPose } from '../npc-pose';
import { fireScape } from '../../sim/world/fire-view';
import { FireLayer } from './fire-layer';
import { cueContextFromView, eventCues, type Cue, type TracerStyle } from '../event-cues';
import { rectViewCenter } from '../geometry';
import { interpPos, lerp, lerpAngle, nearById, SNAP_DISTANCE } from '../interp';
import { emptyVisual, soldierVisual } from '../soldier-style';
import { pilotMiniature } from '../pilot-miniatures';
import { soldierLook, type SoldierLook } from '../../content/soldier-pack';
import { UNITS_PER_METER } from '../../content/units';
import { ARMY_PRESETS, type ArmyColors } from '../../content/army-colors';
import { classOf } from '../../content/class-colors';
import { classColors } from '../../ui/settings/class-colors-store';
import { droppedGun, fallOf, fallProgress, lostHelmet } from '../soldier-pack/death';
import { HELMET_PIECE, pieceSet } from '../../content/soldier-deaths';
import { AIM_CUE } from '../../content/aim-assist';
import { aimCue, aimMarks, type AimCue } from '../input/aim-cue';
import { bleed, flight, lumpsOf, messRadius, place } from '../soldier-pack/dismember';
import {
  along,
  barrelOf,
  behindBarrel,
  mountReach,
  shotSeen,
  type Barrel,
  type Leaving,
} from '../soldier-pack/barrel';
import { POOL_PX, STRIP, ensureBloodTextures, poolKey, stripKey } from '../soldier-pack/blood';
import { frameName, type ShownPicture } from '../soldier-pack/atlas';
import { SoldierArt, type SoldierDeath, type SoldierFigure } from '../soldier-pack/soldier-art';
import { SoldierMotion, type Moment } from '../soldier-pack/motion';
import { VehicleMotion, mountPoint } from '../soldier-pack/vehicle-motion';
import { vehicleRig } from '../../content/vehicle-pack';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { BLAST_PARTS, blastPartPose, casualtyPose } from '../casualty-pose';
import { vehicleArtSize, vehicleMiniature } from '../vehicle-miniatures';
import { INFANTRY_BASE_SCALE, INFANTRY_FIGURE_SCALE } from '../../content/miniatures';
import { flagHeights } from '../../sim/entities/capture-point';
import { FreeList, KeyedPool } from './pool';
import { GroundScarLayer } from './ground-scar-layer';
import type { SoundBank } from './sound-bank';
import { DistantSounds } from '../distant-sounds';
import { FoliageLayer } from './foliage-layer';
import { skipNoOpSetters } from './skip-no-op';
import { StaticCull, type Box } from './static-cull';
import { FogLayer, WINDOW_MARGIN, type Beacon } from '../fog/fog-layer';
import { eyeOf } from '../fog/fog-model';
import { atGun } from '../input/auto-aim';
import { visionRange, type Eye } from '../../sim/world/vision';

/** Role icon textures rasterised from the shared tactical SVGs in content/role-icons. */
const ROLE_ICON_PX = 64;
const roleIconKey = (roleId: BaseRoleId) => `role_icon_${roleId}`;
function ensureRoleIconTextures(scene: Phaser.Scene): void {
  for (const roleId of ICON_ROLES) {
    const key = roleIconKey(roleId);
    if (scene.textures.exists(key)) continue;
    const svg = roleIconDocument(roleId, ROLE_ICON_PX, '#f4f6f8');
    scene.textures.addBase64(key, `data:image/svg+xml;base64,${btoa(svg)}`);
  }
}

export interface RendererOptions {
  /** tuning.soldier.spriteRadius (the largest of the three soldier sizes). */
  spriteRadius: number;
  trooperKit?: (npcId: string) => KitId | undefined;
  /** Render-only: how close the live soldier must be to a lever to show the "[E]" prompt. */
  /** Roofs drawn this opaque (default 1). The dev arena sees through them to watch fights inside. */
  roofAlpha?: number;
  /** Draw mines the player's side hasn't spotted (the dev arena shows the whole field). */
  showHiddenMines?: boolean;
  /** Draw the fog of war, by this battle's tuning. Absent: everything is in view. */
  fog?: Tuning;
  /** Lit through the fog. */
  beacons?: readonly Beacon[];
}

export interface RenderFrame {
  /** Interpolation alpha in [0, 1) between the previous and current view. */
  alpha: number;
  /** Wall-clock ms (render time only; never fed to the sim). */
  nowMs: number;
  liveId: string | null;
  pointer: Vec2 | null;
  /** Aiming a throw at the pointer: how far it can go and how big it is. */
  throwing?: { range: number; blast: number } | null;
  /** The displayed tape tick while scrubbing between two sampled views. */
  scarTick?: number;
  /** Picking a spawn: nobody's eyes but our recorded soldiers', and the spawns lit. */
  picking?: boolean;
  /** The player's soldier while still on its way in: it looks round from there. */
  arriving?: { x: number; y: number; look: number; roleId?: RoleId } | null;
}

interface Effect {
  obj: Phaser.GameObjects.Sprite;
  startMs: number;
  durationMs: number;
  baseScale: number;
  grow: number;
  animated?: boolean;
  bloodTick?: number;
  propBreak?: { tick: number; row: number };
  /** A muzzle flash: whose gun it stays on. */
  gunOf?: string;
}

interface Tracer {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  style: TracerStyle;
  startMs: number;
}

/** The flash is centered this far past the muzzle. */
const FLASH_AHEAD = 7; // TUNE
/** How far behind his aim a prone soldier's middle is, in meters. */
const PRONE_MIDDLE = 0.3;
const TRACER_MS = 110;
/** The reticle's ring radius when exact (world units), and how big it may grow. */
const RETICLE_BASE_R = 8;
const RETICLE_MAX_R = 90;
/** Mounted guns: the picture, and how big to draw it (world units). */
const MOUNTED_ART = {
  hmg: { key: 'mounted_hmg', size: 64 },
  mortar: { key: 'mounted_mortar', size: 64 },
  at: { key: 'mounted_at', size: 176 },
} as const;
/** How far a set-up gun's dotted arc edges reach, world units. */
const ARC_LINE_LENGTH = 220;
/** The dotted ring round a mortar that its shells can't land in (screen px). */
const LOB_RING = { gapPx: 11, dotPx: 1.8, alpha: 0.7 }; // TUNE
/** Lever → target links: dash and gap length (world units), as the old dashed Graphics. */
const DASH = 12;
const DASH_TEXTURE = 'aoo_dash';
const HIT_FLASH_MS = 90;
/** A Bazooka's next rocket (or a Mortar's shell) goes in once the last one has left. */
const ROCKET_RELOAD_TICKS = 24; // TUNE
/** Units per second: faster than anyone runs, so a jump in time or place. */
const TOO_FAST = 900;
const MAX_BLOOD_EFFECTS = 12;
const TRACER_STYLE: Record<TracerStyle, { color: number; width: number; alpha: number }> = {
  live: { color: 0xffe066, width: 2, alpha: 0.95 },
  friendly: { color: 0xb5a47a, width: 1.5, alpha: 0.5 },
  hostile: { color: 0xff8a3d, width: 2, alpha: 0.85 },
  incoming: { color: 0xff2020, width: 4, alpha: 1 },
  fragment: { color: 0xffb060, width: 1.5, alpha: 0.85 }, // always drawn
};

type Img = Phaser.GameObjects.Image;
type Txt = Phaser.GameObjects.Text;
type Tile = Phaser.GameObjects.TileSprite;
type MutableVec2 = { x: number; y: number };

/** Medic healing marks: colour and how long a plus takes to drift up. */
const HEAL_COLOR = 0x7dffa0;
const HEAL_PLUS_MS = 1400;

/** Contour lines up the side of a hill. */
const HILL_BANDS = 3;

/** PLACEHOLDER look: red, like the signal flares of the time. */
const FLARE_COLOR = 0xff4326; // TUNE
const FLARE_HEIGHT = 110; // TUNE
const FLARE_RINGS = 14;

export class WorldRenderer {
  /** Cover arcs, grenades and the throw ring, redrawn each frame. */
  private readonly rainGfx?: Phaser.GameObjects.Graphics;
  private readonly fogSprites: Img[][] = [];
  private readonly snowCover: Tile[] = [];
  private readonly roofSprites: { rect: Rect; surface: Phaser.GameObjects.Graphics }[] = [];
  private weatherListenerSheltered = false;
  private coverGfx!: Phaser.GameObjects.Graphics;
  /** Static cover quads are reused when destruction/replay switches their texture. */
  private readonly cull = new StaticCull();
  private readonly foliage: FoliageLayer;
  private readonly coverPieces = new Map<string, { sprite: Tile; shadow: Tile }>();
  private rubbleKey = '';
  private readonly coverBreaks = new Map<
    string,
    { style: BreakStyle; span: number; rotation: number }
  >();
  private grenadeGfx!: Phaser.GameObjects.Graphics;
  private readonly fire: FireLayer;
  private readonly smokeGfx: Phaser.GameObjects.Graphics;
  private readonly flareGfx: Phaser.GameObjects.Graphics;
  private readonly projectileTrails = new ProjectileTrails();
  private readonly projectileTrailGfx: Phaser.GameObjects.Graphics;
  private readonly projectileCoreGfx: Phaser.GameObjects.Graphics;
  /** The aim circle (current spread cone) and the MG mount ring around the reticle. */
  private reticleGfx!: Phaser.GameObjects.Graphics;
  private cur: WorldView;
  private now = 0;
  /**
   * The view before the latest step. Entities are looked up in it by index first
   * (`nearById`: views keep a stable order), so there are no per-step id maps to build.
   */
  private prev: WorldView;
  /** Per-frame scratch (no allocations in the soldier loop). */
  private readonly scratchVisual = emptyVisual();
  private readonly livePosBuf: MutableVec2 = { x: 0, y: 0 };

  private readonly hitFlashUntil = new Map<string, number>();
  /** turretId → targetId while a windup is in progress (TurretView has no target field). */
  private readonly windupTargets = new Map<string, string>();
  private readonly effects: Effect[] = [];
  private activeBlood = 0;
  private readonly tracers: Tracer[] = [];
  private pendingCues: Cue[] = [];
  private livePos: Vec2 | null = null;

  // Pools (keyed by entity id).
  private readonly soldiers: KeyedPool<Img>;
  private readonly npcSprites: { def: NonNullable<MapDef['npcs']>[number]; img: Img }[] = [];
  /** 3D soldiers are two sprites: legs in `soldiers`, everything above them here. */
  private readonly upperBodies: KeyedPool<Img>;
  private readonly motions = new Map<string, SoldierMotion>();
  private readonly drives = new Map<string, VehicleMotion>();
  /** How everyone on foot held his gun when last drawn. */
  private readonly barrels = new Map<string, Barrel>();
  /** Where each gun's muzzle is on screen right now, and where it points. */
  private readonly gunTips = new Map<string, Vec2 & { angle: number }>();
  /** Each one's last shot, and the shots in the air, by id. null: drawn where the game has it. */
  private readonly muzzles = new Map<string, Leaving & { tick: number }>();
  private readonly leaving = new Map<string, Leaving | null>();
  readonly soldierArt: SoldierArt;
  private readonly miniatureShadows: KeyedPool<Img>;
  private readonly liveMarkers: KeyedPool<Img>;
  private readonly shields: KeyedPool<Img>;
  private readonly staticOverlays: KeyedPool<Img>;
  private readonly icons: KeyedPool<Img>;
  /** A role icon on every soldier's circle (PLACEHOLDER art, content/role-icons). */
  private readonly roleIcons: KeyedPool<Img>;
  private readonly labels: KeyedPool<Txt>;
  private readonly turretBases: KeyedPool<Img>;
  private readonly turretShadows: KeyedPool<Img>;
  private readonly turretGuns: KeyedPool<Img>;
  private readonly mountedShadows: KeyedPool<Img>;
  private readonly mountedGuns: KeyedPool<Img>;
  private readonly mines: KeyedPool<Img>;
  private readonly vehicles: KeyedPool<Img>;
  private readonly boats: KeyedPool<Img>;
  private readonly gates: KeyedPool<Img>;
  private readonly levers: KeyedPool<Img>;
  private readonly bridgeBases: KeyedPool<Tile>;
  private readonly bridgeTops: KeyedPool<Img>;
  private readonly objectives: KeyedPool<Img>;
  private readonly captureBases: KeyedPool<Img>;
  private readonly flagPoles: KeyedPool<Img>;
  private readonly flags: KeyedPool<Img>;
  private readonly captureMarkers: KeyedPool<Img>;
  private readonly captureLabels: KeyedPool<Txt>;
  /** Lever links as dashed tile sprites: one quad each instead of per-frame Graphics. */
  private readonly links: KeyedPool<Tile>;
  private readonly allPools: { begin(): void; end(): void }[];
  private readonly effectImages: FreeList<Phaser.GameObjects.Sprite>;
  private readonly projectiles: KeyedPool<Img>;
  private readonly vehicleTurrets: KeyedPool<Img>;
  /** Body parts and dropped guns. */
  private readonly remains: KeyedPool<Img>;
  /** Blood on the ground, under the bodies, and in the air. */
  private readonly stains: KeyedPool<Img>;
  /** How long each of the dead has lain in a moment when time stood still, in ms. */
  private readonly still = new Map<string, number>();
  private stillAt = { tick: 0, now: 0, passed: 0, back: false };
  private readonly goreGfx: Phaser.GameObjects.Graphics;

  private readonly overlayGfx: Phaser.GameObjects.Graphics;
  private readonly tracerGfx: Phaser.GameObjects.Graphics;
  private readonly hpGfx: Phaser.GameObjects.Graphics;
  private readonly reticle: Img;
  /** Hook for the scene (camera shake, HUD damage flash). */
  onCue: (cue: Cue) => void = () => {};
  /** Soldiers' chatter (words over heads; not recorded, see worldtext/barks.ts). */
  readonly speech: WorldSpeech;
  readonly groundScars: GroundScarLayer;
  private lastPointer: Vec2 | null = null;
  private readonly fog: FogLayer | null;
  /** Blasts whose sound is on its way (battles only). */
  private readonly distant: DistantSounds | null;
  private recalled = false;
  /** Where the player last looked from (kept through the death beat). */
  private eye: Eye | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
    initialView: WorldView,
    private readonly settings: DisplaySettings,
    private readonly sounds: SoundBank,
    private readonly opts: RendererOptions,
  ) {
    if (!scene.textures.exists('army-banner'))
      scene.textures.addCanvas('army-banner', flagCanvas());
    this.cur = initialView;
    this.prev = initialView;
    this.groundScars = new GroundScarLayer(scene, map);
    this.groundScars.record(initialView.events);
    this.projectileTrails.record(initialView.tick, projectilePositions(initialView));
    const img = (depth: number) => () =>
      skipNoOpSetters(scene.add.image(0, 0, '__DEFAULT').setDepth(depth));
    const tile = (depth: number) => () =>
      skipNoOpSetters(scene.add.tileSprite(0, 0, 64, 64, 'bridge_down').setDepth(depth));
    const text = (depth: number, size: number) => () =>
      scene.add
        .text(0, 0, '', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: `${size}px`,
          fontStyle: 'bold',
          color: '#ffffff',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(depth)
        .setResolution(2);
    this.soldiers = new KeyedPool(img(DEPTH.echoes));
    this.upperBodies = new KeyedPool(img(DEPTH.echoes));
    this.soldierArt = SoldierArt.of(scene.textures);
    this.projectiles = new KeyedPool(img(DEPTH.effects - 0.5));
    this.vehicleTurrets = new KeyedPool(img(DEPTH.echoes));
    this.remains = new KeyedPool(img(DEPTH.corpses));
    ensureBloodTextures(scene);
    this.stains = new KeyedPool(img(DEPTH.corpses - 0.2));
    this.goreGfx = scene.add.graphics().setDepth(DEPTH.effects - 0.05);
    this.miniatureShadows = new KeyedPool(img(DEPTH.echoes));
    this.liveMarkers = new KeyedPool(img(DEPTH.liveMarker));
    this.shields = new KeyedPool(img(DEPTH.shield));
    this.staticOverlays = new KeyedPool(img(DEPTH.static + 0.5));
    this.icons = new KeyedPool(img(DEPTH.icons));
    this.roleIcons = new KeyedPool(img(DEPTH.liveMarker + 0.5));
    ensureRoleIconTextures(scene);
    this.labels = new KeyedPool(text(DEPTH.labels, 11));
    this.turretBases = new KeyedPool(img(DEPTH.turrets));
    this.turretShadows = new KeyedPool(img(DEPTH.turrets - 0.25));
    this.turretGuns = new KeyedPool(img(DEPTH.turrets + 0.5));
    this.mountedShadows = new KeyedPool(img(DEPTH.turrets - 0.25));
    this.mountedGuns = new KeyedPool(img(DEPTH.turrets));
    this.mines = new KeyedPool(img(DEPTH.mines));
    this.vehicles = new KeyedPool(img(DEPTH.vehicles));
    this.boats = new KeyedPool(img(DEPTH.boats));
    this.gates = new KeyedPool(img(DEPTH.gates));
    this.levers = new KeyedPool(img(DEPTH.levers));
    this.bridgeBases = new KeyedPool(tile(DEPTH.bridges));
    this.bridgeTops = new KeyedPool(img(DEPTH.bridges + 0.5));
    this.objectives = new KeyedPool(img(DEPTH.objectives));
    this.captureBases = new KeyedPool(img(DEPTH.decals));
    this.flagPoles = new KeyedPool(img(DEPTH.objectives + 1));
    this.flags = new KeyedPool(img(DEPTH.objectives + 0.5));
    this.captureMarkers = new KeyedPool(img(DEPTH.spawnMarkers));
    this.captureLabels = new KeyedPool(text(DEPTH.labels, 12));
    ensureDashTexture(scene);
    this.links = new KeyedPool(() =>
      scene.add
        .tileSprite(0, 0, DASH * 2, 2, DASH_TEXTURE)
        .setOrigin(0, 0.5)
        .setDepth(DEPTH.overlays),
    );
    this.allPools = [
      this.projectiles,
      this.vehicleTurrets,
      this.remains,
      this.stains,
      this.soldiers,
      this.upperBodies,
      this.miniatureShadows,
      this.liveMarkers,
      this.shields,
      this.staticOverlays,
      this.icons,
      this.roleIcons,
      this.labels,
      this.turretBases,
      this.turretShadows,
      this.turretGuns,
      this.mountedShadows,
      this.mountedGuns,
      this.mines,
      this.vehicles,
      this.boats,
      this.gates,
      this.levers,
      this.bridgeBases,
      this.bridgeTops,
      this.objectives,
      this.captureBases,
      this.flagPoles,
      this.flags,
      this.captureMarkers,
      this.captureLabels,
      this.links,
    ];
    this.effectImages = new FreeList(() =>
      scene.add.sprite(0, 0, '__DEFAULT').setDepth(DEPTH.effects),
    );
    this.overlayGfx = scene.add.graphics().setDepth(DEPTH.overlays);
    this.coverGfx = scene.add.graphics().setDepth(DEPTH.icons);
    this.fire = new FireLayer(scene);
    this.smokeGfx = scene.add.graphics().setDepth(DEPTH.overlays - 1);
    this.flareGfx = scene.add.graphics().setDepth(DEPTH.fog + 0.5); // it shines through the dark
    if (isRaining(map.weather) || map.weather?.kind === 'snow')
      this.rainGfx = scene.add.graphics().setDepth(DEPTH.overlays - 0.5);
    this.grenadeGfx = scene.add.graphics().setDepth(DEPTH.bridges + 0.5);
    this.projectileTrailGfx = scene.add.graphics().setDepth(DEPTH.effects - 1);
    this.projectileCoreGfx = scene.add.graphics().setDepth(DEPTH.effects - 0.25);
    this.reticleGfx = scene.add.graphics().setDepth(DEPTH.reticle);
    this.tracerGfx = scene.add.graphics().setDepth(DEPTH.tracers);
    this.hpGfx = scene.add.graphics().setDepth(DEPTH.hpBars);
    this.reticle = scene.add.image(0, 0, 'reticle').setDepth(DEPTH.reticle).setVisible(false);
    this.speech = new WorldSpeech(scene);
    this.speech.layer.audio = settings;
    this.speech.layer.onQuake = () =>
      this.pendingCues.push({ type: 'shake', intensity: 0.008, durationMs: 220 });
    const first = scene.children.length;
    this.drawStatic();
    this.cullStatic(first);
    this.foliage = new FoliageLayer(scene, map, DEPTH.walls - 0.6);
    const beforeDraw = () => {
      const view = this.cameraView(0);
      this.cull.update(view);
      this.foliage.update(view, scene.cameras.main.zoom);
    };
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, beforeDraw);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      scene.events.off(Phaser.Scenes.Events.PRE_RENDER, beforeDraw),
    );
    this.createAtmosphere();
    this.createWinterGround();
    this.fog = opts.fog?.vision.enabled ? new FogLayer(scene, map, opts.fog, opts.beacons) : null;
    if (!this.fog) this.createRoofs(); // with it, sight cuts them away
    this.distant = opts.fog ? new DistantSounds(opts.fog) : null;
  }

  /** The mission starts over: nothing has been seen yet. */
  forgetSights(): void {
    this.fog?.forget();
  }

  /** Remembers what our soldiers saw in these earlier moments. */
  recallSights(views: Iterable<WorldView>): void {
    if (this.recalled) return; // from here on it watches for itself
    this.recalled = true;
    this.fog?.recall(views);
  }

  /** Is this enemy in sight of the player's side? Null: no fog of war right now. */
  enemyInSight(id: string): boolean | null {
    const fog = this.fog;
    return fog && this.settings.fogOfWar && fog.strength > 0.5 ? fog.model.seen.has(id) : null;
  }

  private renderFog(f: RenderFrame, a: number): void {
    const { fog, opts } = this;
    if (!fog || !opts.fog) return;
    const on = this.settings.fogOfWar;
    if (!on || f.picking) this.eye = null;
    const i = this.cur.soldiers.findIndex((s) => s.id === f.liveId);
    const live = this.cur.soldiers[i];
    if (live?.alive) {
      const prev = nearById(this.prev.soldiers, i, live.id);
      const look = live.turret ?? live.facing;
      this.eye = eyeOf(
        opts.fog,
        live,
        interpPos(prev, live, a),
        prev ? lerpAngle(prev.turret ?? prev.facing, look, a) : look,
      );
    } else if (f.arriving) {
      this.eye = { ...f.arriving, range: visionRange(opts.fog, f.arriving.roleId) };
    }
    const liveId = f.liveId;
    fog.render({
      view: this.cur,
      eye: this.eye,
      picking: !!f.picking,
      liveId,
      nowMs: f.nowMs,
      on,
      sounds: this.settings.fogSounds !== false,
      window: this.cameraView(WINDOW_MARGIN),
      viewer: this.eye ?? this.scene.cameras.main.midPoint,
    });
  }

  private isHidden(id: string): boolean {
    const s = this.cur.soldiers.find((x) => x.id === id);
    return s?.role === 'enemy' && s.alive && this.fog!.enemyAlpha(id) < 0.5;
  }

  /** Something of theirs at `p`, a body of `slack`: in sight (or no fog)? */
  private inSight(p: Vec2, slack: number): boolean {
    const fog = this.fog;
    return !fog || fog.strength < 0.5 || fog.model.inSight(p, slack);
  }

  /** Ground, water, walls, spawn markers: drawn once. */
  /** Graphics for shapes that stay put, one per part of the map so that only near ones are drawn. */
  private inPatches(
    depth: number,
    style: (g: Phaser.GameObjects.Graphics) => void,
  ): (r: Rect) => Phaser.GameObjects.Graphics {
    const size = 1024;
    const made = new Map<string, { g: Phaser.GameObjects.Graphics; box: Box }>();
    return ({ x, y, w, h }) => {
      const key = `${Math.floor(x / size)}:${Math.floor(y / size)}`;
      let patch = made.get(key);
      if (!patch) {
        const g = this.scene.add.graphics().setDepth(depth);
        style(g);
        made.set(key, (patch = { g, box: { x0: x, y0: y, x1: x, y1: y } }));
        this.cull.add(g, patch.box);
      }
      const { box } = patch;
      box.x0 = Math.min(box.x0, x - 8);
      box.y0 = Math.min(box.y0, y - 8);
      box.x1 = Math.max(box.x1, x + w + 8);
      box.y1 = Math.max(box.y1, y + h + 8);
      return patch.g;
    };
  }

  /** What the map put on the display list from `first` on is only drawn near the camera. */
  private cullStatic(first: number): void {
    const { TileSprite, Image, Text } = Phaser.GameObjects;
    for (const o of this.scene.children.list.slice(first)) {
      if (!(o instanceof TileSprite || o instanceof Image || o instanceof Text)) continue;
      this.cull.add(o, boxOf(o));
    }
  }

  private drawStatic(): void {
    const { scene, map } = this;
    scene.add
      .tileSprite(0, 0, map.width, map.height, TERRAIN_ART.G)
      .setOrigin(0)
      .setDepth(DEPTH.ground);
    if (map.ground) drawGround(scene, map);
    drawRelief(scene, map);
    for (const spawn of map.spawnPoints) {
      const transport = spawn.transport;
      if (transport?.kind !== 'truck') continue;
      const road = scene.add.graphics().setDepth(DEPTH.ground + 0.1);
      road.lineStyle(ENTRANCE.roadWidth, 0x56584d, 0.85);
      road.strokePoints(
        [...transport.path, spawn.position].map(({ x, y }) => new Phaser.Math.Vector2(x, y)),
        false,
      );
    }
    for (const w of map.water) {
      if (isPaintedRect(map.ground, w, ['W'])) continue;
      scene.add.tileSprite(w.x, w.y, w.w, w.h, TERRAIN_ART.W).setOrigin(0).setDepth(DEPTH.water);
    }
    // Ground outside this level: seen, not entered.
    if (map.bounds?.length) {
      const out = scene.add.graphics().setDepth(DEPTH.water + 0.5);
      out.fillStyle(0x05070a, 0.6);
      for (const b of map.bounds) out.fillRect(b.x, b.y, b.w, b.h);
    }
    // Neighbouring levels' ground: walkable, a light haze.
    if (map.haze?.length) {
      const hz = scene.add.graphics().setDepth(DEPTH.water + 0.4);
      hz.fillStyle(0x0a0d12, 0.22);
      for (const b of map.haze) hz.fillRect(b.x, b.y, b.w, b.h);
    }
    if (map.groundMist?.length) {
      const mist = scene.add.graphics().setDepth(DEPTH.decals + 0.1);
      for (const { x, y, w, h } of map.groundMist) {
        for (let i = 0; i < 6; i++) {
          const cy = y + h * (0.14 + 0.144 * i);
          const cx = x + w * (i % 2 === 0 ? 0.47 : 0.53);
          mist.fillStyle(0xc0c9bb, 0.07).fillEllipse(cx, cy, w * 0.94, h * 0.28);
          mist.fillStyle(0xd3d9cf, 0.06).fillEllipse(cx, cy, w * 0.74, h * 0.22);
        }
      }
    }
    // Hills: bands of lighter ground up to the top, like contours on a map.
    if (map.hills?.length) {
      const g = scene.add.graphics().setDepth(DEPTH.water + 0.2);
      const { slope } = DEFAULT_TUNING.elevation;
      for (const { rect: r } of map.hills) {
        const rise = Math.min(slope, r.w / 2, r.h / 2);
        g.fillStyle(0x10140c, 0.22).fillRoundedRect(r.x + 8, r.y + 12, r.w, r.h, rise * 0.6);
        for (let i = 0; i <= HILL_BANDS; i++) {
          const d = (rise * i) / HILL_BANDS;
          const [w, h] = [r.w - 2 * d, r.h - 2 * d];
          if (w <= 0 || h <= 0) break;
          const round = Math.min(rise * 0.6, w / 2, h / 2);
          g.fillStyle(0xe6d9a0, 0.09).fillRoundedRect(r.x + d, r.y + d, w, h, round);
          g.lineStyle(2, 0x3a3420, 0.3).strokeRoundedRect(r.x + d, r.y + d, w, h, round);
        }
      }
    }
    if (map.raisedGround?.length) {
      const g = scene.add.graphics().setDepth(DEPTH.walls - 0.4);
      for (const { x, y, w, h } of map.raisedGround ?? []) {
        g.fillStyle(0x202024, 0.4).fillRect(x + 7, y + 9, w, h);
        g.fillStyle(0x796956).fillRect(x, y, w, h);
        g.lineStyle(1, 0x514439, 0.6);
        for (let row = y + 10; row < y + h; row += 10) g.lineBetween(x, row, x + w, row);
        g.lineStyle(3, 0x352f2b).strokeRect(x, y, w, h);
      }
    }
    if (map.ladders?.length) {
      const g = scene.add.graphics().setDepth(DEPTH.walls + 0.6);
      for (const { bottom, top } of map.ladders) {
        const length = Math.hypot(top.x - bottom.x, top.y - bottom.y);
        if (length === 0) continue;
        const nx = ((top.y - bottom.y) / length) * 9;
        const ny = ((bottom.x - top.x) / length) * 9;
        g.lineStyle(4, 0xe2bf80);
        for (const side of [-1, 1]) {
          g.lineBetween(
            bottom.x + side * nx,
            bottom.y + side * ny,
            top.x + side * nx,
            top.y + side * ny,
          );
        }
        g.lineStyle(3, 0xe2bf80);
        for (let d = 2; d < length; d += 6) {
          const x = bottom.x + ((top.x - bottom.x) * d) / length;
          const y = bottom.y + ((top.y - bottom.y) * d) / length;
          g.lineBetween(x - nx, y - ny, x + nx, y + ny);
        }
      }
    }
    const shadows = this.inPatches(DEPTH.walls - 0.5, (g) => g.fillStyle(0x000000, 0.35));
    for (const w of map.walls)
      if (!isPaintedRect(map.ground, w, ['K', 'X']))
        shadows(w).fillRect(w.x + 5, w.y + 5, w.w, w.h);
    for (const w of map.walls) {
      if (isPaintedRect(map.ground, w, ['K', 'X'])) continue;
      const kind =
        map.ground?.rows[Math.floor(w.y / map.ground.cellSize)]?.[
          Math.floor(w.x / map.ground.cellSize)
        ];
      scene.add
        .tileSprite(w.x, w.y, w.w, w.h, kind === 'K' ? TERRAIN_ART.K : TERRAIN_ART.X)
        .setOrigin(0)
        .setDepth(DEPTH.walls);
    }
    const edges = this.inPatches(DEPTH.walls + 0.5, (g) => g.lineStyle(2, 0x15181b, 1));
    for (const w of map.walls)
      if (!isPaintedRect(map.ground, w, ['K', 'X'])) edges(w).strokeRect(w.x, w.y, w.w, w.h);
    const shores = this.inPatches(DEPTH.walls + 0.5, (g) => g.lineStyle(2, 0x0e2a44, 0.9));
    for (const w of map.water)
      if (!isPaintedRect(map.ground, w, ['W'])) shores(w).strokeRect(w.x, w.y, w.w, w.h);
    this.drawPaintedTrenchRims();
    for (const { image, rect } of map.scenery ?? []) {
      scene.add
        .image(rect.x, rect.y, image)
        .setOrigin(0)
        .setDisplaySize(rect.w, rect.h)
        .setDepth(DEPTH.decals);
    }

    // HQ NPCs: looks only, moved each frame by the clock (`npcPose`).
    for (const n of map.npcs ?? []) {
      const walk = n.to && npcWalk(n.npc);
      const key = walk ? walk.key : isNpcKey(n.npc) ? npcImage(n.npc) : 'npc_guard';
      this.npcSprites.push({
        def: n,
        img: scene.add
          .image(n.at.x, n.at.y, key, walk ? 0 : undefined)
          .setScale(NPC_WORLD_SCALE)
          .setDepth(DEPTH.static - 0.5),
      });
    }

    // Solid props and hedges: their picture over the wall or bush they are.
    for (const p of map.props ?? []) {
      const l = propArtLayout(p);
      scene.add
        .tileSprite(l.x, l.y, l.width, l.height, l.key)
        .setRotation(l.rotation)
        .setTileScale(l.tileScale, l.tileScaleY ?? l.tileScale)
        .setDepth(DEPTH.walls + (PROPS[p.prop].plays === 'hedge' ? -0.5 : 0.6));
    }

    // Tiled sections retain material proportions at every authored length/orientation.
    for (const c of map.cover ?? []) this.addCoverPiece(c);
    for (const sp of map.spawnPoints) {
      // Forward (capture) spawn markers are drawn with their capture point, only while ours.
      if (sp.kind === 'capture' || sp.team === 'enemy') continue;
      scene.add
        .image(sp.position.x, sp.position.y, 'spawn_marker')
        .setRotation(sp.facing)
        .setDepth(DEPTH.spawnMarkers)
        .setAlpha(0.8);
      scene.add
        .text(sp.position.x, sp.position.y + 38, strDynamic(sp.nameKey), {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '12px',
          color: '#bff5cf',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.spawnMarkers)
        .setResolution(2);
    }
  }

  /** How loud far noises are for this soldier: the weather's hush × its class's ears. */
  private hearing(liveId: string | null): number {
    const me = liveId ? this.cur.soldiers.find((s) => s.id === liveId) : undefined;
    return this.sounds.weatherGain * hearingShare(DEFAULT_TUNING, me?.roleId);
  }

  /** Call once per sim step with the views before/after it. Queues effects for that tick. */
  onStep(prev: WorldView, cur: WorldView, liveId: string | null, quiet = false): void {
    this.cur = cur;
    this.prev = prev;
    if (quiet) this.clearScrubEffects();
    this.groundScars.record(cur.events);
    this.fire.record(cur.events);
    this.projectileTrails.record(cur.tick, projectilePositions(cur));
    this.noteShots(cur);
    for (const t of cur.turrets) if (t.state !== 'windup') this.windupTargets.delete(t.id);
    // State changes that have no event of their own.
    if (!quiet && cur.tick - lightningAge(this.map.weather, cur.tick) > prev.tick) {
      this.pendingCues.push({ type: 'sound', key: 'sfx_thunder', x: null, y: null, gain: 1 });
    }
    for (let i = 0; i < cur.mines.length; i++) {
      const m = cur.mines[i]!;
      if (m.state === 'armed' && nearById(prev.mines, i, m.id)?.state === 'idle') {
        this.pendingCues.push({ type: 'sound', key: 'sfx_mine_armed', x: m.x, y: m.y, gain: 1 });
      }
    }
    for (const e of cur.events) {
      if (e.kind !== 'captureStageChanged') continue;
      const c = cur.capturePoints.find((x) => x.id === e.id);
      if (c) this.pendingCues.push({ type: 'sound', key: 'sfx_capture', x: c.x, y: c.y, gain: 1 });
    }
    if (cur.events.length) {
      for (const c of eventCues(cur.events, {
        ...cueContextFromView(cur, liveId),
        coverBreak: (id) => this.coverBreaks.get(id),
      })) {
        if (!quiet || (c.type !== 'blood' && c.type !== 'propBreak')) this.pendingCues.push(c);
      }
    }
    if (!quiet && liveId) this.fog?.hear(prev, cur, liveId, this.hearing(liveId));
    this.speech.enabled = this.settings.speech !== false;
    this.speech.onStep(cur, liveId, this.lastPointer, this.now, quiet);
  }

  /** Shots and reloads, for the soldiers' arms and the vehicles' guns. */
  private noteShots(cur: WorldView): void {
    for (const e of cur.events) {
      if (e.kind === 'shotFired' || e.kind === 'rocketLaunched') {
        this.drives.get(e.by)?.fired(e.tick);
        const muzzle = this.muzzleOf(e.by, e.angle);
        const from = { x: e.fromX, y: e.fromY };
        if (muzzle) this.muzzles.set(e.by, { from, muzzle, tick: e.tick });
        else this.muzzles.delete(e.by);
      }
      if (e.kind === 'shotFired' || e.kind === 'flameSprayed') this.motion(e.by).fired(e.tick);
      else if (e.kind === 'rocketLaunched') {
        this.motion(e.by).fired(e.tick);
        this.motion(e.by).reloads(e.tick + ROCKET_RELOAD_TICKS);
      } else if (e.kind === 'grenadeThrown' && !e.mortar) {
        // Frag grenades from the belt have no pictures: only those with nothing else in hand.
        const roleId = cur.soldiers.find((x) => x.id === e.by)?.roleId;
        if (roleId === 'grenadier' || roleId === 'molotov') this.motion(e.by).threw(e.tick);
      } else if (e.kind === 'grenadeThrown') {
        this.motion(e.by).fired(e.tick);
        this.motion(e.by).reloads(e.tick + ROCKET_RELOAD_TICKS);
      } else if (e.kind === 'reloading') {
        // The game follows everyone else's reload itself.
        const s = cur.soldiers.find((x) => x.id === e.by);
        if (s && s.reloading === undefined) this.motion(e.by).reloads(e.tick);
      }
    }
  }

  private motion(id: string): SoldierMotion {
    let motion = this.motions.get(id);
    if (!motion) this.motions.set(id, (motion = new SoldierMotion()));
    return motion;
  }

  /** Feed arbitrary cues (the gallery replays fixture events this way). */
  pushCues(cues: readonly Cue[]): void {
    this.pendingCues.push(...cues);
  }

  /** Interpolated position of the live soldier from the last render. */
  get liveRenderPos(): Vec2 | null {
    return this.livePos;
  }

  /** Where a soldier will be drawn this frame (for the camera), or null if absent. */
  soldierRenderPos(id: string, alpha: number): Vec2 | null {
    const s = this.cur.soldiers.find((x) => x.id === id);
    if (!s) return null;
    const prev = this.prev.soldiers.find((x) => x.id === id);
    return interpPos(prev, s, this.settings.interpolation ? alpha : 1);
  }

  get pooledObjectCount(): number {
    return this.allPools.reduce(
      (n, p) => n + (p as KeyedPool<Img>).totalCount,
      this.groundScars.pooledCount,
    );
  }

  /** Game objects drawn last frame (pooled entity objects in use + live effects). */
  get drawnObjectCount(): number {
    return (
      this.allPools.reduce(
        (n, p) => n + (p as KeyedPool<Img>).activeCount,
        this.groundScars.drawnCount,
      ) + this.effects.length
    );
  }

  /** Soldiers skipped last frame because they were off screen. */
  culledSoldiers = 0;

  render(f: RenderFrame): void {
    const a = this.settings.interpolation ? f.alpha : 1;
    this.now = f.nowMs;
    this.groundScars.render(f.scarTick ?? this.cur.tick);
    const me = f.liveId ? this.cur.soldiers.find((soldier) => soldier.id === f.liveId) : undefined;
    const viewer = me ?? this.scene.cameras.main.midPoint;
    const roof = roofAt(this.map, viewer);
    this.weatherListenerSheltered = !!roof;
    for (const { rect, surface } of this.roofSprites) {
      // Indoors, every roof is off; without a soldier, the one under the camera.
      surface.setVisible(me ? !roof : !rectContains(rect, viewer));
    }
    this.sounds.weatherGain = roof ? 1 : weatherHearing(this.map.weather, this.cur.tick);
    const tick = f.scarTick ?? this.cur.tick;
    this.flushCues(f.nowMs, tick);
    if (this.distant) {
      const hearing = this.hearing(f.liveId);
      for (const s of this.distant.arrived(this.cur.tick, viewer, hearing)) {
        this.sounds.playFar(s.key, s.gain, f.nowMs);
      }
    }
    for (const p of this.allPools) p.begin();
    this.overlayGfx.clear();
    this.goreGfx.clear();
    this.hpGfx.clear();
    this.livePos = null;

    this.renderFog(f, a);
    this.drawBridges(a);
    this.drawGates();
    this.drawLevers();
    this.drawMountedGuns(a, f);
    const mistViewer =
      this.map.groundMist?.length && f.liveId
        ? this.cur.soldiers.find((s) => s.id === f.liveId)
        : undefined;
    this.drawMines(f.nowMs, mistViewer);
    this.drawObjectives();
    const { soldierArt: art, soldierFps, soldierSize } = this.settings;
    this.soldierArt.sync({
      on: art === 'baked',
      fps: Number(soldierFps),
      size: Number(soldierSize),
    });
    this.drawNpcs(f.nowMs);
    this.drawCapturePoints(f.nowMs);
    this.drawBoats(a);
    this.drawVehicles(a);
    this.drawTurrets(a, f);
    this.drawFog(a);
    this.drawRain(a);
    this.drawSmoke(a);
    this.drawFlares(a);
    this.fire.render(
      this.cur,
      f.nowMs,
      (id) =>
        // Flames don't give away an enemy nobody sees.
        this.fog && this.isHidden(id) ? null : (this.soldierRenderPos(id, a) ?? null),
      (id) => this.gunTips.get(id),
    );
    this.drawSoldiers(a, f);
    this.drawCoverAndThrows(f);
    this.drawRubble();
    this.drawGrenades(a, f);

    for (const p of this.allPools) p.end();
    this.drawEffects(f.nowMs, tick);
    if (f.throwing) this.drawThrow(f.pointer, f.throwing);
    else this.drawReticle(f.pointer, f.liveId);
    this.updateLoops();
    this.lastPointer = f.pointer;
    // Words don't give away an enemy nobody sees.
    this.speech.render(f.nowMs, (id) =>
      this.fog && this.isHidden(id) ? null : this.soldierRenderPos(id, a),
    );
  }

  private addCoverPiece(c: CoverDef): void {
    const l = coverArtLayout(c, false);
    const make = (dx: number, dy: number) =>
      this.scene.add
        .tileSprite(l.x + dx, l.y + dy, l.width, l.height, l.key)
        .setRotation(l.rotation)
        .setTileScale(l.tileScale, l.tileScaleY ?? l.tileScale);
    const sprite = make(0, 0).setDepth(DEPTH.walls);
    const contact = make(3, 3)
      .setTint(0x000000)
      .setAlpha(0.28)
      .setDepth(DEPTH.walls - 0.25);
    this.coverPieces.set(c.id, { sprite, shadow: contact });
    const style = coverBreakStyle(c);
    if (style) {
      this.coverBreaks.set(c.id, {
        style,
        span: Math.min(260, Math.max(64, Math.hypot(l.width, l.height) * 1.45)),
        rotation: l.rotation,
      });
    }
    if (c.material === 'tree') {
      // Leaves overhead, see-through so nobody is lost under them.
      const { w } = propPixels('tree_canopy');
      this.scene.add
        .image(l.x, l.y, propImage('tree_canopy'))
        .setScale((PROPS.tree_canopy.size[0] * BLOCK_TUNING.floorPlan.unitsPerFoot) / w)
        .setAlpha(0.4)
        .setDepth(DEPTH.icons - 1);
    }
  }

  /** Engineers' sandbags, as map-like cover defs. */
  private builtDefs(): CoverDef[] {
    return (this.cur.builtCover ?? []).map((b) => ({
      id: b.id,
      rect: b.rect,
      material: 'sandbags',
    }));
  }

  /** Texture swap only; destruction/collision still belongs entirely to the sim. */
  private drawRubble(): void {
    const down = this.cur.coverDestroyed ?? [];
    const built = this.builtDefs();
    const ready = down.length
      ? RUBBLE_IMAGES.reduce((n, key) => n + Number(this.scene.textures.exists(key)), 0)
      : 0;
    const key = `${down.join(',')}|${built.map((b) => b.id).join(',')}|${ready}`;
    if (key === this.rubbleKey) return;
    this.rubbleKey = key;
    // Built pieces come and go with the timeline (a replay restarts, an echo builds again).
    for (const id of [...this.coverPieces.keys()]) {
      if (!id.startsWith('sb:') || built.some((b) => b.id === id)) continue;
      const p = this.coverPieces.get(id)!;
      p.sprite.destroy();
      p.shadow.destroy();
      this.coverPieces.delete(id);
    }
    for (const b of built) if (!this.coverPieces.has(b.id)) this.addCoverPiece(b);
    for (const def of [...(this.map.cover ?? []), ...built]) {
      const destroyed = down.includes(def.id);
      const piece = this.coverPieces.get(def.id)!;
      const l = coverArtLayout(def, destroyed);
      const visible = !destroyed || this.scene.textures.exists(l.key);
      piece.sprite.setVisible(visible);
      piece.shadow.setVisible(!destroyed);
      if (!visible) continue;
      piece.sprite
        .setTexture(l.key)
        .setSize(l.width, l.height)
        .setTileScale(l.tileScale, l.tileScaleY ?? l.tileScale)
        .setDepth(destroyed ? DEPTH.decals : DEPTH.walls);
    }
  }

  /**
   * The live soldier's cover arcs: one arc per nearby cover piece or wall, pointing
   * at it, thicker and darker for better cover. Plus the Grenadier's wind-up ring at the aimed
   * landing point, filling up as the throw winds up.
   */
  private drawCoverAndThrows(f: RenderFrame): void {
    const g = this.coverGfx;
    g.clear();
    // The view's arcs belong to its live soldier.
    const live = f.liveId
      ? this.cur.soldiers.find((x) => x.id === f.liveId)
      : this.cur.soldiers.find((x) => x.role === 'live' && x.alive);
    const pos = this.livePos;
    if (!live || !live.alive || !pos) return;
    const r = this.opts.spriteRadius + 7;
    for (const arc of this.cur.coverArcs ?? []) {
      const v = Math.max(0, Math.min(1, arc.value));
      g.lineStyle(2.5 + v * 3.5, 0x101418, 0.5 + v * 0.45);
      g.beginPath();
      g.arc(pos.x, pos.y, r, arc.angle - arc.halfWidth, arc.angle + arc.halfWidth, false);
      g.strokePath();
      g.lineStyle(1.5, 0xffffff, 0.35 + v * 0.45);
      g.beginPath();
      g.arc(
        pos.x,
        pos.y,
        r + 3 + v * 2,
        arc.angle - arc.halfWidth,
        arc.angle + arc.halfWidth,
        false,
      );
      g.strokePath();
    }
    // (A mortar's shell lands at the reticle itself.)
    if (live.windup !== undefined && live.windupAim !== undefined && !live.lob) {
      const tx = pos.x + Math.cos(live.facing) * live.windupAim;
      const ty = pos.y + Math.sin(live.facing) * live.windupAim;
      const ringR = 18;
      g.lineStyle(2, 0xffffff, 0.35);
      g.strokeCircle(tx, ty, ringR);
      g.lineStyle(4, 0xffd34d, 0.95);
      g.beginPath();
      g.arc(tx, ty, ringR, -Math.PI / 2, -Math.PI / 2 + live.windup * 2 * Math.PI, false);
      g.strokePath();
    }
  }

  /** Grenades in flight: a shadow on the ground and the grenade raised by its height. */
  private drawGrenades(a: number, f: RenderFrame): void {
    const g = this.grenadeGfx;
    g.clear();
    this.projectileTrailGfx.clear();
    this.projectileCoreGfx.clear();
    const renderTick = lerp(this.prev.tick, this.cur.tick, a);
    const zoom = Math.max(
      1 / PROJECTILE_VISUAL_TUNING.maxZoomCompensation,
      this.scene.cameras.main.zoom,
    );
    // Histories contain actual travel only; never a predicted line out to weapon range.
    const prevB = this.prev.bullets ?? [];
    const bullets = this.cur.bullets ?? [];
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i]!;
      const p = nearById(prevB, i, b.id);
      const id = `bullet:${b.id}`;
      const real = { x: p ? lerp(p.x, b.x, a) : b.x, y: p ? lerp(p.y, b.y, a) : b.y };
      const seen = this.shotAt(id, b.by, real, b.angle);
      if (!seen) continue;
      const { x, y } = seen;
      const style = projectileStyle(b.hostile, b.by, f.liveId);
      const alpha = style.alpha * (style.alpha < 1 && this.settings.dimEchoes ? 0.7 : 1);
      this.drawProjectile(id, bulletArt(b.weapon), x, y, b.angle, b.hostile).setAlpha(alpha);
      this.drawProjectileTrail(id, x, y, renderTick, zoom, style, alpha, b.weapon === 'shotgun');
      this.drawProjectileCore(x, y, b.angle, zoom, style.core, alpha);
    }
    // Tank shells use the large pointed round; bazookas use the finned rocket.
    const prevR = this.prev.rockets ?? [];
    for (const r of this.cur.rockets ?? []) {
      const p = prevR.find((x) => x.id === r.id);
      const id = `rocket:${r.id}`;
      const real = { x: p ? lerp(p.x, r.x, a) : r.x, y: p ? lerp(p.y, r.y, a) : r.y };
      const seen = this.shotAt(id, r.by, real, r.angle);
      if (!seen) continue;
      const { x, y } = seen;
      const style = projectileStyle(r.hostile ?? false, r.by, f.liveId);
      const alpha = style.alpha * (style.alpha < 1 && this.settings.dimEchoes ? 0.7 : 1);
      this.drawProjectile(
        id,
        r.shell ? 'rifle' : 'rocket',
        x,
        y,
        r.angle,
        r.hostile ?? false,
        r.shell ? 1.25 : 1,
      ).setAlpha(alpha);
      this.drawProjectileTrail(id, x, y, renderTick, zoom, style, alpha, false, !r.shell);
      if (r.shell) this.drawProjectileCore(x, y, r.angle, zoom, style.core, alpha);
    }
    const prev = this.prev.grenades ?? [];
    for (const gr of this.cur.grenades ?? []) {
      const p = prev.find((x) => x.id === gr.id);
      const x = p ? lerp(p.x, gr.x, a) : gr.x;
      const y = p ? lerp(p.y, gr.y, a) : gr.y;
      const z = p ? lerp(p.z, gr.z, a) : gr.z;
      const cam = this.scene.cameras.main;
      const origin = cam.getWorldPoint(0, 0);
      const shadow = cam.getWorldPoint(z * 0.15 * cam.zoom, z * 0.15 * cam.zoom);
      const raised = cam.getWorldPoint(0, -z * 0.6 * cam.zoom);
      const sx = x + shadow.x - origin.x;
      const sy = y + shadow.y - origin.y;
      const width =
        PROJECTILE_VISUAL_TUNING.grenadeShadowWidth +
        z * PROJECTILE_VISUAL_TUNING.grenadeShadowHeightSpread;
      const opacity = Math.max(0.22, 0.44 - z * 0.004);
      // Soft outer penumbra, darker contact center; higher grenades cast broader, fainter shadows.
      g.fillStyle(0x000000, opacity * 0.25);
      g.fillEllipse(sx, sy, width * 1.5, width);
      g.fillStyle(0x000000, opacity * 0.45);
      g.fillEllipse(sx, sy, width, width * 0.66);
      g.fillStyle(0x000000, opacity * 0.6);
      g.fillEllipse(sx, sy, width * 0.62, width * 0.4);
      const blink = gr.fuse > 0.7 && Math.floor(f.nowMs / 90) % 2 === 0;
      const obj = this.drawProjectile(
        `grenade:${gr.id}`,
        'grenade',
        x + raised.x - origin.x,
        y + raised.y - origin.y,
        0,
        false,
        1 + z * 0.0075,
      );
      if (blink) obj.setTint(0xff5040);
    }
  }

  private drawProjectileTrail(
    id: string,
    x: number,
    y: number,
    tick: number,
    zoom: number,
    style: ReturnType<typeof projectileStyle>,
    alpha: number,
    pellet: boolean,
    smoke = false,
  ): void {
    if (!this.settings.tracers) return;
    const t = PROJECTILE_VISUAL_TUNING;
    const segments = this.projectileTrails.segments(
      id,
      x,
      y,
      tick,
      ((smoke ? t.smokeMs : t.trailMs) / 1000) * TICKS_PER_SECOND,
      smoke ? t.smokeMaxLength : pellet ? t.pelletTrailMaxLength : t.trailMaxLength,
    );
    const g = this.projectileTrailGfx;
    for (const s of segments) {
      const fade = s.strength * alpha;
      const width = ((smoke ? 5 : t.minCorePixels) * (0.3 + 0.7 * s.strength)) / zoom;
      g.lineStyle(width + 2 / zoom, 0x171b20, fade * (smoke ? 0.18 : 0.65));
      g.lineBetween(s.x0, s.y0, s.x1, s.y1);
      g.lineStyle(width, style.color, fade * (smoke ? 0.4 : 0.9));
      g.lineBetween(s.x0, s.y0, s.x1, s.y1);
      if (!smoke) {
        g.lineStyle(width * 0.45, style.core, fade * 0.8);
        g.lineBetween(s.x0, s.y0, s.x1, s.y1);
      }
    }
  }

  private drawProjectileCore(
    x: number,
    y: number,
    angle: number,
    zoom: number,
    color: number,
    alpha: number,
  ): void {
    const g = this.projectileCoreGfx;
    const width = PROJECTILE_VISUAL_TUNING.minCorePixels / zoom;
    const dx = Math.cos(angle) * width;
    const dy = Math.sin(angle) * width;
    g.lineStyle(width + 2 / zoom, 0x171b20, alpha * 0.9);
    g.lineBetween(x - dx, y - dy, x + dx, y + dy);
    g.lineStyle(width, color, alpha);
    g.lineBetween(x - dx, y - dy, x + dx, y + dy);
  }

  private drawProjectile(
    id: string,
    art: ProjectileArt,
    x: number,
    y: number,
    angle: number,
    hostile: boolean,
    scale = 1,
  ): Img {
    const spec = PROJECTILE_ART[art];
    const obj = this.projectiles.get(id);
    obj
      .setTexture(spec.key)
      .setPosition(x, y)
      .setRotation(angle)
      .setScale((spec.displayWidth / spec.width) * scale)
      .setAlpha(1);
    obj.clearTint();
    if (hostile) obj.setTint(0xff997a);
    return obj;
  }

  // ---- cues ---------------------------------------------------------------------------------

  private flushCues(nowMs: number, tick: number): void {
    if (this.pendingCues.length === 0) return;
    const cues = this.pendingCues;
    this.pendingCues = [];
    const r = this.opts.spriteRadius;
    let shown: Rect | undefined;
    const screen = () => {
      if (!shown) {
        const v = this.cameraView(WINDOW_MARGIN);
        shown = { x: v.x0, y: v.y0, w: v.x1 - v.x0, h: v.y1 - v.y0 };
      }
      return shown;
    };
    let bloodBounds: ReturnType<WorldRenderer['cameraView']> | undefined;
    for (const c of cues) {
      switch (c.type) {
        case 'tracer':
          if (this.settings.tracers || c.style === 'incoming' || c.style === 'fragment') {
            this.tracers.push({ ...c, startMs: nowMs });
          }
          break;
        case 'muzzle': {
          const { muzzle } = this.muzzles.get(c.byId) ?? {};
          const off = muzzle ? FLASH_AHEAD : c.hostile ? 30 : r * 1.7;
          const flash = along(muzzle ?? c, c.angle, off);
          this.spawnEffect(
            'muzzle_flash',
            flash.x,
            flash.y,
            nowMs,
            70,
            c.hostile ? 1.2 : 0.8,
            0.2,
            c.angle,
          );
          if (muzzle) this.effects.at(-1)!.gunOf = c.byId;
          break;
        }
        case 'impact': {
          const row = impactRow(c.x, c.y, c.metal);
          const impactScale = c.metal ? 0.42 : 0.28;
          const obj = this.effectImages.take();
          obj
            .stop()
            .setTexture(IMPACT_SHEET.key, row * IMPACT_SHEET.columns)
            .setPosition(c.x, c.y)
            .setRotation(0)
            .setScale(impactScale)
            .setAlpha(1);
          obj.play(impactAnimationKey(row));
          this.effects.push({
            obj,
            startMs: nowMs,
            durationMs: (IMPACT_SHEET.columns / IMPACT_SHEET.frameRate) * 1000,
            baseScale: impactScale,
            grow: 0,
            animated: true,
          });
          break;
        }
        case 'explosion': {
          const spec = EXPLOSION_SHEETS[c.size];
          const obj = this.effectImages.take();
          obj
            .stop()
            .setTexture(spec.key, c.variation * spec.columns)
            .setPosition(c.x, c.y)
            .setRotation(0)
            .setScale((c.radius * 2) / spec.frameWidth)
            .setAlpha(1);
          obj.play(explosionAnimationKey(c.size, c.variation));
          this.effects.push({
            obj,
            startMs: nowMs,
            durationMs: explosionDurationMs(c.size),
            baseScale: obj.scaleX,
            grow: 0,
            animated: true,
          });
          break;
        }
        case 'propBreak': {
          const { key, side, frames, ticksPerFrame } = PROP_BREAK_SHEET;
          const age = tick - c.tick;
          if (age < 0) {
            this.pendingCues.push(c);
            break;
          }
          if (age >= frames * ticksPerFrame || !this.scene.textures.exists(key)) break;
          const row = BREAK_STYLES.indexOf(c.style);
          const scale = c.span / side;
          this.spawnEffect(key, c.x, c.y, nowMs, 0, scale, 0, c.rotation);
          this.effects.at(-1)!.propBreak = { tick: c.tick, row };
          break;
        }
        case 'hitFlash':
          this.hitFlashUntil.set(c.targetId, nowMs + HIT_FLASH_MS);
          break;
        case 'blood': {
          if (c.tick > tick) {
            this.pendingCues.push(c);
            break;
          }
          if (this.activeBlood >= MAX_BLOOD_EFFECTS) break;
          const { x0, y0, x1, y1 } = (bloodBounds ??= this.cameraView(r * 2));
          if (c.x < x0 || c.x > x1 || c.y < y0 || c.y > y1) break;
          this.spawnEffect(
            'fx_blood_splatter',
            c.x + Math.cos(c.angle) * r * 0.65 * (c.size ?? 1),
            c.y + Math.sin(c.angle) * r * 0.65 * (c.size ?? 1),
            nowMs,
            165 * (c.size ?? 1),
            ((r * 2.25) / fitPx('fx_blood_splatter')) * (c.size ?? 1),
            0.36,
            c.angle,
            c.tick,
          );
          break;
        }
        case 'windup':
          this.windupTargets.set(c.turretId, c.targetId);
          break;
        case 'sound':
          if (c.key === 'sfx_thunder' && this.weatherListenerSheltered) break;
          // A blast off screen is heard when its wave gets here.
          if (this.distant && c.far && c.x !== null && c.y !== null) {
            const at = { x: c.x, y: c.y };
            if (!rectContains(screen(), at)) {
              this.sounds.prepareFar(c.key); // ready before it gets here
              this.distant.add({ key: c.key, kind: c.far, at, gain: c.gain }, this.cur.tick);
              break;
            }
          }
          this.sounds.play(
            c.key,
            c.gain,
            c.x !== null && c.y !== null ? { x: c.x, y: c.y } : null,
            nowMs,
          );
          break;
        case 'liveDamaged':
        case 'shake':
          break;
      }
      this.onCue(c);
    }
  }

  private spawnEffect(
    key: ImageKey,
    x: number,
    y: number,
    nowMs: number,
    durationMs: number,
    scale: number,
    grow: number,
    rotation = 0,
    bloodTick?: number,
  ): void {
    const obj = this.effectImages.take();
    obj.stop().setTexture(key).setPosition(x, y).setRotation(rotation).setScale(scale).setAlpha(1);
    this.effects.push({ obj, startMs: nowMs, durationMs, baseScale: scale, grow, bloodTick });
    if (bloodTick !== undefined) this.activeBlood++;
  }

  private retireEffect(index: number): void {
    const effect = this.effects[index]!;
    effect.obj.stop();
    this.effectImages.give(effect.obj);
    this.effects.splice(index, 1);
    if (effect.bloodTick !== undefined) this.activeBlood--;
  }

  private clearScrubEffects(): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]!;
      if (e.bloodTick !== undefined || e.propBreak) this.retireEffect(i);
    }
    for (let i = this.pendingCues.length - 1; i >= 0; i--) {
      const type = this.pendingCues[i]!.type;
      if (type === 'blood' || type === 'propBreak') this.pendingCues.splice(i, 1);
    }
  }

  private drawEffects(nowMs: number, tick: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]!;
      if (e.propBreak) {
        const { frames, ticksPerFrame } = PROP_BREAK_SHEET;
        const age = tick - e.propBreak.tick;
        const frame = Math.floor(age / ticksPerFrame);
        if (frame < 0 || frame >= frames) this.retireEffect(i);
        else e.obj.setFrame(e.propBreak.row * frames + frame);
        continue;
      }
      const t = (nowMs - e.startMs) / e.durationMs;
      // Native animations start on Sprite.preUpdate (one frame after a cue is flushed).
      // Let completion retire them so the last frame is never clipped by the wall-clock timer.
      if (
        (e.animated ? !e.obj.anims.isPlaying : t >= 1) ||
        (e.bloodTick !== undefined && e.bloodTick > tick)
      ) {
        this.retireEffect(i);
        continue;
      }
      const tip = e.gunOf === undefined ? undefined : this.gunTips.get(e.gunOf);
      if (tip) {
        const { x, y } = along(tip, tip.angle, FLASH_AHEAD);
        e.obj.setPosition(x, y).setRotation(tip.angle);
      }
      if (!e.animated) e.obj.setAlpha(1 - t * t).setScale(e.baseScale * (1 + e.grow * t));
    }
    const g = this.tracerGfx;
    g.clear();
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i]!;
      const t = (nowMs - tr.startMs) / TRACER_MS;
      if (t >= 1) {
        this.tracers.splice(i, 1);
        continue;
      }
      const s = TRACER_STYLE[tr.style];
      const incoming = tr.style === 'incoming' && this.settings.incomingFire;
      if (incoming) {
        g.lineStyle(s.width * 3, s.color, 0.25 * (1 - t));
        g.lineBetween(tr.fromX, tr.fromY, tr.toX, tr.toY);
      }
      const st = incoming || tr.style !== 'incoming' ? s : TRACER_STYLE.hostile;
      // Dimmed echoes: their tracers fade back too, so the live soldier's and incoming fire pop.
      const dim = tr.style === 'friendly' && this.settings.dimEchoes ? 0.35 : 1;
      g.lineStyle(st.width, st.color, st.alpha * dim * (1 - t));
      g.lineBetween(tr.fromX, tr.fromY, tr.toX, tr.toY);
    }
  }

  // ---- entities -----------------------------------------------------------------------------

  private applyHitFlash(obj: Img, id: string, nowMs: number): boolean {
    const until = this.hitFlashUntil.get(id);
    if (until !== undefined && nowMs < until) {
      obj.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      return true;
    }
    if (until !== undefined) this.hitFlashUntil.delete(id);
    return false;
  }

  private clearTint(obj: Img): void {
    // Most objects are untinted most frames: nothing to clear.
    if (!obj.isTinted) return;
    obj.clearTint();
    obj.setTintMode(Phaser.TintModes.MULTIPLY);
  }

  private hpBar(
    x: number,
    y: number,
    width: number,
    hp: number,
    maxHp: number,
    live = false,
    opacity = 1,
  ) {
    const mode = this.settings.hpBars;
    if (mode === 'off' || maxHp <= 0) return;
    const frac = Math.max(0, Math.min(1, hp / maxHp));
    if (mode === 'damaged' && frac >= 1) return;
    const g = this.hpGfx;
    const h = live ? 5 : 4;
    g.fillStyle(0x000000, 0.7 * opacity).fillRect(x - width / 2 - 1, y - 1, width + 2, h + 2);
    const color = frac > 0.5 ? 0x4cd964 : frac > 0.25 ? 0xff9f0a : 0xff3b30;
    g.fillStyle(color, opacity).fillRect(x - width / 2, y, width * frac, h);
  }

  /** Draw the perimeter of the painted cells so internal joins have no visible lip. */
  private drawPaintedTrenchRims(): void {
    const ground = this.map.ground;
    if (!ground || !ground.rows.some((row) => row.includes('T'))) return;
    const g = this.scene.add.graphics().setDepth(DEPTH.walls - 0.55);
    drawTrenchRims(graphicsConcealmentPainter(g), ground.rows, ground.cellSize);
  }

  private createAtmosphere(): void {
    const { map, scene } = this;
    if (!map.mist?.length && map.weather?.kind !== 'fog') return;
    const key = 'aoo-mist-bank';
    if (!scene.textures.exists(key)) {
      const texture = scene.textures.createCanvas(key, 128, 128);
      if (!texture) return;
      const ctx = texture.context;
      const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(226,235,231,0.96)');
      grad.addColorStop(0.5, 'rgba(211,224,219,0.78)');
      grad.addColorStop(0.83, 'rgba(203,217,214,0.4)');
      grad.addColorStop(1, 'rgba(203,217,214,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      texture.refresh();
    }
    for (const r of map.mist ?? []) {
      this.drawBank(
        [],
        {
          x: r.x - r.w * 0.11,
          y: r.y - r.h * 0.11,
          w: r.w * 1.22,
          h: r.h * 1.22,
        },
        0.32,
      );
    }
    for (const bank of fogBanksAt(map.weather, this.cur.tick)) {
      const sprites: Img[] = [];
      this.fogSprites.push(sprites);
      this.drawBank(
        sprites,
        {
          x: bank.x - bank.radius,
          y: bank.y - bank.radius,
          w: 2 * bank.radius,
          h: 2 * bank.radius,
        },
        0.43,
      );
    }
  }

  private drawBank(sprites: Img[], rect: Rect, alpha: number): void {
    const pieces = this.map.roofs?.length ? uncoveredRects(rect, this.map.roofs) : [rect];
    for (const [i, piece] of pieces.entries()) {
      const sprite = (sprites[i] ??= this.scene.add
        .image(0, 0, 'aoo-mist-bank')
        .setOrigin(0)
        .setDepth(DEPTH.overlays - 2)
        .setAlpha(alpha));
      sprite.setVisible(true).setPosition(rect.x, rect.y).setDisplaySize(rect.w, rect.h);
      if (this.map.roofs?.length) {
        sprite.setCrop(
          ((piece.x - rect.x) * 128) / rect.w,
          ((piece.y - rect.y) * 128) / rect.h,
          (piece.w * 128) / rect.w,
          (piece.h * 128) / rect.h,
        );
      }
    }
    for (let i = pieces.length; i < sprites.length; i++) sprites[i]!.setVisible(false);
  }

  private drawFog(a: number): void {
    if (!this.fogSprites.length) return;
    const prev = fogBanksAt(this.map.weather, this.prev.tick);
    const current = fogBanksAt(this.map.weather, this.cur.tick);
    current.forEach((bank, i) => {
      const x = lerp(prev[i]!.x, bank.x, a) - bank.radius;
      const y = lerp(prev[i]!.y, bank.y, a) - bank.radius;
      if (!this.map.roofs?.length) this.fogSprites[i]![0]!.setPosition(x, y);
      else
        this.drawBank(this.fogSprites[i]!, { x, y, w: 2 * bank.radius, h: 2 * bank.radius }, 0.43);
    });
  }

  private createWinterGround(): void {
    const { map, scene } = this;
    const roofs = map.roofs ?? [];
    if (map.ice && map.water.length) {
      const ice = scene.add.graphics().setDepth(DEPTH.water + 0.1);
      const gleam = scene.add.graphics().setDepth(DEPTH.water + 0.2);
      for (const water of map.water) {
        for (const rect of uncoveredRects(water, roofs)) {
          const { x, y, w, h } = rect;
          ice.fillStyle(0x85c6dc, 0.9).fillRect(x, y, w, h);
          gleam.lineStyle(2, 0xcceefa, 0.5).strokeRect(x, y, w, h);
          for (let along = 14; along < w; along += 36) {
            const reach = Math.min(along, h / 3);
            gleam.lineBetween(x + along, y + h / 4, x + along - reach, y + h / 4 + reach);
          }
        }
      }
    }
    if (map.weather?.kind !== 'snow') return;
    const key = 'aoo-snow-cover';
    if (!scene.textures.exists(key)) {
      const texture = scene.textures.createCanvas(key, 64, 64);
      if (!texture) return;
      const ctx = texture.context;
      ctx.fillStyle = '#e4eef4';
      ctx.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = i % 2 ? '#f9fcff' : '#d2e2eb';
        ctx.fillRect((i * 27) % 64, (i * 43) % 64, (i % 4) + 1, 2);
      }
      texture.refresh();
    }
    const ground = { x: 0, y: 0, w: map.width, h: map.height };
    for (const { x, y, w, h } of uncoveredRects(ground, [...roofs, ...map.water])) {
      this.snowCover.push(
        scene.add
          .tileSprite(x, y, w, h, key)
          .setOrigin(0)
          .setDepth(DEPTH.water + 0.3),
      );
    }
  }

  private createRoofs(): void {
    for (const rect of this.map.roofs ?? []) {
      const { x, y, w, h } = rect;
      const color = (c: string) => Phaser.Display.Color.HexStringToColor(c).color;
      const g = this.scene.add.graphics().setDepth(DEPTH.roofs);
      g.fillStyle(color(ROOF_LOOK.color)).fillRect(x, y, w, h);
      g.lineStyle(2, color(ROOF_LOOK.seam));
      for (let stripe = ROOF_LOOK.seams; stripe < w; stripe += ROOF_LOOK.seams) {
        g.lineBetween(x + stripe, y, x + stripe, y + h);
      }
      g.lineStyle(3, color(ROOF_LOOK.edge), 1).strokeRect(x, y, w, h);
      if (this.opts.roofAlpha !== undefined) g.setAlpha(this.opts.roofAlpha);
      this.roofSprites.push({ rect, surface: g });
    }
  }

  private drawRain(a: number): void {
    const g = this.rainGfx;
    if (!g) return;
    const { x, y, width, height } = this.scene.cameras.main.worldView;
    const tick = lerp(this.prev.tick, this.cur.tick, a);
    const light = lightningLight(this.map.weather, this.cur.tick);
    const snowy = this.map.weather?.kind === 'snow';
    const view = { x, y, w: width, h: height };
    const outdoors = this.map.roofs?.length ? uncoveredRects(view, this.map.roofs) : [view];
    g.clear();
    if (snowy) {
      const depth = snowDepth(this.map, this.cur.tick);
      for (const tile of this.snowCover) tile.setAlpha(depth * 0.88);
    } else {
      g.fillStyle(0x172936, 0.18 * (1 - light));
      for (const rect of outdoors) g.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    g.lineStyle(1.4, 0xc6def2, 0.27 + light * 0.28);
    const wrap = (value: number) => value - Math.floor(value);
    for (let i = 0; i < 160; i++) {
      const sway = snowy ? Math.sin(tick * 0.045 + i * 1.7) * 0.012 : -tick * 0.002;
      const dropX = x + width * wrap(i * 0.618034 + sway);
      const dropY = y + height * wrap(i * 0.414214 + tick * (snowy ? 0.0015 : 0.012));
      if (roofAt(this.map, { x: dropX, y: dropY })) continue;
      if (snowy) {
        g.fillStyle(0xf5fbff, 0.75).fillCircle(dropX, dropY, 1.5 + (i % 3));
      } else if (!roofAt(this.map, { x: dropX - 5, y: dropY + 19 })) {
        g.lineBetween(dropX, dropY, dropX - 5, dropY + 19);
      }
    }
    if (light > 0) {
      g.fillStyle(0xd9ebff, light * 0.32);
      for (const rect of outdoors) g.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  }

  /** A guard getting its flare out (a ring that closes), and flares hanging over the field. */
  private drawFlares(a: number): void {
    const g = this.flareGfx;
    g.clear();
    const zoom = this.scene.cameras.main.zoom || 1;
    for (const s of this.cur.soldiers) {
      if (s.flareDraw === undefined || (this.fog && this.isHidden(s.id))) continue;
      const p = this.soldierRenderPos(s.id, a) ?? s;
      const r = this.opts.spriteRadius * 1.7;
      g.lineStyle(4 / zoom, 0x1a0502, 0.7).strokeCircle(p.x, p.y, r);
      g.lineStyle(4 / zoom, FLARE_COLOR, 1).beginPath();
      g.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + s.flareDraw * Math.PI * 2);
      g.strokePath();
    }
    for (const f of this.cur.flares ?? []) {
      const x = lerp(f.from.x, f.x, f.rise);
      // It hangs high: drawn up the screen from what it lights, so it doesn't cover it.
      const y = lerp(f.from.y, f.y - FLARE_HEIGHT, f.rise);
      const flicker = 0.9 + 0.1 * Math.sin(this.cur.tick * 0.9);
      if (f.rise < 1) {
        const back = Math.max(0, f.rise - 0.35);
        g.lineStyle(5 / zoom, 0xffd9c0, 0.6).lineBetween(
          lerp(f.from.x, f.x, back),
          lerp(f.from.y, f.y - FLARE_HEIGHT, back),
          x,
          y,
        );
      }
      for (let k = 1; k <= FLARE_RINGS; k++) {
        g.fillStyle(FLARE_COLOR, (0.22 / FLARE_RINGS) * f.light * flicker);
        g.fillCircle(f.x, f.y, (f.radius * k) / FLARE_RINGS);
      }
      const size = 7 * Math.max(0.35, f.light) * flicker;
      g.fillStyle(FLARE_COLOR, 0.35).fillCircle(x, y, size * 3);
      g.fillStyle(0xff7a4a, 0.8).fillCircle(x, y, size * 1.6);
      g.fillStyle(0xfff4e0, 1).fillCircle(x, y, size);
    }
  }

  private drawSmoke(a: number): void {
    const g = this.smokeGfx;
    g.clear();
    for (const cloud of this.cur.smoke ?? []) {
      const prev = this.prev.smoke?.find((p) => p.id === cloud.id);
      const density = prev ? lerp(prev.density, cloud.density, a) : cloud.density;
      g.fillStyle(0x9da6a5, density * 0.27).fillCircle(cloud.x, cloud.y, cloud.radius);
      for (let i = 0; i < 9; i++) {
        const theta = (i * Math.PI * 2) / 9;
        const offset = cloud.radius * (0.29 + (i % 3) * 0.11);
        g.fillStyle(i % 2 ? 0xbfc5c5 : 0x7e8989, density * 0.21).fillCircle(
          cloud.x + Math.cos(theta) * offset,
          cloud.y + Math.sin(theta) * offset,
          cloud.radius * (0.42 + (i % 3) * 0.03),
        );
      }
    }
  }

  /** Being healed by a Medic: a faint ring and two small pluses drifting up. */
  private drawHealing(x: number, y: number, r: number, now: number, seed: number): void {
    const g = this.hpGfx;
    g.lineStyle(1.5, HEAL_COLOR, 0.22).strokeCircle(x, y, r * 1.25);
    for (let k = 0; k < 2; k++) {
      const t = (((now / HEAL_PLUS_MS + k / 2 + seed * 0.37) % 1) + 1) % 1;
      const px = x + (k === 0 ? -0.45 : 0.4) * r;
      const py = y - r * (1.1 + 0.9 * t);
      const alpha = 0.55 * Math.sin(Math.PI * t);
      const s = 2.5;
      g.fillStyle(HEAL_COLOR, alpha);
      g.fillRect(px - s, py - 0.75, 2 * s, 1.5);
      g.fillRect(px - 0.75, py - s, 1.5, 2 * s);
    }
  }

  private drawSoldiers(a: number, f: RenderFrame): void {
    const r = this.opts.spriteRadius;
    const now = f.nowMs;
    // Off-screen culling: anything outside the camera view (plus a margin for sprites,
    // labels and HP bars) is simply not drawn this frame; the pools hide it. The live soldier is
    // always drawn.
    const view = this.settings.cullOffscreen ? this.cameraView(r * 4) : null;
    const live = f.liveId ? this.cur.soldiers.find((x) => x.id === f.liveId) : undefined;
    const scouts = viewScouts(this.cur.soldiers);
    const labelR = this.settings.echoLabelRadius;
    let culled = 0;
    const soldiers = this.cur.soldiers;
    const prevSoldiers = this.prev.soldiers;
    const snap2 = SNAP_DISTANCE * SNAP_DISTANCE;
    // Fixed screen-space contact shadow even when the camera turns or zooms.
    const cam = this.scene.cameras.main;
    const origin = cam.getWorldPoint(0, 0);
    const offset = cam.getWorldPoint(2, 3);
    const shadowDx = offset.x - origin.x;
    const shadowDy = offset.y - origin.y;
    const tick = f.scarTick ?? this.cur.tick;
    const painted = this.soldierArt.paintedReady;
    const drawnTick = this.prev.tick + (this.cur.tick - this.prev.tick) * a;
    const shownTick = f.scarTick ?? drawnTick;
    const was = this.stillAt;
    this.stillAt = {
      tick: shownTick,
      now: f.nowMs,
      passed: shownTick === was.tick ? Math.min(100, Math.max(0, f.nowMs - was.now)) : 0,
      back: shownTick < was.tick,
    };
    for (let i = 0; i < soldiers.length; i++) {
      let s = soldiers[i]!;
      const prev = nearById(prevSoldiers, i, s.id);
      if (s.deathTick !== undefined && tick < s.deathTick) {
        if (!prev) continue;
        s = prev;
      }
      // Interpolated position as plain locals (no object per soldier per frame).
      let px = s.x;
      let py = s.y;
      if (prev) {
        const dx = s.x - prev.x;
        const dy = s.y - prev.y;
        if (dx * dx + dy * dy <= snap2) {
          px = prev.x + dx * a;
          py = prev.y + dy * a;
        }
      }
      if (
        view &&
        s.id !== f.liveId &&
        (px < view.x0 || px > view.x1 || py < view.y0 || py > view.y1)
      ) {
        culled++;
        continue;
      }
      // Enemies none of us sees aren't drawn at all.
      const shown = this.fog && s.role === 'enemy' && s.alive ? this.fog.enemyAlpha(s.id) : 1;
      if (shown <= 0.01) continue;
      if (s.climb !== undefined) {
        const y = py - r * 1.7;
        this.hpGfx.fillStyle(0x202024, 0.9).fillRect(px - r, y, 2 * r, 4);
        this.hpGfx.fillStyle(0xe2bf80).fillRect(px - r, y, 2 * r * s.climb, 4);
      }
      if (s.healing) this.drawHealing(px, py, r, now, i);
      // Climbing, he faces what he climbs, wherever he aims.
      const facing = s.over?.angle ?? (prev ? lerpAngle(prev.facing, s.facing, a) : s.facing);
      const v = soldierVisual(s, this.settings, now, this.scratchVisual);
      if (
        v.label !== null &&
        labelR > 0 &&
        live &&
        Math.hypot(live.x - s.x, live.y - s.y) > labelR
      ) {
        v.label = null;
      }
      const mini = pilotMiniature(s.roleId, s.role, s.alive);
      const vehicle = vehicleMiniature(s.roleId, s.role, s.alive);
      const pose = mini && !s.alive ? casualtyPose(s, px, py, r, tick) : null;
      const scattered =
        (pose?.severity ?? 0) >= 2 ||
        (!!pose && s.deathTick === undefined && isExplosiveDeath(s.deathCause));
      const vBody = driveOf(DEFAULT_TUNING, s.roleId)?.bodyRadius ?? 0;
      const hull = vehicle && (painted || !vehicle.hull.startsWith('mini_')) ? vehicle.hull : null;
      const paintedFigure = painted
        ? pose && pose.progress < 0.25 && !s.blastRemains
          ? pilotMiniature(s.roleId, s.role)
          : mini
        : null;
      const texture = scattered ? 'fx_blast_remains' : (hull ?? paintedFigure ?? v.texture);
      const visibility = s.alive
        ? Math.min(
            1,
            sideVisibility(
              live === s ? undefined : live,
              scouts,
              s,
              s.visibility,
              this.map.concealment,
              this.cur.smoke,
              this.cur.sight,
              { map: this.map, tick: this.cur.tick, fire: fireScape(this.cur.fire) },
            ),
          )
        : 1;
      const opacity = (mini && !s.alive ? Math.max(v.alpha, 0.55) : v.alpha) * visibility * shown;
      const figureX = pose?.x ?? px;
      const figureY = (pose?.y ?? py) - (pose?.height ?? 0);
      const figureFacing = pose?.facing ?? facing;
      if (s.alive) this.still.delete(s.id);
      const look = mini ? soldierLook(s.roleId) : null;
      const baked = look && !scattered && this.soldierArt.figure(look, this.uniform(s), s.sidearm);
      // Build the living figure first so casualty art cannot get ahead of its first appearance.
      const death = look && (pose || baked) && this.soldierArt.death(look, this.uniform(s));
      if (pose && look && death) {
        this.drawDeath(death, look, s, {
          x: px,
          y: py,
          tick: shownTick,
          depth: v.depth,
          opacity,
          now,
        });
        continue;
      }
      if (pose?.severity === 3) {
        const center =
          s.blastRemains?.tick === s.deathTick
            ? { x: px, y: py }
            : casualtyPose({ ...s, blastRemains: undefined }, px, py, r, tick);
        this.drawBlastParts(s, center.x, center.y, tick);
        continue;
      }
      const vehicleScale = vehicle ? vehicleArtSize(vBody, s.roleId) / fitPx(vehicle.hull) : 0;
      const rig = vehicle && vehicleRig(s.roleId);
      const rolling = rig && this.soldierArt.vehicle(rig, this.uniform(s));
      const aim = prev
        ? lerpAngle(prev.turret ?? prev.facing, s.turret ?? facing, a)
        : (s.turret ?? facing);
      if (vehicle) {
        v.label = null;
        this.miniatureShadows
          .get(s.id)
          .setTexture(vehicle.shadow)
          .setPosition(px + shadowDx, py + shadowDy)
          .setRotation(0)
          .setScale(vehicleScale)
          .setAlpha(opacity)
          .setDepth(v.depth - 0.2);
        if (painted && vehicle.turret && !rolling) {
          const turret = this.vehicleTurrets.get(s.id);
          turret
            .setTexture(vehicle.turret)
            .setPosition(px, py)
            .setRotation(aim)
            .setScale(vehicleScale)
            .setAlpha(opacity)
            .setDepth(v.depth + 0.1);
          if (!this.applyHitFlash(turret, s.id, now)) this.clearTint(turret);
        }
      }
      if (mini) {
        v.label = null; // Numbers stay on the timeline, not the miniature.
        const scale = (r * 2) / fitPx(mini);
        if (!scattered) {
          this.miniatureShadows
            .get(s.id)
            .setTexture('mini_shadow_infantry')
            .setPosition(figureX + shadowDx, (pose?.y ?? figureY) + shadowDy)
            .setRotation(0)
            .setScale(scale * (s.alive ? INFANTRY_BASE_SCALE : 0.8))
            .setAlpha(opacity)
            .setDepth(v.depth - 0.2);
        }
      }
      if (rolling)
        this.drawVehicle(rolling, rig.vehicle, s, {
          tick: drawnTick,
          x: px,
          y: py,
          facing,
          aim,
          depth: v.depth,
          opacity,
          now,
        });
      else if (baked)
        this.drawFigure(baked, s, {
          x: figureX,
          y: figureY,
          facing: figureFacing,
          depth: pose?.height ? DEPTH.effects - 0.1 : v.depth,
          opacity,
          now,
          moment: pose ? null : this.moment(s, prev, { tick: drawnTick, x: px, y: py, facing }),
        });
      else {
        const spr = this.soldiers.get(s.id).setFlipY(false);
        // Only touch what changed: most soldiers in a crowd (corpses, statics, waiting
        // echoes) are still, and each setter call stores fresh numbers on the sprite.
        spr.setTexture(texture).setDepth(pose?.height ? DEPTH.effects - 0.1 : v.depth);
        if (spr.x !== figureX || spr.y !== figureY) spr.setPosition(figureX, figureY);
        if (spr.rotation !== figureFacing) spr.setRotation(figureFacing);
        const scale = hull
          ? vehicleScale
          : ((vehicle ? vehicleArtSize(vBody, s.roleId) : r * 2) / fitPx(texture)) *
            (painted && mini ? INFANTRY_FIGURE_SCALE : 1);
        const scaleY = scale * (pose?.scaleY ?? 1);
        if (spr.scaleX !== scale || spr.scaleY !== scaleY) spr.setScale(scale, scaleY);
        if (spr.alpha !== opacity) spr.setAlpha(opacity);
        // The role icon on the circle, upright so it reads at a glance.
        if (vBody === 0 && s.alive && !mini) {
          const key = roleIconKey(lookRole(s.roleId));
          if (this.scene.textures.exists(key)) {
            const ic = this.roleIcons.get(s.id);
            if (ic.texture.key !== key) ic.setTexture(key);
            ic.setPosition(px, py)
              .setScale((r * 1.25) / ROLE_ICON_PX)
              .setAlpha(opacity);
            if (ic.depth !== v.depth + 0.5) ic.setDepth(v.depth + 0.5); // just above its soldier
          }
        }
        if (!this.applyHitFlash(spr, s.id, now)) {
          if (vehicle?.wreckTint !== undefined) spr.setTint(vehicle.wreckTint);
          else this.clearTint(spr);
        }
      }
      if (s.role === 'live' && s.alive && (f.liveId === null || s.id === f.liveId)) {
        this.livePosBuf.x = px;
        this.livePosBuf.y = py;
        this.livePos = this.livePosBuf;
      }
      if (v.liveMarker && !mini && !vehicle) {
        const m = this.liveMarkers.get(s.id);
        const pulse = 1 + 0.06 * Math.sin(now / 160);
        m.setTexture('soldier_live_marker')
          .setPosition(px, py)
          .setScale(((r * 2.6) / fitPx('soldier_live_marker')) * pulse);
      }
      if (v.shield) {
        const sh = this.shields.get(s.id);
        sh.setTexture('soldier_shield_ring')
          .setPosition(px, py)
          .setRotation(now / 700)
          .setScale((r * 2.9) / fitPx('soldier_shield_ring'))
          .setAlpha(0.7 + 0.3 * Math.sin(now / 120));
      }
      if (v.staticOverlay > 0) {
        const o = this.staticOverlays.get(s.id);
        const flip = Math.floor(now / 50 + s.ordinal) % 4;
        o.setTexture('static_overlay')
          .setPosition(px, py)
          .setScale((r * 2) / fitPx('static_overlay'))
          .setFlip(flip % 2 === 1, flip >= 2)
          .setAlpha(v.staticOverlay);
      }
      if (v.interruptedIcon) {
        const ic = this.icons.get(s.id);
        ic.setTexture('icon_interrupted')
          .setPosition(px, py - r - 14 + Math.sin(now / 200) * 2)
          .setScale(0.8);
      }
      if (v.label !== null) {
        const t = this.labels.get(s.id);
        if (t.text !== v.label) t.setText(v.label);
        t.setPosition(px + r * 0.95, py + r * 0.95).setAlpha(
          Math.max(0.6, v.alpha) * visibility * shown,
        );
      }
      if (s.alive) {
        const isLive = s.role === 'live';
        if (isLive || s.teammate || !this.settings.dimEchoes) {
          this.hpBar(
            px,
            py - r - 9,
            isLive ? 34 : 26,
            s.hp,
            s.maxHp,
            isLive,
            isLive ? 1 : visibility * shown,
          );
        }
      }
    }
    this.culledSoldiers = culled;
  }

  /** Where a soldier is and how he is going, between the last two views. */
  private moment(
    s: SoldierView,
    prev: SoldierView | undefined,
    at: Pick<Moment, 'tick' | 'x' | 'y' | 'facing'>,
  ): Moment {
    const ticks = this.cur.tick - this.prev.tick;
    const per = prev && ticks ? TICKS_PER_SECOND / ticks : 0;
    const vx = prev ? (s.x - prev.x) * per : 0;
    const vy = prev ? (s.y - prev.y) * per : 0;
    const jumped = Math.hypot(vx, vy) > TOO_FAST;
    return {
      ...at,
      vx: jumped ? 0 : vx,
      vy: jumped ? 0 : vy,
      prone: !!s.prone,
      kneeling: !!s.kneeling,
      ...(s.over ? { climbing: s.over.at } : {}),
      ...(s.reloading !== undefined ? { reloading: s.reloading } : {}),
    };
  }

  private uniform(s: SoldierView): ArmyColors {
    return s.role === 'enemy'
      ? ARMY_PRESETS[this.settings.soldierTheirs]
      : classColors(classOf(s.roleId));
  }

  /** A 3D soldier: legs and upper body, or one picture where the whole body moves. */
  private drawFigure(
    { legs, arms, scale }: SoldierFigure,
    s: SoldierView,
    at: {
      x: number;
      y: number;
      facing: number;
      depth: number;
      opacity: number;
      now: number;
      /** null: fallen. */
      moment: Moment | null;
    },
  ): void {
    const put = (sprite: Img, atlas: SoldierFigure['legs'], frame: string, depth: number): void => {
      sprite.setTexture(atlas.key, frame).setDepth(depth).setFlipY(false);
      if (sprite.x !== at.x || sprite.y !== at.y) sprite.setPosition(at.x, at.y);
      if (sprite.rotation !== at.facing) sprite.setRotation(at.facing);
      if (sprite.scaleX !== scale || sprite.scaleY !== scale) sprite.setScale(scale);
      if (sprite.alpha !== at.opacity) sprite.setAlpha(at.opacity);
      if (!this.applyHitFlash(sprite, s.id, at.now)) this.clearTint(sprite);
    };
    const lower = this.soldiers.get(s.id);
    this.gunTips.delete(s.id);
    if (!at.moment) return put(lower, arms, 'fallen:0', at.depth);
    const motion = this.motion(s.id);
    const body = motion.step(at.moment);
    const barrel = barrelOf(arms, motion.prone);
    this.barrels.set(s.id, barrel);
    this.gunTips.set(s.id, { ...along(at, at.facing, barrel.ahead), angle: at.facing });
    const spot = behindBarrel(at, at.facing, barrel);
    const shadow = this.miniatureShadows.get(s.id);
    shadow.setPosition(shadow.x + spot.x - at.x, shadow.y + spot.y - at.y);
    Object.assign(at, spot);
    if ('whole' in body)
      return put(lower, arms, frameName(arms, body.over ?? body.whole), at.depth);
    put(lower, legs, frameName(legs, body.legs), at.depth);
    put(this.upperBodies.get(s.id), arms, frameName(arms, body.arms), at.depth + 0.05);
  }

  /** A dead 3D soldier: a recorded fall, a body thrown by a blast, or what is left of it. */
  private drawDeath(
    { falls, pieces, guns, scale }: SoldierDeath,
    look: SoldierLook,
    s: SoldierView,
    at: { x: number; y: number; tick: number; depth: number; opacity: number; now: number },
  ): void {
    // Time stops at the player's death: let him finish falling all the same.
    const { passed, back } = this.stillAt;
    const still = back ? 0 : Math.min(3000, (this.still.get(s.id) ?? 0) + passed);
    this.still.set(s.id, still);
    const tick = at.tick + (still / 1000) * TICKS_PER_SECOND;
    const put = (
      sprite: Img,
      atlas: SoldierDeath['falls'],
      shown: ShownPicture,
      to: { x: number; y: number; turn: number; depth: number; size?: number; flip?: boolean },
    ): void => {
      sprite
        .setTexture(atlas.key, frameName(atlas, shown))
        .setPosition(to.x, to.y)
        .setRotation(to.turn)
        .setScale(scale * (to.size ?? 1))
        .setFlipY(!!to.flip)
        .setAlpha(at.opacity)
        .setDepth(to.depth);
      if (!this.applyHitFlash(sprite, s.id, at.now)) this.clearTint(sprite);
    };
    if (look.gun !== 'mortar') {
      const gun = droppedGun(s, tick);
      const lying = { ...gun, depth: DEPTH.corpses - 0.1 };
      put(this.remains.get(`${s.id}:gun`), guns, { move: `gun.${look.gun}`, at: 0 }, lying);
    }
    if (s.blastRemains) return this.drawBlown(pieces, s, { ...at, tick }, put);
    // A headshot knocks his helmet off.
    if (s.deathCritical) {
      const { height, landed, ...to } = lostHelmet(s, tick);
      const lift = { y: to.y - height, depth: landed ? DEPTH.corpses : DEPTH.effects - 0.1 };
      const shown = { move: pieceSet(HELMET_PIECE), at: 0 };
      put(this.remains.get(`${s.id}:helmet`), pieces, shown, { ...to, ...lift });
    }
    const { fall, flip } = fallOf(s);
    const depth = at.depth;
    const body = this.soldiers;
    if (this.motions.get(s.id)?.lying) {
      // Shot lying down: he only goes limp. His middle is a little behind where he aims from.
      const back = PRONE_MIDDLE * UNITS_PER_METER;
      const [x, y] = [at.x - Math.cos(s.facing) * back, at.y - Math.sin(s.facing) * back];
      const to = { x, y, turn: s.facing, depth, flip };
      return put(body.get(s.id), falls, { move: 'lying.faceDown', at: 0 }, to);
    }
    const start = this.barrels.get(s.id);
    const spot = start ? behindBarrel(at, s.facing, start) : at;
    const to = { x: spot.x, y: spot.y, turn: s.facing, depth, flip };
    put(body.get(s.id), falls, { move: `fall.${fall}`, at: fallProgress(s, tick) }, to);
  }

  /** A body a blast got to: whole and limp, or in however many lumps are left. */
  private drawBlown(
    pieces: SoldierDeath['pieces'],
    s: SoldierView,
    at: { x: number; y: number; tick: number; opacity: number },
    put: (
      sprite: Img,
      atlas: SoldierDeath['pieces'],
      shown: ShownPicture,
      to: { x: number; y: number; turn: number; depth: number; size?: number },
    ) => void,
  ): void {
    const { tick } = at;
    const from =
      s.blastRemains!.tick === s.deathTick
        ? { x: at.x, y: at.y }
        : casualtyPose({ ...s, blastRemains: undefined }, at.x, at.y, this.opts.spriteRadius, tick);
    const pool = (key: string, x: number, y: number, radius: number, look: number): void => {
      this.stains
        .get(`${s.id}:${key}`)
        .setTexture(poolKey(look))
        .setPosition(x, y)
        .setRotation(look)
        .setScale((radius * 2) / POOL_PX)
        .setAlpha(0.8 * at.opacity);
    };
    const mess = messRadius(s);
    if (mess) pool('mess', from.x, from.y, mess, s.blastRemains!.tick);
    for (const lump of lumpsOf(s)) {
      const id = lump.pieces[0]!;
      const seen = flight(s, from, lump, tick);
      const { pieces: placed, wounds } = place(s, lump, seen, tick, pieces.joints);
      if (lump.gone || wounds.length) {
        const { falling, strip, pools } = bleed(s, from, lump, seen, tick);
        this.stains
          .get(`${s.id}:${id}`)
          .setTexture(stripKey(strip.look))
          .setPosition((from.x + seen.x) / 2, (from.y + seen.y) / 2)
          .setRotation(strip.turn)
          .setScale(strip.length / STRIP.width, strip.width / STRIP.height)
          .setAlpha(0.8 * at.opacity);
        pools.forEach((p, n) => pool(`${id}:${n}`, p.x, p.y, p.radius, p.look));
        for (const d of falling)
          this.goreGfx.fillStyle(0xa8121c, at.opacity).fillCircle(d.x, d.y - d.height, d.size);
      }
      if (lump.gone) continue;
      const depth = seen.t < 1 ? DEPTH.effects - 0.1 : DEPTH.corpses;
      for (const { piece, layer, ...to } of placed)
        put(
          this.remains.get(`${s.id}:${piece}`),
          pieces,
          { move: `piece.${piece}`, at: 0 },
          {
            ...to,
            depth: depth + layer / 1000,
          },
        );
      wounds.forEach(({ layer, ...to }, n) =>
        put(
          this.remains.get(`${s.id}:${id}:${n}`),
          pieces,
          { move: 'piece.stump', at: 0 },
          {
            ...to,
            depth: depth + layer / 1000,
          },
        ),
      );
    }
  }

  /** Where the gun ends of someone drawn in 3D, with his barrel on the aim line; null: unknown. */
  private muzzleOf(id: string, angle: number): Vec2 | null {
    const s = this.cur.soldiers.find((o) => o.id === id);
    if (!s?.alive) return null;
    const rig = vehicleRig(s.roleId);
    if (rig) {
      const art = this.soldierArt.vehicle(rig, this.uniform(s));
      const aim = s.turret ?? s.facing;
      return art && along(mountPoint(rig.vehicle, s, s.facing), aim, mountReach(art.arms));
    }
    const barrel = this.barrels.get(id);
    return barrel
      ? along(s, Math.cos(angle - s.facing) > 0.5 ? s.facing : angle, barrel.ahead)
      : null;
  }

  /** Where to draw a shot, so that it is seen to come out of the gun; null: not out yet. */
  private shotAt(id: string, by: string | undefined, at: Vec2, angle: number): Vec2 | null {
    if (this.leaving.size > 2000) this.leaving.clear();
    let leaving = this.leaving.get(id);
    if (leaving === undefined) {
      const last = by === undefined ? undefined : this.muzzles.get(by);
      const fresh = last && Math.abs(this.cur.tick - last.tick) <= 3;
      this.leaving.set(id, (leaving = fresh ? last : null));
    }
    return leaving ? shotSeen(leaving, at, angle) : at;
  }

  /** A 3D vehicle: the hull, and its gun turning on its mount; or the wreck. */
  private drawVehicle(
    { legs: atlas, scale }: SoldierFigure,
    id: VehicleRoleId,
    s: SoldierView,
    at: {
      tick: number;
      x: number;
      y: number;
      facing: number;
      aim: number;
      depth: number;
      opacity: number;
      now: number;
    },
  ): void {
    const put = (sprite: Img, shown: ShownPicture, pos: Vec2, turn: number, depth: number) => {
      sprite
        .setTexture(atlas.key, frameName(atlas, shown))
        .setFlipY(false)
        .setPosition(pos.x, pos.y)
        .setRotation(turn)
        .setScale(scale)
        .setAlpha(at.opacity)
        .setDepth(depth);
      if (!this.applyHitFlash(sprite, s.id, at.now)) this.clearTint(sprite);
    };
    const hull = this.soldiers.get(s.id);
    this.gunTips.delete(s.id);
    if (!s.alive) return put(hull, { move: 'wreck', at: 0 }, at, at.facing, at.depth);
    let drive = this.drives.get(s.id);
    if (!drive) this.drives.set(s.id, (drive = new VehicleMotion()));
    const shown = drive.step(id, at);
    put(hull, shown.hull, at, at.facing, at.depth);
    const mount = mountPoint(id, at, at.facing);
    this.gunTips.set(s.id, { ...along(mount, at.aim, mountReach(atlas)), angle: at.aim });
    put(this.vehicleTurrets.get(s.id), shown.gun, mount, at.aim, at.depth + 0.1);
  }

  private drawBlastParts(s: SoldierView, x: number, y: number, tick: number): void {
    const g = this.overlayGfx;
    for (let i = 0; i < BLAST_PARTS; i++) {
      const part = blastPartPose(s, x, y, tick, i);
      const cy = part.y - part.height;
      const ux = Math.cos(part.rotation);
      const uy = Math.sin(part.rotation);
      const half = (i < 2 ? 8 : 5.5) * part.size;
      const width = (i === 0 ? 5 : 3) * part.size;
      const backX = part.x - ux * half;
      const backY = cy - uy * half;
      const tipX = part.x + ux * half;
      const tipY = cy + uy * half;
      g.fillStyle(0x290910, 0.32).fillEllipse(part.x, part.y + 3, half * 2, width * 1.4);
      g.lineStyle(width * 2 + 2, 0x390e11, 0.98).lineBetween(backX, backY, tipX, tipY);
      g.lineStyle(width * 1.6, i % 2 ? 0x74222a : 0x514735, 1).lineBetween(
        backX,
        backY,
        part.x,
        cy,
      );
      g.fillStyle(0xb32936).fillEllipse(tipX, tipY, width * 1.65, width * 1.4);
      g.fillStyle(0x851722).fillCircle(tipX + ux * width, tipY + uy * width, width * 0.43);
    }
  }

  /** The camera's world-space view rectangle, grown by `margin`. */
  private cameraView(margin: number): { x0: number; y0: number; x1: number; y1: number } {
    const cam = this.scene.cameras.main;
    const vw = cam.width / cam.zoom;
    const vh = cam.height / cam.zoom;
    const x0 = cam.scrollX + (cam.width - vw) / 2;
    const y0 = cam.scrollY + (cam.height - vh) / 2;
    return { x0: x0 - margin, y0: y0 - margin, x1: x0 + vw + margin, y1: y0 + vh + margin };
  }

  private drawTurrets(a: number, f: RenderFrame): void {
    const g = this.overlayGfx;
    const turrets = this.cur.turrets;
    for (let i = 0; i < turrets.length; i++) {
      const t = turrets[i]!;
      const base = this.turretBases.get(t.id);
      const destroyed = t.state === 'destroyed';
      const key = destroyed ? 'turret_wreck' : 'turret_base';
      base
        .setTexture(key)
        .setPosition(t.x, t.y)
        .setScale(64 / fitPx(key));
      this.turretShadows
        .get(t.id)
        .setTexture(key)
        .setPosition(t.x + 3, t.y + 4)
        .setScale(64 / fitPx(key))
        .setTint(0x000000)
        .setAlpha(destroyed ? 0.18 : 0.28);
      if (!this.applyHitFlash(base, t.id, f.nowMs)) this.clearTint(base);
      if (destroyed) continue;
      const prev = nearById(this.prev.turrets, i, t.id);
      const aim = prev ? lerpAngle(prev.aim, t.aim, a) : t.aim;
      const gun = this.turretGuns.get(t.id);
      gun
        .setTexture('turret_gun')
        .setPosition(t.x, t.y)
        .setRotation(aim)
        .setScale(64 / fitPx('turret_gun'));
      const ranges = this.settings.turretRanges;
      const active = t.state === 'tracking' || t.state === 'windup';
      if (ranges === 'always' || (ranges === 'active' && active)) {
        g.lineStyle(1.5, 0xff5040, active ? 0.45 : 0.2).strokeCircle(t.x, t.y, t.range);
        if (active) g.fillStyle(0xff3020, 0.05).fillCircle(t.x, t.y, t.range);
      }
      if (t.state === 'windup') {
        const targetId = this.windupTargets.get(t.id);
        const atLive = targetId !== undefined && targetId === f.liveId;
        const pulse = 0.5 + 0.5 * Math.sin(f.nowMs / 40);
        gun.setTint(pulse > 0.5 ? 0xff5050 : 0xffb0b0).setTintMode(Phaser.TintModes.MULTIPLY);
        const len = t.range;
        const ex = t.x + Math.cos(aim) * len;
        const ey = t.y + Math.sin(aim) * len;
        if (atLive && this.settings.incomingFire) {
          g.lineStyle(6, 0xff2020, 0.15 + 0.15 * pulse).lineBetween(t.x, t.y, ex, ey);
          g.lineStyle(2, 0xff3030, 0.6 + 0.4 * pulse).lineBetween(t.x, t.y, ex, ey);
        } else {
          g.lineStyle(1.5, 0xff9040, 0.35 + 0.3 * pulse).lineBetween(t.x, t.y, ex, ey);
        }
      } else if (!this.applyHitFlash(gun, t.id, f.nowMs)) {
        this.clearTint(gun);
      }
      if (this.inSight(t, 32)) this.hpBar(t.x, t.y - 36, 40, t.hp, t.maxHp);
    }
  }

  private drawMountedGuns(a: number, f: RenderFrame): void {
    const guns = this.cur.mountedGuns ?? [];
    for (let i = 0; i < guns.length; i++) {
      const m = guns[i]!;
      const key = MOUNTED_ART[m.gun].key;
      const prev = nearById(this.prev.mountedGuns ?? [], i, m.id);
      // A wreck's barrel hangs askew.
      const aim = m.wrecked ? m.aim + 0.35 : prev ? lerpAngle(prev.aim, m.aim, a) : m.aim;
      const scale = MOUNTED_ART[m.gun].size / fitPx(key);
      this.mountedShadows
        .get(m.id)
        .setTexture(key)
        .setPosition(m.x + 3, m.y + 4)
        .setRotation(aim)
        .setScale(scale)
        .setTint(0x000000)
        .setAlpha(m.wrecked ? 0.18 : 0.28);
      const gun = this.mountedGuns.get(m.id);
      gun.setTexture(key).setPosition(m.x, m.y).setRotation(aim).setScale(scale);
      if (m.wrecked) {
        gun.setTint(0x3a3632).setTintMode(Phaser.TintModes.MULTIPLY);
      } else if (!this.applyHitFlash(gun, m.id, f.nowMs)) {
        // The barrel glows before it gives up; while it cools it stays red.
        const glow = m.hot ? 1 : Math.max(0, (m.heat - 0.5) * 2);
        const cool = Math.round(255 - 150 * glow);
        if (glow > 0) {
          gun.setTint((255 << 16) | (cool << 8) | cool).setTintMode(Phaser.TintModes.MULTIPLY);
        } else this.clearTint(gun);
      }
      const me = f.liveId && this.cur.soldiers.find((s) => s.id === f.liveId);
      if (me && me.mountedGun?.id === m.id && m.heat > 0) {
        const g = this.hpGfx;
        g.fillStyle(0x000000, 0.6).fillRect(m.x - 21, m.y - 41, 42, 7);
        g.fillStyle(m.hot ? 0xff3b30 : m.heat > 0.6 ? 0xff9f0a : 0xffd34d, 1);
        g.fillRect(m.x - 20, m.y - 40, 40 * Math.min(1, m.heat), 5);
      }
    }
  }

  private drawMines(nowMs: number, viewer?: Vec2): void {
    const g = this.overlayGfx;
    const mode = this.settings.mineRadii;
    for (const m of this.cur.mines) {
      // not spotted, not about to be stepped on
      if ((m.hidden && !this.opts.showHiddenMines) || m.state === 'detonated') continue;
      const spr = this.mines.get(m.id);
      const armed = m.state === 'armed';
      const blink = armed && Math.floor(nowMs / 110) % 2 === 0;
      let opacity = 1;
      if (!armed && viewer && this.map.groundMist?.some((r) => rectContains(r, m))) {
        const { mineFarOpacity, mineVisibleAt, mineFaintAt } = GROUND_MIST_VISUAL_TUNING;
        const d = Math.hypot(m.x - viewer.x, m.y - viewer.y);
        const reveal = Math.max(0, Math.min(1, (mineFaintAt - d) / (mineFaintAt - mineVisibleAt)));
        opacity = lerp(mineFarOpacity, 1, reveal);
      }
      spr
        .setAlpha(opacity)
        .setTexture(blink ? 'mine_armed' : 'mine')
        .setPosition(m.x, m.y)
        .setScale((32 / fitPx('mine')) * (armed ? 1.1 : 0.9))
        .setDepth(DEPTH.mines);
      if (armed && mode !== 'off') {
        g.lineStyle(2, 0xff3030, blink ? 0.9 : 0.5).strokeCircle(m.x, m.y, m.blastRadius);
        g.fillStyle(0xff2020, blink ? 0.12 : 0.06).fillCircle(m.x, m.y, m.blastRadius);
      } else if (mode === 'always') {
        g.lineStyle(1, 0xffc040, 0.3).strokeCircle(m.x, m.y, m.triggerRadius);
      }
    }
  }

  /** Gunboats, under their crews; hidden like any enemy while none of us sees them. */
  private drawBoats(a: number): void {
    for (const b of this.cur.boats ?? []) {
      const prev = this.prev.boats?.find((p) => p.id === b.id);
      const p = interpPos(prev, b, a);
      const spr = this.boats.get(b.id);
      const sunk = b.sunk !== undefined;
      const seen = sunk || this.boatInSight(b, p);
      spr.setVisible(seen);
      if (!seen) continue;
      spr
        .setTexture('gunboat')
        .setPosition(p.x, p.y)
        // PLACEHOLDER wreck: the same boat, low in the water and off its line.
        .setRotation(b.angle + (sunk ? 0.12 : 0))
        .setDisplaySize(b.length, b.beam)
        .setAlpha(sunk ? 0.75 : 1);
      if (sunk) spr.setTint(0x3a3f42);
      else if (!this.applyHitFlash(spr, b.id, this.now)) this.clearTint(spr);
      if (!sunk && b.hp < b.maxHp) this.hpBar(p.x, p.y - b.beam / 2 - 14, 70, b.hp, b.maxHp);
    }
  }

  private boatInSight(b: BoatView, p: { x: number; y: number }): boolean {
    return [-0.4, -0.2, 0, 0.2, 0.4].some((k) =>
      this.inSight(
        { x: p.x + Math.cos(b.angle) * b.length * k, y: p.y + Math.sin(b.angle) * b.length * k },
        b.beam / 2,
      ),
    );
  }

  private drawVehicles(a: number): void {
    const vehicles = this.cur.vehicles;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i]!;
      const prev = nearById(this.prev.vehicles, i, v.id);
      const p = interpPos(prev, v, a);
      const heading = prev ? lerpAngle(prev.heading, v.heading, a) : v.heading;
      const spr = this.vehicles.get(v.id);
      const wreck = v.state === 'wreck';
      if (!wreck && !this.inSight(p, Math.max(v.w, v.h) / 2)) {
        spr.setVisible(false);
        continue;
      }
      spr.setVisible(true);
      spr
        .setTexture(wreck ? 'vehicle_wreck' : 'vehicle')
        .setPosition(p.x, p.y)
        .setRotation(heading)
        // w/h are world-axis extents; the sprite's own x axis runs along the heading.
        .setDisplaySize(...vehicleSpriteSize(v));
      spr.setScale(spr.scaleX * ENTRANCE.vehicleArtScale, spr.scaleY * ENTRANCE.vehicleArtScale);
      if (!this.applyHitFlash(spr, v.id, this.now)) this.clearTint(spr);
      if (!wreck) this.hpBar(p.x, p.y - v.h / 2 - 10, 40, v.hp, v.maxHp);
    }
  }

  private drawGates(): void {
    for (const gt of this.cur.gates) {
      const c = structureArtLayout(gt, 'x');
      this.gates
        .get(gt.id)
        .setTexture(gt.open ? 'gate_open' : 'gate_closed')
        .setPosition(c.x, c.y)
        .setRotation(c.rotation)
        .setDisplaySize(c.width, c.height);
    }
  }

  private drawBridges(a: number): void {
    const bridges = this.cur.bridges;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i]!;
      const c = structureArtLayout(b, 'y');
      const prev = nearById(this.prev.bridges, i, b.id);
      const raised = prev ? lerp(prev.raised, b.raised, a) : b.raised;
      const { width, height, rotation } = c;
      const base = this.bridgeBases.get(b.id);
      base
        .setTexture(b.state === 'destroyed' ? 'bridge_destroyed' : 'bridge_down')
        .setPosition(c.x, c.y)
        .setSize(width, height)
        .setRotation(rotation)
        .setTileScale(
          b.state === 'destroyed' ? width / fitPx('bridge_destroyed') : 64 / fitPx('bridge_down'),
          b.state === 'destroyed' ? height / fitPx('bridge_destroyed') : 64 / fitPx('bridge_down'),
        )
        .setAlpha(bridgeDeckOpacity(raised, b.state === 'destroyed'));
      if (b.state === 'destroyed' || raised <= 0.001) continue;
      // One pair of raised abutments per bridge, leaving the actual middle passage visible.
      const top = this.bridgeTops.get(b.id);
      top
        .setTexture('bridge_up')
        .setPosition(c.x, c.y)
        .setRotation(rotation)
        .setDisplaySize(width * (1 + 0.06 * raised), height * (1 + 0.06 * raised))
        .setAlpha(raised);
    }
  }

  private drawLevers(): void {
    for (const l of this.cur.levers) {
      this.levers
        .get(l.id)
        .setTexture(l.on ? 'lever_b' : 'lever_a')
        .setPosition(l.x, l.y)
        .setScale(32 / fitPx(l.on ? 'lever_b' : 'lever_a'));
      if (this.settings.leverLinks) {
        const target = this.targetCenter(l.targetId);
        if (target) this.drawLink(l.id, l.x, l.y, target.x, target.y, l.on ? 0x40e070 : 0xb0b6bd);
      }
    }
  }

  /** HQ NPCs at their pose for now: joggers jog, shooters' tracers flash. */
  private drawNpcs(nowMs: number): void {
    for (const { def, img } of this.npcSprites) {
      const p = npcPose(def, nowMs);
      const kit = this.opts.trooperKit?.(def.id);
      const look = kit && soldierLook(kit);
      const figure = look && this.soldierArt.figure(look, classColors(classOf(kit)), false, true);
      img.setVisible(!figure);
      if (figure) {
        const id = `npc:${def.id}`;
        const depth = img.depth;
        const stand = { move: 'stand', at: 0 } as const;
        const put = (sprite: Img, atlas: SoldierFigure['legs'], layerDepth: number) =>
          sprite
            .setTexture(atlas.key, frameName(atlas, stand))
            .setPosition(p.x, p.y)
            .setRotation(p.facing)
            .setScale(figure.scale)
            .setAlpha(1)
            .setFlipY(false)
            .clearTint()
            .setDepth(layerDepth);
        put(this.soldiers.get(id), figure.legs, depth);
        put(this.upperBodies.get(id), figure.arms, depth + 0.05);
        continue;
      }
      img.setPosition(p.x, p.y).setRotation(p.facing);
      const walk = def.to && npcWalk(def.npc);
      if (walk) {
        const frame = Math.floor((nowMs / walk.cycleMs) * NPC_WALK_FRAMES) % NPC_WALK_FRAMES;
        if (Number(img.frame.name) !== frame) img.setFrame(frame);
      }
      if (p.shot) {
        const g = this.overlayGfx;
        const r = NPC_LIFE.size / 2;
        g.lineStyle(2, 0xffe08a, 0.9);
        g.lineBetween(
          p.x + Math.cos(p.facing) * r,
          p.y + Math.sin(p.facing) * r,
          p.shot.x,
          p.shot.y,
        );
      }
    }
  }

  private drawObjectives(): void {
    for (const o of this.cur.objectives) {
      const key: ImageKey =
        o.target && !o.bunker
          ? o.destroyed
            ? 'target_down'
            : 'target_dummy'
          : o.destroyed
            ? 'objective_destroyed'
            : 'objective';
      const spr = this.objectives.get(o.id);
      // A gun to blow up looks like one; its picture's front is its bottom edge.
      const def = this.map.objectives?.find((d) => d.id === o.id);
      const prop = o.destroyed ? undefined : def?.prop;
      spr
        .setTexture(prop ? propImage(prop) : key)
        .setPosition(o.x, o.y)
        .setRotation(prop ? (def?.facing ?? Math.PI / 2) - Math.PI / 2 : 0)
        .setScale(
          prop
            ? (PROPS[prop].size[0] * BLOCK_TUNING.floorPlan.unitsPerFoot) / propPixels(prop).w
            : (o.radius * 2) / fitPx(key),
        );
      if (!this.applyHitFlash(spr, o.id, this.now)) this.clearTint(spr);
      if (!o.destroyed) this.hpBar(o.x, o.y - o.radius - 12, 56, o.hp, o.maxHp);
      if (o.regen !== undefined) {
        // (HQ range) The refill ring, clockwise from 12 o'clock.
        const g = this.overlayGfx;
        g.lineStyle(3, 0x000000, 0.35);
        g.strokeCircle(o.x, o.y, o.radius + 6);
        g.lineStyle(3, 0x7dd3fc, 0.95);
        g.beginPath();
        g.arc(o.x, o.y, o.radius + 6, -Math.PI / 2, -Math.PI / 2 + o.regen * Math.PI * 2);
        g.strokePath();
      }
    }
  }

  /**
   * Capture points: pad, radius circle (team colour by stage), flag pole with the enemy
   * flag lowering / our flag raising, a progress ring, and a highlight on each contributor.
   */
  private drawCapturePoints(nowMs: number): void {
    const g = this.overlayGfx;
    const STAGE_COLOR = { enemy: 0xe0533f, neutral: 0xd8d8d8, ours: 0x4ade80 } as const;
    for (const c of this.cur.capturePoints) {
      const color = STAGE_COLOR[c.stage];
      const base = this.captureBases.get(c.id);
      base
        .setTexture('capture_base')
        .setPosition(c.x, c.y)
        .setScale((Math.min(c.radius, 80) * 2) / fitPx('capture_base'))
        .setAlpha(0.9);
      g.fillStyle(color, c.contributors.length ? 0.12 : 0.06);
      g.fillCircle(c.x, c.y, c.radius);
      g.lineStyle(2, color, 0.8);
      g.strokeCircle(c.x, c.y, c.radius);
      // Progress ring around the radius (clockwise from 12 o'clock).
      if (c.stage !== 'ours' && c.progress > 0) {
        const ringColor = c.stage === 'enemy' ? 0xffd34d : 0x4ade80;
        g.lineStyle(6, ringColor, 0.95);
        g.beginPath();
        g.arc(c.x, c.y, c.radius + 6, -Math.PI / 2, -Math.PI / 2 + c.progress * Math.PI * 2);
        g.strokePath();
      }
      const antiAir = this.map.capturePoints?.find((point) => point.id === c.id)?.antiAirTurrets;
      if (!antiAir) {
        // Pole + flags. The pole's foot sits at the point's centre.
        const poleH = 87;
        const foot = c.y;
        this.flagPoles
          .get(c.id)
          .setTexture('flag_pole')
          .setOrigin(0.5, 1)
          .setPosition(c.x, foot)
          .setScale(poleH / 96);
        const h = flagHeights(c.stage, c.progress);
        const flagKey = h.enemy > 0 ? 'flag_enemy' : h.ours > 0 ? 'army-banner' : null;
        if (flagKey) {
          const lift = h.enemy > 0 ? h.enemy : h.ours;
          const wave = 1 + Math.sin(nowMs / 180) * 0.06;
          this.flags
            .get(c.id)
            .setTexture(flagKey)
            .setOrigin(0, 0)
            .setPosition(c.x + 1, foot - 32 - lift * (poleH - 40))
            .setDisplaySize(51 * wave, 34);
        }
      }
      // Contributor highlight.
      for (const id of c.contributors) {
        const s = this.cur.soldiers.find((x) => x.id === id);
        if (!s) continue;
        const r = this.opts.spriteRadius + 5 + Math.sin(nowMs / 160) * 1.5;
        g.lineStyle(2, c.stage === 'enemy' ? 0xffd34d : 0x4ade80, 0.9);
        g.strokeCircle(s.x, s.y, r);
      }
      // Label: name (+ "flag" objectives get the HQ name in caps by their string). Text and
      // colour are set only when they change: each change re-renders the label's texture.
      const label = this.captureLabels.get(c.id);
      const name = strDynamic(antiAir && c.stage !== 'ours' ? 'capture.destroyAA' : c.nameKey);
      if (label.text !== name) label.setText(name);
      const labelColor =
        c.stage === 'ours' ? '#bff5cf' : c.stage === 'enemy' ? '#ffc2b8' : '#e6e6e6';
      if (label.style.color !== labelColor) label.setColor(labelColor);
      label.setPosition(c.x, c.y + c.radius + 16);
      // A forward spawn point opens while ours: show its insertion marker.
      if (c.stage === 'ours') {
        for (const spId of c.spawnPointIds) {
          const sp = this.map.spawnPoints.find((p) => p.id === spId);
          if (!sp) continue;
          this.captureMarkers
            .get(spId)
            .setTexture('spawn_marker')
            .setPosition(sp.position.x, sp.position.y)
            .setRotation(sp.facing)
            .setAlpha(0.8);
        }
      }
    }
  }

  /** Aiming a throw: how far it reaches, and what it will hit where. */
  private drawThrow(to: Vec2 | null, { range, blast }: { range: number; blast: number }): void {
    const g = this.reticleGfx;
    g.clear();
    this.reticle.setVisible(false);
    const me = this.livePos;
    if (!me) return;
    g.lineStyle(2, 0xffffff, 0.3).strokeCircle(me.x, me.y, range);
    if (!to) return;
    g.lineStyle(2, 0xffd34d, 0.5).lineBetween(me.x, me.y, to.x, to.y);
    g.fillStyle(0xffd34d, 0.18).fillCircle(to.x, to.y, blast);
    g.lineStyle(4, 0x000000, 0.4).strokeCircle(to.x, to.y, blast);
    g.lineStyle(2, 0xffd34d, 0.95).strokeCircle(to.x, to.y, blast);
    g.fillStyle(0xffd34d, 1).fillCircle(to.x, to.y, 3);
  }

  /**
   * The reticle: the only aim indicator. It grows to fit the current spread cone
   * at its distance (aiming further, moving and sustained fire all grow it). A Machine Gunner
   * mounting on cover gets a ring filling around it, and it turns cyan once the mounted bonus
   * applies. With auto-aim, the input source puts it just short of the target.
   */
  private drawReticle(pointer: Vec2 | null, liveId: string | null): void {
    const g = this.reticleGfx;
    g.clear();
    // Drawn as thin vector lines (the same ring + four ticks as the `reticle` image), so it can
    // grow without getting blurry or heavy.
    this.reticle.setVisible(false);
    if (!pointer) return;
    const live = liveId ? this.cur.soldiers.find((x) => x.id === liveId) : undefined;
    const mounted = !!live?.mounted;
    const pos = this.livePos;
    let r = RETICLE_BASE_R;
    if (live && live.alive && pos && live.aimSpread !== undefined) {
      const d = Math.hypot(pointer.x - pos.x, pointer.y - pos.y);
      r = Math.max(
        RETICLE_BASE_R,
        Math.min(RETICLE_MAX_R, d * Math.tan(Math.min(live.aimSpread, 1.2))),
      );
    }
    // A mounted gun that isn't pointing there (yet): grey, like outside a sidecar's arc.
    const gun = live?.mountedGun;
    const swinging =
      !!gun &&
      Math.abs(wrapAngle(Math.atan2(pointer.y - gun.y, pointer.x - gun.x) - live.facing)) > 0.04;
    const outsideArc =
      swinging ||
      (live &&
        vehicleOf(live.roleId) === 'sidecar' &&
        pos &&
        !aimWithinVehicleArc(
          DEFAULT_TUNING,
          live.roleId,
          live.facing,
          Math.atan2(pointer.y - pos.y, pointer.x - pos.x),
        ));
    // Red: this shot would hit them. Brighter, with a dot: in the head.
    const cue = live && !outsideArc ? this.aimedAt(live, pointer) : null;
    const color = outsideArc
      ? 0x8c929a
      : cue
        ? cue.headshot
          ? AIM_CUE.headshot
          : AIM_CUE.enemy
        : mounted
          ? 0x4dd8ff
          : 0xffffff;
    const { x, y } = pointer;
    const tick = 7;
    const stroke = (w: number, c: number, a: number) => {
      g.lineStyle(w, c, a);
      g.strokeCircle(x, y, r);
      g.lineBetween(x, y - r - tick, x, y - r + 3);
      g.lineBetween(x, y + r - 3, x, y + r + tick);
      g.lineBetween(x - r - tick, y, x - r + 3, y);
      g.lineBetween(x + r - 3, y, x + r + tick, y);
    };
    const line = cue?.headshot ? AIM_CUE.headshotLine : AIM_CUE.line;
    stroke(line + 2, 0x000000, 0.45);
    stroke(line, color, 0.95);
    g.fillStyle(color, 0.9);
    g.fillCircle(x, y, cue?.headshot ? AIM_CUE.headshotDot : 1.5);
    if (live?.lob) this.drawLobReach(live, live.lob, x, y, r + tick + 5);
    // A set-up gun's arc: two faint dotted lines at its edges.
    else if (live?.arc && pos) {
      g.fillStyle(0xffffff, 0.35);
      for (const side of [-1, 1]) {
        const a = live.arc.center + side * live.arc.half;
        for (let d = 24; d <= ARC_LINE_LENGTH; d += 12) {
          g.fillCircle(pos.x + Math.cos(a) * d, pos.y + Math.sin(a) * d, 1.2);
        }
      }
    }
    if (live?.mount !== undefined && live.mount < 1) {
      g.lineStyle(3, 0x4dd8ff, 0.9);
      g.beginPath();
      g.arc(x, y, r + tick + 5, -Math.PI / 2, -Math.PI / 2 + live.mount * 2 * Math.PI, false);
      g.strokePath();
    }
  }

  /** A mortar: the dotted ring no shell lands inside, a mounted one's arc, and the reload. */
  private drawLobReach(
    live: SoldierView,
    lob: NonNullable<SoldierView['lob']>,
    x: number,
    y: number,
    reloadR: number,
  ): void {
    const g = this.reticleGfx;
    const px = 1 / this.scene.cameras.main.zoom;
    const gap = LOB_RING.gapPx * px;
    const dot = (angle: number, d: number) =>
      g.fillCircle(lob.x + Math.cos(angle) * d, lob.y + Math.sin(angle) * d, LOB_RING.dotPx * px);
    g.fillStyle(0xffffff, LOB_RING.alpha);
    const n = Math.round((2 * Math.PI * lob.min) / gap);
    for (let i = 0; i < n; i++) dot((i / n) * 2 * Math.PI, lob.min);
    if (live.arc) {
      for (const side of [-1, 1]) {
        for (let d = lob.min + gap; d <= lob.max; d += gap) {
          dot(live.arc.center + side * live.arc.half, d);
        }
      }
    }
    if (live.windup !== undefined && live.windup < 1) {
      g.lineStyle(4, 0xffd34d, 0.95);
      g.beginPath();
      g.arc(x, y, reloadR, -Math.PI / 2, -Math.PI / 2 + live.windup * 2 * Math.PI, false);
      g.strokePath();
    }
  }

  /** Whom a shot at `pointer` would hit. */
  private aimedAt(live: SoldierView, pointer: Vec2): AimCue | null {
    const tuning = this.opts.fog;
    if (!tuning) return null;
    const { cur: view, prev, map } = this;
    const inSight = (id: string) => this.enemyInSight(id) !== false;
    const marks = aimMarks({ view, prev, map, tuning, inSight }, live);
    const from = atGun(live);
    return aimCue(marks, from, Math.atan2(pointer.y - from.y, pointer.x - from.x), tuning);
  }

  /** Loops follow the nearest source: vehicle engines, static hum. */
  private updateLoops(): void {
    const cam = this.scene.cameras.main;
    const cx = cam.midPoint.x;
    const cy = cam.midPoint.y;
    this.sounds.setListener(cx, cy);
    let nearVehicle = Infinity;
    for (const v of this.cur.vehicles) {
      if (v.state === 'moving') nearVehicle = Math.min(nearVehicle, Math.hypot(v.x - cx, v.y - cy));
    }
    let nearStatic = Infinity;
    for (const s of this.cur.soldiers) {
      if (s.alive && s.role === 'static')
        nearStatic = Math.min(nearStatic, Math.hypot(s.x - cx, s.y - cy));
    }
    if (isRaining(this.map.weather))
      this.sounds.setLoop('sfx_rain', this.weatherListenerSheltered ? 0 : 0.62);
    let nearFire = Infinity;
    const fires = fireScape(this.cur.fire)?.lights ?? [];
    for (const l of fires) nearFire = Math.min(nearFire, Math.hypot(l.x - cx, l.y - cy));
    this.sounds.setLoop('sfx_fire', 0.55 * this.sounds.loopGainFor(nearFire));
    this.sounds.setLoop('sfx_vehicle_loop', 0.5 * this.sounds.loopGainFor(nearVehicle));
    this.sounds.setLoop('sfx_static_hum', 0.35 * this.sounds.loopGainFor(nearStatic));
  }

  /**
   * A dashed lever → target line as one tile sprite (a repeating dash texture): the same
   * look as the old per-frame dashed Graphics, without re-tessellating it every frame.
   */
  private drawLink(id: string, x0: number, y0: number, x1: number, y1: number, color: number) {
    const len = Math.hypot(x1 - x0, y1 - y0);
    // Dash length as before: the line split into whole 12-unit segments, every other one drawn.
    const n = Math.max(1, Math.floor(len / DASH));
    const seg = len / n;
    const t = this.links.get(id);
    if (t.width !== len) t.setSize(len, 2);
    t.setPosition(x0, y0)
      .setRotation(Math.atan2(y1 - y0, x1 - x0))
      .setTileScale(seg / DASH, 1)
      .setTint(color)
      .setAlpha(0.45);
  }

  private targetCenter(id: string): Vec2 | undefined {
    const gate = this.cur.gates.find((g) => g.id === id);
    if (gate) return rectViewCenter(gate);
    const bridge = this.cur.bridges.find((b) => b.id === id);
    if (bridge) return rectViewCenter(bridge);
    return undefined;
  }
}

/** A 24×2 texture: 12 px of white dash, 12 px gap (tinted per link). */
function ensureDashTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(DASH_TEXTURE)) return;
  const tex = scene.textures.createCanvas(DASH_TEXTURE, DASH * 2, 2);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, DASH, 2);
  tex.refresh();
}

/** Namespaces preserve uniqueness even in hand-authored gallery fixtures. */
function projectilePositions(view: WorldView) {
  return [
    ...(view.bullets ?? []).map((b) => ({ id: `bullet:${b.id}`, x: b.x, y: b.y })),
    ...(view.rockets ?? []).map((r) => ({ id: `rocket:${r.id}`, x: r.x, y: r.y })),
  ];
}

/** Sprite size (length along heading, width across) from a vehicle's world-axis extents. */
export function vehicleSpriteSize(v: Pick<VehicleView, 'w' | 'h' | 'heading'>): [number, number] {
  const vertical = Math.abs(Math.sin(v.heading)) > Math.SQRT1_2;
  return vertical ? [v.h, v.w] : [v.w, v.h];
}

/** What it covers, turned any way and with a little to spare. */
function boxOf(o: Phaser.GameObjects.TileSprite | Img | Txt): Box {
  const c = o.getCenter();
  const w = o.displayWidth;
  const h = o.displayHeight;
  const turned = o.rotation !== 0;
  const hw = (turned ? Math.hypot(w, h) : w) / 2 + 8;
  const hh = (turned ? Math.hypot(w, h) : h) / 2 + 8;
  return { x0: c.x! - hw, y0: c.y! - hh, x1: c.x! + hw, y1: c.y! + hh };
}

function graphicsConcealmentPainter(g: Phaser.GameObjects.Graphics): ConcealmentPainter {
  return {
    fillRect(x, y, w, h, color, alpha, radius) {
      g.fillStyle(color, alpha);
      if (radius) g.fillRoundedRect(x, y, w, h, radius);
      else g.fillRect(x, y, w, h);
    },
    outlineRect(x, y, w, h, color, width, radius) {
      g.lineStyle(width, color).strokeRoundedRect(x, y, w, h, radius);
    },
    circle(x, y, radius, color, alpha) {
      g.fillStyle(color, alpha).fillCircle(x, y, radius);
    },
    polygon(points, color, alpha) {
      g.fillStyle(color, alpha).beginPath();
      g.moveTo(points[0]!.x, points[0]!.y);
      for (const point of points.slice(1)) g.lineTo(point.x, point.y);
      g.closePath().fillPath();
    },
    line(ax, ay, bx, by, color, width) {
      g.lineStyle(width, color).lineBetween(ax, ay, bx, by);
    },
  };
}
