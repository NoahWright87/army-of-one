/**
 * (06-b) In-game minimap ([D29]): a corner DOM overlay with two canvases. The base canvas (fog,
 * seen terrain, objective, spawns, known threats) is redrawn only when the reveal changes; the
 * top canvas (soldier dots, turrets' live state, camera viewport) is redrawn per frame, only
 * when the tick or camera moved. The live soldier reveals as it explores (`revealLive`).
 *
 * It reads a source the app provides; it never touches the sim.
 */
import {
  FORECAST_LOOK,
  MINIMAP_SPAN,
  MINIMAP_SPAN_OF_VIEW,
  MINIMAP_TAP_AGAIN_MS,
  MINIMAP_TAP_GRACE_MS,
} from '../../content/forecast';
import { str } from '../../content/strings';
import { secondsToTicks } from '../../sim/core/time';
import type { Vec2 } from '../../sim/core/vec';
import { roofAt } from '../../sim/world/atmosphere';
import { fireScape } from '../../sim/world/fire-view';
import { sideVisibility, viewScouts } from '../../sim/world/concealment';
import type { MapDef } from '../../sim/world/map';
import type { SoldierView, WorldView } from '../../sim/view';
import { nearest, type Forecast } from '../../timeline/forecast';
import { revealedRuns, type RevealedMap, type RevealGrid } from '../../timeline/reveal';
import { el, injectStyle } from '../dom';
import {
  boxWindow,
  clearSight,
  DOT_STYLE,
  dotKind,
  edgeArrow,
  EnemySightings,
  fitBox,
  minimapBox,
  squareBox,
  type DotKind,
  type MinimapBox,
} from './minimap-model';
import { DEFAULT_MINIMAP_SETTINGS, type MinimapSettings } from './minimap-settings';

export interface MinimapSource {
  map: MapDef;
  /** Reveal from the current truth; the minimap adds the live soldier's layer to it. */
  grid: RevealGrid;
  /** What's known (recomputed when the reveal changes). */
  known(): RevealedMap;
  view(): WorldView;
  liveId: string;
  /** Camera viewport in world units, or null if unknown. */
  camera(): { x: number; y: number; width: number; height: number } | null;
  /** ([D267]) What the echoes' recordings say comes next. */
  forecast?: () => Forecast;
  /** (PHASE19) Tap / drag on the map looks there (the respawn view). */
  onLook?: (x: number, y: number) => void;
  /** (PHASE19) Bigger (the respawn view, where the map matters most). */
  big?: boolean;
  /** ([D219]) The fog of war's word on an enemy (null: none now, judge by `enemySight`). */
  inSight?: (id: string) => boolean | null;
  /** Enemies show only in sight of you or an ally, within `range`, fading over `fadeTicks`. */
  enemySight?: { range: number; fadeTicks: number };
}

const CSS = `
/* ([D263]) Top right, under the clock, with the level's name below it. */
.aoo-mapcorner { position: fixed; right: 12px; top: 44px; z-index: 10; pointer-events: none;
  display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
.aoo-mapcorner .level { color: #e7e9ec; font: 600 12px/1.2 system-ui, sans-serif; text-shadow: 0 1px 2px #000, 0 0 3px #000; }
.aoo-mapcorner[hidden], .aoo-mapcorner [hidden] { display: none; }
/* A phone's is small: it sits right where you aim to the side. */
body.aoo-touch-mode .aoo-mapcorner .aoo-minimap { zoom: .55; }
.aoo-minimap { position: relative; pointer-events: none;
  border: 1px solid rgba(160, 175, 190, .55); border-radius: 4px; background: #07090c;
  box-shadow: 0 2px 10px rgba(0,0,0,.6); overflow: hidden; }
.aoo-minimap canvas { position: absolute; left: 0; top: 0; display: block; transform-origin: 0 0; }
`;

/** The followed map is drawn whole and slid about; this caps its canvas (px, longest side). */
const MAX_BASE_PX = 2048;

/** `card`: the big one on the pause card. Whole map, as large as `size()` allows. */
export interface MinimapCard {
  size(): { w: number; h: number };
}

export class Minimap {
  readonly root: HTMLDivElement;
  private readonly corner = el('div', 'aoo-mapcorner');
  private readonly level = el('div', 'level');
  private readonly base: HTMLCanvasElement;
  private readonly top: HTMLCanvasElement;
  private src: MinimapSource | null = null;
  private settings: MinimapSettings = DEFAULT_MINIMAP_SETTINGS;
  private box: MinimapBox | null = null;
  private win = { x: 0, y: 0, w: 1, h: 1 };
  private baseScale = 1;
  private known: RevealedMap | null = null;
  private deafUntil = 0;
  private dpr = 1;
  private raf = 0;
  private drawnVersion = -1;
  private lastKey = '';
  private sightings: EnemySightings | null = null;

  constructor(
    parent: HTMLElement,
    private readonly card: MinimapCard | null = null,
  ) {
    injectStyle('aoo-minimap-css', CSS);
    this.root = el('div', 'aoo-minimap');
    this.root.setAttribute('aria-label', str('respawn.map.title'));
    this.root.hidden = true;
    this.base = el('canvas');
    this.top = el('canvas');
    this.root.append(this.base, this.top);
    this.corner.hidden = true;
    if (card) parent.appendChild(this.root);
    else {
      this.corner.append(this.root, this.level);
      parent.appendChild(this.corner);
    }
    window.addEventListener('resize', () => this.relayout());
    // (PHASE19) Tap or drag to look (when the source asks for it).
    let down = false;
    const look = (e: PointerEvent) => {
      const src = this.src;
      if (!src?.onLook || !this.box) return;
      const r = this.root.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = this.win.x + ((e.clientX - r.left) / r.width) * this.win.w;
      const y = this.win.y + ((e.clientY - r.top) / r.height) * this.win.h;
      const { width, height } = src.map;
      src.onLook(Math.max(0, Math.min(width, x)), Math.max(0, Math.min(height, y)));
    };
    this.root.addEventListener('pointerdown', (e) => {
      if (!this.src?.onLook) return;
      e.stopPropagation();
      // Still tapping to shoot when they died: that's no look at the map.
      const now = performance.now();
      if (now < this.deafUntil) {
        this.deafUntil = Math.max(this.deafUntil, now + MINIMAP_TAP_AGAIN_MS);
        return;
      }
      down = true;
      this.root.setPointerCapture?.(e.pointerId);
      look(e);
    });
    this.root.addEventListener('pointermove', (e) => {
      if (down) look(e);
    });
    const up = () => (down = false);
    this.root.addEventListener('pointerup', up);
    this.root.addEventListener('pointercancel', up);
  }

  /** How far it reaches in from the right and down, in CSS pixels; null while it isn't shown. */
  cornerTaken(): { width: number; bottom: number } | null {
    const r = this.root.getBoundingClientRect();
    return r.width > 0 ? { width: window.innerWidth - r.left, bottom: r.bottom } : null;
  }

  /** ([D263]) The level's name, shown under the map during a battle. */
  setLevel(name: string): void {
    this.level.textContent = name;
  }

  setSettings(s: MinimapSettings): void {
    this.settings = s;
    this.root.style.opacity = this.card ? '' : String(s.opacity);
    this.relayout();
    this.sync();
  }

  /** What it shows now, for the pause card's map to show the same. */
  get showing(): { src: MinimapSource; sightings: EnemySightings } | null {
    return this.src && this.sightings ? { src: this.src, sightings: this.sightings } : null;
  }

  start(src: MinimapSource, sightings?: EnemySightings): void {
    if (src.onLook && !this.src?.onLook) {
      this.deafUntil = performance.now() + MINIMAP_TAP_GRACE_MS;
    }
    this.src = src;
    this.sightings = sightings ?? new EnemySightings(src.enemySight?.fadeTicks ?? 0);
    this.root.style.pointerEvents = src.onLook ? 'auto' : '';
    this.root.style.cursor = src.onLook ? 'crosshair' : '';
    // ([D267]) In the respawn view it stays in its corner, so it never lands under a finger.
    this.level.hidden = !!src.onLook;
    this.drawnVersion = -1;
    this.lastKey = '';
    this.relayout();
    this.sync();
  }

  stop(): void {
    if (!this.card) this.src?.grid.clearLive();
    this.src = null;
    this.sync();
  }

  private sync(): void {
    // Switched off, it still notes what you explore: the pause card's map shows it.
    const on = !!this.src;
    this.corner.hidden = !this.src;
    this.root.hidden = !on || !this.shown;
    if (on && !this.raf) this.raf = requestAnimationFrame(() => this.frame());
    if (!on && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private get shown(): boolean {
    return !!this.card || this.settings.enabled;
  }

  private layout(src: MinimapSource): MinimapBox {
    if (this.card) {
      const { w, h } = this.card.size();
      return fitBox(src.map, w, h);
    }
    const maxW = window.innerWidth * 0.4;
    if (this.settings.follow) {
      // The same square either way; picking a spawn takes the whole map.
      const span = Math.max(MINIMAP_SPAN, window.innerWidth * MINIMAP_SPAN_OF_VIEW);
      const side = Math.min(maxW, window.innerHeight * 0.45);
      return squareBox(src.map, this.settings.size, side, src.onLook ? null : span);
    }
    return minimapBox(
      src.map,
      src.big ? 'L' : this.settings.size,
      maxW,
      window.innerHeight * (src.big ? 0.55 : 0.45),
    );
  }

  private relayout(): void {
    const src = this.src;
    if (!src) return;
    const box = this.layout(src);
    this.box = box;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const { width, height } = src.map;
    const k = box.scale * this.dpr;
    this.baseScale = Math.min(k, MAX_BASE_PX / Math.max(width, height));
    const place = (c: HTMLCanvasElement, w: number, h: number, scale: number) => {
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      c.style.width = `${w * box.scale}px`;
      c.style.height = `${h * box.scale}px`;
    };
    place(this.base, width, height, this.baseScale);
    place(this.top, box.w / box.scale, box.h / box.scale, k);
    this.root.style.width = `${box.w}px`;
    this.root.style.height = `${box.h}px`;
    this.drawnVersion = -1;
    this.lastKey = '';
  }

  private frame(): void {
    this.raf = 0;
    const src = this.src;
    if (!src || !this.box) return;
    const view = src.view();
    const live = view.soldiers.find((s) => s.id === src.liveId);
    if (live?.alive) src.grid.revealLive(live.x, live.y);
    this.raf = requestAnimationFrame(() => this.frame());
    if (!this.shown) return;
    if (src.grid.version !== this.drawnVersion) {
      this.drawBase(src);
      this.drawnVersion = src.grid.version;
      this.lastKey = '';
    }
    const cam = src.camera();
    const key = `${view.tick}|${cam ? `${Math.round(cam.x)},${Math.round(cam.y)},${Math.round(cam.width)}` : ''}`;
    if (key !== this.lastKey) {
      const mid = cam && { x: cam.x + cam.width / 2, y: cam.y + cam.height / 2 };
      this.win = boxWindow(src.map, this.box, live?.alive ? live : mid);
      const { scale } = this.box;
      this.base.style.transform = `translate(${-this.win.x * scale}px, ${-this.win.y * scale}px)`;
      this.drawTop(src, view, cam);
      this.lastKey = key;
    }
  }

  /** Drawing in world units, with `at` in the top left corner. */
  private ctx(c: HTMLCanvasElement, k: number, at: Vec2): CanvasRenderingContext2D | null {
    const ctx = c.getContext('2d');
    ctx?.setTransform(k, 0, 0, k, -at.x * k, -at.y * k);
    return ctx;
  }

  /** World units per CSS px of a mark: on the pause card they're a bit bigger. */
  private get unit(): number {
    const { w, h, scale } = this.box!;
    return (this.card ? Math.min(1.6, Math.max(1, Math.max(w, h) / 380)) : 1) / scale;
  }

  private drawBase(src: MinimapSource): void {
    const ctx = this.ctx(this.base, this.baseScale, { x: 0, y: 0 });
    if (!ctx || !this.box) return;
    const { map, grid } = src;
    const u = this.unit;
    ctx.clearRect(0, 0, map.width, map.height);
    ctx.fillStyle = '#07090c';
    ctx.fillRect(0, 0, map.width, map.height);
    // Seen terrain, clipped to the revealed cells.
    const cs = grid.cellSize;
    const runs = revealedRuns(grid);
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < runs.length; i += 3) {
      ctx.rect(runs[i]! * cs, runs[i + 1]! * cs, runs[i + 2]! * cs, cs);
    }
    ctx.clip();
    ctx.fillStyle = '#2c3829';
    ctx.fillRect(0, 0, map.width, map.height);
    ctx.fillStyle = '#2f6390';
    for (const r of map.water) ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#0d1012'; // (PHASE13-d) outside the level
    for (const r of map.bounds ?? []) ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#8a949f';
    for (const r of map.walls) ctx.fillRect(r.x, r.y, Math.max(r.w, u), Math.max(r.h, u));
    ctx.fillStyle = '#a8916a'; // (07-c) partial cover
    for (const { rect: r } of map.cover ?? []) {
      ctx.fillRect(r.x, r.y, Math.max(r.w, u), Math.max(r.h, u));
    }
    for (const { kind, rect } of map.concealment ?? []) {
      ctx.fillStyle = kind === 'outcrop' ? '#828176' : kind === 'bush' ? '#526e3b' : '#76553c';
      ctx.fillRect(rect.x, rect.y, Math.max(rect.w, u), Math.max(rect.h, u));
    }
    ctx.restore();

    const k = (this.known = src.known());
    ctx.lineWidth = 1.5 * u;
    for (const t of k.threats) {
      if (t.kind === 'traffic') {
        ctx.strokeStyle = 'rgba(255, 174, 66, .7)';
        ctx.beginPath();
        ctx.moveTo(t.x, t.y);
        ctx.lineTo(t.x2, t.y2);
        ctx.stroke();
      } else if (t.kind === 'mine' && !t.destroyed) {
        ctx.fillStyle = '#ff8a3d';
        ctx.fillRect(t.x - u, t.y - u, 2 * u, 2 * u);
      } else if (t.kind === 'gate') {
        ctx.fillStyle = '#ffae42';
        ctx.fillRect(t.rect.x, t.rect.y, Math.max(t.rect.w, 2 * u), Math.max(t.rect.h, 2 * u));
      }
    }
    for (const s of k.spawns) {
      ctx.fillStyle = s.open ? '#4fd1ff' : '#6f7b88';
      ctx.fillRect(s.x - 3 * u, s.y - 3 * u, 6 * u, 6 * u);
    }
    for (const o of k.objectives) {
      ctx.strokeStyle = o.done ? '#5ee38a' : '#ffd34d';
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.arc(o.x, o.y, 4.5 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillRect(o.x - 1.2 * u, o.y - 1.2 * u, 2.4 * u, 2.4 * u);
    }
  }

  private drawTop(
    src: MinimapSource,
    view: WorldView,
    cam: { x: number; y: number; width: number; height: number } | null,
  ): void {
    if (!this.box) return;
    const ctx = this.ctx(this.top, this.box.scale * this.dpr, this.win);
    if (!ctx) return;
    const u = this.unit;
    ctx.clearRect(this.win.x, this.win.y, this.win.w, this.win.h);
    const live = view.soldiers.find((s) => s.alive && s.id === src.liveId);
    this.drawForecast(ctx, src, view, live ?? null, u);
    // Turrets as the battle has them now (destroyed this attempt shows at once), if seen.
    for (const t of view.turrets) {
      if (!src.grid.isRevealedAt(t.x, t.y)) continue;
      if (roofAt(src.map, t) && !(live && clearSight(live, t, src.map.walls))) continue;
      ctx.fillStyle = t.state === 'destroyed' ? '#59626c' : '#ff4d5e';
      ctx.fillRect(t.x - 2.5 * u, t.y - 2.5 * u, 5 * u, 5 * u);
    }
    const scouts = viewScouts(view.soldiers); // (PHASE24, [D182])
    const atmo = { map: src.map, tick: view.tick, fire: fireScape(view.fire) };
    // Eyes: you and every living ally. Enemies show only while one of them sees it, then fade.
    const eyes = view.soldiers.filter((s) => s.alive && s.role !== 'enemy');
    const range = src.enemySight?.range ?? Infinity;
    const sightings = this.sightings;
    sightings?.advance(view.tick);
    for (const s of view.soldiers) {
      const kind = dotKind(s, src.liveId);
      if (!kind) continue;
      if (kind === 'live') continue;
      let alpha = 1;
      if (kind === 'enemy') {
        const known = src.inSight?.(s.id) ?? null;
        const seen =
          known ??
          eyes.some(
            (e) =>
              (e.x - s.x) ** 2 + (e.y - s.y) ** 2 <= range * range &&
              clearSight(e, s, src.map.walls) &&
              sideVisibility(
                e,
                scouts,
                s,
                s.visibility,
                src.map.concealment,
                view.smoke,
                view.sight,
                atmo,
              ) >= 0.5,
          );
        if (seen) sightings?.see(s.id, view.tick);
        alpha = sightings ? sightings.alpha(s.id, view.tick) : seen ? 1 : 0;
        if (alpha <= 0) continue;
      } else if (!live && roofAt(src.map, s)) continue;
      ctx.globalAlpha = alpha;
      drawMark(ctx, kind, s, u);
    }
    ctx.globalAlpha = 1;
    if (cam) {
      ctx.strokeStyle = 'rgba(255, 255, 255, .8)';
      ctx.lineWidth = 1 * u;
      ctx.strokeRect(cam.x, cam.y, cam.width, cam.height);
    }
    // Which way the objectives off the edge are.
    for (const o of this.known?.objectives ?? []) {
      const a = o.done ? null : edgeArrow(this.win, o, 7 * u);
      if (!a) continue;
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.angle);
      ctx.fillStyle = '#ffd34d';
      ctx.strokeStyle = '#1a1406';
      ctx.lineWidth = u;
      ctx.beginPath();
      ctx.moveTo(5 * u, 0);
      ctx.lineTo(-3 * u, -4 * u);
      ctx.lineTo(-3 * u, 4 * u);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    if (live) {
      const st = DOT_STYLE.live;
      ctx.fillStyle = st.fill;
      ctx.strokeStyle = '#1a1406';
      ctx.lineWidth = 1 * u;
      ctx.beginPath();
      ctx.arc(live.x, live.y, st.r * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  /** ([D267]) Faint dotted lines: where echoes go next, and how their lanes end. */
  private drawForecast(
    ctx: CanvasRenderingContext2D,
    src: MinimapSource,
    view: WorldView,
    live: SoldierView | null,
    u: number,
  ): void {
    const ticks = secondsToTicks(this.settings.forecast);
    if (!src.forecast || ticks <= 0) return;
    const forecast = src.forecast();
    const L = FORECAST_LOOK;
    const movers = view.soldiers.filter(
      (s) =>
        !s.teammate && dotKind(s, src.liveId) === 'ally' && (live !== null || !roofAt(src.map, s)),
    );
    // The big maps have room for everyone's.
    const some = this.card || src.onLook ? movers : nearest(movers, live, L.maxLines);
    ctx.save();
    ctx.globalAlpha = L.mapAlpha;
    ctx.strokeStyle = DOT_STYLE.open.fill;
    ctx.lineWidth = L.mapWidth * u;
    for (const s of some) {
      const path = forecast.path(s.id, view.tick, s, ticks);
      if (!path) continue;
      ctx.setLineDash([L.mapDash * u, L.mapGap * u]);
      ctx.lineDashOffset = path.walked % ((L.mapDash + L.mapGap) * u);
      ctx.beginPath();
      path.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      if (!path.end) continue;
      ctx.setLineDash([1.2 * u, 1.2 * u]);
      ctx.lineDashOffset = 0;
      drawMark(ctx, path.end, path.points[path.points.length - 1]!, u);
    }
    ctx.restore();
  }
}

/** A filled dot, an outline (resumable) or an X (not). */
function drawMark(ctx: CanvasRenderingContext2D, kind: DotKind, at: Vec2, u: number): void {
  const st = DOT_STYLE[kind];
  const r = st.r * u;
  if (kind !== 'open' && kind !== 'dead') {
    ctx.fillStyle = st.fill;
    ctx.fillRect(at.x - r, at.y - r, 2 * r, 2 * r);
    return;
  }
  ctx.strokeStyle = st.fill;
  ctx.lineWidth = 1.3 * u;
  ctx.beginPath();
  if (kind === 'open') ctx.rect(at.x - r, at.y - r, 2 * r, 2 * r);
  else {
    ctx.moveTo(at.x - r, at.y - r);
    ctx.lineTo(at.x + r, at.y + r);
    ctx.moveTo(at.x + r, at.y - r);
    ctx.lineTo(at.x - r, at.y + r);
  }
  ctx.stroke();
}
