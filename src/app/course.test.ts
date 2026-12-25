import { describe, expect, it } from 'vitest';
import { kitId, startLoadout } from '../content/loadouts';
import { BOOT_CAMP, BOOT_CAMP_DOC } from '../content/scenarios';
import type { SpawnOption } from '../contracts/mission';
import { blockToJson, parseBlock, validateBlock, type BlockItem } from '../gen/block';
import { scenarioMap } from '../gen/scenario';
import { parseLine } from '../render/worldtext/markup';
import { DEFAULT_WORLD_TEXT } from '../content/world-text';
import type { SimEvent } from '../sim/events';
import type { WorldView } from '../sim/view';
import type { CourseCue, MapDef } from '../sim/world/map';
import { EditorModel } from '../ui/editor/editor-model';
import { CourseDirector } from './course';

const rect = (x: number) => ({ x, y: 0, w: 100, h: 100 });
const cue = (id: string, on: CourseCue['on'], more: Partial<CourseCue> = {}): CourseCue => ({
  id,
  on,
  rect: rect(0),
  say: [id],
  ...more,
});
const course = (cues: CourseCue[]) =>
  new CourseDirector({ ...BOOT_CAMP, cues, training: true } as MapDef);

const view = (x: number, more: Partial<WorldView> = {}, hp = 100): WorldView =>
  ({
    soldiers: [{ id: 'S1', x, y: 50, alive: true, hp, maxHp: 100 }],
    events: [],
    gates: [{ id: 'g', open: false }],
    objectives: [{ id: 't', destroyed: false }],
    capturePoints: [{ id: 'flag-yard', stage: 'enemy' }],
    ...more,
  }) as unknown as WorldView;
const said = (says: { id: string }[]) => says.map((s) => s.id);
const event = (e: object) => ({ events: [e as SimEvent] });

describe('course director', () => {
  it('says a place’s words once, and the next place cuts him off', () => {
    const d = course([
      cue('a', 'enter', { say: ['one', 'two'] }),
      cue('b', 'enter', { rect: rect(200) }),
    ]);
    expect(said(d.startLife('S1', view(50), 0))).toEqual(['a', 'a']);
    expect(d.step(view(60), 10)).toEqual([]);
    const next = d.step(view(250), 20);
    expect(next).toEqual([{ id: 'b', text: 'b', urgent: true }]);
    expect(d.step(view(50), 30)).toEqual([]);
  });

  it('nags one line at a time while you linger, until it’s done', () => {
    const d = course([cue('nag', 'stay', { say: ['1', '2'], seconds: 5, until: 'g' })]);
    d.startLife('S1', view(50), 0);
    expect(d.step(view(50), 4000)).toEqual([]);
    expect(d.step(view(50), 5000).map((s) => s.text)).toEqual(['1']);
    expect(d.step(view(50), 6000)).toEqual([]);
    expect(d.step(view(50), 10000).map((s) => s.text)).toEqual(['2']);
    const opened = view(50, { gates: [{ id: 'g', open: true }] } as never);
    expect(d.step(opened, 20000)).toEqual([]);
  });

  it('reacts to gates, targets and flags, to wounds and to deaths', () => {
    const d = course([
      cue('gate', 'event', { of: 'g' }),
      cue('down', 'event', { of: 't' }),
      cue('ouch', 'hurt'),
      cue('dead', 'die'),
    ]);
    d.startLife('S1', view(50), 0);
    const step = (v: WorldView) => said(d.step(v, 1));
    expect(step(view(50, event({ kind: 'gateChanged', id: 'g', open: true })))).toEqual(['gate']);
    expect(step(view(50, event({ kind: 'objectiveDestroyed', id: 't' })))).toEqual(['down']);
    expect(step(view(50, {}, 40))).toEqual(['ouch']);
    expect(step(view(50, event({ kind: 'soldierDied', id: 'S1' })))).toEqual(['dead']);
  });

  it('starts with Infantry; an offered class unlocks and is suggested at the newest flag', () => {
    const map = { ...BOOT_CAMP, cues: [cue('respawn', 'respawn', { offer: 'support' })] };
    const d = new CourseDirector(map);
    const infantry = kitId(startLoadout('infantry'));
    const support = kitId(startLoadout('support'));
    expect(map.roles).toEqual([infantry]);
    expect(d.respawnHint([])?.kind).toBe('deploy');
    d.startLife('S1', view(50), 0);
    expect(map.roles).toEqual([infantry, support]);
    d.step(view(50, event({ kind: 'captureStageChanged', id: 'flag-yard', stage: 'ours' })), 1);
    d.step(view(50, event({ kind: 'soldierDied', id: 'S1' })), 2);
    const options = [{ kind: 'new', spawnPointId: 'spawn-flag-yard' }] as unknown as SpawnOption[];
    const hint = d.respawnHint(options)!;
    expect(hint).toMatchObject({ kind: 'spawn', spawnPointId: 'spawn-flag-yard', role: support });
    d.enterRespawn(hint);
    expect(said(d.respawnSays())).toEqual(['respawn']);
    expect(d.respawnSays()).toEqual([]);
    d.followed(hint);
    // Deployed as something else: still suggested. As a Support: not any more.
    d.startLife('S2', view(500), 3);
    expect(d.respawnHint(options)).toMatchObject({ role: support });
    const s3 = { id: 'S3', x: 500, y: 50, alive: true, hp: 1, maxHp: 1, roleId: support };
    d.startLife('S3', view(500, { soldiers: [s3] } as never), 4);
    // The one who died was saved: pick them up again (once).
    const saved = [...options, { kind: 'resume', soldierId: 'S1' } as unknown as SpawnOption];
    expect(d.respawnHint(saved)).toMatchObject({ kind: 'resume', soldierId: 'S1' });
    d.followed(d.respawnHint(saved)!);
    expect(d.respawnHint(saved)).toMatchObject({ kind: 'spawn' });
  });
});

describe('boot camp’s document', () => {
  it('survives the editor and its JSON unchanged', () => {
    const res = parseBlock(blockToJson(BOOT_CAMP_DOC));
    expect(res.ok && res.block).toEqual(BOOT_CAMP_DOC);
    const again = scenarioMap(new EditorModel(BOOT_CAMP_DOC).block, 'boot-camp', 'x')!;
    expect(again.triggers).toEqual(BOOT_CAMP.triggers);
    expect(again.cues).toEqual(BOOT_CAMP.cues);
  });

  it('keeps rules and cues pointed at things that are renamed, and flags what’s deleted', () => {
    const m = new EditorModel(BOOT_CAMP_DOC);
    m.renameItem('bunker', 'big-one');
    m.renameItem('flag-yard', 'flag-1');
    m.renameGroup('cq', 'house-guards');
    const item = (id: string) => m.item(id) as Extract<BlockItem, { kind: 'gate' | 'cue' }>;
    expect(item('door-house')).toMatchObject({ opens: { ids: ['big-one'] } });
    expect(item('bunker-wait')).toMatchObject({ until: 'big-one' });
    expect(item('door-trench')).toMatchObject({ opens: { ids: ['flag-1'] } });
    expect(item('yard-done')).toMatchObject({ of: 'flag-1' });
    expect(item('door-field')).toMatchObject({ opens: { ids: ['house-guards'] } });
    expect(validateBlock(m.block)).toEqual([]);
    m.deleteItem('big-one');
    expect(validateBlock(m.block).map((p) => p.itemId)).toContain('door-house');
  });

  it('refuses a cue or gate rule that isn’t one', () => {
    const bad = (item: object) =>
      parseBlock(JSON.stringify({ ...BOOT_CAMP_DOC, items: [...BOOT_CAMP_DOC.items, item] })).ok;
    const c = { id: 'x', priority: 0, kind: 'cue', rect: [1, 1, 2, 2], on: 'enter', say: ['hi'] };
    expect(bad(c)).toBe(true);
    expect(bad({ ...c, on: 'whenever' })).toBe(false);
    expect(bad({ ...c, say: 'hi' })).toBe(false);
    expect(bad({ ...c, offer: 'wizard' })).toBe(false);
    expect(
      bad({ id: 'y', priority: 0, kind: 'gate', rect: [1, 1, 2, 1], opens: { when: 'flag' } }),
    ).toBe(false);
  });

  it('Sarge’s lines are short, use real markup and never name a button', () => {
    const device = /\b(wasd|shift|click|button|tap|key|keys|press|mouse)\b/i;
    for (const c of BOOT_CAMP.cues!) {
      for (const line of c.say) {
        const text = parseLine(line, DEFAULT_WORLD_TEXT.speech)
          .glyphs.map((g) => g.ch)
          .join('');
        expect(text, c.id).not.toMatch(device);
        expect(text, c.id).not.toContain('[');
        expect(text.length, `${c.id}: ${text}`).toBeLessThanOrEqual(90);
      }
    }
  });
});
