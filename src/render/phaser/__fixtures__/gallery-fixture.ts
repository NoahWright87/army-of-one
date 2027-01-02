/**
 * Hand-written fake WorldView with one of every entity kind and soldier state, for the
 * `?scene=gallery` visual test page. Lightly animated by tick (turret aim, a moving vehicle,
 * bridges raising/lowering) and replays a loop of SimEvents so every effect/sound shows up.
 *
 * Captions are developer-facing labels for this test page only (not player copy).
 */
import { TICKS_PER_SECOND, type Tick } from '../../../sim/core/time';
import type { SimEvent } from '../../../sim/events';
import { borderWalls, type MapDef } from '../../../sim/world/map';
import type {
  BridgeView,
  CapturePointView,
  MineView,
  ObjectiveView,
  SoldierView,
  TurretView,
  VehicleView,
  WorldView,
  GrenadeView,
} from '../../../sim/view';

export const GALLERY_W = 1520;
export const GALLERY_H = 1080;
const col = (i: number) => 110 + i * 185;
const ROW = [130, 330, 520, 720, 920] as const;
const MAX_HP = 100;

export const GALLERY_MAP: MapDef = {
  id: 'gallery',
  nameKey: 'map.gallery.name',
  width: GALLERY_W,
  height: GALLERY_H,
  walls: [...borderWalls(GALLERY_W, GALLERY_H), { x: 1440, y: 60, w: 30, h: 160 }],
  // Water under the bridges row.
  water: [{ x: 20, y: ROW[3] - 50, w: col(4) + 80, h: 100 }],
  // One piece of each cover material, right of the water.
  cover: [
    ...(['fence', 'sandbags', 'halfWall', 'window', 'bunkerWindow', 'crate', 'drum'] as const).map(
      (material, i) => ({
        id: `cv-${material}`,
        rect: { x: col(5) - 60 + i * 64, y: ROW[3] + 28, w: 44, h: 18 },
        material,
      }),
    ),
    // A destroyed piece: rubble.
    {
      id: 'cv-broken',
      rect: { x: col(5) - 60 + 7 * 64, y: ROW[3] + 28, w: 44, h: 18 },
      material: 'sandbags' as const,
    },
  ],
  spawnPoints: [
    {
      id: 'west',
      nameKey: 'spawn.west',
      position: { x: col(7) - 20, y: ROW[1] },
      facing: 0,
      kind: 'initial',
    },
  ],
};

/** The soldier the HUD and "incoming fire" logic treat as live (centre of the crowd). */
export const GALLERY_LIVE_ID = 'S1';

export interface Caption {
  x: number;
  y: number;
  text: string;
}

export const GALLERY_CAPTIONS: Caption[] = [
  ...['north hit → south fall', 'east hit → west fall', 'west hit → east fall'].map((text, i) => ({
    x: 200 + i * 300,
    y: 652,
    text,
  })),
  ...(['rifleman', 'sniper', 'shield'] as const).flatMap((role, ri) =>
    (['live', 'echo', 'enemy'] as const).map((state, si) => ({
      x: 110 + (ri * 3 + si) * 150,
      y: 254,
      text: `${role}: ${state}`,
    })),
  ),

  ...[
    'live',
    'live + lead-in shield',
    'echo',
    'echo (damaged)',
    'interrupted (!)',
    'static (flicker)',
    'corpse',
    'echo + lead-in',
  ].map((text, i) => ({ x: col(i), y: ROW[0] + 50, text })),
  ...['turret idle', 'turret tracking', 'turret wind-up', 'turret destroyed'].map((text, i) => ({
    x: col(i),
    y: ROW[1] + 50,
    text,
  })),
  { x: col(4), y: ROW[1] + 50, text: 'mine idle' },
  { x: col(5), y: ROW[1] + 50, text: 'mine armed' },
  { x: col(7) - 20, y: ROW[1] + 58, text: 'spawn marker' },
  { x: col(6), y: ROW[1] + 50, text: 'mine detonated' },
  { x: col(0) + 40, y: ROW[2] + 50, text: 'vehicle (moving)' },
  { x: col(2), y: ROW[2] + 50, text: 'vehicle wreck' },
  { x: col(3), y: ROW[2] + 70, text: 'gate closed' },
  { x: col(4), y: ROW[2] + 70, text: 'gate open' },
  { x: col(5), y: ROW[2] + 50, text: 'lever off' },
  { x: col(6), y: ROW[2] + 50, text: 'lever on' },
  ...['bridge down', 'bridge raising', 'bridge up', 'bridge lowering', 'bridge destroyed'].map(
    (text, i) => ({ x: col(i), y: ROW[3] + 62, text }),
  ),
  { x: col(0), y: ROW[4] + 62, text: 'objective' },
  { x: col(1), y: ROW[4] + 62, text: 'objective (damaged)' },
  { x: col(2), y: ROW[4] + 62, text: 'objective destroyed' },
  { x: col(5), y: ROW[4] + 80, text: 'crowd: find the live soldier' },
  { x: col(6), y: ROW[3] + 72, text: 'capture: enemy (lowering)' },
  { x: col(7) - 20, y: ROW[3] + 72, text: 'capture: neutral (raising)' },
  { x: col(7) - 20, y: ROW[4] + 72, text: 'flag objective: ours' },
  { x: col(6), y: ROW[4] + 72, text: 'capture: decaying' },
];

function soldier(
  id: string,
  ordinal: number,
  x: number,
  y: number,
  role: SoldierView['role'],
  extra: Partial<SoldierView> = {},
): SoldierView {
  return {
    kind: 'soldier',
    id,
    ordinal,
    x,
    y,
    facing: 0,
    hp: MAX_HP,
    maxHp: MAX_HP,
    alive: true,
    role,
    leadIn: false,
    ...extra,
  };
}

function soldiers(tick: Tick): SoldierView[] {
  const spin = (tick / TICKS_PER_SECOND) * 0.8;
  const r0 = ROW[0];
  const list: SoldierView[] = [
    soldier('S2', 2, col(0), r0, 'live', { facing: spin }),
    soldier('S3', 3, col(1), r0, 'live', { leadIn: true, hp: 1 }),
    soldier('S4', 4, col(2), r0, 'echo', { facing: -0.6 }),
    soldier('S5', 5, col(3), r0, 'echo', { hp: 35, facing: 2.4, healing: true }),
    soldier('S6', 6, col(4), r0, 'interrupted', { facing: 1.2 }),
    soldier('S7', 7, col(5), r0, 'static', { facing: 3.6 }),
    soldier('S8', 8, col(6), r0, 'echo', { alive: false, hp: 0, facing: 0.7 }),
    soldier('S9', 9, col(7), r0, 'echo', { leadIn: true }),
  ];
  // Pilot silhouettes, factions and finishes through the actual layered renderer.
  for (const [ri, roleId] of (['rifleman', 'sniper', 'shield'] as const).entries()) {
    for (const [si, role] of (['live', 'echo', 'enemy'] as const).entries()) {
      list.push(
        soldier(
          `pilot-${roleId}-${role}`,
          100 + ri * 3 + si,
          110 + (ri * 3 + si) * 150,
          225,
          role,
          { roleId, facing: spin },
        ),
      );
    }
  }
  for (const [i, direction] of [Math.PI / 2, Math.PI, 0].entries()) {
    list.push(
      soldier(`fallen-direction-${i}`, 200 + i, 200 + i * 300, 620, 'echo', {
        roleId: 'rifleman',
        alive: false,
        hp: 0,
        deathDirection: direction,
      }),
    );
  }
  // Crowd: live soldier among echoes and statics.
  const cx = col(5);
  const cy = ROW[4];
  // The live soldier winds up a grenade throw (ring fills and restarts).
  const wind = ((tick % 90) + 1) / 90;
  list.push(
    soldier(GALLERY_LIVE_ID, 1, cx, cy, 'live', {
      facing: -2.4,
      hp: 62,
      roleId: 'grenadier',
      windup: wind,
      windupAim: 160,
    }),
  );
  // An enemy soldier.
  list.push(soldier('E1', 1, col(7), ROW[3] - 10, 'enemy', { facing: Math.PI, roleId: 'gunner' }));
  // A Grenadier echo by the cover row.
  list.push(soldier('S40', 40, col(6), ROW[3] - 10, 'echo', { roleId: 'grenadier', facing: -1 }));
  const ring = [
    [-34, -10],
    [-14, -32],
    [16, -30],
    [36, -6],
    [30, 22],
    [4, 34],
    [-26, 24],
    [-52, 14],
    [54, 18],
    [-6, -58],
  ] as const;
  ring.forEach(([dx, dy], i) => {
    const role = i % 4 === 3 ? 'static' : 'echo';
    list.push(soldier(`S${10 + i}`, 10 + i, cx + dx, cy + dy, role, { facing: -2.4 + i * 0.3 }));
  });
  // Capture contributors (highlighted by the capture point they stand in).
  list.push(soldier('S30', 30, col(6) + 18, ROW[3] - 10, 'echo', { facing: 2 }));
  list.push(soldier('S31', 31, col(7) - 34, ROW[3] + 14, 'echo', { facing: 0.4 }));
  list.push(soldier('S32', 32, col(7) - 4, ROW[3] - 18, 'echo', { facing: 2.6 }));
  return list.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
}

function turrets(tick: Tick): TurretView[] {
  const r = ROW[1];
  const sweep = Math.sin(tick / 40) * 0.8;
  const live = { x: col(5), y: ROW[4] };
  const windupAim = Math.atan2(live.y - r, live.x - col(2));
  const base = { kind: 'turret' as const, y: r, hp: 100, maxHp: 100, range: 70 };
  return [
    { ...base, id: 'T1', x: col(0), aim: 0, state: 'idle' },
    { ...base, id: 'T2', x: col(1), aim: 1 + sweep, state: 'tracking' },
    { ...base, id: 'T3', x: col(2), aim: windupAim, state: 'windup', hp: 60, range: 600 },
    { ...base, id: 'T4', x: col(3), aim: 0, state: 'destroyed', hp: 0 },
  ];
}

function mines(): MineView[] {
  const base = { kind: 'mine' as const, y: ROW[1], triggerRadius: 30, blastRadius: 60 };
  return [
    { ...base, id: 'M1', x: col(4), state: 'idle' },
    { ...base, id: 'M2', x: col(5), state: 'armed' },
    { ...base, id: 'M3', x: col(6), state: 'detonated' },
  ];
}

function vehicles(tick: Tick): VehicleView[] {
  const travel = 150;
  const x = col(0) - 30 + ((tick * 1.5) % travel);
  return [
    {
      kind: 'vehicle',
      id: 'V1',
      x,
      y: ROW[2],
      w: 96,
      h: 48,
      heading: 0,
      state: 'moving',
      hp: 70,
      maxHp: 100,
    },
    {
      kind: 'vehicle',
      id: 'V2',
      x: col(2),
      y: ROW[2],
      w: 96,
      h: 48,
      heading: 0.25,
      state: 'wreck',
      hp: 0,
      maxHp: 100,
    },
  ];
}

function bridges(tick: Tick): BridgeView[] {
  const cycle = (tick % 180) / 180;
  const y = ROW[3] - 50;
  const b = (id: string, i: number, state: BridgeView['state'], raised: number): BridgeView => ({
    kind: 'bridge',
    id,
    x: col(i) - 40,
    y,
    w: 80,
    h: 100,
    state,
    raised,
  });
  return [
    b('B1', 0, 'down', 0),
    b('B2', 1, 'raising', cycle),
    b('B3', 2, 'up', 1),
    b('B4', 3, 'lowering', 1 - cycle),
    b('B5', 4, 'destroyed', 0),
  ];
}

function objectives(): ObjectiveView[] {
  const base = { kind: 'objective' as const, y: ROW[4], radius: 40, maxHp: 300 };
  return [
    { ...base, id: 'O1', x: col(0), hp: 300, destroyed: false },
    { ...base, id: 'O2', x: col(1), hp: 110, destroyed: false },
    { ...base, id: 'O3', x: col(2), hp: 0, destroyed: true },
  ];
}

function capturePoints(tick: Tick): CapturePointView[] {
  const cycle = (tick % 240) / 240;
  const base = {
    kind: 'capturePoint' as const,
    radius: 55,
    objective: false,
    spawnPointIds: [],
    nameKey: 'capture.gallery.name',
  };
  return [
    {
      ...base,
      id: 'C1',
      x: col(6),
      y: ROW[3],
      stage: 'enemy',
      progress: 0.2 + cycle * 0.7,
      contributors: ['S30'],
    },
    {
      ...base,
      id: 'C2',
      x: col(7) - 20,
      y: ROW[3],
      stage: 'neutral',
      progress: cycle,
      contributors: ['S31', 'S32'],
    },
    { ...base, id: 'C3', x: col(6), y: ROW[4], stage: 'neutral', progress: 0.55, contributors: [] },
    {
      ...base,
      id: 'C4',
      x: col(7) - 20,
      y: ROW[4],
      stage: 'ours',
      progress: 0,
      contributors: [],
      objective: true,
    },
  ];
}

/** A loop of events (period 120 ticks) so every effect shows up regularly. */
export function galleryEvents(tick: Tick): SimEvent[] {
  const t = tick % 120;
  const live = { x: col(5), y: ROW[4] };
  const turret = { x: col(2), y: ROW[1] };
  const out: SimEvent[] = [];
  if (t === 5) out.push({ kind: 'turretWindup', tick, id: 'T3', targetId: GALLERY_LIVE_ID });
  if (t === 40) {
    const angle = Math.atan2(live.y - turret.y, live.x - turret.x);
    out.push(
      {
        kind: 'shotFired',
        tick,
        by: 'T3',
        fromX: turret.x,
        fromY: turret.y,
        angle,
        hitX: live.x,
        hitY: live.y,
        hitId: GALLERY_LIVE_ID,
      },
      { kind: 'damaged', tick, target: GALLERY_LIVE_ID, amount: 10, by: 'T3' },
    );
  }
  if (t === 20 || t === 26 || t === 32) {
    const from = { x: col(0), y: ROW[0] };
    const angle = (tick / TICKS_PER_SECOND) * 0.8;
    out.push({
      kind: 'shotFired',
      tick,
      by: 'S2',
      fromX: from.x,
      fromY: from.y,
      angle,
      hitX: from.x + Math.cos(angle) * 90,
      hitY: from.y + Math.sin(angle) * 90,
    });
  }
  if (t === 60) {
    out.push({
      kind: 'shotFired',
      tick,
      by: 'S4',
      fromX: col(2),
      fromY: ROW[0],
      angle: -0.6,
      hitX: col(2) + Math.cos(-0.6) * 120,
      hitY: ROW[0] + Math.sin(-0.6) * 120,
    });
  }
  if (t === 70) out.push({ kind: 'damaged', tick, target: 'S5', amount: 5, by: 'T3' });
  if (t === 80)
    out.push({ kind: 'mineDetonated', tick, id: 'M3', x: col(6), y: ROW[1], radius: 60 });
  if (t === 100) out.push({ kind: 'hazardDestroyed', tick, id: 'T4' });
  if (t === 110) out.push({ kind: 'damaged', tick, target: 'O2', amount: 20, by: 'S2' });
  if (t === 119) {
    // Frag grenade going off at the end of G1's roll.
    const x = col(6) + 140;
    const y = ROW[2] + 60;
    out.push({
      kind: 'grenadeExploded',
      tick,
      id: 'GR1',
      by: 'S40',
      x,
      y,
      radius: 40,
      fragments: Array.from({ length: 14 }, (_, i) => {
        const angle = (i * 2 * Math.PI) / 14;
        return { angle, hitX: x + Math.cos(angle) * 150, hitY: y + Math.sin(angle) * 150 };
      }),
    });
  }
  if (t === 90) {
    out.push({
      kind: 'captureStageChanged',
      tick,
      id: 'C2',
      stage: 'neutral',
      contributors: ['S31', 'S32'],
    });
  }
  return out;
}

export function galleryView(tick: Tick): WorldView {
  const gateY = ROW[2];
  return {
    tick,
    soldiers: soldiers(tick),
    turrets: turrets(tick),
    mines: mines(),
    vehicles: vehicles(tick),
    gates: [
      { kind: 'gate', id: 'G1', x: col(3) - 15, y: gateY - 50, w: 30, h: 100, open: false },
      { kind: 'gate', id: 'G2', x: col(4) - 15, y: gateY - 50, w: 30, h: 100, open: true },
    ],
    mountedGuns: (['hmg', 'mortar', 'at'] as const).map((gun, i) => ({
      id: `MG${i}`,
      gun,
      x: col(7 + i * 2),
      y: gateY,
      aim: 0,
      wrecked: gun === 'mortar',
      manned: false,
      heat: 0,
      hot: false,
    })),
    levers: [
      { kind: 'lever', id: 'L1', x: col(5), y: gateY, on: false, targetId: 'G1' },
      { kind: 'lever', id: 'L2', x: col(6), y: gateY, on: true, targetId: 'B2' },
    ],
    bridges: bridges(tick),
    objectives: objectives(),
    capturePoints: capturePoints(tick),
    grenades: grenades(tick),
    coverDestroyed: ['cv-broken'],
    // An Engineer's sandbag wall.
    builtCover: [
      { id: 'sb:E1@1', rect: { x: col(5) - 60 + 7 * 64, y: ROW[3] + 28, w: 70, h: 20 } },
    ],
    // A rocket flying across the grenade column.
    // A friendly and a hostile bullet in flight.
    bullets: [
      {
        id: 'BU1',
        x: col(6) + ((tick % 30) / 30) * 200,
        y: ROW[2] + 140,
        angle: 0,
        hostile: false,
      },
      {
        id: 'BU2',
        x: col(6) + 200 - ((tick % 30) / 30) * 200,
        y: ROW[2] + 156,
        angle: Math.PI,
        hostile: true,
      },
    ],
    rockets: [
      {
        kind: 'rocket',
        id: 'RK1',
        x: col(6) + ((tick % 90) / 90) * 200,
        y: ROW[2] + 110,
        angle: 0,
      },
    ],
    // Cover arcs around the live soldier: a faint fence east, solid wall north-west.
    countdown: { key: 'hud.pegasus.paras', ticks: 90 * 60, paused: false },
    boats: [
      {
        id: 'gallery-boat',
        x: 1180,
        y: 860,
        angle: 0,
        length: 300,
        beam: 85,
        hp: 60,
        maxHp: 110,
        along: 0,
      },
    ],
    flares: [
      {
        id: 'gallery-flare',
        from: { x: 1080, y: 760 },
        x: 1180,
        y: 700,
        radius: 90,
        rise: 1,
        light: 1,
      },
    ],
    smoke: [
      { id: 'gallery-smoke', x: 1080, y: 620, radius: 52, density: 0.65, transmission: 0.45 },
    ],
    coverArcs: [
      { angle: 0, halfWidth: 0.6, value: 0.1 },
      { angle: -Math.PI / 2, halfWidth: 0.5, value: 0.5 },
      { angle: (-3 * Math.PI) / 4, halfWidth: 0.4, value: 1 },
    ],
    events: galleryEvents(tick),
    missionComplete: null,
  };
}

/** Two grenades: one bouncing in an arc, one rolling with the fuse running out. */
function grenades(tick: Tick): GrenadeView[] {
  const t = (tick % 120) / 120;
  return [
    {
      kind: 'grenade',
      id: 'GR1',
      x: col(6) + t * 140,
      y: ROW[2] + 60,
      z: Math.abs(Math.sin(t * Math.PI * 2)) * 60 * (1 - t),
      fuse: t,
    },
    { kind: 'grenade', id: 'GR2', x: col(7), y: ROW[2] + 60, z: 0, fuse: 0.9 },
  ];
}
