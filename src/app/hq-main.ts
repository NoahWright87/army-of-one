/**
 * The HQ overview ([D210]): `/` with nothing else asked for. No Phaser. The title, a map of the
 * base split into areas (basic training, the firing range, the command post, the workshop);
 * clicking one shows what it is, its button zooms into it and opens its page. Coming back
 * ("← HQ") zooms back out of the area you left.
 */
import { HQ_AREAS, HQ_BOARD, HQ_CAMERA, type HqArea, type HqAreaId } from '../content/hq-areas';
import { str } from '../content/strings';
import { el } from '../ui/dom';
import { BT_DONE_KEY, BT_SENT_KEY } from './basic-training';

/** The area last entered from here: coming back zooms out of it (this tab only). */
export const HQ_AREA_KEY = 'aoo:hq:area';

const CSS = `
.aoo-hq { position: fixed; inset: 0; background: #0d1014; color: #e7e9ec;
  font: 14px/1.4 system-ui, sans-serif; overflow: hidden; user-select: none; }
.aoo-hq .stage { position: absolute; inset: 0; transform-origin: 0 0; will-change: transform; }
.aoo-hq .board { position: absolute; background: #2e3a2a; border-radius: 18px;
  box-shadow: inset 0 0 0 6px #3d4a36, 0 10px 40px #0008;
  background-image: repeating-linear-gradient(45deg, #ffffff06 0 12px, transparent 12px 24px); }
.aoo-hq .road { position: absolute; background: #4a4740; border-radius: 6px; }
.aoo-hq .area { position: absolute; border-radius: 10px; border: 3px solid #0006; cursor: pointer;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
  font-weight: 800; letter-spacing: .04em; text-transform: uppercase; color: #fff;
  text-shadow: 0 2px 3px #000a; transition: box-shadow .15s, transform .15s; padding: 0; font-family: inherit; }
.aoo-hq .area .icon { font-size: 44px; line-height: 1; }
.aoo-hq .area:hover, .aoo-hq .area:focus-visible { box-shadow: 0 0 0 4px #ffd34d; outline: none; }
.aoo-hq .area.picked { box-shadow: 0 0 0 5px #ffd34d, 0 0 30px #ffd34d88; }
.aoo-hq .title { position: absolute; left: 0; right: 0; top: 18px; text-align: center; pointer-events: none; }
.aoo-hq .title h1 { margin: 0; font-size: clamp(30px, 6vw, 56px); color: #ffd34d; letter-spacing: .08em;
  text-transform: uppercase; text-shadow: 0 3px 0 #0008; }
.aoo-hq .title p { margin: 2px 0 0; color: #b9c0c7; }
.aoo-hq .info { position: absolute; right: 16px; bottom: 16px; width: min(320px, calc(100% - 32px));
  background: #161a1f; border: 1px solid #39414a; border-radius: 10px; padding: 14px 16px;
  box-shadow: 0 8px 30px #000a; }
.aoo-hq .info h2 { margin: 0 0 6px; font-size: 20px; color: #ffd34d; }
.aoo-hq .info p { margin: 0 0 12px; }
.aoo-hq .info .row { display: flex; gap: 8px; }
.aoo-hq .info button { min-height: 44px; padding: 0 16px; border-radius: 6px; border: 1px solid #39414a;
  background: #20262d; color: #e7e9ec; font: inherit; cursor: pointer; }
.aoo-hq .info button.go { flex: 1; background: #ffd34d; color: #111; border-color: #ffd34d; font-weight: 800; }
.aoo-hq .veil { position: absolute; inset: 0; background: #111418; opacity: 0; pointer-events: none; }
`;

function store(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** (PHASE18) The very first visit goes straight to basic training. */
function firstVisit(): boolean {
  const s = store('local');
  if (!s) return false;
  if (s.getItem(BT_DONE_KEY) === '1' || s.getItem(BT_SENT_KEY) === '1') return false;
  s.setItem(BT_SENT_KEY, '1');
  return true;
}

export function areaUrl(area: HqArea, href = window.location.href): string {
  const u = new URL(href);
  const dev = u.searchParams.get('dev');
  u.search = '';
  if (dev) u.searchParams.set('dev', dev);
  for (const [k, v] of Object.entries(area.query)) u.searchParams.set(k, v);
  u.hash = '';
  return u.toString();
}

/** Stage transform that puts `rect` (board units) filling the screen, for a board laid out at `fit`. */
export function zoomOnto(
  rect: HqArea['rect'],
  fit: { left: number; top: number; scale: number },
  screen: { w: number; h: number },
): { x: number; y: number; s: number } {
  const s = Math.min(screen.w / (rect.w * fit.scale), screen.h / (rect.h * fit.scale)) * 1.15;
  const cx = fit.left + (rect.x + rect.w / 2) * fit.scale;
  const cy = fit.top + (rect.y + rect.h / 2) * fit.scale;
  return { x: screen.w / 2 - cx * s, y: screen.h / 2 - cy * s, s };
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
  const stage = el('div', 'stage');
  const board = el('div', 'board');
  const title = el('div', 'title');
  title.append(el('h1', undefined, str('title.name')), el('p', undefined, str('hq.tagline')));
  const veil = el('div', 'veil');
  const info = el('div', 'info');
  info.hidden = true;
  stage.append(board);
  root.append(stage, title, info, veil);
  host.append(style, root);

  // Roads between the areas (placeholder art).
  const roads = [
    { x: 300, y: 300, w: 420, h: 26 },
    { x: 497, y: 270, w: 26, h: 60 },
  ];
  const roadEls = roads.map((r) => {
    const e = el('div', 'road');
    stage.append(e);
    return { e, r };
  });

  const buttons = new Map<HqAreaId, HTMLButtonElement>();
  for (const area of HQ_AREAS) {
    const b = el('button', 'area');
    b.type = 'button';
    b.style.background = area.color;
    b.append(el('span', 'icon', area.icon), el('span', undefined, str(area.nameKey)));
    b.setAttribute('aria-label', str(area.nameKey));
    b.addEventListener('click', () => pick(area));
    stage.append(b);
    buttons.set(area.id, b);
  }

  let fit = { left: 0, top: 0, scale: 1 };
  function layout(): void {
    const w = innerWidth;
    const h = innerHeight;
    const top = Math.min(130, h * 0.18);
    const bottom = w < 700 ? 190 : 20; // room for the info card on narrow screens
    const scale = Math.min((w - 32) / HQ_BOARD.w, (h - top - bottom) / HQ_BOARD.h);
    fit = {
      left: (w - HQ_BOARD.w * scale) / 2,
      top: top + (h - top - bottom - HQ_BOARD.h * scale) / 2,
      scale,
    };
    const place = (e: HTMLElement, r: { x: number; y: number; w: number; h: number }) => {
      e.style.left = `${fit.left + r.x * fit.scale}px`;
      e.style.top = `${fit.top + r.y * fit.scale}px`;
      e.style.width = `${r.w * fit.scale}px`;
      e.style.height = `${r.h * fit.scale}px`;
    };
    place(board, { x: 0, y: 0, ...HQ_BOARD });
    for (const { e, r } of roadEls) place(e, r);
    for (const area of HQ_AREAS) {
      const b = buttons.get(area.id)!;
      place(b, area.rect);
      b.style.fontSize = `${Math.max(11, 18 * fit.scale)}px`;
    }
  }
  layout();
  addEventListener('resize', layout);

  let flying = false;
  function pick(area: HqArea): void {
    if (flying) return;
    for (const [id, b] of buttons) b.classList.toggle('picked', id === area.id);
    info.replaceChildren();
    info.append(el('h2', undefined, `${area.icon} ${str(area.nameKey)}`));
    info.append(el('p', undefined, str(area.infoKey)));
    const row = el('div', 'row');
    const go = el('button', 'go', str(area.goKey));
    go.type = 'button';
    go.addEventListener('click', () => void enter(area));
    const close = el('button', undefined, str('hq.close'));
    close.type = 'button';
    close.addEventListener('click', () => {
      info.hidden = true;
      for (const b of buttons.values()) b.classList.remove('picked');
    });
    row.append(go, close);
    info.append(row);
    info.hidden = false;
    go.focus();
  }

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Fly the stage between the overview and `area`, fading the veil in the last stretch. */
  function fly(area: HqArea, entering: boolean): Promise<void> {
    const z = zoomOnto(area.rect, fit, { w: innerWidth, h: innerHeight });
    const near = `translate(${z.x}px,${z.y}px) scale(${z.s})`;
    const far = 'translate(0px,0px) scale(1)';
    const ms = reduced() ? 0 : HQ_CAMERA.zoomMs;
    const fadeAt = 1 - HQ_CAMERA.fadeMs / Math.max(1, HQ_CAMERA.zoomMs);
    const camera = stage.animate(
      [{ transform: entering ? far : near }, { transform: entering ? near : far }],
      { duration: ms, easing: 'cubic-bezier(.55,0,.35,1)', fill: 'forwards' },
    );
    const veilFrames = entering
      ? [{ opacity: 0 }, { opacity: 0, offset: fadeAt }, { opacity: 1 }]
      : [{ opacity: 1 }, { opacity: 0, offset: 1 - fadeAt }, { opacity: 0 }];
    const fade = veil.animate(veilFrames, { duration: ms, fill: 'forwards' });
    return Promise.all([camera.finished, fade.finished]).then(() => undefined);
  }

  async function enter(area: HqArea): Promise<void> {
    if (flying) return;
    flying = true;
    info.hidden = true;
    title.style.opacity = '0';
    store('session')?.setItem(HQ_AREA_KEY, area.id);
    await fly(area, true);
    window.location.assign(areaUrl(area));
  }

  // Back from an area: start inside it and zoom out.
  const back = store('session')?.getItem(HQ_AREA_KEY);
  store('session')?.removeItem(HQ_AREA_KEY);
  const from = HQ_AREAS.find((a) => a.id === back);
  if (from) {
    flying = true;
    title.style.opacity = '0';
    void fly(from, false).then(() => {
      flying = false;
      title.style.transition = 'opacity .3s';
      title.style.opacity = '1';
      buttons.get(from.id)?.focus();
    });
  }
  // A page restored from the back/forward cache after zooming in: show the overview again.
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    flying = false;
    stage.getAnimations().forEach((a) => a.cancel());
    veil.getAnimations().forEach((a) => a.cancel());
    title.style.opacity = '1';
  });

  (window as unknown as { __aoo?: unknown }).__aoo = { hq: { pick, enter, areas: HQ_AREAS } };
}
