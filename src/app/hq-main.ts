/**
 * The HQ overview ([D255]): `/` with nothing else asked for. No Phaser. The title over a board of
 * the base's real maps (basic training, Mission Command, Records, the R&D Lab, the firing range,
 * [D256]), drawn like
 * the campaign map. Clicking an area shows what it is; its button flies into the area's own map
 * with the campaign's camera flight (`CampaignFlight`) and the page takes over in place. Leaving
 * it ("← HQ") flies back out.
 */
import { HQ_AREAS, HQ_BOARD, type HqArea, type HqRect } from '../content/hq-areas';
import { HQ_DOCS, type HqDocId } from '../content/hq';
import { BASIC_TRAINING } from '../content/maps/basic-training';
import { scenarioContent } from '../gen/scenario';
import { str } from '../content/strings';
import { CAMPAIGN_CAMERA, HQ_OVERVIEW } from '../content/tuning';
import type { MapDef } from '../sim/world/map';
import { el } from '../ui/dom';
import { assetUrl } from '../render/assets/asset-urls';
import { drawMapSketch } from '../ui/worldmap/map-draw';
import { BT_DONE_KEY, BT_SENT_KEY } from './basic-training';
import { areaUrl, hqAreaUrl } from './hq-url';
import { animate, CampaignFlight, type FlightTarget } from './campaign-flight';
import type { CampaignBattleFrame } from './campaign-frame';

/** Each area's map (the board draws them all). */
export function areaMap(area: HqArea): MapDef {
  return area.id === 'training'
    ? BASIC_TRAINING
    : scenarioContent(HQ_DOCS[area.id as HqDocId], `hq-${area.id}`, area.nameKey);
}

const CSS = `
.aoo-hq { position: fixed; inset: 0; background: #0d1014; color: #e7e9ec;
  font: 14px/1.4 system-ui, sans-serif; overflow: hidden; user-select: none; }
.aoo-hq .stage { position: absolute; inset: var(--hq-head) 0 0 0; overflow: auto;
  -webkit-overflow-scrolling: touch; }
.aoo-hq canvas.board { display: block; cursor: pointer; touch-action: pan-x pan-y; }
.aoo-hq { --hq-head: calc(64px + env(safe-area-inset-top)); }
.aoo-hq header.logo { position: absolute; left: 0; right: 0; top: 0; height: var(--hq-head);
  box-sizing: border-box; padding-top: env(safe-area-inset-top); display: flex;
  align-items: center; justify-content: center; background: #0d1014;
  border-bottom: 1px solid #262c33; }
.aoo-hq header.logo img { height: 52px; max-width: calc(100% - 24px); object-fit: contain; }
.aoo-hq .edge { position: absolute; top: 50%; transform: translateY(-50%); min-height: 44px;
  padding: 0 12px; border-radius: 8px; border: 1px solid #39414a; background: #0d1014e8;
  color: #e7e9ec; font: 800 13px system-ui, sans-serif; cursor: pointer; }
.aoo-hq .edge.left { left: 8px; } .aoo-hq .edge.right { right: 8px; }
.aoo-hq .info { position: absolute; right: 16px; bottom: 16px; width: min(320px, calc(100% - 32px));
  background: #161a1f; border: 1px solid #39414a; border-radius: 10px; padding: 14px 16px;
  box-shadow: 0 8px 30px #000a; box-sizing: border-box; }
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

/** The overview page's own URL (`dev` kept). */
function homeUrl(): string {
  const u = new URL(window.location.href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  u.hash = '';
  return u.toString();
}

/**
 * Board scale (CSS px per world unit) for a `w` × `h` screen: fill it, like the campaign map. The
 * board may run past one side (the page scrolls), but never more than `HQ_OVERVIEW.maxOverflow`
 * times the screen, so a phone shows most of the base at once.
 */
export function boardScale(w: number, h: number): number {
  const fitW = w / HQ_BOARD.w;
  const fitH = h / HQ_BOARD.h;
  const cover = Math.max(fitW, fitH);
  return Math.min(cover, Math.min(fitW, fitH) * HQ_OVERVIEW.maxOverflow);
}

/** Where `area`'s map lies on the board picture, for the campaign flight. */
export function flightTarget(area: HqArea, k: number): FlightTarget {
  const at = area.rect;
  const aim = area.aim;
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
    window.location.replace(areaUrl(training, window.location.href));
    return;
  }
  document.title = str('title.name');
  const style = el('style');
  style.textContent = CSS;
  const root = el('div', 'aoo-hq');
  const stage = el('div', 'stage');
  const canvas = el('canvas', 'board');
  stage.append(canvas);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', str('hq.tagline'));
  const terrain = el('canvas');
  // [D257] The logo above the board, its own thing (a placeholder plate until the real one).
  const title = el('header', 'logo');
  const logo = el('img');
  logo.src = assetUrl('hq_logo');
  logo.alt = str('title.name');
  title.append(logo);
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
  // Areas off the side of a phone's screen: a chip at that edge scrolls to them.
  const edges = (['left', 'right'] as const).map((side) => {
    const b = el('button', `edge ${side}`);
    b.type = 'button';
    b.hidden = true;
    return b;
  });
  root.append(stage, title, ...edges, list, info);
  host.append(style, root);

  const maps = new Map(HQ_AREAS.map((a) => [a.id, areaMap(a)]));
  let k = 1;
  let picked: HqArea | null = null;
  let hover: HqArea | null = null;

  function layout(): void {
    const first = !canvas.style.width;
    const centre = {
      x: (stage.scrollLeft + stage.clientWidth / 2) / Math.max(k, 1e-9),
      y: (stage.scrollTop + stage.clientHeight / 2) / Math.max(k, 1e-9),
    };
    k = boardScale(stage.clientWidth, stage.clientHeight);
    const w = HQ_BOARD.w * k;
    const h = HQ_BOARD.h * k;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    // Centred when it fits; otherwise start on the middle of the base and keep the view on resize.
    canvas.style.margin = `${Math.max(0, (stage.clientHeight - h) / 2)}px ${Math.max(0, (stage.clientWidth - w) / 2)}px`;
    const at = first ? { x: HQ_BOARD.w / 2, y: HQ_BOARD.h / 2 } : centre;
    stage.scrollLeft = at.x * k - stage.clientWidth / 2;
    stage.scrollTop = at.y * k - stage.clientHeight / 2;
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const c of [canvas, terrain]) {
      c.width = Math.ceil(w * dpr);
      c.height = Math.ceil(h * dpr);
    }
    const t = terrain.getContext('2d')!;
    t.setTransform(dpr, 0, 0, dpr, 0, 0);
    t.fillStyle = '#1a2117';
    t.fillRect(0, 0, w, h);
    for (const area of HQ_AREAS) {
      t.save();
      t.translate(area.rect.x * k, area.rect.y * k);
      drawMapSketch(t, maps.get(area.id)!, k);
      t.restore();
    }
    paint();
    updateEdges();
  }

  /** Show a chip at each edge for the nearest area hidden past it. */
  function updateEdges(): void {
    const left = stage.scrollLeft / k;
    const right = (stage.scrollLeft + stage.clientWidth) / k;
    const [lb, rb] = edges as [HTMLButtonElement, HTMLButtonElement];
    const off = (side: 'left' | 'right') =>
      HQ_AREAS.filter((a) =>
        side === 'left' ? a.rect.x + a.rect.w / 2 < left : a.rect.x + a.rect.w / 2 > right,
      ).sort((a, b) => (side === 'left' ? b.rect.x - a.rect.x : a.rect.x - b.rect.x))[0];
    for (const [b, side] of [
      [lb, 'left'],
      [rb, 'right'],
    ] as const) {
      const area = off(side);
      b.hidden = !area;
      if (!area) continue;
      b.textContent =
        side === 'left'
          ? `◀ ${area.icon} ${str(area.shortKey)}`
          : `${area.icon} ${str(area.shortKey)} ▶`;
      b.onclick = () => {
        stage.scrollTo({
          left: (area.rect.x + area.rect.w / 2) * k - stage.clientWidth / 2,
          behavior: 'smooth',
        });
        pick(area);
      };
    }
  }
  stage.addEventListener('scroll', updateEdges, { passive: true });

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
    // Small chips like the campaign's level tags: one short word, the map shows through.
    const size = 13;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    for (const area of HQ_AREAS) {
      const cx = (area.rect.x + area.rect.w / 2) * k;
      const cy = (area.rect.y + area.rect.h / 2) * k;
      const label = `${area.icon} ${str(area.shortKey)}`;
      const w = ctx.measureText(label).width + 14;
      ctx.fillStyle = area === picked ? '#ffd34d' : '#0d1014e8';
      ctx.fillRect(cx - w / 2, cy - 12, w, 24);
      ctx.fillStyle = area === picked ? '#111' : '#e7e9ec';
      ctx.fillText(label, cx, cy + 1);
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

  /**
   * Opens `area`. `walkedFrom`: arriving on foot from a crossing at that board point, so the page
   * starts there and replaces the area you left in the history (Back still goes to the board).
   */
  function enter(area: HqArea, flyIn: boolean, walkedFrom?: { x: number; y: number }): void {
    if (frame) return;
    info.hidden = true;
    const target = flightTarget(area, k);
    const url = walkedFrom
      ? hqAreaUrl(area, walkedFrom, window.location.href, true)
      : areaUrl(area, window.location.href, true);
    if (walkedFrom) history.replaceState({ hq: area.id }, '', url);
    else if (flyIn) history.pushState({ hq: area.id }, '', url);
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
      walkTo: (areaId, crossing, projection) => {
        const next = HQ_AREAS.find((a) => a.id === areaId);
        if (!next || returning || frame !== page) return;
        returning = true;
        page.inert = true;
        void (async () => {
          // A short hop: out of this area far enough to see the next, then into it.
          if (projection) {
            flight?.remove();
            flight = new CampaignFlight(board(), host);
            flight.register(projection);
            await flight.move(flightTarget(area, k), page, false);
          }
          if (frame !== page) return;
          cleanup();
          picked = null;
          enter(next, true, crossing);
        })();
      },
      returnToMap: (projection) => {
        if (returning || frame !== page) return;
        returning = true;
        page.inert = true;
        void (async () => {
          const back = flightTarget(area, k);
          if (projection) {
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
