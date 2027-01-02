/**
 * The Bazooka's rockets. A rocket flies straight at `rocket.speed`, passing
 * through its own side, and explodes on the first thing it hits (a wall, cover that stops it, an
 * enemy soldier, a vehicle, a turret …) or at the end of its range. The blast hurts every soldier
 * in it, our own included, and wrecks vehicles.
 *
 * Launched by live fire (`weapons.ts`) and by echoes replaying a recorded launch: the
 * recording stores the launch angle as a `shot` action with `gun: 'rocket'`.
 */
import { allocateId, compareIds } from '../core/ids';
import { DT } from '../core/time';
import { distanceSq, fromAngle, type Vec2 } from '../core/vec';
import { castRay, type RayTarget, type Team } from '../combat/shots';
import type { BlastEvent } from '../events';
import {
  scatterCorpses,
  damageCharge,
  damageObjective,
  damageSoldier,
  damageTurret,
  damageVehicle,
  detonateMine,
} from '../combat/damage';
import { emit, type World } from '../state';
import { blastFire } from '../world/fire';
import { addSmoke, markFired } from '../world/concealment';
import { circleOverlapsRect } from '../world/collision';
import { blastCover } from '../world/cover';
import { blastSoldiers } from '../combat/blast';
import { blastBoats, damageBoat } from './boat';
import { blastMountedGuns } from './mounted-gun';
import { objectiveRadius } from './objective';
import { laneInfo, vehicleRect } from './traffic';

export interface RocketEntity {
  id: string;
  /** Who launched it (credited for kills, including friendly ones). */
  by: string;
  team: 'player' | 'enemy';
  /** A Bazooka rocket, or a tank shell; stats from `tuning.rocket` / `.shell`. */
  kind?: 'shell';
  /** From a light cannon: `tuning.loadout.vehicles.lightCannon`. */
  light?: true;
  /** From an anti-tank gun: `tuning.mountedGuns.at`. */
  mounted?: true;
  x: number;
  y: number;
  angle: number;
  travelled: number;
}

/** Rockets in flight (`state.rockets`), sorted by id. */
export function liveRockets(world: World): RocketEntity[] {
  return (world.state.rockets ??= []);
}

/** Launches a rocket from `from` at exactly `angle` (no spread here). Emits `rocketLaunched`. */
export function launchRocket(
  world: World,
  by: string,
  from: Vec2,
  angle: number,
  team: 'player' | 'enemy' = 'player',
  kind: 'rocket' | 'shell' = 'rocket',
  /** A shell's gun, if it isn't a tank's own cannon. */
  gun?: 'light' | 'mounted',
): RocketEntity {
  const st = world.state;
  const r: RocketEntity = {
    id: allocateId(st.ids, 'R'),
    by,
    team,
    ...(kind === 'shell' ? { kind: 'shell' as const } : {}),
    ...(gun ? { [gun]: true as const } : {}),
    x: from.x,
    y: from.y,
    angle,
    travelled: 0,
  };
  const list = liveRockets(world);
  list.push(r);
  list.sort((a, b) => compareIds(a.id, b.id));
  markFired(world, by);
  emit(world, {
    kind: 'rocketLaunched',
    tick: st.tick,
    id: r.id,
    by,
    fromX: from.x,
    fromY: from.y,
    angle,
    ...(kind === 'shell' ? { shell: true as const } : {}),
  });
  return r;
}

/** One tick for every rocket in flight (id order): fly, and explode on a hit or at full range. */
export function stepRockets(world: World): void {
  const list = world.state.rockets;
  if (!list || list.length === 0) return;
  const done: { r: RocketEntity; at: Vec2; directId?: string; cover?: string; boat?: number }[] =
    [];
  for (const r of list) {
    const rt = statsOf(world, r);
    const step = Math.min(rt.speed * DT, Math.max(0, rt.range - r.travelled));
    const travelled = fromAngle(r.angle, r.travelled);
    const hit = castRay(world, r, r.angle, step, r.team as Team, {
      fireOverFrom: { x: r.x - travelled.x, y: r.y - travelled.y },
      ignoreId: r.by,
      hullStops: true,
      coverKey: `${r.id}@${world.state.tick}`,
      // Like a shot, the first stretch passes cover the shooter fires over; later ones don't.
      fireOver: r.travelled === 0,
    });
    const d = fromAngle(r.angle, hit.distance);
    const at = { x: r.x + d.x, y: r.y + d.y };
    r.x = at.x;
    r.y = at.y;
    r.travelled += hit.distance;
    if (hit.target) {
      const tgt = hit.target as RayTarget;
      done.push({
        r,
        at,
        ...(tgt.kind === 'soldier' ? { directId: tgt.id } : {}),
        ...(tgt.kind === 'cover' ? { cover: tgt.id } : {}),
        ...(tgt.kind === 'boat' ? { boat: tgt.index } : {}),
      });
    } else if (r.travelled >= rt.range - 1e-6) {
      done.push({ r, at });
    }
  }
  if (done.length === 0) return;
  const gone = new Set(done.map((x) => x.r.id));
  world.state.rockets = list.filter((r) => !gone.has(r.id));
  for (const x of done) explode(world, x.r, x.at, x);
}

/** Rocket or shell numbers. */
function statsOf(world: World, r: RocketEntity) {
  if (r.mounted) return world.tuning.mountedGuns.at;
  if (r.light) return world.tuning.loadout.vehicles.lightCannon;
  return r.kind === 'shell' ? world.tuning.shell : world.tuning.rocket;
}

function explode(
  world: World,
  r: RocketEntity,
  c: Vec2,
  { directId, cover, boat }: { directId?: string; cover?: string; boat?: number },
): void {
  const { map, state: st, tuning } = world;
  const rt = statsOf(world, r);
  const cause = r.kind === 'shell' ? 'shell' : 'rocket';
  addSmoke(world, r.id, c, rt.blastRadius);
  const blast: Extract<BlastEvent, { kind: 'rocketExploded' }> = {
    kind: 'rocketExploded',
    tick: st.tick,
    id: r.id,
    by: r.by,
    x: c.x,
    y: c.y,
    radius: rt.blastRadius,
  };
  emit(world, blast);
  if (directId) {
    const s = st.soldiers.find((x) => x.id === directId);
    if (s) damageSoldier(world, s, rt.directDamage, r.by, cause, c, cause, true);
  }
  // From where it flew in: a hit on the bow is a hit on the bow.
  const behind = fromAngle(r.angle, -r.travelled);
  const from = { x: c.x + behind.x, y: c.y + behind.y };
  if (boat !== undefined)
    damageBoat(world, boat, rt.directDamage + rt.blastDamage, r.by, cause, from);
  else blastBoats(world, c, rt.blastRadius, rt.blastDamage, r.by, cause);
  // The blast hurts everyone in it: friendly fire.
  // Falls off to the edge; cover in the way absorbs some, walls all of it.
  blastSoldiers(
    world,
    c,
    rt.blastRadius,
    rt.blastDamage,
    r.by,
    (s, amount) => damageSoldier(world, s, amount, r.by, cause, c, cause, s.id === directId),
    undefined,
    cover,
  );
  if (scatterCorpses(world, c, rt.blastRadius, rt.blastDamage)) blast.crater = true;
  blastCover(world, c, rt.blastRadius, rt.hazardDamage, cause, r.by);
  const within = (p: Vec2, extra: number) => distanceSq(p, c) <= (rt.blastRadius + extra) ** 2;
  const lanes = (map.trafficLanes ?? []).map((d) => laneInfo(d, tuning));
  st.vehicles.forEach((v, i) => {
    if (circleOverlapsRect(c, rt.blastRadius, vehicleRect(v, lanes[v.lane]!))) {
      damageVehicle(world, i, rt.vehicleDamage, r.by);
    }
  });
  blastMountedGuns(world, c, rt.blastRadius, rt.hazardDamage, r.by);
  (map.objectives ?? []).forEach((def, i) => {
    if (within(def.position, objectiveRadius(def, tuning))) {
      damageObjective(world, i, rt.hazardDamage, r.by, cause);
    }
  });
  blastFire(world, cause, r.id, c, rt.blastRadius, r.by);
  // Turrets, mines and bridge charges are the enemy's: only our rockets damage them.
  if (r.team !== 'player') return;
  (map.turrets ?? []).forEach((def, i) => {
    if (within(def.position, tuning.turret.radius)) damageTurret(world, i, rt.hazardDamage, r.by);
  });
  (map.bridges ?? []).forEach((def, i) => {
    if (def.charge && within(def.charge, tuning.bridge.chargeRadius)) {
      damageCharge(world, i, rt.hazardDamage, r.by);
    }
  });
  (map.mines ?? []).forEach((def, i) => {
    if (within(def.position, tuning.mine.radius)) detonateMine(world, i, r.by);
  });
}
