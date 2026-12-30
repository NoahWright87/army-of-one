/**
 * (PHASE26, [D226]) Oil drums: cover that explodes when it's destroyed, whatever destroyed it
 * (fire, bullets, a blast). A short fuse, so drums standing together go up one after another.
 */
import type { Tick } from '../core/time';
import { secondsToTicks } from '../core/time';
import { blastSoldiers } from '../combat/blast';
import { blastBoats } from './boat';
import { damageHazards, damageSoldier, scatterCorpses } from '../combat/damage';
import type { BlastEvent } from '../events';
import { emit, type World } from '../state';
import { addSmoke } from '../world/concealment';
import { allCover, blastCover } from '../world/cover';
import { pourFire } from '../world/fire';

export interface LitDrum {
  id: string;
  x: number;
  y: number;
  /** Goes up at this tick. */
  at: Tick;
  by?: string;
}

/** Lights the drums destroyed this tick, and blows up those whose time has come. */
export function stepDrums(world: World): void {
  const st = world.state;
  const dt = world.tuning.fire.drum;
  const due = (st.drums ?? []).filter((d) => d.at <= st.tick);
  if (due.length > 0) {
    st.drums = st.drums!.filter((d) => d.at > st.tick);
    for (const d of due) explode(world, d);
  }
  for (const e of st.events) {
    if (e.kind !== 'coverDestroyed') continue;
    if (allCover(world).find((c) => c.id === e.id)?.material !== 'drum') continue;
    (st.drums ??= []).push({
      id: e.id,
      x: e.x,
      y: e.y,
      at: st.tick + Math.max(1, secondsToTicks(dt.fuseSeconds)),
      ...(e.by !== undefined ? { by: e.by } : {}),
    });
  }
}

function explode(world: World, d: LitDrum): void {
  const dt = world.tuning.fire.drum;
  const by = d.by ?? d.id;
  const charge = world.map.cover?.find((c) => c.id === d.id)?.charge;
  const damage = charge ? dt.chargeDamage : dt.blastDamage;
  addSmoke(world, d.id, d, dt.blastRadius);
  const blast: Extract<BlastEvent, { kind: 'drumExploded' }> = {
    kind: 'drumExploded',
    tick: world.state.tick,
    id: d.id,
    by,
    x: d.x,
    y: d.y,
    radius: dt.blastRadius,
  };
  emit(world, blast);
  blastSoldiers(world, d, dt.blastRadius, damage, by, (s, amount) =>
    damageSoldier(world, s, amount, by, 'drum', d),
  );
  if (scatterCorpses(world, d, dt.blastRadius, damage)) blast.crater = true;
  blastCover(world, d, dt.blastRadius, dt.hazardDamage, 'drum', by);
  blastBoats(world, d, dt.blastRadius, damage, by, 'drum');
  damageHazards(world, d, dt.blastRadius, dt.hazardDamage, by, 'drum');
  if (charge) return;
  pourFire(world, d, { radius: dt.poolRadius, heat: dt.poolHeat, edgeShare: 0.4 }, by);
}
