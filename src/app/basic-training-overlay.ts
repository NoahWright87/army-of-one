/**
 * Basic training's extras over the battle: the drill sergeant walking along
 * the west fence, keeping level with you and yelling (speech that never leaves the screen), and
 * the course's signposts. Not part of the sim: nothing here is recorded.
 */
import type Phaser from 'phaser';
import { NPC_WORLD_SCALE } from '../content/npcs';
import { DRILL_SERGEANT_VOICE } from '../content/caption-voices';
import { BT_CHEVRONS, BT_H, BT_SIGNS, BT_W } from '../content/maps/basic-training';
import { str } from '../content/strings';
import { cloneWorldText } from '../content/world-text';
import type { Vec2 } from '../sim/core/vec';
import type { World } from '../sim/sim';
import { findPath } from '../sim/world/nav';
import type { WorldView } from '../sim/view';
import { DEPTH } from '../render/depth';
import { npcPose } from '../render/npc-pose';
import type { SessionOverlay } from '../render/phaser/services';
import { SignpostLayer } from '../render/worldtext/signpost-layer';
import { SpeechLayer } from '../render/worldtext/speech-layer';
import type { BasicTraining, BtGuide, BtSay } from './basic-training';
import { signBeacons } from './sign-overlay';
import type { CourseDirector } from './course';
import type { CourseCue, MapDef } from '../sim/world/map';
import type { SignDef } from '../content/sign-styles';
import type { SargeTiming } from '../content/sarge-script';
import type { Beacon } from '../render/fog/fog-layer';
import { BT_PAINT, drawGroundPaint, type Paint } from './ground-paint';

const SARGE = 'sarge';
/** How big he's drawn, and how see-through. */
const GHOST_ALPHA = 0.6; // TUNE
const GHOST_TINT = 0xbfe3ff;
/** Tagging along: he stays about here from you (behind-left), and only moves when you leave it. */
const FOLLOW_OFFSET = { dx: -90, dy: 70 }; // TUNE
const FOLLOW_SLACK = 70; // TUNE

/**
 * The drill sergeant is a ghost outside the timelines: he can't be hurt, nothing collides with
 * him, and he's not in the sim or the tape. The same man between lives: one per page.
 */
const sarge = { x: 520, y: 6100 };

/** Who decides what he says and where he stands: basic training's script, or a scenario's cues. */
interface SargeDirector {
  readonly script: { timing: SargeTiming };
  spoke(nowMs: number): void;
  startLife(liveId: string, view: WorldView, nowMs: number): BtSay[];
  step(view: WorldView, nowMs: number, sarge: Vec2): BtSay[];
  guide(view: WorldView, nowMs?: number): BtGuide | null;
  respawnGuide(): BtGuide | null;
  respawnSays(nowMs: number): BtSay[];
}

interface Chevrons {
  from: Vec2;
  to: Vec2;
  sprint?: true;
}

/** What's on the floor and the walls of the course. */
interface CourseLook {
  width: number;
  height: number;
  signs: readonly SignDef[];
  paint: readonly Paint[];
  chevrons: () => readonly Chevrons[];
  /** Which paint shows now (default: all of it), looked at every frame. */
  shown?: (p: Paint) => boolean;
  onFrame?: () => void;
}

export function basicTrainingOverlay(director: BasicTraining): SessionOverlay {
  return sergeantOverlay(director, {
    width: BT_W,
    height: BT_H,
    signs: BT_SIGNS,
    paint: BT_PAINT,
    chevrons: () => BT_CHEVRONS,
  });
}

const middle = (r: { x: number; y: number; w: number; h: number }) => ({
  x: r.x + r.w / 2,
  y: r.y + r.h / 2,
});

const coursePaint = (map: MapDef): (Paint & { cue: CourseCue })[] =>
  (map.cues ?? []).flatMap((c) => (c.paint ? [{ ...middle(c.rect), kind: c.paint, cue: c }] : []));

/** A scenario's drill sergeant: his cues say it all. */
export function courseOverlay(
  director: CourseDirector,
  map: MapDef,
  /** The fog's lights: kept to what he's got to so far. */
  beacons: Beacon[] = [],
): SessionOverlay {
  const first = map.cues?.[0];
  Object.assign(sarge, first?.stand ?? map.spawnPoints[0]!.position);
  return sergeantOverlay(director, {
    width: map.width,
    height: map.height,
    signs: map.signs ?? [],
    paint: coursePaint(map),
    shown: (p) => director.painted((p as Paint & { cue: CourseCue }).cue),
    onFrame: () => beacons.splice(0, beacons.length, ...courseBeacons(director, map)),
    chevrons: () => {
      const c = director.lead;
      return c?.arrows && c.stand
        ? [
            {
              from: middle(c.rect),
              to: c.stand,
              ...(c.arrows === 'sprint' ? { sprint: true as const } : {}),
            },
          ]
        : [];
    },
  });
}

/** How wide a cue's light on a target is (world units). */
const LIGHT_WIDTH = 210; // TUNE

/** What the fog leaves lit: the signs he's got to and the way to go. */
export function courseBeacons(director: CourseDirector, map: MapDef): Beacon[] {
  const lead = director.lead;
  return [
    ...coursePaint(map)
      .filter((p) => director.painted(p.cue))
      .map((p) => ({ from: { x: p.x, y: p.y + 25 }, width: 250 })),
    ...signBeacons(map.signs ?? []),
    ...director.lights.map((from) => ({ from, width: LIGHT_WIDTH })),
    ...(lead?.arrows && lead.stand ? [{ from: middle(lead.rect), to: lead.stand, width: 80 }] : []),
  ];
}

function sergeantOverlay(director: SargeDirector, course: CourseLook): SessionOverlay {
  let scene: Phaser.Scene;
  let liveId = '';
  let started = false;
  let speech: SpeechLayer;
  let signs: SignpostLayer;
  let body: Phaser.GameObjects.Image;
  let tag: Phaser.GameObjects.Text;
  let floor: Phaser.GameObjects.Graphics;
  const queue: (BtSay & { at: number; keep?: boolean })[] = [];
  const timing = () => director.script.timing;
  let lastFrame = -1;
  let quietUntil = 0;
  /** Whose lines he's on. */
  let saying = '';
  /** Who's talking: Sarge, or an NPC of the map. */
  let speaker = SARGE;
  let livePos: { x: number; y: number } | null = null;
  let lastView: WorldView | null = null;
  let paint: { mark: Paint; made: Phaser.GameObjects.GameObject[] }[] = [];
  let world: World;
  let look = cloneWorldText();
  /** The way he's running (around walls, like any soldier), and what it was worked out for. */
  let route: Vec2[] = [];
  let routeFor: Vec2 | null = null;
  let routeAt = -1e9;

  /** Queues lines; an urgent one cuts him off and drops what he hadn't said yet. */
  const enqueue = (says: BtSay[], keep = false) => {
    const now = scene.time.now;
    for (const say of says) {
      if (say.urgent) {
        queue.length = 0;
        speech.clear();
        quietUntil = 0;
      }
      queue.push({ ...say, at: now, ...(keep ? { keep } : {}) });
    }
  };

  /** Next point on his way to `goal` (a path round the walls; gates count as walls while shut). */
  const waypoint = (nowMs: number, goal: Vec2): Vec2 => {
    const moved = !routeFor || Math.hypot(goal.x - routeFor.x, goal.y - routeFor.y) > 30;
    if (moved || nowMs - routeAt > 700) {
      route = findPath(world, { x: sarge.x, y: sarge.y }, goal) ?? [goal];
      routeFor = { x: goal.x, y: goal.y };
      routeAt = nowMs;
    }
    while (route.length > 1 && Math.hypot(route[0]!.x - sarge.x, route[0]!.y - sarge.y) < 12) {
      route.shift();
    }
    return route[0] ?? goal;
  };

  /**
   * Runs him toward `goal` along the map's paths (or just turns to `face`) and draws him. He
   * moves like a soldier but is a ghost: nothing he does touches the game.
   */
  const move = (nowMs: number, dt: number, goal: Vec2 | null, face: number | null) => {
    if (goal) {
      const to = waypoint(nowMs, goal);
      const left = Math.hypot(goal.x - sarge.x, goal.y - sarge.y);
      const dx = to.x - sarge.x;
      const dy = to.y - sarge.y;
      const d = Math.hypot(dx, dy);
      const step = Math.min(d, timing().speed * dt);
      if (d > 1) {
        sarge.x += (dx / d) * step;
        sarge.y += (dy / d) * step;
      }
      // Running: face the way he goes; arrived: face where the lesson says.
      body.setRotation(left > 6 || face === null ? Math.atan2(dy, dx) : face);
    } else {
      route = [];
      routeFor = null;
      if (face !== null) body.setRotation(face);
    }
    sarge.x = Math.max(60, Math.min(course.width - 60, sarge.x));
    sarge.y = Math.max(60, Math.min(course.height - 60, sarge.y));
    body.setPosition(sarge.x, sarge.y);
    tag.setPosition(sarge.x, sarge.y + 28);
  };

  const showPaint = () => {
    if (!course.shown) return;
    for (const p of paint) {
      const on = course.shown(p.mark);
      for (const o of p.made) (o as Phaser.GameObjects.Graphics).setVisible(on);
    }
  };

  /** One line at a time. */
  const talk = (nowMs: number) => {
    // His pacing is the script's (and the editor changes it live).
    const t = timing();
    look.speech.holdMs = t.holdMs;
    look.speech.holdPerCharMs = t.holdPerCharMs;
    look.speech.wordMs = t.wordMs;
    look.speech.wordPerCharMs = t.wordPerCharMs;
    // The rest of what he's in the middle of saying isn't old news.
    if (speech.isSpeaking(speaker) || nowMs < quietUntil)
      for (const q of queue) if (q.id === saying) q.at = nowMs;
    while (queue.length && !queue[0]!.keep && nowMs - queue[0]!.at > timing().staleMs)
      queue.shift();
    if (queue.length || speech.isSpeaking(speaker)) director.spoke(nowMs);
    if (queue.length && !speech.isSpeaking(speaker) && nowMs >= quietUntil) {
      const say = queue.shift()!;
      saying = say.id;
      speaker = say.by ?? SARGE;
      speech.say(speaker, say.text, {
        keepOnScreen: true,
        ...(say.by ? {} : { color: '#fff3d6', voice: DRILL_SERGEANT_VOICE }),
      });
      quietUntil = nowMs + timing().lineGapMs;
    }
    speech.update(nowMs, (id) => {
      if (id === SARGE) return sarge;
      const npc = world.map.npcs?.find((n) => n.id === id);
      return npc ? npcPose(npc, nowMs) : null;
    });
  };

  /**
   * Where Sarge should stand on the respawn view so the card doesn't cover his words (world
   * units), or null if there's no card. He takes the free side of it (left, then right); if
   * neither is wide enough for a line of speech, the free band above or below it.
   */
  const beside = (view: { x: number; y: number; width: number; height: number }) => {
    const card = document.querySelector('.aoo-iw .cards .card')?.getBoundingClientRect();
    if (!card || card.width < 5) return null;
    const cv = scene.game.canvas.getBoundingClientRect();
    const bar = document.querySelector('.aoo-iw .bar')?.getBoundingClientRect();
    const floorY = (bar ? bar.top : cv.bottom) - 12;
    const need = look.speech.maxWidthPx + 60;
    const left = card.left - cv.left;
    const right = cv.right - card.right;
    const above = card.top - cv.top;
    const below = floorY - card.bottom;
    // Beside the card, low enough that his words (drawn above him) clear the top.
    const midY = Math.max(cv.top + 170, Math.min(card.top + card.height / 2, floorY - 40));
    let sx: number;
    let sy: number;
    if (left >= need) [sx, sy] = [cv.left + left / 2, midY];
    else if (right >= need) [sx, sy] = [card.right + right / 2, midY];
    else if (above >= 150) [sx, sy] = [(cv.left + cv.right) / 2, card.top - 30];
    else if (below >= 70)
      [sx, sy] = [(cv.left + cv.right) / 2, floorY - 30]; // (words go above him)
    else return null;
    return {
      x: view.x + ((sx - cv.left) / cv.width) * view.width,
      y: view.y + ((sy - cv.top) / cv.height) * view.height,
    };
  };

  return {
    create(s, id, display, w) {
      scene = s;
      world = w;
      route = [];
      routeFor = null;
      liveId = id;
      started = false;
      queue.length = 0;
      lastFrame = -1;
      look = cloneWorldText();
      speech = new SpeechLayer(scene, look, display);
      signs = new SignpostLayer(scene, course.signs, look);
      floor = scene.add.graphics().setDepth(DEPTH.decals + 1);
      paint = course.paint.map((mark) => ({ mark, made: drawGroundPaint(scene, [mark]) }));
      showPaint();
      body = scene.add
        .image(sarge.x, sarge.y, 'npc_sarge')
        .setScale(NPC_WORLD_SCALE)
        .setAlpha(GHOST_ALPHA)
        .setTint(GHOST_TINT)
        .setDepth(DEPTH.fog + 0.1);
      tag = scene.add
        .text(sarge.x, sarge.y + 28, str('bt.sarge.name'), {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#e8dfbd',
          stroke: '#000000',
          strokeThickness: 3,
        })
        .setOrigin(0.5)
        .setAlpha(GHOST_ALPHA + 0.2)
        .setDepth(DEPTH.fog + 0.2)
        .setResolution(2);
      scene.events.once('shutdown', () => speech.destroy());
    },
    destroy() {
      speech.destroy();
      signs.destroy();
      body.destroy();
      tag.destroy();
      floor.destroy();
      for (const p of paint) for (const o of p.made) o.destroy();
    },
    onStep(view: WorldView) {
      lastView = view;
      const me = view.soldiers.find((x) => x.id === liveId);
      const now = scene.time.now;
      if (!started && me?.alive) {
        started = true;
        enqueue(director.startLife(liveId, view, now));
      }
      if (started) enqueue(director.step(view, now, sarge));
    },
    respawnUpdate(nowMs, view) {
      const dt = lastFrame < 0 ? 0 : Math.min(0.1, (nowMs - lastFrame) / 1000);
      lastFrame = nowMs;
      enqueue(director.respawnSays(nowMs), true); // nothing to run from: he says it all
      const g = director.respawnGuide();
      let goal: { x: number; y: number } | null = null;
      if (g?.at) {
        // Never off screen: if where he should be is out of view, he waits at the edge nearest it.
        const cx = view.x + view.width / 2;
        const cy = view.y + view.height / 2;
        const hw = Math.max(40, view.width / 2 - 90);
        const hh = Math.max(40, view.height / 2 - 90);
        const dx = g.at.x - cx;
        const dy = g.at.y - cy;
        const t = Math.min(1, hw / (Math.abs(dx) || 1e-6), hh / (Math.abs(dy) || 1e-6));
        goal = { x: cx + dx * t, y: cy + dy * t };
      }
      // The card (class, stats, DEPLOY) sits over the spawn: he stands beside it so he's read.
      const aside = beside(view);
      if (aside) goal = aside;
      move(nowMs, dt, goal, g ? g.face : null);
      talk(nowMs);
      signs.update(nowMs, null, false);
    },
    update(nowMs, live, input) {
      const dt = lastFrame < 0 ? 0 : Math.min(0.1, (nowMs - lastFrame) / 1000);
      lastFrame = nowMs;
      if (live) livePos = live;
      // Where he wants to be: where the lesson is, else tagging along with you.
      const guide = lastView ? director.guide(lastView, nowMs) : null;
      let face: number | null = null;
      let goal: { x: number; y: number } | null = null;
      if (guide?.at) {
        goal = guide.at;
        face = guide.face;
      } else if (livePos) {
        // Near you: stays about here from you, and only moves when you leave it.
        const off = guide?.player ?? FOLLOW_OFFSET;
        const want = { x: livePos.x + off.dx, y: livePos.y + off.dy };
        if (Math.hypot(want.x - sarge.x, want.y - sarge.y) > FOLLOW_SLACK) goal = want;
        face = guide?.face ?? Math.atan2(livePos.y - sarge.y, livePos.x - sarge.x);
      }
      if (face === null && livePos) face = Math.atan2(livePos.y - sarge.y, livePos.x - sarge.x);
      move(nowMs, dt, goal, face);
      talk(nowMs);
      signs.update(nowMs, live, input.fire);
      drawChevrons(floor, nowMs, course.chevrons());
      course.onFrame?.();
      showPaint();
    },
  };
}

/** What the fog of war leaves lit: the way to go, the painted instructions, the signs. */
export const BT_BEACONS: readonly Beacon[] = [
  ...BT_CHEVRONS.map((c) => ({ from: c.from, to: c.to, width: c.sprint ? 110 : 80 })),
  ...BT_PAINT.map((p) => ({ from: { x: p.x, y: p.y + 25 }, width: 250 })),
  ...signBeacons(BT_SIGNS),
];

/** Spacing and size of the floor chevrons (world units). */
const CHEVRON_GAP = 46;
const CHEVRON_SIZE = 16;

/**
 * Where to go: chevrons on the floor, marching along each path (a brighter pulse runs from start
 * to end). The sprint lane's are bigger and red.
 */
function drawChevrons(
  g: Phaser.GameObjects.Graphics,
  nowMs: number,
  chevrons: readonly Chevrons[],
): void {
  g.clear();
  for (const c of chevrons) {
    const dx = c.to.x - c.from.x;
    const dy = c.to.y - c.from.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const ux = dx / len;
    const uy = dy / len;
    const size = c.sprint ? CHEVRON_SIZE * 1.8 : CHEVRON_SIZE;
    const gap = c.sprint ? CHEVRON_GAP * 1.3 : CHEVRON_GAP;
    const n = Math.max(1, Math.floor(len / gap));
    const color = c.sprint ? 0xff5a3c : 0xffd34d;
    const speed = c.sprint ? 0.004 : 0.0025;
    for (let i = 0; i <= n; i++) {
      const x = c.from.x + ux * i * gap;
      const y = c.from.y + uy * i * gap;
      // The pulse: each chevron lights up as it passes.
      const phase = (nowMs * speed - i * 0.35) % 3;
      const lit = Math.max(0, 1 - Math.abs(((phase + 3) % 3) - 0.5));
      g.lineStyle(c.sprint ? 7 : 5, color, 0.25 + 0.6 * lit);
      // A "V" pointing along (ux, uy).
      const bx = x - ux * size;
      const by = y - uy * size;
      g.beginPath();
      g.moveTo(bx - uy * size, by + ux * size);
      g.lineTo(x, y);
      g.lineTo(bx + uy * size, by - ux * size);
      g.strokePath();
    }
  }
}
