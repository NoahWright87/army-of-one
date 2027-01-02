/**
 * The fog of war's bookkeeping: who of ours sees what, which enemies are in sight and
 * which roofs. No drawing (fog-layer.ts) and no Phaser. Reads views only.
 */
import { FOG_LOOK } from '../../content/fog';
import type { Tuning } from '../../content/tuning';
import type { Vec2 } from '../../sim/core/vec';
import { hitRadiusOf } from '../../sim/entities/soldier';
import type { Tape } from '../../sim/tape/tape';
import type { SoldierView, WorldView } from '../../sim/view';
import { litByFlare } from '../../sim/world/flare';
import { rectContains, type MapDef, type Rect } from '../../sim/world/map';
import {
  castSight,
  seesBody,
  seesGround,
  sightScene,
  sightZone,
  visionRange,
  type Eye,
  type SightFan,
  type SightScene,
} from '../../sim/world/vision';

/** How well a place is known: in plain view, dimly (or by an ally), once seen, or never. */
export type FogLevel = 'clear' | 'dim' | 'remembered' | 'unseen';

interface AllySight {
  fan: SightFan;
  sceneKey: string;
  tick: number;
}

/** The eye of one of our soldiers in a view. */
export function eyeOf(tuning: Tuning, s: SoldierView, at: Vec2 = s, look?: number): Eye {
  return {
    // Out of a pillbox you see from the gun in its slit, like the enemy did.
    x: (s.mountedGun ?? at).x,
    y: (s.mountedGun ?? at).y,
    look: look ?? s.turret ?? s.facing,
    ...(s.roleId ? { roleId: s.roleId } : {}),
    range: Math.max(
      visionRange(tuning, s.roleId, !s.mountedGun && s.loadout?.weapon === 'mortar'),
      s.mountedGun?.max ?? 0,
    ),
  };
}

/** A look at the tape every so often, for what earlier lives saw. */
export function* tapeMoments(tape: Tape): Iterable<WorldView> {
  for (let t = tape.start ?? 0; t <= (tape.end ?? -1); t += FOG_LOOK.recallTicks) {
    const view = tape.viewAt(t, t);
    if (view) yield view;
  }
}

const isAlly = (s: SoldierView) => s.alive && s.role !== 'enemy' && s.role !== 'static';

export class FogModel {
  live: SightFan | null = null;
  /** Fans worked out in the last update (what's new to remember). */
  fresh: SightFan[] = [];
  /** Enemies in sight now, and how well. */
  readonly seen = new Map<string, 'clear' | 'dim'>();
  /** Per roof of the map: how well its top is seen. */
  readonly roofs: FogLevel[];
  private readonly allies = new Map<string, AllySight>();
  private readonly roofPoints: Vec2[][];
  private scene: SightScene | undefined;
  private turn = 0;

  constructor(
    private readonly map: MapDef,
    private readonly tuning: Tuning,
  ) {
    this.roofs = (map.roofs ?? []).map(() => 'unseen');
    this.roofPoints = (map.roofs ?? []).map(edgePoints);
  }

  /** Our other soldiers' sight. */
  allyFans(): SightFan[] {
    return [...this.allies.values()].map((a) => a.fan);
  }

  /** `eye`: the player's own, or null. `liveId`: whose it is (not an ally then). */
  update(view: WorldView, eye: Eye | null, liveId: string | null): void {
    const scene = (this.scene = sightScene(this.map, this.tuning, view, this.scene));
    this.fresh = [];
    this.live = eye ? castSight(scene, eye, FOG_LOOK.liveRayDegrees) : null;
    if (this.live) this.fresh.push(this.live);
    this.updateAllies(scene, view, liveId);
    this.updateEnemies(scene, view);
    this.updateRoofs();
  }

  /** A new start: nothing has been seen. */
  forget(): void {
    this.live = null;
    this.fresh = [];
    this.seen.clear();
    this.allies.clear();
    this.roofs.fill('unseen');
  }

  /** A quick look round for every one of our soldiers in an old view (remembering, not seeing). */
  recall(view: WorldView, once: Set<string>): SightFan[] {
    const scene = (this.scene = sightScene(this.map, this.tuning, view, this.scene));
    const out: SightFan[] = [];
    for (const s of view.soldiers) {
      if (!isAlly(s)) continue;
      const eye = eyeOf(this.tuning, s);
      // Much the same place, looking much the same way: seen already.
      const key = [eye.x / 48, eye.y / 48, (eye.look * 8) / Math.PI].map(Math.round).join();
      if (once.has(key)) continue;
      once.add(key);
      out.push(castSight(scene, eye, FOG_LOOK.allyRayDegrees * 2));
    }
    this.markRoofs(out);
    return out;
  }

  /** Is this spot in sight of any of us right now? */
  inSight(p: Vec2, slack = 0): boolean {
    if (this.live && seesGround(this.live, p, slack)) return true;
    for (const a of this.allies.values()) if (seesGround(a.fan, p, slack)) return true;
    return false;
  }

  private updateAllies(scene: SightScene, view: WorldView, liveId: string | null): void {
    const ours = view.soldiers.filter((s) => s.id !== liveId && isAlly(s));
    const ids = new Set(ours.map((s) => s.id));
    for (const id of this.allies.keys()) if (!ids.has(id)) this.allies.delete(id);
    const drifting = !!view.smoke?.length || !!view.fire || !!this.map.weather;
    let left = FOG_LOOK.alliesPerFrame;
    const n = ours.length;
    if (n === 0) return;
    const first = this.turn % n;
    for (let k = 0; k < n && left > 0; k++) {
      const i = (first + k) % n;
      const s = ours[i]!;
      const old = this.allies.get(s.id);
      const eye = eyeOf(this.tuning, s);
      const stale =
        !old ||
        old.sceneKey !== scene.key ||
        old.fan.eye.range !== eye.range ||
        Math.abs(old.fan.eye.x - eye.x) + Math.abs(old.fan.eye.y - eye.y) > FOG_LOOK.allyMove ||
        Math.abs(old.fan.eye.look - eye.look) > FOG_LOOK.allyTurn ||
        view.tick < old.tick ||
        (drifting && view.tick - old.tick >= FOG_LOOK.allyRefreshTicks);
      if (!stale) continue;
      const fan = castSight(scene, eye, FOG_LOOK.allyRayDegrees);
      this.allies.set(s.id, { fan, sceneKey: scene.key, tick: view.tick });
      this.fresh.push(fan);
      this.turn = i + 1;
      left--;
    }
  }

  private updateEnemies(scene: SightScene, view: WorldView): void {
    this.seen.clear();
    for (const s of view.soldiers) {
      if (!s.alive || s.role !== 'enemy') continue;
      const radius = hitRadiusOf(this.tuning, s);
      const own = this.live && seesBody(scene, this.live, s, s.visibility, radius);
      if (own) {
        this.seen.set(s.id, own === 'clear' ? 'clear' : 'dim');
        continue;
      }
      // Lit from above: everyone sees who is standing there.
      if (litByFlare(view.flares, this.map, s) > 0.3) {
        this.seen.set(s.id, 'dim');
        continue;
      }
      for (const a of this.allies.values()) {
        if (!seesBody(scene, a.fan, s, s.visibility, radius)) continue;
        this.seen.set(s.id, 'dim');
        break;
      }
    }
  }

  private updateRoofs(): void {
    for (let i = 0; i < this.roofs.length; i++) {
      if (this.roofs[i] !== 'unseen') this.roofs[i] = 'remembered';
    }
    if (this.live) this.markRoofs([this.live], this.live);
    this.markRoofs([...this.allies.values()].map((a) => a.fan));
  }

  private markRoofs(fans: readonly SightFan[], own?: SightFan): void {
    for (let i = 0; i < this.roofs.length; i++) {
      const roof = this.map.roofs![i]!;
      for (const fan of fans) {
        // From inside you see the room, not the roof's top (but you know the building now).
        if (rectContains(roof, fan.eye)) {
          if (this.roofs[i] === 'unseen') this.roofs[i] = 'remembered';
          continue;
        }
        for (const p of this.roofPoints[i]!) {
          if (!seesGround(fan, p)) continue;
          const plain =
            fan === own &&
            sightZone(this.tuning.vision, fan.eye, fan.eye.look, p, fan.clearRange) === 'clear';
          if (plain) this.roofs[i] = 'clear';
          else if (this.roofs[i] !== 'clear') this.roofs[i] = 'dim';
          if (this.roofs[i] === 'clear') break;
        }
      }
    }
  }
}

/** Points just outside a building's walls: seeing one of them is seeing the building. */
function edgePoints(r: Rect): Vec2[] {
  const out: Vec2[] = [];
  const off = 8;
  const along = (len: number) => {
    const n = Math.max(2, Math.ceil(len / 60));
    return Array.from({ length: n + 1 }, (_, i) => (len * i) / n);
  };
  for (const d of along(r.w)) {
    out.push({ x: r.x + d, y: r.y - off }, { x: r.x + d, y: r.y + r.h + off });
  }
  for (const d of along(r.h)) {
    out.push({ x: r.x - off, y: r.y + d }, { x: r.x + r.w + off, y: r.y + d });
  }
  return out;
}
