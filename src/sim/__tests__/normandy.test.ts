/** "Normandy" ([D255]): Utah Beach. The map must hold together and play as the battle did. */
import { describe, expect, it } from 'vitest';
import { missionOrDefault } from '../../content/maps';
import { MISSION_NORMANDY as MAP, NORMANDY, NORMANDY_DOC } from '../../content/maps/normandy';
import { DEFAULT_TUNING } from '../../content/tuning';
import { validateBlock } from '../../gen/block';
import { planArrival } from '../../timeline/arrivals';
import type { SoldierRecord } from '../../contracts/mission';
import { damageTurret } from '../combat/damage';
import { hashState } from '../core/hash';
import { IDLE_INPUT } from '../entities/soldier';
import { createWorld, spawnSoldier, step } from '../sim';
import { arrivalPlacement } from '../world/spawn-points';
import { canArriveAs } from '../world/arrivals';
import { findPath, isWalkable } from '../world/nav';

const T = DEFAULT_TUNING;
const spawn = (id: string) => MAP.spawnPoints.find((s) => s.id === id)!;
const point = (id: string) => MAP.capturePoints!.find((c) => c.id === id)!;

/** The spots `n` soldiers deployed one after another at `id` come down on. */
function landings(id: string, n: number) {
  const w = createWorld(MAP, T);
  const here: SoldierRecord[] = [];
  return Array.from({ length: n }, (_, i) => {
    const plan = planArrival(spawn(id), 0, here, 120)!;
    here.push({
      id: `S${i + 1}`,
      ordinal: i + 1,
      spawnPointId: id,
      spawnTick: plan.entryTick,
      arrival: plan.arrival,
      segments: [],
    });
    return arrivalPlacement(w, id, plan.arrival, 'rifleman').position!;
  });
}
const spread = (v: number[]) => Math.max(...v) - Math.min(...v);

describe('normandy', () => {
  it('is playable by id, validates, and its ground opens in the editor', () => {
    expect(missionOrDefault('normandy').id).toBe('normandy');
    expect(validateBlock(NORMANDY_DOC)).toEqual([]);
    expect(() => createWorld(MAP, T)).not.toThrow();
  });

  it('every enemy, spawn and flag stands on open ground you can reach from the beach', () => {
    const w = createWorld(MAP, T);
    for (const g of w.state.gates) g.open = true;
    const from = spawn('green').position;
    const spots: [string, { x: number; y: number }][] = [
      ...MAP.squads!.flatMap((s) =>
        s.members.map((m, i): [string, typeof m.position] => [`${s.id}#${i}`, m.position]),
      ),
      ...MAP.spawnPoints.map((s): [string, typeof s.position] => [s.id, s.position]),
      ...MAP.capturePoints!.filter((c) => !c.antiAirTurrets).map(
        (c): [string, typeof c.position] => [c.id, c.position],
      ),
    ];
    const bad = spots.filter(([, p]) => {
      const end = findPath(w, from, p)?.at(-1);
      return !isWalkable(w, p) || !end || Math.hypot(end.x - p.x, end.y - p.y) > 24;
    });
    expect(bad.map(([id]) => id)).toEqual([]);
  });

  it('boats land along the whole beach, not in one place', () => {
    const x = landings('red', 48).map((p) => p.x);
    expect(spread(x)).toBeGreaterThan(1000);
    expect(Math.max(...x)).toBeLessThan(Math.min(...landings('green', 48).map((p) => p.x)));
  });

  it('paratroopers scatter over more than two screens', () => {
    const at = landings('drop', 30);
    expect(spread(at.map((p) => p.x))).toBeGreaterThan(1000);
    expect(spread(at.map((p) => p.y))).toBeGreaterThan(1000);
  });

  it('a boatload running up the sand is under fire, and mortared, within seconds', () => {
    const w = createWorld(MAP, T);
    const ids = landings('red', 6).map((position) => spawnSoldier(w, 'red', { position }));
    const run = new Map(
      ids.map((id) => [id, { ...IDLE_INPUT, move: { x: 0, y: -1 }, aim: -Math.PI / 2 }]),
    );
    let hitAt = -1;
    let mortared = false;
    for (let i = 0; i < 900 && !(mortared && hitAt >= 0); i++) {
      const hurt = step(w, run).some((e) => e.kind === 'damaged');
      if (hurt && hitAt < 0) hitAt = i / 60;
      mortared ||= w.state.grenades?.some((g) => g.mortar) ?? false;
    }
    expect(hitAt).toBeGreaterThan(0.3);
    expect(hitAt).toBeLessThan(6);
    expect(mortared).toBe(true);
  });

  it('taking the strongpoint opens the causeway; tanks can come ashore there and only there', () => {
    const w = createWorld(MAP, T);
    const gate = w.state.gates[0]!;
    const blocked = () => {
      const goal = point('cp-exit2').position;
      const path = findPath(w, spawn('beachhead').position, goal) ?? [];
      return !path.length || path.some((p) => p.x < 460 || p.x > 2400);
    };
    expect(gate.open).toBe(false);
    expect(blocked()).toBe(true);
    w.state.capturePoints.find((c) => c.id === 'cp-wn5')!.stage = 'ours';
    step(w, new Map());
    expect(gate.open).toBe(true);
    expect(blocked()).toBe(false);
    expect(MAP.spawnPoints.filter((s) => canArriveAs(s, 'tank')).map((s) => s.id)).toEqual([
      'beachhead',
      'exit2',
    ]);
  });

  it('is won by silencing the flak and the battery and holding Exit 2 and the town', () => {
    const w = createWorld(MAP, T);
    spawnSoldier(w, 'drop');
    const killer = spawnSoldier(w, 'drop');
    for (const id of ['cp-exit2', 'cp-town']) {
      w.state.capturePoints.find((c) => c.id === id)!.stage = 'ours';
    }
    const guns = w.state.turrets.flatMap((t, i) => (/flak|howitzer/.test(t.id) ? [i] : []));
    expect(guns).toHaveLength(7);
    for (const i of guns) {
      expect(w.state.missionComplete).toBeNull();
      damageTurret(w, i, w.state.turrets[i]!.hp, killer);
      step(w, new Map());
    }
    // Without a soldier's name the win would never reach the results screen.
    expect(w.state.missionComplete?.by).toBe(killer);
  });

  it('eight seconds of battle run the same twice', () => {
    const play = () => {
      const w = createWorld(MAP, T);
      for (const [n, p] of landings('green', 6).entries())
        spawnSoldier(w, 'green', { id: `S${n + 1}`, position: p });
      spawnSoldier(w, 'drop', { id: 'S7', position: landings('drop', 1)[0]! });
      for (let i = 0; i < 480; i++) step(w, new Map());
      return hashState(w.state);
    };
    expect(play()).toBe(play());
  }, 30_000);

  it('keeps its order of battle: sea, wall, floods, inland', () => {
    expect(NORMANDY.shoreY).toBeGreaterThan(NORMANDY.wallY);
    expect(NORMANDY.wallY).toBeGreaterThan(NORMANDY.floodY[1]);
    expect(NORMANDY.exitY).toBeLessThan(NORMANDY.floodY[0]);
    expect(NORMANDY.townY).toBeLessThan(NORMANDY.batteryY);
  });
});
