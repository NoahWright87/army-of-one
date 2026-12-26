import { describe, expect, it } from 'vitest';
import { HQ_DOCS } from '../content/hq';
import { HQ_CHATTER } from '../content/tuning';
import { CLASSES } from '../content/loadouts';
import { scenarioContent } from '../gen/scenario';
import { Chatter, linesFor, npcContexts, trooperClasses, trooperContexts } from './hq-chatter';

const guard = { id: 'g', x: 0, y: 0, contexts: ['guard'] };

describe('HQ chatter', () => {
  it('says one line as you walk up, and again only after you walk away and back', () => {
    const c = new Chatter();
    const far = { x: HQ_CHATTER.rearmRadius + 10, y: 0 };
    const near = { x: HQ_CHATTER.sayRadius - 5, y: 0 };
    expect(c.update([guard], far, 0)).toBeNull();
    const first = c.update([guard], near, 100);
    expect(linesFor('guard')).toContain(first?.text);
    // Standing there: quiet.
    expect(c.update([guard], near, 200)).toBeNull();
    expect(c.update([guard], near, 100 + HQ_CHATTER.cooldownMs * 2)).toBeNull();
    // Away and back after the cooldown: another line, a different one.
    c.update([guard], far, 100 + HQ_CHATTER.cooldownMs * 2);
    const again = c.update([guard], near, 100 + HQ_CHATTER.cooldownMs * 2 + 50);
    expect(again?.text).toBeTruthy();
    expect(again?.text).not.toBe(first?.text);
  });

  it('the nearest of a crowd speaks, and the next waits its turn', () => {
    const c = new Chatter();
    const a = { ...guard, id: 'a', x: 10 };
    const b = { ...guard, id: 'b', x: 40 };
    expect(c.update([a, b], { x: 0, y: 0 }, 0)?.id).toBe('a');
    expect(c.update([a, b], { x: 0, y: 0 }, 10)).toBeNull();
    expect(c.update([a, b], { x: 0, y: 0 }, HQ_CHATTER.minGapMs + 10)?.id).toBe('b');
  });

  it('an officer by the table asks where to; the guards greet you', () => {
    const map = scenarioContent(HQ_DOCS.command, 'hq-command');
    const npcs = map.npcs!;
    const officer = npcs.find((n) => n.id === 'npc-11')!;
    expect(npcContexts(officer.npc, officer.at, map.stations!)[0]).toBe('station.campaign');
    const comms = npcs.find((n) => n.npc === 'comms')!;
    expect(npcContexts(comms.npc, comms.at, map.stations!)[0]).toBe('station.comms');
    const doorGuard = npcs.find((n) => n.id === 'npc-12')!;
    expect(npcContexts(doorGuard.npc, doorGuard.at, map.stations!)).toEqual(['guard']);
  });

  it("Mission Command's six troopers stand for the six classes", () => {
    const map = scenarioContent(HQ_DOCS.command, 'hq-command');
    const troopers = map.npcs!.filter((n) => n.npc === 'trooper');
    expect(troopers).toHaveLength(6);
    const classes = trooperClasses(
      troopers,
      CLASSES.map((c) => c.id),
    );
    expect(new Set(classes.values()).size).toBe(6);
    expect(HQ_DOCS.command.items.some((i) => i.kind === 'station' && i.station === 'banner')).toBe(
      true,
    );
  });

  it('a ghillie-suited trooper brags about it first', () => {
    const ctx = trooperContexts({ armor: 'ghillie', gear: ['binoculars'], weapon: 'sniper' });
    expect(ctx[0]).toBe('trooper.armor.ghillie');
    expect(ctx).toContain('trooper.weapon.sniper');
    expect(ctx.at(-1)).toBe('trooper');
  });

  it('in Records, whoever stands at a station talks about it', () => {
    for (const [id, want] of [['records', ['station.replays', 'station.records']]] as const) {
      const map = scenarioContent(HQ_DOCS[id], `hq-${id}`);
      const talk = map.npcs!.map((n) => npcContexts(n.npc, n.at, map.stations!)[0]);
      for (const w of want) expect(talk, `${id}: ${w}`).toContain(w);
    }
  });

  it('the guard at the shack by the outdoor range tells you about it', () => {
    const map = scenarioContent(HQ_DOCS.lab, 'hq-lab');
    const guard = map.npcs!.find((n) => n.npc === 'guard')!;
    expect(npcContexts(guard.npc, guard.at, map.stations!, map.props ?? [])[0]).toBe(
      'prop.guard_booth',
    );
  });
});
