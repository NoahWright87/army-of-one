/**
 * (PHASE25) Sprites for soldiers and vehicles on their way in: parachutes, run-ins, and the trucks
 * and boats that bring them ([D210]-[D215]). Shared by the battle scene (live and echoes) and the
 * replay scene. Call `begin()`, draw, then `end()` once per frame: whatever wasn't drawn goes.
 */
import Phaser from 'phaser';
import type { RoleId } from '../../contracts/mission';
import { driveOf } from '../../sim/entities/soldier';
import type { Vec2 } from '../../sim/core/vec';
import type { SpawnPointDef, MapDef } from '../../sim/world/map';
import type { Tuning } from '../../content/tuning';
import { ENTRANCE } from '../../content/tuning';
import { fitPx, type ImageKey } from '../../content/assets';
import { INFANTRY_FIGURE_SCALE } from '../../content/miniatures';
import {
  arrivalPose,
  ridePose,
  ticketPose,
  type ArrivalPose,
  type CarrierKind,
  type RideView,
} from '../run-in';
import { vehicleArtSize, vehicleMiniature } from '../vehicle-miniatures';
import { pilotMiniature } from '../pilot-miniatures';
import { soldierLook } from '../../content/soldier-pack';
import { ARMY_PRESETS } from '../../content/army-colors';
import { classOf } from '../../content/class-colors';
import { classColors } from '../../ui/settings/class-colors-store';
import { frameName } from '../soldier-pack/atlas';
import { SoldierArt } from '../soldier-pack/soldier-art';
import { SoldierMotion } from '../soldier-pack/motion';
import { barrelOf, behindBarrel } from '../soldier-pack/barrel';
import { VehicleMotion, mountPoint } from '../soldier-pack/vehicle-motion';
import { vehicleRig } from '../../content/vehicle-pack';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import { DEPTH } from '../depth';
import type { PendingArrival } from './services';

const CARRIER: Record<CarrierKind, { asset: ImageKey; size: number }> = {
  truck: { asset: 'arrival_truck', size: ENTRANCE.truckLength },
  boat: { asset: 'arrival_boat', size: ENTRANCE.boatLength },
  glider: { asset: 'arrival_glider', size: ENTRANCE.gliderLength },
};

export class ArrivalSprites {
  private images = new Map<string, Phaser.GameObjects.Image>();
  private seen = new Set<string>();
  private readonly motions = new Map<string, { body: SoldierMotion; x: number; y: number }>();

  private readonly drives = new Map<string, VehicleMotion>();
  private frames = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly map: MapDef,
    private readonly tuning: Tuning,
    /** Is this spawn's way in open right now? */
    private readonly open: (spawn: SpawnPointDef) => boolean = () => true,
  ) {}

  begin(): void {
    this.frames++;
    this.seen = new Set();
  }

  end(): void {
    for (const [key, img] of this.images) {
      if (!this.seen.has(key)) {
        img.destroy();
        this.images.delete(key);
      }
    }
  }

  clear(): void {
    for (const img of this.images.values()) img.destroy();
    this.images = new Map();
  }

  spawn(id: string): SpawnPointDef | undefined {
    return this.map.spawnPoints.find((s) => s.id === id);
  }

  /** Trucks and boats, one per ride, whoever is aboard ([D211]). */
  rides(rides: readonly RideView[], tick: number, lead: number): void {
    for (const r of rides) {
      const sp = this.spawn(r.spawnPointId);
      if (!sp || !this.open(sp)) continue;
      const pose = ridePose(sp, r, tick, lead);
      if (!pose) continue;
      const id = `ride:${sp.id}:${r.ride}:transport`;
      this.seen.add(id);
      let img = this.images.get(id);
      const asset = CARRIER[pose.kind].asset;
      if (!img) {
        img = this.scene.add.image(0, 0, asset);
        this.images.set(id, img);
      }
      // ([D271]) Up in the air it looks bigger, and its shadow falls away from it.
      const up = pose.altitude ?? 0;
      const size = CARRIER[pose.kind].size * (1 + up * ENTRANCE.gliderZoom);
      if (up > 0) this.shadow(`${id}:shadow`, asset, size, pose, up * ENTRANCE.gliderHeight);
      img
        .setTexture(asset)
        .setDepth(DEPTH.arrivals)
        .setScale(size / fitPx(asset))
        .setPosition(pose.pos.x, pose.pos.y)
        .setRotation(pose.facing)
        .setAlpha(pose.alpha);
    }
  }

  private shadow(
    id: string,
    asset: ImageKey,
    size: number,
    { pos, facing }: { pos: Vec2; facing: number },
    height: number,
  ): void {
    this.seen.add(id);
    let img = this.images.get(id);
    if (!img) {
      img = this.scene.add.image(0, 0, asset).setTint(0x0d130c).setAlpha(0.35);
      this.images.set(id, img);
    }
    img
      .setDepth(DEPTH.decals)
      .setScale(size / fitPx(asset))
      .setPosition(pos.x + height, pos.y + height * 0.7)
      .setRotation(facing);
  }

  /** Recorded soldiers (echoes, or everyone in a replay) about to spawn. */
  pending(arrivals: readonly PendingArrival[], tick: number, lead: number): void {
    for (const a of arrivals) {
      if (a.arrival && a.position) {
        const sp = this.spawn(a.spawnPointId);
        const from = (a.arrival.rideTick ?? a.spawnTick) - lead;
        if (!sp || tick < from || tick >= a.spawnTick) continue;
        const at = ticketPose(sp, a.roleId, a.arrival, tick, a.spawnTick, lead, a.position);
        this.place(a.id, a.team ?? 'echo', sp, 0, a.roleId, undefined, undefined, a.id, at);
        continue;
      }
      const ahead = a.spawnTick - tick;
      if (ahead <= 0 || ahead > lead) continue;
      const sp = this.spawn(a.spawnPointId);
      if (!sp) continue;
      this.place(
        a.id,
        a.team ?? 'echo',
        sp,
        1 - ahead / lead,
        a.roleId,
        a.passenger,
        a.position,
        `${sp.id}:${a.spawnTick}`,
      );
    }
  }

  /** One soldier (or vehicle) on its way in, by progress or by a given pose. */
  place(
    key: string,
    team: 'live' | 'echo' | 'enemy',
    spawn: SpawnPointDef,
    progress: number,
    roleId: RoleId = 'rifleman',
    passenger?: number,
    destination?: Vec2,
    carrierKey = key,
    pose?: ArrivalPose,
  ): void {
    if (!this.open(spawn)) return;
    const at = pose ?? arrivalPose(spawn, roleId, progress, passenger, destination);
    const mini = pilotMiniature(roleId, team);
    const vehicle = vehicleMiniature(roleId, team, true);
    const depth = team === 'live' ? DEPTH.live : DEPTH.echoes;
    const diameter = this.tuning.soldier.spriteRadius * 2;
    const layer = (
      suffix: string,
      asset: ImageKey,
      rotation: number,
      z: number,
      size = diameter,
      pos = at.pos,
      opacity = 1,
      owner = key,
    ) => {
      const id = `${owner}:${suffix}`;
      this.seen.add(id);
      let img = this.images.get(id);
      if (!img) {
        img = this.scene.add.image(0, 0, asset);
        this.images.set(id, img);
      }
      img
        .setTexture(asset)
        .setDepth(z)
        .setScale(size / fitPx(asset))
        .setPosition(pos.x, pos.y)
        .setRotation(rotation)
        .setAlpha(opacity);
      return img;
    };
    if (at.transport && !this.seen.has(`${carrierKey}:transport`)) {
      const { pos, facing, alpha, kind } = at.transport;
      layer(
        'transport',
        CARRIER[kind].asset,
        facing,
        DEPTH.arrivals,
        CARRIER[kind].size,
        pos,
        alpha,
        carrierKey,
      );
    }
    if (at.parachute) {
      const { altitude, collapse } = at.parachute;
      const size = diameter * ENTRANCE.parachuteDiameter;
      const drift = ENTRANCE.parachuteDrift * altitude;
      const canopy = { x: at.pos.x - drift, y: at.pos.y + drift * 0.3 };
      const inflated = Math.max(0, 1 - collapse * 2.5);
      if (inflated > 0) {
        const shadowOffset = ENTRANCE.parachuteShadowOffset * altitude;
        const shadow = { x: canopy.x + shadowOffset, y: canopy.y + shadowOffset * 0.7 };
        layer(
          'canopy-shadow',
          'parachute_open',
          at.facing,
          DEPTH.decals,
          size * (1 - altitude * 0.14),
          shadow,
          (0.23 - altitude * 0.11) * inflated,
        )
          .setTint(0x172013)
          .setTintMode(Phaser.TintModes.FILL);
        layer(
          'canopy',
          'parachute_open',
          at.facing + altitude * 0.18,
          depth + 0.2,
          size * (1 + altitude * 0.26 - collapse * 0.3),
          canopy,
          inflated,
        );
      }
      if (collapse > 0) {
        const slide = size * 0.65 * collapse;
        const fall = { x: at.pos.x - slide, y: at.pos.y + slide * 0.45 };
        const alpha = Math.min(collapse * 2.5, (1 - collapse) * 4, 1);
        layer(
          'canopy-folded',
          'parachute_folded',
          at.facing + collapse * 0.55,
          collapse < 0.5 ? depth + 0.2 : DEPTH.decals,
          size * (0.89 - collapse * 0.18),
          fall,
          alpha,
        );
      }
    }
    if (!at.visible) return;
    const art = SoldierArt.of(this.scene.textures);
    const painted = art.paintedReady;
    const colors = team === 'enemy' ? ARMY_PRESETS.grey : classColors(classOf(roleId));
    const fallback =
      team === 'live' ? 'soldier_live' : team === 'enemy' ? 'soldier_enemy' : 'soldier_echo';
    const drive = driveOf(this.tuning, roleId);
    if (vehicle && drive) {
      const size = vehicleArtSize(drive.bodyRadius, roleId);
      const rig = vehicleRig(roleId);
      const rolling = rig && art.vehicle(rig, colors);
      layer(
        'shadow',
        vehicle.shadow,
        0,
        depth - 0.2,
        (size * fitPx(vehicle.shadow)) / fitPx(vehicle.hull),
      );
      if (rolling) {
        let motion = this.drives.get(key);
        if (!motion) this.drives.set(key, (motion = new VehicleMotion()));
        // Only paces how fast the wheels may turn, so counting frames is close enough.
        const tick = (this.frames * TICKS_PER_SECOND) / 60;
        const shown = motion.step(rig.vehicle, { tick, ...at.pos, facing: at.facing });
        const mount = mountPoint(rig.vehicle, at.pos, at.facing);
        for (const [suffix, picture, pos, z] of [
          ['hull', shown.hull, at.pos, depth],
          ['gun', shown.gun, mount, depth + 0.1],
        ] as const) {
          const id = `${key}:${suffix}`;
          this.seen.add(id);
          let img = this.images.get(id);
          if (!img) this.images.set(id, (img = this.scene.add.image(0, 0, rolling.legs.key)));
          img
            .setTexture(rolling.legs.key, frameName(rolling.legs, picture))
            .setDepth(z)
            .setScale(rolling.scale)
            .setPosition(pos.x, pos.y)
            .setRotation(at.facing);
        }
        return;
      }
      const hull = painted || !vehicle.hull.startsWith('mini_') ? vehicle.hull : fallback;
      layer('figure', hull, at.facing, depth, size);
      if (painted && vehicle.turret) layer('turret', vehicle.turret, at.facing, depth + 0.1, size);
      return;
    }
    const figure = { x: at.pos.x, y: at.pos.y - at.height };
    const look = soldierLook(roleId);
    const baked = look && art.figure(look, colors);
    if (baked) {
      // Running in by the distance covered; hanging still under a parachute.
      let motion = this.motions.get(key);
      if (!motion)
        this.motions.set(key, (motion = { body: new SoldierMotion(), x: at.pos.x, y: at.pos.y }));
      const [dx, dy] = [at.pos.x - motion.x, at.pos.y - motion.y];
      const runs = !at.parachute && !at.aboard && Math.hypot(dx, dy) > 0.01;
      Object.assign(motion, { x: at.pos.x, y: at.pos.y });
      const pace = runs ? this.tuning.soldier.speed / Math.hypot(dx, dy) : 0;
      const body = motion.body.step({
        tick: 0,
        ...at.pos,
        facing: at.facing,
        vx: dx * pace,
        vy: dy * pace,
        prone: false,
      });
      if ('whole' in body) return;
      const spot = behindBarrel(figure, at.facing, barrelOf(baked.arms));
      for (const [suffix, atlas, picture, z] of [
        ['legs', baked.legs, body.legs, depth],
        ['arms', baked.arms, body.arms, depth + 0.05],
      ] as const) {
        const id = `${key}:${suffix}`;
        this.seen.add(id);
        let img = this.images.get(id);
        if (!img) this.images.set(id, (img = this.scene.add.image(0, 0, atlas.key)));
        img
          .setTexture(atlas.key, frameName(atlas, picture))
          .setDepth(z)
          .setScale(baked.scale)
          .setPosition(spot.x, spot.y)
          .setRotation(at.facing);
      }
      return;
    }
    const paintedFigure = painted && mini;
    layer(
      'figure',
      paintedFigure || fallback,
      at.facing,
      depth,
      paintedFigure ? diameter * INFANTRY_FIGURE_SCALE : diameter,
      figure,
    );
  }
}
