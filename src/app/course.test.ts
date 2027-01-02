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

  it('says it each time you walk in when asked to, but not while you or an echo stand there', () => {
    const d = course([cue('hi', 'enter', { again: true })]);
    expect(said(d.startLife('S1', view(50), 0))).toEqual(['hi']);
    expect(d.step(view(60), 10)).toEqual([]);
    expect(d.step(view(250), 20)).toEqual([]);
    const echo = { id: 'S0', x: 50, y: 50, alive: true, hp: 100, maxHp: 100 };
    const away = view(250);
    expect(d.step({ ...away, soldiers: [...away.soldiers, echo] } as never, 30)).toEqual([]);
    expect(said(d.step(view(50), 40))).toEqual(['hi']);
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

  it('tells you off for firing without bracing, once that lesson has come up', () => {
    const d = course([cue('spray', 'spray', { say: ['1', '2'], of: 't', seconds: 5 })]);
    const shot = event({ kind: 'shotFired', by: 'S1' });
    const down = { objectives: [{ id: 't', destroyed: true }] };
    const steady = { soldiers: [{ ...view(50).soldiers[0]!, steady: true }] };
    d.startLife('S1', view(50), 0);
    const says = (more: object, ms: number) =>
      d.step(view(50, more as Partial<WorldView>), ms).map((s) => s.text);
    expect(says(shot, 1000)).toEqual([]); // not that target's turn yet
    expect(says({ ...down, ...shot, ...steady }, 2000)).toEqual([]);
    expect(says({ ...down, ...shot }, 3000)).toEqual(['1']);
    expect(says({ ...down, ...shot }, 4000)).toEqual([]);
    expect(says({ ...down, ...shot }, 9000)).toEqual(['2']);
  });

  it('gets angrier the longer you keep shooting, and never calms back down', () => {
    const d = course([cue('stop', 'shoot', { say: ['1', '2', '3'], seconds: 2 })]);
    d.startLife('S1', view(50), 0);
    const steady = { soldiers: [{ ...view(50).soldiers[0]!, steady: true }] };
    const shot = { ...event({ kind: 'shotFired', by: 'S1' }), ...steady } as Partial<WorldView>;
    expect(d.step(view(50), 500)).toEqual([]);
    const says = [1, 2, 3, 4, 5, 6, 7].flatMap((s) => d.step(view(50, shot), s * 1000));
    expect(says.map((s) => s.text)).toEqual(['1', '2', '3', '2']);
  });

  it('suggests the other class each time you die, and only talks to the class it is for', () => {
    const infantry = kitId(startLoadout('infantry'));
    const support = kitId(startLoadout('support'));
    const d = course([
      cue('rifle', 'die', { as: 'infantry', offer: 'support', until: 'g' }),
      cue('shield', 'die', { as: 'support', offer: 'infantry', until: 'g' }),
      cue('rifle-back', 'respawn', { as: 'infantry', until: 'g' }),
    ]);
    const live = (id: string, roleId: string, more: object = {}) =>
      view(50, { soldiers: [{ ...view(50).soldiers[0]!, id, roleId }], ...more } as never);
    const die = (id: string, role: string) => {
      d.startLife(id, live(id, role), 0);
      const words = said(d.step(live(id, role, event({ kind: 'soldierDied', id })), 1));
      const hint = d.respawnHint([])!;
      d.enterRespawn(hint);
      words.push(...said(d.respawnSays()));
      d.leaveRespawn();
      return [words, (hint as { role?: string }).role];
    };
    expect(die('S1', infantry)).toEqual([['rifle', 'rifle-back'], support]);
    expect(die('S2', support)).toEqual([['shield'], infantry]);
    expect(die('S3', infantry)).toEqual([['rifle', 'rifle-back'], support]);
    const open = { gates: [{ id: 'g', open: true }] };
    d.startLife('S4', live('S4', support, open), 0);
    const dead = { ...open, ...event({ kind: 'soldierDied', id: 'S4' }) };
    expect(d.step(live('S4', support, dead), 1)).toEqual([]);
  });

  it('says something else the second time, and tells the game which class comes next', () => {
    const d = course([
      cue('try', 'respawn', { to: 1 }),
      cue('two', 'respawn', { from: 2, to: 2 }),
      cue('more', 'respawn', { from: 3 }),
      cue('shield', 'die', { offer: 'support', to: 2 }),
      cue('rifle', 'die', { offer: 'infantry', from: 3 }),
    ]);
    const next: string[] = [];
    d.onSuggest = (role) => next.push(role);
    const life = (id: string) => {
      const me = { soldiers: [{ ...view(50).soldiers[0]!, id }] };
      d.startLife(id, view(50, me), 0);
      d.step(view(50, { ...me, ...event({ kind: 'soldierDied', id }) }), 1);
      d.enterRespawn(null);
      const words = said(d.respawnSays());
      d.leaveRespawn();
      return words;
    };
    expect(['S1', 'S2', 'S3', 'S4'].flatMap(life)).toEqual(['try', 'two', 'more', 'more']);
    const [support, infantry] = (['support', 'infantry'] as const).map((c) =>
      kitId(startLoadout(c)),
    );
    expect(next).toEqual([support, support, infantry, infantry]);
  });

  it('starts all over on "Play again": Infantry only, and everything said anew', () => {
    const d = course([cue('hello', 'enter'), cue('rockets', 'enter', { offer: 'demolitions' })]);
    const next: string[] = [];
    d.onSuggest = (role) => next.push(role);
    expect(said(d.startLife('S1', view(50), 0))).toEqual(['hello', 'rockets']);
    d.restart();
    const infantry = kitId(startLoadout('infantry'));
    expect(next.at(-1)).toBe(infantry);
    expect(d.respawnHint([])).toMatchObject({ kind: 'deploy' });
    expect(said(d.startLife('S1', view(50), 0))).toEqual(['hello', 'rockets']);
  });

  it('points at stepping out until you come back as what he asked for', () => {
    const d = course([
      cue('out', 'event', { of: 'g', paint: 'stepOut', offer: 'demolitions', until: 't' }),
    ]);
    const as = (id: string, c: 'infantry' | 'demolitions', more: object = {}) =>
      view(50, {
        soldiers: [{ ...view(50).soldiers[0]!, id, roleId: kitId(startLoadout(c)) }],
        ...more,
      } as never);
    d.startLife('S1', as('S1', 'infantry'), 0);
    expect(d.stepOutNow).toBe(false);
    d.step(as('S1', 'infantry', event({ kind: 'gateChanged', id: 'g', open: true })), 1);
    expect(d.stepOutNow).toBe(true);
    d.enterRespawn(null);
    expect(d.stepOutNow).toBe(false);
    d.leaveRespawn();
    d.startLife('S2', as('S2', 'demolitions'), 2);
    expect(d.stepOutNow).toBe(false);
  });

  it('lights a target from when he gets to it until it is down', () => {
    const map = {
      ...BOOT_CAMP,
      objectives: [{ id: 't', position: { x: 7, y: 9 } }],
      cues: [cue('here', 'event', { of: 'g', light: 't' })],
    } as unknown as MapDef;
    const d = new CourseDirector(map);
    d.startLife('S1', view(50), 0);
    expect(d.lights).toEqual([]);
    d.step(view(50, event({ kind: 'gateChanged', id: 'g', open: true })), 1);
    expect(d.lights).toEqual([{ x: 7, y: 9 }]);
    d.step(view(50, { objectives: [{ id: 't', destroyed: true }] } as never), 2);
    expect(d.lights).toEqual([]);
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
    // Someone lost was saved, maybe rooms ago: no word from Sarge about them, so still the newest flag.
    const saved = [...options, { kind: 'resume', soldierId: 'S1' } as unknown as SpawnOption];
    expect(d.respawnHint(saved)).toMatchObject({ kind: 'spawn', spawnPointId: 'spawn-flag-yard' });
  });
});

describe('course director: picking a saved soldier up again', () => {
  const recon = kitId(startLoadout('recon'));
  const infantry = kitId(startLoadout('infantry'));
  const spawn = { kind: 'new', spawnPointId: 'spawn-flag-yard' };
  const options = (...ids: string[]) =>
    [spawn, ...ids.map((soldierId) => ({ kind: 'resume', soldierId }))] as unknown as SpawnOption[];
  const live = (d: CourseDirector, id: string, roleId: string, dies: boolean) => {
    const me = { id, x: 50, y: 50, alive: true, hp: 1, maxHp: 1, roleId };
    d.startLife(id, view(50, { soldiers: [me] } as never), 0);
    if (dies)
      d.step(view(50, { soldiers: [me], ...event({ kind: 'soldierDied', id }) } as never), 1);
  };
  /** Opens the respawn view: who he points at, and what he says. */
  const pick = (d: CourseDirector, o: SpawnOption[], later?: SpawnOption[]) => {
    const hint = d.respawnHint(o);
    d.enterRespawn(hint);
    const words = said(d.respawnSays());
    const then = later ? d.respawnHint(later) : hint;
    words.push(...said(d.respawnSays()));
    d.leaveRespawn();
    return [then?.kind === 'resume' ? then.soldierId : null, words];
  };

  it('points at someone you lost who lives after all, once, whenever that turns out', () => {
    const d = course([cue('saved', 'saved', { from: 2 }), cue('again', 'respawn')]);
    live(d, 'S1', infantry, true);
    expect(pick(d, options())).toEqual([null, ['again']]);
    live(d, 'S2', infantry, true);
    expect(pick(d, options(), options('S1'))).toEqual(['S1', ['again', 'saved']]);
    live(d, 'S3', infantry, true);
    expect(pick(d, options('S1'))).toEqual([null, ['again']]);
  });

  it('points at a class you stepped out of, not only at the dead', () => {
    const d = course([cue('saved', 'saved', { as: 'recon' })]);
    live(d, 'S1', recon, false);
    expect(pick(d, options('S1'))).toEqual([null, []]); // you only just left them
    live(d, 'S2', infantry, true);
    expect(pick(d, options('S1'))).toEqual(['S1', ['saved']]);
  });
});

describe('course director: two soldiers, one plan (the side door)', () => {
  const heavy = kitId(startLoadout('heavy'));
  const infantry = kitId(startLoadout('infantry'));
  const lever = { x: 0, y: 0, w: 100, h: 100 };
  const spot = { x: 200, y: 0, w: 100, h: 100 };
  const cues = [
    cue('first', 'enter', { rect: lever, until: 'set', not: 'heavy' }),
    cue('set', 'brace', { rect: spot, as: 'heavy', until: 'g' }),
    cue('back', 'saved', { rect: spot, who: 'first', until: 'g' }),
    cue('ready', 'echoSet', { rect: spot, as: 'heavy', until: 'g' }),
    cue('pull', 'stay', { rect: lever, seconds: 5, of: 'ready', until: 'g' }),
    cue('blast', 'saved', { rect: { ...lever, w: 300 }, who: 'set', of: 'g' }),
  ];
  const me = (id: string, x: number, roleId: string, more = {}) => ({
    ...{ id, x, y: 50, alive: true, hp: 1, maxHp: 1, roleId },
    ...more,
  });
  const at = (soldiers: object[], open = false) =>
    view(0, { soldiers, gates: [{ id: 'g', open }] } as never);
  const pick = (d: CourseDirector, ...ids: string[]) => {
    const hint = d.respawnHint([
      { kind: 'new', spawnPointId: 'spawn-flag-yard' },
      ...ids.map((soldierId) => ({ kind: 'resume', soldierId })),
    ] as unknown as SpawnOption[]);
    d.enterRespawn(hint);
    const words = said(d.respawnSays());
    d.leaveRespawn();
    return [hint?.kind === 'resume' ? hint.soldierId : null, words];
  };

  it('gun first, then whoever is at the lever, then the gun again, every time', () => {
    const d = course(cues);
    expect(said(d.startLife('S1', at([me('S1', 50, infantry)]), 0))).toEqual(['first']);
    expect(pick(d, 'S1')).toEqual([null, []]); // no gun yet: go and get one
    d.startLife('S2', at([me('S2', 250, heavy)]), 0);
    const set = at([me('S2', 250, heavy, { steady: true })]);
    expect(said(d.step(set, 1))).toEqual(['set']);
    expect(pick(d, 'S1', 'S2')).toEqual(['S1', ['back']]);
    // Back at the lever: he waits until the gun is set up.
    d.startLife('S1', at([me('S1', 50, infantry), me('S2', 150, heavy)]), 0);
    expect(d.step(at([me('S1', 50, infantry), me('S2', 250, heavy)]), 6000)).toEqual([]);
    const ready = [me('S1', 50, infantry), me('S2', 250, heavy, { kneeling: true })];
    expect(said(d.step(at(ready), 7000))).toEqual(['ready']);
    expect(said(d.step(at(ready), 12000))).toEqual(['pull']);
    d.step(at(ready, true), 13000);
    expect(pick(d, 'S1', 'S2')).toEqual(['S2', ['blast']]);
    d.startLife('S2', at([me('S2', 250, heavy, { steady: true })], true), 0);
    expect(pick(d, 'S2')).toEqual(['S2', ['blast']]); // stepped out of the gun: still the way
  });

  it('a sign on the floor is only for the class it was meant for', () => {
    const step = cue('step', 'enter', { as: 'heavy', paint: 'stepOut', offer: 'infantry' });
    const d = course([step]);
    d.startLife('S1', at([me('S1', 50, heavy)]), 0);
    expect([d.painted(step), d.stepOutNow]).toEqual([true, true]);
    const shield = me('S2', 50, kitId(startLoadout('support')));
    d.startLife('S2', at([shield]), 2);
    d.step(at([shield]), 3);
    expect([d.painted(step), d.stepOutNow]).toEqual([false, false]);
  });

  it('yells at whoever lies down, over and over, and not at anyone standing', () => {
    const d = course([
      cue('up', 'prone', { as: 'heavy', seconds: 5, until: 'g', say: ['one', 'two'] }),
    ]);
    const words = (more: object, ms: number, open = false) =>
      d.step(at([me('S1', 50, heavy, more)], open), ms).map((s) => s.text);
    d.startLife('S1', at([me('S1', 50, heavy)]), 0);
    expect(words({ kneeling: true, steady: true }, 1000)).toEqual([]);
    expect(words({ prone: true, steady: true }, 2000)).toEqual(['one']);
    expect(words({ prone: true, steady: true }, 3000)).toEqual([]);
    expect(words({ prone: true, steady: true }, 8000)).toEqual(['two']);
    expect(words({ prone: true, steady: true }, 14000, true)).toEqual([]);
  });

  it('keep firing first; then step out and send the other one in, covered by the gun', () => {
    const d = course([
      cue('switch', 'stay', { rect: { ...lever, w: 300 }, not: 'heavy' }),
      cue('keep', 'stay', { rect: spot, as: 'heavy', seconds: 5, to: 2, of: 'g' }),
      cue('mop', 'stay', { rect: spot, as: 'heavy', seconds: 6, of: ['g', 'keep'] }),
      cue('go-in', 'saved', { rect: spot, who: 'switch', of: ['g', 'mop'] }),
      cue('back-on', 'saved', { rect: spot, as: 'heavy', who: 'keep', of: 'g', until: 'mop' }),
    ]);
    d.startLife('S1', at([me('S1', 50, infantry)]), 0);
    pick(d);
    const gun = at([me('S2', 250, heavy, { steady: true })], true);
    d.startLife('S2', gun, 0);
    expect(said(d.step(gun, 5000))).toEqual(['keep']);
    expect(pick(d, 'S1', 'S2')).toEqual(['S2', ['back-on']]); // too soon
    d.startLife('S2', gun, 6000);
    expect(said(d.step(gun, 11000))).toEqual(['keep']);
    expect(said(d.step(gun, 16000))).toEqual([]); // twice is enough
    expect(said(d.step(gun, 17000))).toEqual(['mop']);
    expect(pick(d, 'S1', 'S2')).toEqual(['S1', ['go-in']]);
  });

  it('tells a Heavy at the lever nothing about fetching a Heavy', () => {
    expect(course(cues).startLife('S1', at([me('S1', 50, heavy)]), 0)).toEqual([]);
  });
});

describe('course director: who, which and what', () => {
  const squads = [
    { id: 'sq-a', members: [{}, {}] },
    { id: 'sq-b', members: [{}] },
  ];
  const withSquads = (cues: CourseCue[], random?: () => number) =>
    new CourseDirector({ ...BOOT_CAMP, squads, cues } as unknown as MapDef, random);

  it('lets a guard say it, and picks one line of several', () => {
    const boom = cue('boom', 'event', { of: 'drum', by: 'guard', one: true, say: ['1', '2', '3'] });
    for (const [roll, text] of [
      [0, '1'],
      [0.5, '2'],
      [0.99, '3'],
    ] as const) {
      const d = withSquads([boom], () => roll);
      d.startLife('S1', view(50), 0);
      const says = d.step(view(50, event({ kind: 'coverDestroyed', id: 'drum' })), 1);
      expect(says).toMatchObject([{ id: 'boom', text, by: 'guard' }]);
    }
  });

  it('knows when a squad is beaten: its last soldier, nobody else’s', () => {
    const d = withSquads([cue('won', 'event', { of: 'sq-a' })]);
    d.startLife('S1', view(50), 0);
    const me = view(50).soldiers[0]!;
    const dies = (id: string, dead: string[]) =>
      said(
        d.step(
          view(50, {
            soldiers: [me, ...['E1', 'E2', 'E3'].map((e) => ({ id: e, alive: !dead.includes(e) }))],
            ...event({ kind: 'soldierDied', id }),
          } as never),
          1,
        ),
      );
    expect(dies('E1', ['E1'])).toEqual([]);
    expect(dies('E3', ['E1', 'E3'])).toEqual([]);
    expect(dies('E2', ['E1', 'E2', 'E3'])).toEqual(['won']);
  });

  it('waits for all of several things, whichever goes last, and not once it is too late', () => {
    const cues = [
      cue('both', 'event', { of: ['t', 'u'] }),
      cue('late', 'event', { of: ['t', 'u'], until: 'g' }),
      cue('then', 'enter', { of: ['t', 'u'] }),
    ];
    const world = (t: boolean, u: boolean, g: boolean, more: object = {}) =>
      view(50, {
        objectives: [
          { id: 't', destroyed: t },
          { id: 'u', destroyed: u },
        ],
        gates: [{ id: 'g', open: g }],
        ...more,
      } as never);
    for (const [first, last] of ['tu', 'ut'] as const) {
      const d = course(cues);
      expect(said(d.startLife('S1', world(false, false, true), 0))).toEqual([]);
      const down = (id: string) => event({ kind: 'objectiveDestroyed', id });
      expect(said(d.step(world(first === 't', first === 'u', true, down(first!)), 1))).toEqual([]);
      expect(said(d.step(world(true, true, true, down(last!)), 2))).toEqual(['both', 'then']);
    }
  });

  it('hears you throw something and run dry, once each', () => {
    const d = course([cue('threw', 'throw'), cue('dry', 'empty')]);
    d.startLife('S1', view(50), 0);
    const step = (e: object) => said(d.step(view(50, event({ by: 'S1', ...e })), 1));
    expect(step({ kind: 'grenadeThrown', by: 'S2' })).toEqual([]);
    expect(step({ kind: 'grenadeThrown' })).toEqual(['threw']);
    expect(step({ kind: 'grenadeThrown' })).toEqual([]);
    expect(step({ kind: 'reloading' })).toEqual([]); // topping up
    expect(step({ kind: 'reloading', empty: true })).toEqual(['dry']);
    expect(step({ kind: 'reloading', empty: true })).toEqual([]);
  });

  it('has Sarge come along again once you leave the place he was waiting at', () => {
    const d = course([cue('here', 'enter', { stand: { x: 5, y: 5 } })]);
    d.startLife('S1', view(50), 0);
    expect(d.guide()?.at).toEqual({ x: 5, y: 5 });
    d.step(view(300), 1);
    expect(d.guide()).toBeNull();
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
    m.renameItem('target-5', 'paper-man');
    m.renameItem('target-6', 'easy-one');
    m.renameItem('flag-yard', 'yard-flag');
    m.renameItem('flag-yard-2', 'flag-2');
    m.renameItem('cover-2', 'barrel');
    m.renameItem('npc-1', 'joker');
    m.renameGroup('cqc-1', 'house-guards');
    m.renameGroup('pillbox-1', 'slit');
    const item = (id: string) => m.item(id) as Extract<BlockItem, { kind: 'gate' | 'cue' }>;
    const ids = (id: string) => (item(id) as { opens?: { ids: string[] } }).opens!.ids;
    expect(ids('gate-4')).toContain('paper-man');
    expect(item('bunker-wait')).toMatchObject({ until: 'big-one' });
    expect(ids('gate-7')).toEqual(['flag-2']);
    expect(item('guns-wait')).toMatchObject({ of: 'yard-flag' });
    expect(ids('gate-5')).toContain('house-guards');
    expect(item('scope-first')).toMatchObject({ until: 'paper-man' });
    expect(item('barrels-boom')).toMatchObject({ of: 'barrel', by: 'joker' });
    expect(item('n-pillbox-done')).toMatchObject({ of: 'slit' });
    expect((item('open-done') as { of?: string[] }).of).toContain('easy-one');
    const depot = m.block.groups.find((g) => g.id === 'depot')!;
    expect(depot.arrives).toEqual({ when: 'flag', ids: ['flag-2'] });
    expect(validateBlock(m.block)).toEqual([]);
    m.deleteItem('paper-man');
    m.deleteItem('joker');
    const wrong = validateBlock(m.block).map((p) => p.itemId);
    expect(wrong).toContain('gate-4');
    expect(wrong).toContain('barrels-boom');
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
