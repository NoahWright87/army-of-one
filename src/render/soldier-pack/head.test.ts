/** ([D313]) The headshot zone is where the helmet is drawn: checked against the baked pictures. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUN_RIGHT, SOLDIER_HEADS } from '../../content/soldier-heads';
import { armsSheet, packArms, wearSheet, type PackIndex } from '../../content/soldier-pack';
import { SPRITE_PX_PER_METER as PX } from '../../content/soldier-poses';
import { DEFAULT_TUNING } from '../../content/tuning';
import { kitId, startLoadout } from '../../content/loadouts';
import { headOf } from '../../sim/entities/head';
import { getSoldier } from '../../sim/sim';
import { fireGun } from '../../sim/combat/guns';
import { arena, idle, run, soldierAt, world } from '../../sim/__tests__/helpers';
import { SoldierMotion } from './motion';

const { sheets } = JSON.parse(readFileSync('assets/soldiers/pack.json', 'utf8')) as PackIndex;

/** The middle of a picture and half its size, px right of and below the soldier. */
const helmets = (armor: 'light' | 'medium' | 'heavy', move: string) => {
  const { sets, frames } = sheets[wearSheet(armor)]!;
  return sets[`helmet.${move}`]!.map((n) => {
    const [, , w, h, x, y] = frames[n]! as [number, number, number, number, number, number];
    return { x: x + w / 2, y: y + h / 2, radius: (w + h) / 4 };
  });
};

describe('heads', () => {
  it('are where the helmets are in the pictures, in every pose', () => {
    for (const armor of ['light', 'medium', 'heavy'] as const) {
      const heads = SOLDIER_HEADS[armor];
      const near = (at: readonly number[], move: string, frame: number, slack: number) => {
        const drawn = helmets(armor, move)[frame]!;
        const off = Math.hypot(at[0]! * PX - drawn.x, at[1]! * PX - drawn.y);
        expect(off, `${armor} ${move} ${frame}`).toBeLessThan(slack);
        // Edges of a few see-through pixels are cut off the picture, or added to it.
        expect(Math.abs(heads.radius * PX - drawn.radius)).toBeLessThan(3.5);
      };
      near(heads.stand, 'stand', 0, 1.6);
      near(heads.prone, 'prone', 0, 1.6);
      heads.drop.forEach((at, i) => near(at, 'drop', i, 1.6));
      // One place for the whole stride: his head bobs a little round it.
      helmets(armor, 'sprint').forEach((_, i) => near(heads.sprint, 'sprint', i, 4));
    }
  });

  it('bodies are where the uniforms are in the pictures, standing', () => {
    const { sets, frames } = sheets[wearSheet('medium')]!;
    const set = Object.keys(sets).find((k) => k.endsWith('body.stand'));
    expect(set, Object.keys(sets).join(' ')).toBeDefined();
    const [, , w, h, x, y] = frames[sets[set!]![0]!]! as number[];
    const [ahead, right] = SOLDIER_HEADS.medium.body.stand;
    expect(ahead * PX).toBeGreaterThan(x!);
    expect(ahead * PX).toBeLessThan(x! + w!);
    expect(Math.abs(right * PX - (y! + h! / 2))).toBeLessThan(0.1 * PX);
  });

  it('every gun is held as far to the right as the heads reckon with', () => {
    for (const { armor, gun } of packArms())
      for (const [set, ends] of Object.entries(sheets[armsSheet(armor, gun)]!.muzzles!)) {
        const right = set.includes('prone') ? GUN_RIGHT.prone : GUN_RIGHT.stand;
        for (const [, y] of ends) expect(Math.abs(y - right * PX), `${gun} ${set}`).toBeLessThan(1);
      }
  });

  it('the sim goes down, gets up and leans when the picture does', () => {
    const w = world(arena());
    const roleId = kitId({ ...startLoadout('recon'), weapon: 'sniper' });
    const id = soldierAt(w, { x: 200, y: 500 }, { roleId });
    const s = getSoldier(w, id)!;
    const motion = new SoldierMotion();
    let was = { x: s.x, y: s.y };
    const seen = new Set<string>();
    for (let i = 0; i < 260; i++) {
      const sprint = i < 60 || i > 200;
      if (i === 70) s.stance = 'prone';
      if (i === 130) delete s.stance;
      const input = { ...idle(0), autoStance: false, sprint, move: { x: sprint ? 1 : 0, y: 0 } };
      run(w, 1, { [id]: input });
      const shown = motion.step({
        ...{ tick: w.state.tick, x: s.x, y: s.y, facing: s.facing },
        ...{ vx: (s.x - was.x) * 60, vy: (s.y - was.y) * 60, prone: s.stance === 'prone' },
      });
      was = { x: s.x, y: s.y };
      expect(s.down ?? 0).toBeCloseTo(motion.prone, 6);
      const whole = 'whole' in shown ? shown.whole.move : 'stand';
      expect(!!s.leaning, `tick ${i}`).toBe(whole === 'sprint');
      seen.add(whole);
    }
    expect([...seen].sort()).toEqual(['drop', 'prone', 'sprint', 'stand']);
  });

  it('a shot from the side through the drawn head of someone lying down kills', () => {
    const w = world(arena());
    const me = getSoldier(w, soldierAt(w, { x: 0, y: 0 }))!;
    const foe = getSoldier(w, soldierAt(w, { x: 600, y: 500 }, { team: 'enemy' }))!;
    Object.assign(foe, { facing: 0, stance: 'prone', down: 1 });
    const head = headOf(DEFAULT_TUNING, foe)!;
    expect(head.x - foe.x).toBeGreaterThan(DEFAULT_TUNING.soldier.hitboxRadius);
    Object.assign(me, { x: head.x + 5, y: 300 });
    fireGun(w, me.id, me, Math.PI / 2, 'sniper', 'player', undefined, me);
    run(w, 20);
    expect(foe).toMatchObject({ alive: false, deathCritical: true });
  });
});
