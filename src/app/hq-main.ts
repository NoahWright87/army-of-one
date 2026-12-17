/**
 * The HQ overview ([D210]): `/` with nothing else asked for. No Phaser. The title over a board of
 * the base's real maps (basic training, the HQ with its firing range, the workshop), drawn like
 * the campaign map. Clicking an area shows what it is; its button flies into the area's own map
 * with the campaign's camera flight (`CampaignFlight`) and the page takes over in place. Leaving
 * it ("← HQ") flies back out.
 */
import {
  HQ_AREAS,
  HQ_BOARD,
  HQ_CAMERA,
  HQ_MAPS,
  type HqArea,
  type HqMapId,
  type HqRect,
} from '../content/hq-areas';
import { HUB_MAP } from '../content/hub';
import { BASIC_TRAINING } from '../content/maps/basic-training';
import { str } from '../content/strings';
import { CAMPAIGN_CAMERA } from '../content/tuning';
import type { MapDef } from '../sim/world/map';
import { el } from '../ui/dom';
import { drawMapSketch } from '../ui/worldmap/map-draw';
import { BT_DONE_KEY, BT_SENT_KEY } from './basic-training';
import { animate, CampaignFlight, type FlightTarget } from './campaign-flight';
import type { CampaignBattleFrame } from './campaign-frame';

const MAPS: Record<HqMapId, MapDef> = { training: BASIC_TRAINING, hub: HUB_MAP };

const CSS = `
.aoo-hq { position: fixed; inset: 0; background: #0d1014; color: #e7e9ec;
  font: 14px/1.4 system-ui, sans-serif; overflow: hidden; user-select: none; }
.aoo-hq canvas.board { position: absolute; cursor: pointer; touch-action: manipulation; }
.aoo-hq .title { position: absolute; left: 0; right: 0; top: 12px; text-align: center; pointer-events: none; }
.aoo-hq .title h1 { margin: 0; font-size: clamp(28px, 6vw, 52px); color: #ffd34d; letter-spacing: .08em;
  text-transform: uppercase; text-shadow: 0 3px 0 #0008; }
.aoo-hq .title p { margin: 0; color: #b9c0c7; }
.aoo-hq .info { position: absolute; right: 16px; bottom: 16px; width: min(320px, calc(100% - 32px));
  background: #161a1f; border: 1px solid #39414a; border-radius: 10px; padding: 14px 16px;
  box-shadow: 0 8px 30px #000a; }
.aoo-hq .info h2 { margin: 0 0 6px; font-size: 20px; color: #ffd34d; }
.aoo-hq .info p { margin: 0 0 12px; }
.aoo-hq .info .row { display: flex; gap: 8px; }
.aoo-hq .info button { min-height: 44px; padding: 0 16px; border-radius: 6px; border: 1px solid #39414a;
  background: #20262d; color: #e7e9ec; font: inherit; cursor: pointer; }
.aoo-hq .info button.go { flex: 1; background: #ffd34d; color: #111; border-color: #ffd34d; font-weight: 800; }
`;

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** (PHASE18) The very first visit goes straight to basic training. */
function firstVisit(): boolean {
  const s = store();
  if (!s) return false;
  if (s.getItem(BT_DONE_KEY) === '1' || s.getItem(BT_SENT_KEY) === '1') return false;
  s.setItem(BT_SENT_KEY, '1');
  return true;
}

/** The page an area opens (`dev` kept); `framed` marks it as shown inside the overview. */
export function areaUrl(area: HqArea, href = window.location.href, framed = false): string {
  const u = new URL(href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  for (const [k, v] of Object.entries(area.query)) u.searchParams.set(k, v);
  if (framed) u.searchParams.set('from', 'hq');
  u.hash = '';
  return u.toString();
}

/** The overview page's own URL (`dev` kept). */
function homeUrl(): string {
  const u = new URL(window.location.href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  u.hash = '';
  return u.toString();
}

/** Board scale (CSS px per world unit) that fits the board into `w` × `h`. */
export function boardScale(w: number, h: number): number {
  return Math.min(w / HQ_BOARD.w, h / HQ_BOARD.h);
}

/** Where `area`'s map lies on the board picture, for the campaign flight. */
export function flightTarget(area: HqArea, k: number): FlightTarget | null {
  if (!area.map) return null;
  const at = HQ_MAPS[area.map];
  const aim = area.aim ?? { x: at.w / 2, y: at.h / 2 };
  return {
    originX: at.x * k,
    originY: at.y * k,
    worldPerPx: 1 / k,
    estimateX: (at.x + aim.x) * k,
    estimateY: (at.y + aim.y) * k,
  };
}

export function areaAt(x: number, y: number): HqArea | undefined {
  // Smallest first, so an area inside another wins.
  return [...HQ_AREAS]
    .sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)
    .find(
      (a) => x >= a.rect.x && y >= a.rect.y && x < a.rect.x + a.rect.w && y < a.rect.y + a.rect.h,
    );
}

export function startHqOverview(host: HTMLElement): void {
  const training = HQ_AREAS.find((a) => a.id === 'training');
  if (training && firstVisit()) {
    window.location.replace(areaUrl(training));
    return;
  }
  document.title = str('title.name');
  const style = el('style');
  style.textContent = CSS;
  const root = el('div', 'aoo-hq');
  const canvas = el('canvas', 'board');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', str('hq.tagline'));
  const terrain = el('canvas');
  const title = el('div', 'title');
  title.append(el('h1', undefined, str('title.name')), el('p', undefined, str('hq.tagline')));
  const info = el('div', 'info');
  info.hidden = true;
  // Keyboard and screen readers: one button per area (visually hidden, over the board).
  const list = el('div');
  list.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)';
  for (const area of HQ_AREAS) {
    const b = el('button', undefined, str(area.nameKey));
    b.type = 'button';
    b.addEventListener('click', () => pick(area));
    list.append(b);
  }
  root.append(canvas, title, list, info);
  host.append(style, root);

  let k = 1;
  let picked: HqArea | null = null;
  let hover: HqArea | null = null;

  function layout(): void {
    const top = Math.min(110, innerHeight * 0.16);
    const side = innerWidth >= 900 ? 360 : 16; // room for the info card beside the board
    const bottom = innerWidth >= 900 ? 16 : 200;
    k = boardScale(innerWidth - side - 16, innerHeight - top - bottom);
    const w = HQ_BOARD.w * k;
    const h = HQ_BOARD.h * k;
    canvas.style.left = `${Math.round((innerWidth - side + 16 - w) / 2)}px`;
    canvas.style.top = `${Math.round(top + (innerHeight - top - bottom - h) / 2)}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [canvas, terrain]) {
      c.width = Math.ceil(w * dpr);
      c.height = Math.ceil(h * dpr);
    }
    const t = terrain.getContext('2d')!;
    t.setTransform(dpr, 0, 0, dpr, 0, 0);
    t.fillStyle = '#1a2117';
    t.fillRect(0, 0, w, h);
    // A road between the maps (placeholder art).
    const hub = HQ_MAPS.hub;
    t.fillStyle = '#4a4740';
    t.fillRect(
      HQ_MAPS.training.w * k,
      (hub.y + 600) * k,
      (hub.x - HQ_MAPS.training.w) * k,
      160 * k,
    );
    for (const id of Object.keys(HQ_MAPS) as HqMapId[]) {
      const at = HQ_MAPS[id];
      t.save();
      t.translate(at.x * k, at.y * k);
      drawMapSketch(t, MAPS[id], k);
      t.restore();
    }
    const ws = HQ_AREAS.find((a) => a.id === 'workshop');
    if (ws) {
      const r = ws.rect;
      t.fillStyle = '#3a4350';
      t.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
      t.fillStyle = '#1d2024';
      t.fillRect(r.x * k, r.y * k, r.w * k, 60 * k);
    }
    paint();
  }

  /** The board: the terrain, each area's outline and name; the picked one glows. */
  function paint(): void {
    const ctx = canvas.getContext('2d')!;
    const dpr = canvas.width / (HQ_BOARD.w * k);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(terrain, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const box = (r: HqRect) => [r.x * k, r.y * k, r.w * k, r.h * k] as const;
    for (const area of HQ_AREAS) {
      const on = area === picked;
      ctx.fillStyle = on
        ? 'rgba(255,211,77,0.16)'
        : area === hover
          ? 'rgba(255,255,255,0.08)'
          : 'rgba(0,0,0,0)';
      ctx.fillRect(...box(area.rect));
      ctx.strokeStyle = on ? '#ffd34d' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = on ? 4 : 2;
      ctx.setLineDash(on ? [] : [8, 6]);
      ctx.strokeRect(...box(area.rect));
    }
    ctx.setLineDash([]);
    const size = Math.max(13, Math.min(22, 520 * k));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const area of HQ_AREAS) {
      const cx = (area.rect.x + area.rect.w / 2) * k;
      const cy = (area.rect.y + area.rect.h / 2) * k;
      const label = `${area.icon} ${str(area.nameKey).toUpperCase()}`;
      ctx.font = `800 ${size}px system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 16;
      ctx.fillStyle = area === picked ? '#ffd34d' : 'rgba(13,16,20,0.82)';
      ctx.fillRect(cx - w / 2, cy - size * 0.8, w, size * 1.6);
      ctx.fillStyle = area === picked ? '#111' : '#fff';
      ctx.fillText(label, cx, cy);
    }
  }

  const toBoard = (e: PointerEvent | MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return areaAt((e.clientX - r.left) / k, (e.clientY - r.top) / k);
  };
  canvas.addEventListener('click', (e) => {
    const area = toBoard(e);
    if (area) pick(area);
  });
  canvas.addEventListener('pointermove', (e) => {
    const area = toBoard(e) ?? null;
    if (area === hover) return;
    hover = area;
    paint();
  });
  layout();
  addEventListener('resize', layout);

  let frame: CampaignBattleFrame | null = null;
  function pick(area: HqArea): void {
    if (frame) return;
    picked = area;
    paint();
    info.replaceChildren();
    info.append(el('h2', undefined, `${area.icon} ${str(area.nameKey)}`));
    info.append(el('p', undefined, str(area.infoKey)));
    const row = el('div', 'row');
    const go = el('button', 'go', str(area.goKey));
    go.type = 'button';
    go.addEventListener('click', () => enter(area, true));
    const close = el('button', undefined, str('hq.close'));
    close.type = 'button';
    close.addEventListener('click', () => {
      info.hidden = true;
      picked = null;
      paint();
    });
    row.append(go, close);
    info.append(row);
    info.hidden = false;
    go.focus();
  }

  /** The board as the flight sees it: the picture without the outlines, and with them. */
  function board() {
    const copy = (source: HTMLCanvasElement) => {
      const image = el('canvas');
      image.width = source.width;
      image.height = source.height;
      image.getContext('2d')!.drawImage(source, 0, 0);
      return image;
    };
    return {
      terrain: copy(terrain),
      annotated: copy(canvas),
      rect: canvas.getBoundingClientRect(),
    };
  }

  /** A page with no map (the workshop): zoom onto its plot, then go. */
  async function zoomAway(area: HqArea): Promise<void> {
    const r = canvas.getBoundingClientRect();
    const cx = r.left + (area.rect.x + area.rect.w / 2) * k;
    const cy = r.top + (area.rect.y + area.rect.h / 2) * k;
    const s = Math.min(innerWidth / (area.rect.w * k), innerHeight / (area.rect.h * k));
    canvas.style.transformOrigin = `${cx - r.left}px ${cy - r.top}px`;
    await animate(
      canvas,
      [
        { transform: 'translate(0px,0px) scale(1)', opacity: '1' },
        {
          transform: `translate(${innerWidth / 2 - cx}px,${innerHeight / 2 - cy}px) scale(${s})`,
          opacity: '0',
        },
      ],
      HQ_CAMERA.zoomMs,
    );
    window.location.assign(areaUrl(area));
  }

  function enter(area: HqArea, flyIn: boolean): void {
    if (frame) return;
    info.hidden = true;
    const target = flightTarget(area, k);
    if (!target) {
      void zoomAway(area);
      return;
    }
    const url = areaUrl(area, window.location.href, true);
    if (flyIn) history.pushState({ hq: area.id }, '', url);
    const page = document.createElement('iframe') as CampaignBattleFrame;
    page.title = str(area.nameKey);
    page.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;z-index:21;border:0;opacity:0';
    page.inert = true;
    frame = page;
    let flight: CampaignFlight | null = flyIn ? new CampaignFlight(board(), host) : null;
    const arrival = flight?.move(target, page, true);
    let entered = false;
    let returning = false;
    const cleanup = () => {
      if (frame !== page) return;
      window.removeEventListener('popstate', cleanup);
      flight?.remove();
      flight = null;
      page.remove();
      frame = null;
      picked = area;
      paint();
      document.title = str('title.name');
    };
    page.campaign = {
      kind: 'hq',
      ready: (projection, resume) => {
        if (entered) return;
        entered = true;
        void (async () => {
          if (frame !== page || returning) return;
          if (flight && projection) {
            flight.register(projection);
            await arrival;
          } else {
            flight?.remove();
            flight = null;
            await animate(page, [{ opacity: 0 }, { opacity: 1 }], CAMPAIGN_CAMERA.blendMs);
          }
          if (frame !== page || returning) return;
          flight?.remove();
          flight = null;
          page.inert = false;
          page.contentWindow?.focus();
          resume();
        })();
      },
      returnToMap: (projection) => {
        if (returning || frame !== page) return;
        returning = true;
        page.inert = true;
        void (async () => {
          const back = flightTarget(area, k);
          if (projection && back) {
            flight?.remove();
            flight = new CampaignFlight(board(), host);
            flight.register(projection);
            await flight.move(back, page, false);
          } else {
            await animate(page, [{ opacity: 1 }, { opacity: 0 }], CAMPAIGN_CAMERA.blendMs);
          }
          if (frame !== page) return;
          cleanup();
          if (flyIn) history.back();
          else history.replaceState(null, '', homeUrl());
        })();
      },
      failed: () => {
        entered = true;
        flight?.remove();
        flight = null;
        page.style.opacity = '1';
        page.style.transform = '';
        page.style.maskImage = '';
        page.inert = false;
        page.contentWindow?.focus();
      },
    };
    page.src = url;
    host.append(page);
    window.addEventListener('popstate', cleanup);
  }

  // Back/forward onto an area's URL (or a reload of one): show it again without the flight.
  const reopen = () => {
    const params = new URLSearchParams(location.search);
    if (frame || params.get('from') !== 'hq') return;
    const area = HQ_AREAS.find(
      (a) =>
        Object.entries(a.query).every(([key, v]) => params.get(key) === v) &&
        (a.query.area ?? null) === params.get('area'),
    );
    if (area) enter(area, false);
  };
  window.addEventListener('popstate', reopen);
  reopen();

  (window as unknown as { __aoo?: unknown }).__aoo = {
    hq: { pick, enter: (a: HqArea) => enter(a, true), areas: HQ_AREAS },
  };
}
