/**
 * ([D268]) The briefing: a manila folder you leaf through before a historical mission, orders on
 * the left, pictures on the right (stacked on an upright phone). The last page has DEPLOY. Any
 * page is one tap away on the folder's tabs, so a second visit takes two taps.
 */
import type {
  BriefingDef,
  BriefingImage,
  BriefingMap,
  BriefingPicture,
} from '../../content/briefings';
import { str } from '../../content/strings';
import { BLOCK_TUNING } from '../../content/tuning';
import { briefingImageUrl } from '../../render/assets/asset-urls';
import type { MapDef } from '../../sim/world/map';
import { el, injectStyle } from '../dom';
import { drawMapSketch } from '../worldmap/map-draw';
import { fitShape, spreadLabels, swipeTurn } from './briefing-model';

const HAND = `"Permanent Marker", "Marker Felt", "Segoe Print", "Comic Sans MS", cursive`;
const TYPED = `"Courier New", Courier, monospace`;

const CSS = `
.aoo-brief { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center;
  padding: max(8px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left));
  box-sizing: border-box; background: radial-gradient(#3a3128, #14110e); color: #2b2418; font-family: ${TYPED};
  touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.aoo-brief .folder { position: relative; width: min(1080px, 100%); height: min(680px, 100%); box-sizing: border-box;
  display: flex; flex-direction: column; }
.aoo-brief .tabs { display: flex; gap: 4px; padding: 0 14px; flex: none; }
.aoo-brief .tabs button { min-width: 48px; height: 38px; border: 0; border-radius: 9px 9px 0 0; background: #b8965a;
  color: #4a3a1e; font: 700 17px ${TYPED}; cursor: pointer; }
.aoo-brief .tabs button.on { background: #dcbf86; color: #2b2418; }
.aoo-brief .tabs .name { margin-left: auto; align-self: center; color: #dcbf86; font-weight: 700; font-size: 15px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aoo-brief .open { flex: 1; min-height: 0; display: flex; gap: 14px; padding: 14px; box-sizing: border-box;
  border-radius: 6px 10px 10px 10px; box-shadow: 0 14px 40px rgba(0,0,0,.6);
  background: linear-gradient(90deg, #dcbf86 0 41.6%, #b08f55 42%, #dcbf86 42.6%); }
.aoo-brief .paper { flex: 0 0 41%; min-width: 0; display: flex; flex-direction: column; background: #f3ecd8;
  box-shadow: 0 2px 6px rgba(0,0,0,.35); padding: 16px 18px; box-sizing: border-box; }
.aoo-brief .text { flex: 1; min-height: 0; overflow: auto; }
.aoo-brief .date { font-size: 14px; display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.aoo-brief .stamp { color: #b3261e; border: 2px solid #b3261e; border-radius: 3px; padding: 1px 7px; font-weight: 700;
  text-transform: uppercase; transform: rotate(4deg); white-space: nowrap; opacity: .8; font-size: 13px; }
.aoo-brief h2 { font: 700 min(30px, 7.5vh) ${TYPED}; margin: min(14px, 2.5vh) 0; text-transform: uppercase; line-height: 1.05; }
.aoo-brief ul { margin: 0; padding: 0; list-style: none; }
.aoo-brief li { font-size: min(20px, 4.9vh); line-height: 1.25; font-weight: 700; margin: 0 0 min(14px, 2.6vh); padding-left: 1.1em; position: relative; }
.aoo-brief li::before { content: '–'; position: absolute; left: 0; }
.aoo-brief .nav { flex: none; display: flex; gap: 10px; padding-top: 8px; }
.aoo-brief .nav button { flex: 1; min-height: 48px; border: 2px solid #2b2418; border-radius: 6px; background: transparent;
  color: #2b2418; font: 700 18px ${TYPED}; cursor: pointer; }
.aoo-brief .nav button.go { background: #2b2418; color: #f3ecd8; flex: 2; }
.aoo-brief .nav button.deploy { background: #b3261e; border-color: #b3261e; color: #fff; letter-spacing: .08em; font-size: 22px; }
.aoo-brief .nav button[hidden] { display: none; }
.aoo-brief .pics { flex: 1; min-width: 0; min-height: 0; display: flex; gap: 12px; }
.aoo-brief figure { flex: 1; min-width: 0; min-height: 0; margin: 0; background: #fbf8ef; padding: 8px 8px 5px; box-sizing: border-box;
  display: flex; flex-direction: column; box-shadow: 0 3px 8px rgba(0,0,0,.4); transform: rotate(.6deg); }
.aoo-brief figure:nth-child(2) { transform: rotate(-.9deg); }
.aoo-brief figure .pic { flex: 1; min-height: 0; position: relative; overflow: hidden; background: #cfc6ae; }
.aoo-brief figure img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; -webkit-user-drag: none; pointer-events: none; }
.aoo-brief figure.photo img { filter: grayscale(1); }
.aoo-brief figcaption { flex: none; font-size: 13px; line-height: 1.25; padding-top: 5px; font-weight: 700; }
.aoo-brief .source { position: absolute; right: 0; bottom: 0; max-width: 100%; box-sizing: border-box; padding: 2px 6px;
  background: rgba(20,17,14,.72); color: #fff; font: 11px/1.3 system-ui, sans-serif; }
.aoo-brief .map .pic { background: #e6dcc0; }
.aoo-brief .map canvas { position: absolute; filter: sepia(.35) saturate(.75) brightness(1.35) contrast(.9); }
.aoo-brief .map svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-brief .map text { font: 400 15px ${HAND}; dominant-baseline: central; }
@media (orientation: portrait) {
  .aoo-brief .open { flex-direction: column; background: #dcbf86; padding: 10px; }
  .aoo-brief .paper { flex: 0 0 auto; max-height: 58%; padding: 12px 14px; order: 2; }
  .aoo-brief li { font-size: 17px; margin-bottom: 8px; }
  .aoo-brief h2 { font-size: 23px; margin: 8px 0; }
}
@media (max-height: 480px) {
  .aoo-brief .open { padding: 8px; gap: 10px; }
  .aoo-brief .paper { padding: 9px 12px; }
  .aoo-brief .tabs button { height: 32px; }
  .aoo-brief .nav button { min-height: 44px; }
}
`;

const TONE = { goal: '#1f4fa3', danger: '#b3261e', ours: '#20682c' } as const;

export interface BriefingOptions {
  /** Before the mission: DEPLOY on the last page. Reading it again (null): it just closes. */
  onDeploy: (() => void) | null;
}

export class BriefingScreen {
  private readonly root = el('div', 'aoo-brief');
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly text = el('div', 'text');
  private readonly pics = el('div', 'pics');
  private readonly back = el('button', '', str('brief.back'));
  private readonly next = el('button', 'go');
  private page = 0;
  private redraw: (() => void)[] = [];
  private from: { x: number; y: number } | null = null;

  constructor(
    parent: HTMLElement,
    private readonly def: BriefingDef,
    private readonly map: MapDef,
    private readonly opts: BriefingOptions,
  ) {
    injectStyle('aoo-brief-css', CSS);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', `${str('brief.open')}: ${str(def.name)}`);
    const folder = el('div', 'folder');
    const tabs = el('div', 'tabs');
    def.pages.forEach((_, i) => {
      const b = el('button', '', String(i + 1));
      b.setAttribute('aria-label', str('brief.page', { n: i + 1, total: def.pages.length }));
      b.onclick = () => this.show(i);
      this.tabs.push(b);
      tabs.append(b);
    });
    tabs.append(el('span', 'name', str(def.name)));
    const paper = el('div', 'paper');
    const nav = el('div', 'nav');
    this.back.onclick = () => this.show(this.page - 1);
    this.next.onclick = () => this.advance();
    nav.append(this.back, this.next);
    paper.append(this.text, nav);
    const open = el('div', 'open');
    open.append(paper, this.pics);
    folder.append(tabs, open);
    this.root.append(folder);
    // The battle underneath mustn't hear any of it.
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchmove', 'touchend'] as const)
      this.root.addEventListener(type, (e) => e.stopPropagation());
    this.root.addEventListener('pointerdown', (e) => (this.from = { x: e.clientX, y: e.clientY }));
    this.root.addEventListener('pointerup', (e) => {
      const turn = this.from ? swipeTurn(e.clientX - this.from.x, e.clientY - this.from.y) : 0;
      this.from = null;
      // A swipe past the last page doesn't deploy by accident.
      if (turn) this.show(this.page + turn);
    });
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', this.onResize);
    // Turning a page shouldn't show an empty frame first.
    for (const p of def.pages)
      for (const pic of p.pictures) if (pic.kind !== 'map') new Image().src = imageUrl(pic);
    parent.append(this.root);
    this.show(0);
  }

  close(): void {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.onResize);
    this.root.remove();
  }

  private readonly onResize = () => this.redraw.forEach((f) => f());

  private readonly onKey = (e: KeyboardEvent) => {
    e.stopImmediatePropagation();
    if (e.key === 'ArrowRight' || e.key === 'd') this.show(this.page + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'a') this.show(this.page - 1);
    else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) this.advance();
    else if (e.key === 'Escape' && !this.opts.onDeploy) this.close();
    else return;
    e.preventDefault();
  };

  private advance(): void {
    if (this.page < this.def.pages.length - 1) return this.show(this.page + 1);
    this.close();
    this.opts.onDeploy?.();
  }

  private show(i: number): void {
    const { pages } = this.def;
    if (i < 0 || i >= pages.length) return;
    this.page = i;
    const page = pages[i]!;
    this.tabs.forEach((t, k) => t.classList.toggle('on', k === i));
    const date = el('div', 'date');
    date.append(el('span', '', str(this.def.date)), el('span', 'stamp', str('brief.stamp')));
    const list = el('ul');
    for (const l of page.lines) list.append(el('li', '', str(l)));
    this.text.replaceChildren(date, el('h2', '', str(page.title)), list);
    this.text.scrollTop = 0;
    const last = i === pages.length - 1;
    this.back.hidden = i === 0;
    const deploy = last && !!this.opts.onDeploy;
    this.next.textContent = str(deploy ? 'brief.deploy' : last ? 'brief.close' : 'brief.next');
    this.next.classList.toggle('deploy', deploy);
    this.redraw = [];
    this.pics.replaceChildren(...page.pictures.map((p) => this.picture(p)));
    this.onResize();
  }

  private picture(p: BriefingPicture): HTMLElement {
    const fig = el('figure', p.kind);
    const pic = el('div', 'pic');
    const caption = el('figcaption', '', str(p.caption));
    if (p.kind === 'map') this.redraw.push(() => drawMap(pic, this.map, p));
    else {
      const img = el('img');
      img.src = imageUrl(p);
      img.alt = str(p.caption);
      img.draggable = false;
      if (p.focus) img.style.objectPosition = p.focus;
      pic.append(img);
      if (p.credit) pic.append(el('small', 'source', str('brief.source', { source: p.credit })));
    }
    fig.append(pic, caption);
    return fig;
  }
}

const imageUrl = (p: BriefingImage) => briefingImageUrl(p.file);

/** The mission's ground and buildings, with what we were told written on it. */
function drawMap(pic: HTMLElement, map: MapDef, def: BriefingMap): void {
  const w = pic.clientWidth;
  const h = pic.clientHeight;
  if (!w || !h) return;
  const cs = BLOCK_TUNING.cellSize;
  const [r0, r1] = def.rows;
  const high = (r1 - r0) * cs;
  const size = fitShape(map.width / high, w, h);
  const x0 = (w - size.w) / 2;
  const y0 = (h - size.h) / 2;
  const k = size.w / map.width;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const canvas = el('canvas');
  canvas.width = Math.round(size.w * dpr);
  canvas.height = Math.round(size.h * dpr);
  canvas.style.cssText = `left:${x0}px;top:${y0}px;width:${size.w}px;height:${size.h}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.translate(0, -r0 * cs * k);
  // Who is really there is for the player to find out.
  drawMapSketch(ctx, { ...map, squads: [], mines: [], capturePoints: [], spawnPoints: [] }, k);

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(NS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    if (text) e.textContent = text;
    svg.append(e);
    return e;
  };
  for (let i = 1; i < 4; i++) {
    const y = y0 + (size.h * i) / 4;
    add('line', { x1: x0, y1: y, x2: x0 + size.w, y2: y, stroke: '#2b2418', opacity: 0.25 });
  }
  pic.replaceChildren(canvas, svg);
  for (const side of ['left', 'right'] as const) {
    const notes = def.notes.filter((n) => n.side === side);
    const spots = notes.map((n) => ({
      x: x0 + n.at[0] * cs * k,
      y: y0 + (n.at[1] - r0) * cs * k,
    }));
    const ys = spreadLabels(
      spots.map((s) => s.y),
      26,
      h,
    );
    notes.forEach((n, i) => {
      const color = TONE[n.tone];
      const s = spots[i]!;
      const line = add('line', { stroke: color, 'stroke-width': 2 });
      add('ellipse', {
        cx: s.x,
        cy: s.y,
        rx: 13,
        ry: 10,
        fill: 'none',
        stroke: color,
        'stroke-width': 2.5,
        transform: `rotate(-12 ${s.x} ${s.y})`,
      });
      const tape = add('rect', { height: 22, fill: '#fbf8ef', opacity: 0.92, rx: 2 });
      const text = add('text', { y: ys[i]!, fill: color }, str(n.text)) as SVGTextElement;
      const tw = text.getComputedTextLength();
      const x = side === 'left' ? 9 : w - 9 - tw;
      text.setAttribute('x', String(x));
      tape.setAttribute('x', String(x - 5));
      tape.setAttribute('y', String(ys[i]! - 11));
      tape.setAttribute('width', String(tw + 10));
      // From the label's inner edge to the ring's.
      const from = side === 'left' ? x + tw + 5 : x - 5;
      const d = Math.hypot(s.x - from, s.y - ys[i]!) || 1;
      line.setAttribute('x1', String(from));
      line.setAttribute('y1', String(ys[i]!));
      line.setAttribute('x2', String(s.x - ((s.x - from) / d) * 12));
      line.setAttribute('y2', String(s.y - ((s.y - ys[i]!) / d) * 12));
    });
  }
}
