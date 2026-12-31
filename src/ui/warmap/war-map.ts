/**
 * The campaign map: a pin per battle, and the skirmishes beneath. Pick one, see what it is, go.
 * Opens over the HQ and as a page of its own after a battle.
 */
import coast from '../../content/coasts/normandy.json';
import { project } from '../../content/coasts/projection';
import type { CampaignDef } from '../../content/campaigns';
import { str } from '../../content/strings';
import { el, injectStyle } from '../dom';
import { fitBox, type MissionEntry, type WarMapModel } from './war-map-model';

const TYPED = `"Courier New", Courier, monospace`;

const CSS = `
.aoo-war { position: fixed; inset: 0; z-index: 60; display: flex; background: #14110e; color: #2b2418;
  font-family: ${TYPED}; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.aoo-war button { font: 700 16px ${TYPED}; color: inherit; cursor: pointer; min-height: 44px; border-radius: 6px; }
.aoo-war button:focus-visible { outline: 3px solid #1f4fa3; outline-offset: 2px; }
.aoo-war .chart { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: #a9bfc0; }
.aoo-war .chart svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-war .chart path { fill: #e6dcc0; stroke: #6d5a38; stroke-width: 1.5; vector-effect: non-scaling-stroke; }
.aoo-war .place { position: absolute; transform: translate(-50%, -50%); font-size: 13px; color: #6d5a38;
  white-space: nowrap; pointer-events: none; }
.aoo-war .place.sea { color: #456264; font-style: italic; font-size: 16px; letter-spacing: .12em; }
.aoo-war .back { position: absolute; top: max(10px, env(safe-area-inset-top)); left: max(10px, env(safe-area-inset-left));
  border: 0; background: #2b2418; color: #f3ecd8; padding: 0 14px; }
.aoo-war .chart button.pin { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; padding: 0; border: 0;
  background: none; }
.aoo-war .pin i { position: absolute; inset: 9px; border-radius: 50%; background: #b3261e; border: 3px solid #fff;
  box-sizing: border-box; box-shadow: 0 2px 5px rgba(0,0,0,.5); display: grid; place-items: center; color: #fff;
  font: 700 14px/1 system-ui, sans-serif; }
.aoo-war .pin.won i { background: #20682c; }
.aoo-war .pin.on { z-index: 1; }
.aoo-war .pin.on i { inset: 4px; border-color: #ffd34d; }
.aoo-war .pin span { position: absolute; left: 50%; transform: translateX(-50%); padding: 2px 6px; border-radius: 3px;
  background: rgba(251,248,239,.92); font-size: 14px; white-space: nowrap; }
.aoo-war .pin.above span { bottom: 100%; }
.aoo-war .pin.below span { top: 100%; }
.aoo-war .pin.on span { background: #2b2418; color: #ffd34d; }
.aoo-war .orders { flex: 0 0 min(340px, 42%); box-sizing: border-box; overflow: auto; background: #f3ecd8;
  display: flex; flex-direction: column; gap: 10px;
  padding: 16px max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) 16px; }
.aoo-war h1 { margin: 0; font-size: 15px; color: #6d5a38; text-transform: uppercase; letter-spacing: .08em; }
.aoo-war h2 { margin: 0; font-size: 26px; line-height: 1.05; text-transform: uppercase; }
.aoo-war p { margin: 0; font-size: 15px; font-weight: 700; }
.aoo-war p.best { color: #20682c; }
.aoo-war .go { display: flex; gap: 8px; }
.aoo-war .go button { flex: 1; border: 2px solid #2b2418; background: none; }
.aoo-war .go button.main { flex: 2; min-height: 52px; font-size: 20px; border-color: #b3261e; background: #b3261e; color: #fff; }
.aoo-war h3 { margin: auto 0 0; padding-top: 8px; font-size: 14px; color: #6d5a38; text-transform: uppercase; }
.aoo-war .skirmishes { display: flex; flex-wrap: wrap; gap: 8px; }
.aoo-war .skirmishes button { border: 2px solid #b8965a; background: none; padding: 0 10px; font-size: 15px; }
.aoo-war .skirmishes button.on { background: #2b2418; border-color: #2b2418; color: #ffd34d; }
@media (orientation: portrait) {
  .aoo-war { flex-direction: column; }
  .aoo-war .orders { flex: 0 0 auto; max-height: 60%; padding-left: 16px; }
}
@media (max-height: 480px) {
  .aoo-war .orders { gap: 6px; padding-top: 10px; }
  .aoo-war h2 { font-size: 21px; }
}
`;

export interface WarMapOptions {
  campaign: CampaignDef;
  model: WarMapModel;
  backLabel: string;
  onBack(): void;
  /** `fresh`: from the start, dropping any saved run. The map stays open; close it if you stay. */
  onPlay(mission: { id: string; name: string }, fresh: boolean): void;
  /** A mission on a new random map. */
  onRandom(): void;
}

/** Opens the map over `host`. Returns a function that closes it. */
export function openWarMap(host: HTMLElement, opts: WarMapOptions): () => void {
  injectStyle('aoo-war-css', CSS);
  const { campaign, model } = opts;
  const entries: MissionEntry[] = [...model.pins, ...model.skirmishes];
  let picked = entries.find((e) => e.id === model.first)!;

  const root = el('div', 'aoo-war');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', str(campaign.nameKey));

  const chart = el('div', 'chart');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const land = document.createElementNS(NS, 'path');
  land.setAttribute('d', coast.path);
  svg.append(land);
  chart.append(svg);
  /** Everything that sits on the map at a fixed size: where it belongs, in map units. */
  const placed: { e: HTMLElement; x: number; y: number }[] = [];
  for (const p of campaign.places) {
    const e = el('span', p.sea ? 'place sea' : 'place', str(p.nameKey));
    placed.push({ e, ...project(...p.at) });
  }

  const buttons = new Map<string, HTMLButtonElement>();
  const pickButton = (m: MissionEntry, className = '') => {
    const b = el('button', className);
    b.type = 'button';
    b.onclick = () => {
      picked = m;
      render();
    };
    buttons.set(m.id, b);
    return b;
  };
  for (const p of model.pins) {
    const b = pickButton(p, `pin ${p.label}${p.best ? ' won' : ''}`);
    b.append(el('i', '', p.best ? '✓' : ''), el('span', '', p.name));
    placed.push({ e: b, ...project(...p.at) });
  }
  const back = el('button', 'back', opts.backLabel);
  back.type = 'button';
  back.onclick = opts.onBack;
  chart.append(...placed.map((p) => p.e), back);

  const orders = el('div', 'orders');
  const details = el('div');
  details.style.cssText = 'display:contents';
  const skirmishes = el('div', 'skirmishes');
  for (const s of model.skirmishes) {
    const b = pickButton(s);
    b.textContent = s.best ? `${s.name} ✓` : s.name;
    skirmishes.append(b);
  }
  const random = el('button', '', str('hub.btn.random'));
  random.type = 'button';
  random.onclick = opts.onRandom;
  skirmishes.append(random);
  orders.append(
    el('h1', '', str(campaign.nameKey)),
    details,
    el('h3', '', str('warmap.skirmishes')),
    skirmishes,
  );
  root.append(chart, orders);

  function render(): void {
    for (const [id, b] of buttons) {
      b.classList.toggle('on', id === picked.id);
      b.setAttribute('aria-pressed', String(id === picked.id));
    }
    const m = picked;
    const go = el('div', 'go');
    const action = (label: string, className: string, run: () => void) => {
      const b = el('button', className, label);
      b.type = 'button';
      b.onclick = run;
      go.append(b);
    };
    if (m.running) {
      action(str('title.continue'), 'main', () => opts.onPlay(m, false));
      action(str('hub.btn.startOver'), '', () => {
        if (window.confirm(str('hub.newMissionConfirm', { mission: m.name }))) opts.onPlay(m, true);
      });
    } else action(str('title.deploy'), 'main', () => opts.onPlay(m, true));
    details.replaceChildren(
      el('h2', '', m.name),
      ...(m.date ? [el('p', '', m.date)] : []),
      ...(m.best ? [el('p', 'best', str('warmap.best', { time: m.best }))] : []),
      go,
    );
  }

  const layout = () => {
    const w = chart.clientWidth;
    const h = chart.clientHeight;
    if (!w || !h) return;
    const [west, south, east, north] = campaign.view;
    const a = project(west, north);
    const b = project(east, south);
    const box = fitBox({ x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }, w / h);
    svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    for (const p of placed) {
      p.e.style.left = `${((p.x - box.x) / box.w) * w}px`;
      p.e.style.top = `${((p.y - box.y) / box.h) * h}px`;
    }
  };
  // Also when the panel beside it grows or shrinks.
  const resized = new ResizeObserver(layout);

  // The HQ underneath mustn't hear any of it.
  for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchmove', 'touchend'] as const)
    root.addEventListener(type, (e) => e.stopPropagation());
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') opts.onBack();
  };
  window.addEventListener('keydown', onKey, true);
  host.append(root);
  render();
  resized.observe(chart);
  layout();
  return () => {
    window.removeEventListener('keydown', onKey, true);
    resized.disconnect();
    root.remove();
  };
}
