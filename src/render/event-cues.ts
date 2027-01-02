import type { BreakStyle } from '../content/prop-destruction';
/**
 * Maps SimEvents to presentation cues (effects, sounds, shake, hit flashes). Pure, so "incoming
 * fire toward the live soldier is obvious" is a tested rule, not a hope.
 */
import { explosionVariation, type ExplosionSize } from '../content/explosions';
import type { SoundKey } from '../content/assets';
import type { SimEvent } from '../sim/events';
import type { WorldView } from '../sim/view';
import type { RoleId } from '../contracts/mission';
import { isVehicleRole } from '../sim/entities/soldier';
import { hash01 } from '../sim/core/hash';
import type { FarKind } from './distant-sounds';
import { rectViewCenter } from './geometry';
import { pointSegmentDistance } from './interp';

export type TracerStyle = 'live' | 'friendly' | 'hostile' | 'incoming' | 'fragment';

export type Cue =
  | {
      type: 'tracer';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      style: TracerStyle;
    }
  | { type: 'muzzle'; x: number; y: number; angle: number; hostile: boolean; byId: string }
  | { type: 'impact'; x: number; y: number; metal?: boolean }
  | {
      type: 'explosion';
      x: number;
      y: number;
      radius: number;
      size: ExplosionSize;
      variation: number;
    }
  | {
      type: 'propBreak';
      style: BreakStyle;
      tick: number;
      x: number;
      y: number;
      span: number;
      rotation: number;
    }
  | { type: 'hitFlash'; targetId: string }
  | { type: 'blood'; tick: number; x: number; y: number; angle: number; size?: number }
  | { type: 'liveDamaged'; amount: number }
  | { type: 'windup'; turretId: string; targetId: string }
  | {
      type: 'sound';
      key: SoundKey;
      x: number | null;
      y: number | null;
      gain: number;
      /** Off screen, this travels to the player and is heard muffled. */
      far?: FarKind;
    }
  | { type: 'shake'; intensity: number; durationMs: number };

export type EntityKind =
  | 'soldier'
  | 'turret'
  | 'mine'
  | 'vehicle'
  | 'gate'
  | 'lever'
  | 'bridge'
  | 'objective'
  | 'mountedGun';

/** Lookups the cue builder needs about the current view. */
export interface CueContext {
  liveId: string | null;
  kindOf(id: string): EntityKind | undefined;
  coverBreak?(id: string): { style: BreakStyle; span: number; rotation: number } | undefined;
  positionOf(
    id: string,
  ): { x: number; y: number; roleId?: RoleId; visibility?: number } | undefined;
}

/** A headshot's burst of blood, × the usual. */
const HEADSHOT_BLOOD = 2.2; // TUNE

/** Shots passing within this distance of the live soldier count as incoming fire. */
export const NEAR_MISS_DISTANCE = 40;
/** Explosions closer than this to the live soldier shake the camera. */
export const SHAKE_DISTANCE = 500;

export function cueContextFromView(view: WorldView, liveId: string | null): CueContext {
  const kinds = new Map<string, EntityKind>();
  const pos = new Map<string, { x: number; y: number; roleId?: RoleId; visibility?: number }>();
  const add = (list: readonly { id: string; x: number; y: number }[], kind: EntityKind) => {
    for (const e of list) {
      kinds.set(e.id, kind);
      pos.set(e.id, { x: e.x, y: e.y });
    }
  };
  add(view.soldiers, 'soldier');
  add(view.turrets, 'turret');
  add(view.mines, 'mine');
  add(view.vehicles, 'vehicle');
  add(view.boats ?? [], 'vehicle');
  add(view.levers, 'lever');
  add(view.mountedGuns ?? [], 'mountedGun');
  add(view.objectives, 'objective');
  for (const g of [...view.gates, ...view.bridges]) {
    kinds.set(g.id, g.kind);
    pos.set(g.id, rectViewCenter(g));
  }
  return { liveId, kindOf: (id) => kinds.get(id), positionOf: (id) => pos.get(id) };
}

const EXPLOSION_RADIUS: Partial<Record<EntityKind, number>> = {
  turret: 40,
  vehicle: 48,
  bridge: 60,
  mountedGun: 60,
  objective: 90,
};

export function eventCues(events: readonly SimEvent[], ctx: CueContext): Cue[] {
  const out: Cue[] = [];
  const live = ctx.liveId ? ctx.positionOf(ctx.liveId) : undefined;
  const nearLive = (x: number, y: number) =>
    live !== undefined && Math.hypot(x - live.x, y - live.y) < SHAKE_DISTANCE;
  const sound = (key: SoundKey, at?: { x: number; y: number }, gain = 1, far?: FarKind) =>
    out.push({
      type: 'sound',
      key,
      x: at?.x ?? null,
      y: at?.y ?? null,
      gain,
      ...(far ? { far } : {}),
    });

  const explosion = (
    e: { id: string; tick: number },
    size: ExplosionSize,
    x: number,
    y: number,
    radius: number,
  ) =>
    out.push({
      type: 'explosion',
      size,
      variation: explosionVariation(e.id, e.tick, size),
      x,
      y,
      radius,
    });
  for (const e of events) {
    switch (e.kind) {
      // A flying bullet hit something or landed spent: a puff where it stopped.
      case 'bulletStopped':
        out.push({ type: 'impact', x: e.x, y: e.y, ...(e.metal ? { metal: true } : {}) });
        break;
      case 'shotFired': {
        const shooterKind = ctx.kindOf(e.by);
        const friendly = shooterKind === 'soldier';
        const byLive = e.by === ctx.liveId;
        let style: TracerStyle = byLive ? 'live' : friendly ? 'friendly' : 'hostile';
        if (!friendly && live) {
          const hitsLive = e.hitId !== undefined && e.hitId === ctx.liveId;
          const near =
            pointSegmentDistance(live, { x: e.fromX, y: e.fromY }, { x: e.hitX, y: e.hitY }) <
            NEAR_MISS_DISTANCE;
          if (hitsLive || near) style = 'incoming';
        }
        // A flying bullet is drawn as itself, not as a tracer to its range.
        if (!e.flying) {
          out.push({
            type: 'tracer',
            fromX: e.fromX,
            fromY: e.fromY,
            toX: e.hitX,
            toY: e.hitY,
            style,
          });
        }
        // A silencer hides the flash.
        if (e.loudness === undefined)
          out.push({
            type: 'muzzle',
            x: e.fromX,
            y: e.fromY,
            angle: e.angle,
            hostile: !friendly,
            byId: e.by,
          });
        // A flying bullet's hitX/hitY is just where its range runs out: its puff comes from
        // `bulletStopped`, where (and when) it really stops.
        if (!e.flying)
          out.push({ type: 'impact', x: e.hitX, y: e.hitY, ...(e.metal ? { metal: true } : {}) });
        const from = { x: e.fromX, y: e.fromY };
        if (shooterKind === 'turret')
          sound('sfx_turret_shot', from, style === 'incoming' ? 1 : 0.8);
        else sound('sfx_rifle_shot', from, (byLive ? 0.7 : 0.35) * (e.loudness ?? 1));
        break;
      }
      case 'damaged': {
        // Burning: a flash and a dull glow of pain, several times a second.
        if (e.burn) {
          if (e.amount <= 0) break;
          out.push({ type: 'hitFlash', targetId: e.target });
          if (e.target === ctx.liveId) out.push({ type: 'liveDamaged', amount: e.amount });
          break;
        }
        // Armor ate the hit: a ricochet spark instead of a flash.
        if (e.armored) {
          const p = ctx.positionOf(e.target);
          if (p && !isVehicleRole(p.roleId))
            out.push({ type: 'impact', x: p.x, y: p.y, metal: true });
          sound('sfx_hit', p, 0.25);
          break;
        }
        // A headshot: a burst of blood, and a sound of its own if it's yours (or you).
        if (e.critical) {
          const p = ctx.positionOf(e.target);
          const angle = e.wound?.angle ?? 0;
          if (p && (p.visibility ?? 1) >= 0.5) {
            out.push({ type: 'impact', x: p.x, y: p.y, metal: true });
            out.push({ type: 'blood', tick: e.tick, x: p.x, y: p.y, angle, size: HEADSHOT_BLOOD });
          }
          if (e.by === ctx.liveId || e.target === ctx.liveId) sound('sfx_headshot', p, 1);
        }
        out.push({ type: 'hitFlash', targetId: e.target });
        const isLive = e.target === ctx.liveId;
        if (isLive) {
          out.push({ type: 'liveDamaged', amount: e.amount });
          out.push({ type: 'shake', intensity: 0.004, durationMs: 90 });
        }
        if (ctx.kindOf(e.target) === 'soldier') {
          const p = ctx.positionOf(e.target);
          sound('sfx_hit', p, isLive ? 1 : 0.5);
          if (
            !e.wound &&
            e.amount > 0 &&
            p &&
            !isVehicleRole(p.roleId) &&
            (isLive || (p.visibility ?? 1) >= 0.5)
          ) {
            const from = e.by ? ctx.positionOf(e.by) : undefined;
            const angle =
              from && (from.x !== p.x || from.y !== p.y)
                ? Math.atan2(p.y - from.y, p.x - from.x)
                : hash01(e.target + ':' + e.tick) * Math.PI * 2;
            out.push({ type: 'blood', tick: e.tick, x: p.x, y: p.y, angle });
          }
        }
        break;
      }
      case 'soldierDied': {
        const p = ctx.positionOf(e.id);
        sound('sfx_death', p, e.id === ctx.liveId ? 1 : 0.6);
        if (e.id === ctx.liveId) out.push({ type: 'shake', intensity: 0.01, durationMs: 250 });
        break;
      }
      // Frag grenade: a small blast plus fragment tracers.
      case 'grenadeExploded': {
        explosion(e, 'small', e.x, e.y, e.radius * 1.6);
        for (const f of e.fragments) {
          out.push({
            type: 'tracer',
            fromX: e.x,
            fromY: e.y,
            toX: f.hitX,
            toY: f.hitY,
            style: 'fragment',
          });
        }
        sound('sfx_explosion', e, 0.9, 'explosion');
        if (nearLive(e.x, e.y)) out.push({ type: 'shake', intensity: 0.01, durationMs: 250 });
        break;
      }
      // Rockets: a launch flash, then a bigger blast.
      // PLACEHOLDER sound: a whoosh. Heard wherever you are: it's an alarm.
      case 'flareFired':
        sound('sfx_molotov', { x: e.x, y: e.y }, 1);
        break;
      case 'rocketLaunched': {
        out.push({
          type: 'muzzle',
          x: e.fromX,
          y: e.fromY,
          angle: e.angle,
          hostile: false,
          byId: e.by,
        });
        sound(
          'sfx_rifle_shot',
          { x: e.fromX, y: e.fromY },
          e.by === ctx.liveId ? 0.9 : 0.5,
          e.shell ? 'shell' : 'rocket',
        );
        break;
      }
      case 'rocketExploded': {
        explosion(e, 'large', e.x, e.y, e.radius * 1.4);
        sound('sfx_explosion', e, 1, 'explosion');
        if (nearLive(e.x, e.y)) out.push({ type: 'shake', intensity: 0.012, durationMs: 300 });
        break;
      }
      // Fire: glass and a whoosh, the jet's roar (every third burst), a drum going up.
      case 'molotovBroke':
        sound('sfx_molotov', e, 0.9);
        break;
      case 'flameSprayed':
        if (e.tick % 18 < 6)
          sound('sfx_flame', { x: e.fromX, y: e.fromY }, e.by === ctx.liveId ? 0.7 : 0.45);
        break;
      case 'drumExploded': {
        explosion(e, 'large', e.x, e.y, e.radius * 1.4);
        sound('sfx_explosion', e, 1, 'explosion');
        if (nearLive(e.x, e.y)) out.push({ type: 'shake', intensity: 0.014, durationMs: 350 });
        break;
      }
      // Cover breaking.
      case 'coverDestroyed': {
        const prop = ctx.coverBreak?.(e.id);
        if (prop) {
          out.push({ type: 'propBreak', ...prop, tick: e.tick, x: e.x, y: e.y });
        } else {
          explosion(e, 'small', e.x, e.y, 24);
        }
        if (prop?.style !== 'drum') sound('sfx_hit', e, 0.6);
        break;
      }
      case 'mineDetonated': {
        explosion(e, 'large', e.x, e.y, e.radius);
        sound('sfx_explosion', e, 1, 'explosion');
        if (nearLive(e.x, e.y)) out.push({ type: 'shake', intensity: 0.012, durationMs: 300 });
        break;
      }
      case 'hazardDestroyed':
      case 'objectiveDestroyed': {
        const p = ctx.positionOf(e.id);
        if (!p) break;
        const kind = ctx.kindOf(e.id);
        const radius = (kind && EXPLOSION_RADIUS[kind]) ?? 40;
        explosion(e, 'large', p.x, p.y, radius);
        sound('sfx_explosion', p, 1, 'explosion');
        if (e.kind === 'objectiveDestroyed') sound('sfx_mission_complete', undefined, 1);
        if (nearLive(p.x, p.y) || e.kind === 'objectiveDestroyed') {
          out.push({
            type: 'shake',
            intensity: e.kind === 'objectiveDestroyed' ? 0.02 : 0.01,
            durationMs: 350,
          });
        }
        break;
      }
      case 'turretWindup': {
        out.push({ type: 'windup', turretId: e.id, targetId: e.targetId });
        sound('sfx_turret_windup', ctx.positionOf(e.id), e.targetId === ctx.liveId ? 1 : 0.5);
        break;
      }
      case 'interacted':
        sound('sfx_lever', ctx.positionOf(e.targetId) ?? ctx.positionOf(e.by), 1);
        break;
      case 'gateChanged':
        sound('sfx_gate', ctx.positionOf(e.id), 0.9);
        break;
      case 'bridgeChanged':
        if (e.state === 'destroyed') break; // the hazardDestroyed explosion covers it
        sound('sfx_gate', ctx.positionOf(e.id), 0.9);
        break;
      case 'soldierSpawned':
      case 'reinforced':
      case 'flareDrawn':
      case 'said': // the words are the speech layer's (`world-speech.ts`)
        break;
    }
  }
  return out;
}
