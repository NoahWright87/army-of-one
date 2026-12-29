/**
 * Sniping ([D292]): a shot lined up on a foe hits that foe, whatever they're hiding behind, unless
 * it's something solid; through their middle it kills. [D293]: nobody reacts to a shot before they
 * could have noticed it.
 */
import { describe, expect, it } from 'vitest';
import { meters } from '../../content/units';
import { kitId, startLoadout } from '../../content/loadouts';
import { fireGun } from '../combat/guns';
import { hearingShare } from '../ai/senses';
import { getSoldier } from '../sim';
import type { MapDef } from '../world/map';
import { arena, idle, ofKind, run, soldierAt, world } from './helpers';

const recon = kitId({ ...startLoadout('recon'), weapon: 'sniper' });
const bags = { id: 'c', material: 'sandbags' as const, rect: { x: 560, y: 440, w: 20, h: 120 } };
const area = (kind: 'trench' | 'bush') => ({
  id: kind,
  kind,
  rect: { x: 540, y: 440, w: 120, h: 120 },
});

/** Fires at `off` units beside the middle of a foe at (600, 500), `n` times on fresh worlds. */
function shoot(map: Partial<MapDef>, off = 0, opts: { ai?: boolean; role?: string } = {}) {
  let hits = 0;
  let kills = 0;
  const n = 30;
  for (let i = 0; i < n; i++) {
    const w = world(arena(map));
    w.state.tick = 100 + i * 7; // another roll each time
    const id = soldierAt(w, { x: 150, y: 500 + off }, { roleId: (opts.role ?? recon) as never });
    const foe = soldierAt(w, { x: 600, y: 500 }, { team: 'enemy' });
    const s = getSoldier(w, id)!;
    if (opts.ai) s.ai = {} as NonNullable<typeof s.ai>;
    fireGun(w, id, s, 0, 'sniper', 'player', undefined, s);
    delete s.ai;
    const f = getSoldier(w, foe)!;
    const hp = f.hp;
    run(w, 20);
    if (!f.alive) kills++;
    if (f.hp < hp) hits++;
  }
  return { hits: hits / n, kills: kills / n };
}

describe('marksman shots ([D292])', () => {
  it('hit the foe they are aimed at behind sandbags, in a trench or in a bush, every time', () => {
    expect(shoot({}).hits).toBe(1);
    expect(shoot({ cover: [bags] }).hits).toBe(1);
    expect(shoot({ concealment: [area('trench')] }).hits).toBe(1);
    expect(shoot({ concealment: [area('bush')] }).hits).toBe(1);
  });

  it('still stop at something solid', () => {
    expect(shoot({ walls: [{ x: 400, y: 440, w: 20, h: 120 }] }).hits).toBe(0);
  });

  it('kill through the middle, and only wound at the edge', () => {
    expect(shoot({ cover: [bags] }).kills).toBe(1);
    const edge = shoot({}, 9);
    expect(edge.hits).toBe(1);
    expect(edge.kills).toBe(0);
  });

  it('are ours only: an enemy sniper still has cover to reckon with ([Q93])', () => {
    const theirs = shoot({ cover: [bags] }, 0, { ai: true });
    expect(theirs.hits).toBeLessThan(1);
    expect(shoot({}, 0, { ai: true }).kills).toBe(0);
  });
});

describe('reacting to a sniper ([D293])', () => {
  it('nobody hears the shot, or moves, before the bullet has arrived', () => {
    const w = world(
      arena({
        squads: [
          {
            id: 'sq',
            order: { kind: 'guard' },
            members: [{ position: { x: 900, y: 500 }, facing: 0 }],
          },
        ],
      }),
    );
    const id = soldierAt(w, { x: 100, y: 500 }, { roleId: recon });
    const s = getSoldier(w, id)!;
    const e = getSoldier(w, 'E1')!;
    fireGun(w, id, s, 0, 'sniper', 'player', undefined, s);
    let hitAt: number | null = null;
    for (let i = 0; i < 60 && hitAt === null; i++) {
      const events = run(w, 1, { [id]: idle(0) });
      if (ofKind(events, 'damaged').some((d) => d.target === 'E1')) hitAt = i;
      else {
        expect(e.x).toBeCloseTo(900, 6);
        expect(e.y).toBeCloseTo(500, 6);
        expect(e.ai!.heat?.value ?? 0).toBe(0);
      }
    }
    expect(hitAt).not.toBeNull();
    expect(e.alive).toBe(false);
    // The bang takes longer than that to get there.
    expect(meters(w.tuning.senses.soundMetersPerSecond)).toBeLessThan(
      w.tuning.bullets.speed.sniper,
    );
  });
});

describe('Recon senses ([D294])', () => {
  it('hears further than the other classes', () => {
    const w = world(arena());
    expect(hearingShare(w.tuning, recon)).toBeGreaterThan(1);
    expect(hearingShare(w.tuning, kitId(startLoadout('infantry')))).toBe(1);
  });
});
