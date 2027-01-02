import { describe, expect, it } from 'vitest';
import type { BridgeState, SimEvent } from '../../../sim/events';
import type { CaptureStage } from '../../../sim/world/map';
import type { MineState, SoldierRole, TurretState, WorldView } from '../../../sim/view';
import { GALLERY_LIVE_ID, galleryEvents, galleryView } from './gallery-fixture';

/** Every value of each state union. `satisfies Record<…>` breaks the build if a union grows. */
const ROLES = Object.keys({
  live: 1,
  echo: 1,
  static: 1,
  interrupted: 1,
  enemy: 1,
} satisfies Record<SoldierRole, 1>);
const TURRET = Object.keys({ idle: 1, tracking: 1, windup: 1, destroyed: 1 } satisfies Record<
  TurretState,
  1
>);
const MINE = Object.keys({ idle: 1, armed: 1, detonated: 1 } satisfies Record<MineState, 1>);
const BRIDGE = Object.keys({
  down: 1,
  raising: 1,
  up: 1,
  lowering: 1,
  destroyed: 1,
} satisfies Record<BridgeState, 1>);
const CAPTURE = Object.keys({ enemy: 1, neutral: 1, ours: 1 } satisfies Record<CaptureStage, 1>);
const ENTITY_LISTS = Object.keys({
  soldiers: 1,
  turrets: 1,
  mines: 1,
  vehicles: 1,
  gates: 1,
  levers: 1,
  bridges: 1,
  objectives: 1,
  capturePoints: 1,
  grenades: 1,
  rockets: 1,
  bullets: 1,
  smoke: 1,
  flares: 1,
  boats: 1,
  coverDestroyed: 1,
  builtCover: 1,
  coverArcs: 1,
  mountedGuns: 1,
} satisfies Record<
  Exclude<
    keyof WorldView,
    'tick' | 'events' | 'missionComplete' | 'sight' | 'fire' | 'fireGlobs' | 'targets' | 'countdown'
  >,
  1
>);

describe('gallery fixture', () => {
  const v = galleryView(30);

  it('has at least one of every entity kind', () => {
    for (const k of ENTITY_LISTS) {
      expect((v[k as keyof WorldView] as unknown[]).length, k).toBeGreaterThan(0);
    }
  });

  it('covers every soldier role, plus corpse, lead-in and damaged', () => {
    for (const r of ROLES)
      expect(
        v.soldiers.some((s) => s.alive && s.role === r),
        r,
      ).toBe(true);
    expect(v.soldiers.some((s) => !s.alive)).toBe(true);
    expect(v.soldiers.some((s) => s.leadIn && s.role === 'live')).toBe(true);
    expect(v.soldiers.some((s) => s.leadIn && s.role === 'echo')).toBe(true);
    expect(v.soldiers.some((s) => s.alive && s.hp < s.maxHp && s.role === 'echo')).toBe(true);
  });

  it('covers every turret, mine and bridge state, gates/levers both ways, wrecks', () => {
    for (const s of TURRET)
      expect(
        v.turrets.some((t) => t.state === s),
        s,
      ).toBe(true);
    for (const s of MINE)
      expect(
        v.mines.some((m) => m.state === s),
        s,
      ).toBe(true);
    for (const s of BRIDGE)
      expect(
        v.bridges.some((b) => b.state === s),
        s,
      ).toBe(true);
    expect(new Set(v.gates.map((g) => g.open))).toEqual(new Set([true, false]));
    expect(new Set(v.levers.map((l) => l.on))).toEqual(new Set([true, false]));
    expect(new Set(v.vehicles.map((x) => x.state))).toEqual(new Set(['moving', 'wreck']));
    expect(new Set(v.objectives.map((o) => o.destroyed))).toEqual(new Set([true, false]));
    for (const s of CAPTURE)
      expect(
        v.capturePoints.some((c) => c.stage === s),
        s,
      ).toBe(true);
    expect(v.capturePoints.some((c) => c.objective)).toBe(true);
    expect(v.capturePoints.some((c) => c.contributors.length === 0 && c.progress > 0)).toBe(true);
    // Contributors exist and stand inside their circle.
    for (const c of v.capturePoints) {
      for (const id of c.contributors) {
        const s = v.soldiers.find((x) => x.id === id)!;
        expect(Math.hypot(s.x - c.x, s.y - c.y)).toBeLessThanOrEqual(c.radius);
      }
    }
  });

  it('ids are unique and the live id exists', () => {
    const ids = ENTITY_LISTS.filter((k) => k !== 'coverArcs').flatMap((k) =>
      (v[k as keyof WorldView] as { id: string }[]).map((e) => e.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(v.soldiers.some((s) => s.id === GALLERY_LIVE_ID && s.role === 'live')).toBe(true);
  });

  it('replays every visual event kind over one loop', () => {
    const kinds = new Set<SimEvent['kind']>();
    for (let t = 0; t < 120; t++) for (const e of galleryEvents(t)) kinds.add(e.kind);
    for (const k of [
      'shotFired',
      'damaged',
      'mineDetonated',
      'grenadeExploded',
      'hazardDestroyed',
      'turretWindup',
      'captureStageChanged',
    ] as const) {
      expect(kinds.has(k), k).toBe(true);
    }
  });
});
