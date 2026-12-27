import { GamepadCursor } from '../gamepad-cursor';
import type { Vec2 } from '../../sim/core/vec';
import { controlGlyph } from '../control-glyph';
/**
 * The respawn screen ([E5]): a DOM/SVG overlay, independent of Phaser and of the sim. It shows the
 * timeline truth (one row per soldier on a shared battle-time axis), the scrubber ([D23]) and the
 * spawn panel, and reports the player's choice through `onDeploy`. All decisions live in pure
 * modules (respawn-model.ts, time-scale.ts); this file only renders and wires input.
 *
 * Usage (PHASE04):
 *   const screen = RespawnScreen.mount(uiRoot, props, { onDeploy: (opt) => ... });
 *   screen.update({ lanes, changes, options, resolvedUntil }); // every scrubber step
 *   screen.setResolving(null);                                  // sweep done
 *   screen.destroy();
 */
import { str, type StringKey } from '../../content/strings';
import { DEFAULT_ROLE, isRoleId, pickerRoster, roleDef } from '../../content/roles';
import type {
  RoleId,
  LaneChange,
  LaneSpanKind,
  SoldierId,
  SpawnOption,
} from '../../contracts/mission';
import { formatBattleTime, type Tick } from '../../sim/core/time';
import { el, injectStyle } from '../dom';
import { MapPanel } from './map-panel';
import { isTallMap } from './map-panel-model';
import {
  captureFlags,
  changedRanges,
  cycleSelection,
  displaySpans,
  endStyle,
  endTooltip,
  findOption,
  isEventMarker,
  markerTooltip,
  optionLabel,
  reconcileSelection,
  screenKeyAction,
  spanClass,
  spawnPointName,
  timelineDomain,
  unconfirmedRange,
  type LaneRow,
  type OptionKey,
  type RespawnProps,
  type RespawnUpdate,
  moneyTip,
  optionMoney,
  roleCantArrive,
  roleLocked,
  roleMoney,
  shownEconomy,
  initialSelection,
  timelineRows,
  type LaneTimelineRow,
  type SpawnTimelineRow,
  type TimelineRow,
} from './respawn-model';
import { roleIconG, roleIconSvg } from '../../content/role-icons';
import { DEFAULT_TUNING } from '../../content/tuning';
import { createRoleCard } from './role-card-view';
import { balanceAt, formatMoney, moneyCurve } from '../../timeline/economy';
import { DEFAULT_RESPAWN_SETTINGS, type RespawnViewSettings } from './respawn-settings';
import { RESPAWN_CSS } from './respawn-style';
import {
  clampView,
  fitView,
  isFitted,
  panBy,
  pinchFactor,
  tickToX,
  xToTick,
  wheelZoomFactor,
  zoomAt,
  axisTicks,
  type TimeDomain,
  type TimeView,
} from './time-scale';

export interface RespawnScreenOptions {
  onDeploy?: (option: SpawnOption) => void;
  settings?: RespawnViewSettings;
  /** (PHASE13-d) A way back (to the campaign map, world viewer or editor): top bar, left. */
  back?: { label: string; run(): void };
}

/** (PHASE12-d) Spawn points whose soldiers are folded (kept while the page is open). */
const collapsedSpawns = new Set<string>();
const PULSE_MS = 1800;
const FLASH_MS = 1400;
const AXIS_H = 40;
/** (PHASE11) Height of the money strip under the lanes. */
const MONEY_H = 46;
const DRAG_SLOP_PX = 6;

/** (06-b) Phone, wide map: the top area shows the map instead of the timeline (remembered). */

/** Last zoom/pan, reused on the next open when auto-fit is off. */
let lastView: { view: TimeView; fitted: boolean } | null = null;

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const r1 = (v: number) => Math.round(v * 10) / 10;
const now = () => performance.now();

interface Anim {
  start: number;
}

export class RespawnScreen {
  readonly root: HTMLDivElement;
  private props: RespawnProps;
  private settings: RespawnViewSettings;
  private selected: OptionKey | null;
  private view: TimeView | null = null;
  private fitted = true;
  private domain: TimeDomain;
  private readonly deployListeners = new Set<(o: SpawnOption) => void>();
  /** (05-a) Captions that report a lost capture point (highlighted). */
  private pulses = new Map<SoldierId, Anim>();
  private flashes = new Map<
    SoldierId,
    Anim & { ranges: { from: Tick; to: Tick; kind: LaneSpanKind }[] }
  >();
  private destroyed = false;
  private raf = 0;
  private animTimer: ReturnType<typeof setTimeout> | null = null;
  private tipTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly cleanups: (() => void)[] = [];

  // Elements
  private readonly frame = el('div', 'rs-tl-frame');
  private readonly scroller = el('div', 'rs-tl-scroll');
  private readonly axisWrap = el('div', 'rs-axis');
  private readonly rowsWrap = el('div', 'rs-rows');
  private readonly emptyEl = el('div', 'rs-empty', str('respawn.timeline.empty'));
  private readonly legendEl = el('div', 'rs-legend');
  /** (PHASE11) The money line under the lanes ([D51]). */
  private readonly moneyEl = el('div', 'rs-money');
  private readonly tip = el('div', 'rs-tip');
  private readonly deployBtn = el('button', 'rs-deploy');
  /** (PHASE12-c) One role button beside DEPLOY; it opens the role menu. */
  private readonly roleBtn = el('button', 'rs-role-btn');
  private readonly cursor = new GamepadCursor();
  private previousGamepadView: TimeView | null = null;
  private readonly roleMenu = el('div', 'rs-role-menu');
  private readonly roleMoneyEl = el('div');
  private readonly roleGridEl = el('div', 'rs-rm-grid');
  /** One card for the menu's lifetime so its bars can slide between roles. */
  private readonly roleCard = createRoleCard();
  /** A locked or unaffordable role being looked at (can't be picked). */
  private previewId: RoleId | null = null;
  private readonly main = el('div', 'rs-main');
  /** (06-b) Revealed map ([D29]). */
  private readonly mapPanel = new MapPanel({
    select: (key) => this.select(key),
    deploy: (key) => {
      this.select(key);
      this.deploy();
    },
  });

  private readonly back: { label: string; run(): void } | null;

  static mount(root: HTMLElement, props: RespawnProps, opts: RespawnScreenOptions = {}) {
    return new RespawnScreen(root, props, opts);
  }

  constructor(parent: HTMLElement, props: RespawnProps, opts: RespawnScreenOptions = {}) {
    injectStyle('aoo-respawn-css', RESPAWN_CSS);
    this.props = { ...props };
    this.settings = opts.settings ?? DEFAULT_RESPAWN_SETTINGS;
    this.back = opts.back ?? null;
    if (opts.onDeploy) this.deployListeners.add(opts.onDeploy);
    this.selected = initialSelection(props.options, props.preferred);
    this.domain = timelineDomain(this.props);
    if (!this.settings.autoFit && lastView) {
      this.view = lastView.view;
      this.fitted = lastView.fitted;
    }

    this.root = el('div', 'aoo-respawn');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', str('respawn.title'));
    this.build();
    parent.appendChild(this.root);
    this.pushChanges(props.changes ?? []);
    this.installInput();
    this.renderAll();
    // Focus DEPLOY so Enter / Space acts at once.
    this.deployBtn.focus({ preventScroll: true });
  }

  // ---------- Public API ----------

  /** Applies a (progressive) truth update. Omitted fields keep their values. */
  update(u: RespawnUpdate): void {
    if (this.destroyed) return;
    const prevLanes = new Map(this.props.lanes.map((l) => [l.soldierId, l]));
    this.props = {
      ...this.props,
      ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)),
    };
    if (u.resolvedUntil === null) this.props.resolvedUntil = null;
    if (u.lanes && this.settings.animations) {
      const t = now();
      for (const l of u.lanes) {
        const ranges = changedRanges(prevLanes.get(l.soldierId)?.spans, l.spans);
        if (ranges.length > 0) this.flashes.set(l.soldierId, { start: t, ranges });
      }
    }
    if (u.changes) this.pushChanges(u.changes);
    this.selected = reconcileSelection(this.selected, this.props.options);
    this.updateDomain();
    this.renderAll();
  }

  /** Moves the scrubber ([D23]); null hides it (resolve finished or not running). */
  setResolving(tick: Tick | null): void {
    this.update({ resolvedUntil: tick });
  }

  setSettings(s: RespawnViewSettings): void {
    this.settings = s;
    this.renderAll();
  }

  /** Registers a deploy listener; returns an unsubscribe function. */
  onDeploy(cb: (option: SpawnOption) => void): () => void {
    this.deployListeners.add(cb);
    return () => this.deployListeners.delete(cb);
  }

  selectedOption(): SpawnOption | null {
    return findOption(this.props.options, this.selected);
  }

  select(key: OptionKey | null): void {
    this.selected = key !== null && findOption(this.props.options, key) ? key : null;
    this.renderOptions();
    this.renderTimeline();
    if (this.settings.showMap) this.mapPanel.setSelected(this.selected);
    this.revealSelection();
  }

  /** (07-c) Picks the role for the next new soldier ([D36]). */
  pickRole(roleId: RoleId): void {
    this.previewId = null;
    if (roleLocked(this.props, roleId)) return; // (PHASE14) [D120]
    if (roleCantArrive(this.props, this.selectedOption(), roleId)) return; // (PHASE25) [D212]
    this.props = { ...this.props, roleId };
    this.props.onRole?.(roleId);
    this.renderOptions();
  }

  /** Confirms the selected option (same as the Deploy button / Enter). */
  deploy(): void {
    const o = this.selectedOption();
    if (!o || this.previewBlock()) return;
    for (const cb of this.deployListeners) cb(o);
  }

  fitAll(): void {
    if (!this.view) return;
    this.view = fitView(this.domain, this.view.width);
    this.fitted = true;
    this.scheduleRender();
  }

  zoomBy(factor: number): void {
    if (!this.view) return;
    this.view = zoomAt(this.view, this.view.width / 2, factor, this.domain);
    this.fitted = isFitted(this.view, this.domain);
    this.scheduleRender();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.view) lastView = { view: this.view, fitted: this.fitted };
    cancelAnimationFrame(this.raf);
    if (this.animTimer) clearTimeout(this.animTimer);
    if (this.tipTimer) clearTimeout(this.tipTimer);
    for (const c of this.cleanups) c();
    this.mapPanel.destroy();
    this.root.remove();
  }

  // ---------- Build ----------

  private build(): void {
    const main = this.main;
    const tl = el('section', 'rs-tl');
    const bar = el('div', 'rs-tl-bar');
    const tools = el('div', 'rs-tools');
    const mk = (label: string, text: string, run: () => void) => {
      const b = el('button', 'rs-tool', text);
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = run;
      return b;
    };
    tools.append(
      mk(str('respawn.timeline.zoomOut'), '−', () => this.zoomBy(1 / 1.6)),
      mk(str('respawn.timeline.zoomIn'), '+', () => this.zoomBy(1.6)),
      mk(str('respawn.timeline.fit'), str('respawn.timeline.fit'), () => this.fitAll()),
    );
    tools.lastElementChild!.classList.add('wide');
    // The key (what X, O, ! … mean) lives behind an ℹ️ button instead of under the timeline.
    const info = mk(str('respawn.legend.title'), 'ℹ️', () => this.toggleLegend());
    info.classList.add('rs-info');
    tools.prepend(info);
    if (this.back) {
      // An arrow on narrow screens, the full label where there's room.
      const back = mk(this.back.label, '', () => this.back?.run());
      back.classList.add('rs-back');
      back.append(
        el('span', 'rs-back-ico', '←'),
        el('span', 'rs-back-lbl', this.back.label.replace(/^←\s*/, '')),
      );
      bar.append(back);
    }
    bar.append(tools);
    this.scroller.append(this.axisWrap, this.rowsWrap);
    this.frame.append(this.scroller, this.emptyEl, this.tip);
    tl.append(bar, this.frame, this.moneyEl, this.legendEl);
    this.legendEl.hidden = true;
    this.legendEl.onclick = () => this.toggleLegend(false);

    // (PHASE12-c) The bottom bar: the role button and DEPLOY, under your thumb.
    const dbar = el('div', 'rs-deploy-bar');
    this.deployBtn.onclick = () => this.deploy();
    this.roleBtn.type = 'button';
    this.roleBtn.onclick = () => this.toggleRoleMenu();
    this.roleMenu.hidden = true;
    if (this.props.onRole) dbar.append(this.roleBtn);
    dbar.append(this.deployBtn);

    main.append(tl, this.mapPanel.root, dbar);
    this.roleMenu.append(this.roleMoneyEl, this.roleGridEl, this.roleCard.root);
    this.root.append(main, this.roleMenu, this.cursor.root);
    this.roleCard.root.querySelector('.rs-more')?.prepend(controlGlyph('swap'));
  }

  gamepadSelect(direction: 1 | -1): void {
    this.cursor.hide();
    this.select(cycleSelection(this.props.options, this.selected, direction));
  }

  gamepadRole(direction: 1 | -1): void {
    this.cursor.hide();
    const option = this.selectedOption();
    if (!this.props.onRole || option?.kind !== 'new') return;
    const roles = pickerRoster(this.props.roles);
    if (!roles.length) return;
    const current = roles.indexOf(this.previewId ?? this.roleFor(option).roleId);
    const role = roles[(Math.max(0, current) + direction + roles.length) % roles.length];
    if (!role) return;
    const money = roleMoney(option, this.props).find((item) => item.roleId === role);
    if (
      roleLocked(this.props, role) ||
      roleCantArrive(this.props, option, role) ||
      (money && !money.affordable)
    ) {
      this.previewId = role;
      this.renderOptions();
    } else this.pickRole(role);
  }

  gamepadConfirm(): void {
    if (this.cursor.visible) {
      const marker = this.cursor.target('.rs-map [data-select], .rs-tl-scroll [data-select]');
      const key = marker?.getAttribute('data-select') as OptionKey | null | undefined;
      if (key && findOption(this.props.options, key)) {
        this.select(key);
        this.cursor.hide();
      }
      return;
    }
    this.deploy();
  }

  gamepadMotion(cursor: Vec2, camera: Vec2, scrub: number, seconds: number): void {
    this.cursor.move(cursor, seconds);
    const pan = (camera.x + scrub * 2) * seconds;
    if (camera.y) this.scroller.scrollTop += camera.y * seconds * 500;
    if (!this.view || !pan) return;
    this.view = panBy(this.view, -pan * this.view.width, this.domain);
    this.fitted = isFitted(this.view, this.domain);
    this.scheduleRender();
  }

  gamepadZoom(): void {
    if (!this.view) return;
    if (this.previousGamepadView) {
      this.view = clampView(this.previousGamepadView, this.domain);
      this.previousGamepadView = null;
      this.fitted = isFitted(this.view, this.domain);
      this.scheduleRender();
    } else if (isFitted(this.view, this.domain)) {
      this.previousGamepadView = this.view;
      this.zoomBy(1.6);
    } else {
      this.previousGamepadView = this.view;
      this.fitAll();
    }
  }

  gamepadDetails(): void {
    if (this.roleMenu.hidden) this.toggleRoleMenu(true);
    this.roleCard.root.querySelector<HTMLButtonElement>('.rs-more')?.click();
  }

  gamepadBack(): void {
    if (this.cursor.visible) this.cursor.hide();
    else this.toggleRoleMenu(false);
  }

  // ---------- Input ----------

  private installInput(): void {
    const on = <K extends keyof HTMLElementEventMap>(
      t: HTMLElement,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      t.addEventListener(type, fn, opts);
      this.cleanups.push(() => t.removeEventListener(type, fn, opts));
    };

    // Keyboard: arrows/Tab cycle options, Enter deploys, +/-/0 zoom.
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, select, textarea') || t.closest('.aoo-settings'))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const action = screenKeyAction(e.key, e.shiftKey);
      if (!action) return;
      e.preventDefault();
      if (action === 'next' || action === 'prev') {
        this.select(cycleSelection(this.props.options, this.selected, action === 'next' ? 1 : -1));
      } else if (action === 'deploy') this.deploy();
      else if (action === 'zoomIn') this.zoomBy(1.6);
      else if (action === 'zoomOut') this.zoomBy(1 / 1.6);
      else this.fitAll();
    };
    window.addEventListener('keydown', onKey);
    this.cleanups.push(() => window.removeEventListener('keydown', onKey));

    // Resize → keep the plot width current.
    const ro = new ResizeObserver(() => this.scheduleRender());
    ro.observe(this.frame);
    this.cleanups.push(() => ro.disconnect());
    // (06-b) The map keeps marker sizes in px and sizes a tall map's column from the height.
    const mro = new ResizeObserver(() => {
      if (this.settings.showMap && !this.destroyed) this.mapPanel.resize();
    });
    mro.observe(this.main);
    this.cleanups.push(() => mro.disconnect());

    // (07-c) Role picker: click a role, or press its number.
    on(this.roleMenu, 'click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-role]');
      if (b && isRoleId(b.dataset.role)) {
        const id = b.dataset.role;
        if (b.classList.contains('off')) {
          // Locked or too expensive: show what it is, but it can't be picked.
          this.previewId = id;
          this.renderOptions();
          return;
        }
        // A new pick keeps the menu open so its card can be read; tapping the picked role closes.
        const same = id === this.roleFor(this.selectedOption()).roleId && !this.previewId;
        this.previewId = null;
        this.pickRole(id);
        if (same) this.toggleRoleMenu(false);
      }
    });
    // Tapping anywhere else closes the menu.
    on(this.root, 'pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (!this.roleMenu.hidden && !t.closest('.rs-role-menu, .rs-role-btn')) {
        this.toggleRoleMenu(false);
      }
    });
    const onRoleKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!this.props.onRole || e.ctrlKey || e.metaKey || e.altKey) return;
      if (t && (t.closest('input, select, textarea') || t.closest('.aoo-settings'))) return;
      const n = Number(e.key);
      // (PHASE24) 1–9, then 0 for the tenth role.
      const role =
        Number.isInteger(n) && e.key.length === 1
          ? pickerRoster(this.props.roles)[(n + 9) % 10]
          : undefined;
      if (role) {
        e.preventDefault();
        this.pickRole(role);
      }
    };
    window.addEventListener('keydown', onRoleKey);
    this.cleanups.push(() => window.removeEventListener('keydown', onRoleKey));

    // (PHASE11) Money strip: hover (or tap) for the balance at that battle time.
    const moneyTipAt = (e: PointerEvent) => {
      const l = shownEconomy(this.props);
      if (!l || !this.view) return;
      const hit = (e.target as Element | null)?.closest('[data-tip]')?.getAttribute('data-tip');
      const px = e.clientX - this.moneyEl.getBoundingClientRect().left - this.labelWidth();
      if (!hit && px < 0) return this.hideTip();
      const tick = Math.max(0, Math.round(xToTick(this.view, px)));
      this.showTip(hit ?? moneyTip(l, tick), e.clientX, e.clientY);
    };
    on(this.moneyEl, 'pointermove', moneyTipAt);
    on(this.moneyEl, 'pointerdown', moneyTipAt);
    on(this.moneyEl, 'pointerleave', () => this.hideTip());

    // Timeline: drag to pan, pinch/wheel to zoom, tap an O to select, tap a marker for details.
    const pointers = new Map<number, { x: number; y: number }>();
    let dragStart: { x: number; y: number; target: HTMLElement | null } | null = null;
    let dragging = false;
    let pinchDist = 0;
    const plotX = (clientX: number) =>
      clientX - this.rowsWrap.getBoundingClientRect().left - this.labelWidth();

    on(this.scroller, 'pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY, target: e.target as HTMLElement };
        dragging = false;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        dragging = true;
      }
    });
    on(this.scroller, 'pointermove', (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === 'mouse') this.hoverTip(e);
        return;
      }
      const cur = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, cur);
      if (!this.view) return;
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        const mid = plotX((a!.x + b!.x) / 2);
        this.view = zoomAt(this.view, mid, pinchFactor(pinchDist, dist), this.domain);
        pinchDist = dist;
        this.fitted = isFitted(this.view, this.domain);
        this.scheduleRender();
        return;
      }
      if (!dragStart) return;
      if (!dragging && Math.abs(cur.x - dragStart.x) > DRAG_SLOP_PX) {
        dragging = true;
        this.scroller.setPointerCapture(e.pointerId);
        this.hideTip();
      }
      if (dragging) {
        this.view = panBy(this.view, cur.x - prev.x, this.domain);
        this.fitted = isFitted(this.view, this.domain);
        this.scheduleRender();
      }
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 0) {
        if (!dragging && !cancelled && dragStart) this.tap(dragStart.target, e);
        dragStart = null;
        dragging = false;
      }
    };
    on(this.scroller, 'pointerup', (e) => end(e, false));
    on(this.scroller, 'pointercancel', (e) => end(e, true));
    on(this.scroller, 'pointerleave', (e) => {
      if (e.pointerType === 'mouse') this.hideTip();
    });
    on(
      this.scroller,
      'wheel',
      (e) => {
        if (!this.view) return;
        const zoomMode = this.settings.wheel === 'zoom';
        const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
        if (horizontal && !e.shiftKey) {
          e.preventDefault();
          this.view = panBy(this.view, -e.deltaX, this.domain);
        } else if (zoomMode ? !e.shiftKey && !e.ctrlKey : e.ctrlKey) {
          e.preventDefault();
          this.view = zoomAt(this.view, plotX(e.clientX), wheelZoomFactor(e.deltaY), this.domain);
        } else if (zoomMode && e.ctrlKey) {
          // Trackpad pinch arrives as ctrl+wheel: zoom as well.
          e.preventDefault();
          this.view = zoomAt(
            this.view,
            plotX(e.clientX),
            wheelZoomFactor(e.deltaY * 3),
            this.domain,
          );
        } else if (e.shiftKey) {
          e.preventDefault();
          this.scroller.scrollTop += e.deltaY || e.deltaX;
          return;
        } else return; // native vertical scroll of the rows
        this.fitted = isFitted(this.view, this.domain);
        this.scheduleRender();
      },
      { passive: false },
    );
  }

  private tap(target: HTMLElement | null, e: PointerEvent): void {
    // (PHASE12-d) Fold / unfold a spawn point's soldiers.
    const fold = target?.closest<Element>('[data-fold]')?.getAttribute('data-fold');
    if (fold) {
      if (collapsedSpawns.has(fold)) collapsedSpawns.delete(fold);
      else collapsedSpawns.add(fold);
      this.scheduleRender();
      return;
    }
    const hit = target?.closest<Element>('[data-select], [data-tip]');
    if (!hit) {
      this.hideTip();
      return;
    }
    const sel = hit.getAttribute('data-select');
    if (sel) this.select(sel);
    const tip = hit.getAttribute('data-tip');
    if (tip) {
      this.showTip(tip, e.clientX, e.clientY);
      if (e.pointerType !== 'mouse') {
        if (this.tipTimer) clearTimeout(this.tipTimer);
        this.tipTimer = setTimeout(() => this.hideTip(), 2600);
      }
    }
  }

  private hoverTip(e: PointerEvent): void {
    const hit = (e.target as Element | null)?.closest('[data-tip]');
    const tip = hit?.getAttribute('data-tip');
    if (tip) this.showTip(tip, e.clientX, e.clientY);
    else this.hideTip();
  }

  private showTip(text: string, clientX: number, clientY: number): void {
    const box = this.frame.getBoundingClientRect();
    if (this.tip.textContent !== text) this.tip.textContent = text;
    this.tip.classList.add('on');
    const w = this.tip.offsetWidth;
    const x = Math.max(4, Math.min(box.width - w - 4, clientX - box.left - w / 2));
    const y = clientY - box.top - 44;
    this.tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y < 4 ? y + 64 : y)}px)`;
  }

  private hideTip(): void {
    this.tip.classList.remove('on');
  }

  // ---------- State helpers ----------

  private pushChanges(changes: readonly LaneChange[]): void {
    const t = now();
    for (const c of changes) {
      if (this.settings.animations) this.pulses.set(c.soldierId, { start: t });
    }
  }

  private updateDomain(): void {
    const d = timelineDomain(this.props);
    if (d.from === this.domain.from && d.to === this.domain.to) return;
    this.domain = d;
    if (this.view) this.view = this.fitted ? fitView(d, this.view.width) : clampView(this.view, d);
  }

  private labelWidth(): number {
    // (PHASE12-c) Icons + numbers instead of names: narrow.
    return this.frame.clientWidth < 560 ? 70 : 96;
  }

  private scheduleRender(): void {
    if (this.raf || this.destroyed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.renderTimeline();
    });
  }

  /** Re-renders once more after running animations end, so their classes drop off. */
  private scheduleAnimCleanup(): void {
    if (this.animTimer) return;
    const t = now();
    let next = Infinity;
    const consider = (m: Map<string, Anim>, dur: number) => {
      for (const [k, a] of m) {
        const left = a.start + dur - t;
        if (left <= 0) m.delete(k);
        else next = Math.min(next, left);
      }
    };
    consider(this.pulses, PULSE_MS);
    consider(this.flashes, FLASH_MS);
    if (next === Infinity) return;
    this.animTimer = setTimeout(() => {
      this.animTimer = null;
      if (!this.destroyed) this.renderAll();
    }, next + 20);
  }

  private revealSelection(): void {
    const o = this.selectedOption();
    if (o?.kind === 'resume') {
      const row = this.rowsWrap.querySelector<SVGElement>(
        `[data-row="${CSS.escape(o.soldierId)}"]`,
      );
      row?.scrollIntoView({ block: 'nearest' });
    }
  }

  // ---------- Render ----------

  private renderAll(): void {
    if (this.destroyed) return;
    this.renderLegend();
    this.renderOptions();
    this.renderMap();
    this.renderTimeline();
    this.scheduleAnimCleanup();
  }

  /** (06-b) Revealed map: layout classes, then the panel (incremental reveal). */
  private renderMap(): void {
    const on = this.settings.showMap;
    const tall = isTallMap(this.props.map);
    this.main.classList.toggle('with-map', on);
    this.main.classList.toggle('map-tall', on && tall);
    this.main.classList.toggle('map-wide', on && !tall);
    this.mapPanel.root.hidden = !on;
    if (on) this.mapPanel.render(this.props, this.selected, false);
  }

  /** Shows/hides the key popover (ℹ️). */
  private toggleLegend(on = this.legendEl.hidden): void {
    this.legendEl.hidden = !on;
  }

  /** The key popover: timeline glyphs, then the map's symbols. */
  private renderLegend(): void {
    const item = (sw: string, label: string) =>
      `<span class="lg"><svg width="26" height="16" aria-hidden="true">${sw}</svg>${esc(label)}</span>`;
    this.legendEl.innerHTML = [
      item(
        '<rect class="sp-alive" x="1" y="5" width="24" height="6" rx="3"/>',
        str('respawn.legend.alive'),
      ),
      item(glyphSvg('X', 13, 8, 6), str('respawn.legend.death')),
      item(glyphSvg('O', 13, 8, 6), str('respawn.legend.open')),
      item(glyphSvg('!', 13, 8, 6), str('respawn.legend.interrupted')),
      ...((this.props.map.capturePoints ?? []).length
        ? [item(flagSvg(13, 14, 12), str('respawn.legend.capture'))]
        : []),
      item('<line class="sp-lost" x1="1" y1="8" x2="25" y2="8"/>', str('respawn.legend.lost')),
      item(
        '<rect class="sp-unresolved" x="1" y="3" width="24" height="10" fill="url(#rs-hatch)"/>',
        str('respawn.legend.unresolved'),
      ),
      ...(this.settings.showMap ? [this.mapPanel.legendHtml()] : []),
    ].join('');
  }

  /** (PHASE12-c) The bottom bar: the role button and DEPLOY / REDEPLOY. */
  private renderOptions(): void {
    const p = this.props;
    const o = this.selectedOption();
    this.renderRoles(o);
    this.deployBtn.disabled = !o;
    const why = this.previewBlock();
    if (why) {
      this.deployBtn.disabled = true;
      this.deployBtn.innerHTML = `<span class="go">${esc(str(why))}</span>`;
      this.deployBtn.title = '';
      return;
    }
    if (!o) {
      this.deployBtn.innerHTML = `<span class="go">${esc(str('respawn.deploy.pick'))}</span>`;
      return;
    }
    const lab = optionLabel(o, p);
    const where =
      o.kind === 'new'
        ? str('respawn.deploy.where', {
            place: spawnPointName(p.map, o.spawnPointId),
            time: formatBattleTime(o.entryTick),
          })
        : str('respawn.deploy.where', {
            place: str('respawn.timeline.soldier', {
              n: p.soldiers.find((s) => s.id === o.soldierId)?.ordinal ?? 0,
            }),
            time: formatBattleTime(o.resumeTick),
          });
    this.deployBtn.innerHTML =
      `<span class="go">${esc(str(o.kind === 'new' ? 'respawn.deploy.go' : 'respawn.deploy.redeploy'))}</span>` +
      `<span class="where">${esc(where)}</span>`;
    this.deployBtn.querySelector('.go')?.prepend(controlGlyph('interact'));
    this.deployBtn.title = lab.deployLabel;
  }

  /** The role in effect for an option: a resumed soldier keeps theirs ([D36]). */
  private roleFor(o: SpawnOption | null): { roleId: RoleId; locked: boolean } {
    if (o?.kind === 'resume') {
      return {
        roleId: roleDef(this.props.soldiers.find((r) => r.id === o.soldierId)?.roleId).id,
        locked: true,
      };
    }
    return { roleId: this.props.roleId ?? DEFAULT_ROLE, locked: false };
  }

  /** (PHASE12-c) The role button (icon + price, 🔒 on a resume) and its menu. */
  private renderRoles(o: SpawnOption | null): void {
    if (!this.props.onRole) return;
    const { roleId, locked } = this.roleFor(o);
    const money = roleMoney(o, this.props);
    const m = money.find((x) => x.roleId === roleId);
    const poor = !locked && !!m && !m.affordable;
    this.roleBtn.className = `rs-role-btn${locked ? ' locked' : ''}${poor ? ' poor' : ''}`;
    this.roleBtn.disabled = locked;
    this.roleBtn.title = str(roleDef(roleId).nameKey);
    this.roleBtn.setAttribute('aria-label', str(roleDef(roleId).nameKey));
    this.roleBtn.innerHTML =
      roleIconSvg(roleId, 28) +
      (locked ? `<span class="lock">🔒</span>` : m ? `<span class="p">${esc(m.price)}</span>` : '');
    if (!locked) this.roleBtn.append(controlGlyph('hold'), controlGlyph('ready'));
    if (locked) this.toggleRoleMenu(false);
    if (this.roleMenu.hidden) return;
    const avail = o ? optionMoney(o, this.props) : null;
    const items = pickerRoster(this.props.roles).map((id, i) => {
      const r = roleDef(id);
      const rm = money.find((x) => x.roleId === r.id);
      const shut = roleLocked(this.props, r.id); // (PHASE14) [D120]
      const away = roleCantArrive(this.props, o, r.id); // (PHASE25) [D212]
      const off = shut || !!away || (!!rm && !rm.affordable);
      const sel = r.id === (this.previewId ?? roleId);
      const tip = shut ? str('respawn.roleLocked') : away ? str(away) : str(r.blurbKey);
      return (
        `<button type="button" class="rs-rm-item${sel ? ' sel' : ''}${off ? ' poor off' : ''}" data-role="${esc(r.id)}"` +
        ` title="${esc(tip)}">` +
        roleIconSvg(r.id, 24) +
        `<span class="n">${esc(str(r.nameKey))}</span>` +
        (shut ? `<span class="p">🔒</span>` : rm ? `<span class="p">${esc(rm.price)}</span>` : '') +
        `<span class="k">${i + 1}</span></button>`
      );
    });
    this.roleMoneyEl.className = `rs-rm-money${avail?.debt ? ' debt' : ''}`;
    this.roleMoneyEl.textContent = avail ? avail.text : '';
    this.roleMoneyEl.hidden = !avail;
    this.roleGridEl.innerHTML = items.join('');
    const shown = this.previewId ?? roleId;
    this.roleCard.show(
      this.props.tuning ?? DEFAULT_TUNING,
      shown,
      money.find((x) => x.roleId === shown)?.price,
    );
  }

  /** The DEPLOY label while a role that can't be picked is on show (null: deploy as normal). */
  private previewBlock(): StringKey | null {
    const id = this.previewId;
    if (!id || this.roleMenu.hidden) return null;
    if (roleLocked(this.props, id)) return 'role.card.locked';
    const away = roleCantArrive(this.props, this.selectedOption(), id);
    if (away) return away;
    const rm = roleMoney(this.selectedOption(), this.props).find((x) => x.roleId === id);
    return rm && !rm.affordable ? 'role.card.tooPricey' : null;
  }

  /** Opens/closes the role menu (above the role button). */
  private toggleRoleMenu(on = this.roleMenu.hidden): void {
    if (on && this.roleBtn.disabled) on = false;
    if (this.roleMenu.hidden === !on) return;
    this.roleMenu.hidden = !on;
    if (!on) this.previewId = null;
    if (on) this.renderRoles(this.selectedOption());
    this.renderOptions();
  }

  private renderTimeline(): void {
    if (this.destroyed) return;
    const p = this.props;
    // (PHASE12-c) Spawn points first (short rows), then soldiers (inert ones shorter).
    const rows = timelineRows(p, this.selected, this.settings.rowHeight, collapsedSpawns);
    this.emptyEl.hidden = rows.some((r) => r.kind === 'lane') || rows.length > 0;
    const labelW = this.labelWidth();
    const totalW = this.frame.clientWidth;
    const plotW = Math.max(40, totalW - labelW);
    if (totalW <= 0) return;
    if (!this.view) {
      this.view = fitView(this.domain, plotW);
      this.fitted = true;
    } else if (Math.abs(this.view.width - plotW) > 0.5) {
      this.view = this.fitted
        ? fitView(this.domain, plotW)
        : clampView({ ...this.view, width: plotW }, this.domain);
    }
    const v = this.view;
    const t = now();
    const sel = this.selectedOption();
    const dim = unconfirmedRange(p.resolvedUntil, this.domain);
    const x = (tick: number) => r1(labelW + tickToX(v, tick));
    const plotRight = labelW + plotW;

    // Axis.
    const ax: string[] = [];
    ax.push(`<rect class="ax-bg" x="0" y="0" width="${totalW}" height="${AXIS_H}"/>`);
    ax.push(`<g clip-path="url(#rs-clip-axis)">`);
    if (dim)
      ax.push(
        `<rect class="dim" x="${x(dim.from)}" y="0" width="${Math.max(0, plotRight - x(dim.from))}" height="${AXIS_H}"/>`,
      );
    for (const a of axisTicks(v, 60)) {
      const ax1 = r1(labelW + a.x);
      ax.push(`<line class="ax-tick" x1="${ax1}" y1="${AXIS_H - 8}" x2="${ax1}" y2="${AXIS_H}"/>`);
      ax.push(`<text class="ax-lbl" x="${ax1}" y="${AXIS_H - 12}">${a.label}</text>`);
    }
    // (05-a) Capture flags: when each forward point became ours.
    const flags = captureFlags(p);
    for (const f of flags) {
      const fx = x(f.tick);
      if (fx < labelW || fx > plotRight) continue;
      ax.push(
        `<g class="capflag${f.unconfirmed ? ' unconf' : ''}" data-tip="${esc(f.label)}">` +
          flagSvg(fx, AXIS_H - 2, 16) +
          `<circle class="hit" cx="${fx + 4}" cy="${AXIS_H - 10}" r="10"/></g>`,
      );
    }
    if (sel) {
      const gx = x(sel.kind === 'new' ? sel.entryTick : sel.resumeTick);
      const label =
        sel.kind === 'new'
          ? str('respawn.entry.marker', {
              point: spawnPointName(p.map, sel.spawnPointId),
              time: formatBattleTime(sel.entryTick),
            })
          : formatBattleTime(sel.resumeTick);
      const w = label.length * 7.4 + 12;
      const lx = Math.max(labelW + 1, Math.min(gx - 2, plotRight - w - 2));
      ax.push(
        `<line class="guide" x1="${gx}" y1="20" x2="${gx}" y2="${AXIS_H}"/>` +
          `<g class="guide-lbl"><rect x="${lx}" y="2" width="${w}" height="18" rx="3"/>` +
          `<text x="${lx + 6}" y="15">${esc(label)}</text></g>`,
      );
    }
    if (dim) {
      const sx = x(dim.from);
      const label = str('respawn.scrubber.label');
      const w = label.length * 7 + 16;
      const lx = Math.min(sx + 6, plotRight - w - 4);
      ax.push(`<line class="scrub" x1="${sx}" y1="0" x2="${sx}" y2="${AXIS_H}"/>`);
      ax.push(
        `<g class="scrub-lbl"><rect x="${lx}" y="1" width="${w}" height="19" rx="9"/><text x="${lx + 8}" y="15">${esc(label)}</text></g>`,
      );
    }
    ax.push(`</g>`);
    this.axisWrap.innerHTML =
      `<svg width="${totalW}" height="${AXIS_H}" class="rs-axis-svg">` +
      `<defs><clipPath id="rs-clip-axis"><rect x="${labelW}" y="0" width="${plotW}" height="${AXIS_H}"/></clipPath></defs>` +
      ax.join('') +
      `</svg>`;

    // Rows.
    const last = rows[rows.length - 1];
    const H = Math.max(last ? last.y + last.h : 0, 1);
    const out: string[] = [];
    out.push(
      `<defs>` +
        `<pattern id="rs-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
        `<rect width="8" height="8" fill="#26303b"/><rect width="4" height="8" fill="#9aa7b6"/></pattern>` +
        `<clipPath id="rs-clip"><rect x="${labelW}" y="0" width="${plotW}" height="${H}"/></clipPath>` +
        `</defs>`,
    );
    rows.forEach((r, i) =>
      out.push(
        r.kind === 'spawn'
          ? this.spawnRowSvg(r, labelW, totalW, x, plotRight, sel)
          : r.compact
            ? this.compactRowSvg(r, totalW, x)
            : this.rowSvg(r.row, i, r.y, r.h, totalW, x, sel, t),
      ),
    );
    out.push(this.branchesSvg(rows, x));
    // Guides and scrubber above the rows.
    out.push(`<g clip-path="url(#rs-clip)" class="overlay">`);
    if (dim) {
      out.push(
        `<rect class="dim" x="${x(dim.from)}" y="0" width="${Math.max(0, plotRight - x(dim.from))}" height="${H}"/>`,
      );
      out.push(`<line class="scrub" x1="${x(dim.from)}" y1="0" x2="${x(dim.from)}" y2="${H}"/>`);
    }
    for (const f of flags) {
      out.push(`<line class="capline" x1="${x(f.tick)}" y1="0" x2="${x(f.tick)}" y2="${H}"/>`);
    }
    if (sel) {
      const gx = x(sel.kind === 'new' ? sel.entryTick : sel.resumeTick);
      out.push(`<line class="guide" x1="${gx}" y1="0" x2="${gx}" y2="${H}"/>`);
    }
    out.push(`</g>`);
    // Labels (fixed column over the clipped plot).
    rows.forEach((r) =>
      out.push(
        r.kind === 'spawn'
          ? this.spawnLabelSvg(r, labelW, sel)
          : r.compact
            ? `<rect class="lbl-compact" x="0" y="${r.y}" width="${labelW}" height="${r.h}"/>`
            : this.labelSvg(r, labelW, sel),
      ),
    );
    this.rowsWrap.innerHTML = `<svg class="rs-rows-svg" width="${totalW}" height="${H}">${out.join('')}</svg>`;
    this.rowsWrap.style.height = `${H}px`;
    this.renderMoney(labelW, totalW, x, sel);
  }

  /** (PHASE11) The balance over battle time, on the timeline's own scale ([D51]). */
  private renderMoney(
    labelW: number,
    totalW: number,
    x: (t: number) => number,
    sel: SpawnOption | null,
  ): void {
    const l = shownEconomy(this.props);
    this.moneyEl.hidden = !l;
    if (!l) return;
    const H = MONEY_H;
    const end = Math.max(this.domain.to, ...l.purchases.map((p) => p.tick));
    const pts = moneyCurve(l, end);
    const lo = Math.min(0, ...pts.map((p) => p.v));
    const hi = Math.max(1, ...pts.map((p) => p.v));
    const y = (v: number) => r1(H - 6 - ((v - lo) / (hi - lo)) * (H - 14));
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t)} ${y(p.v)}`).join('');
    const s: string[] = [];
    s.push(
      `<defs><clipPath id="rs-clip-money"><rect x="${labelW}" y="0" width="${totalW - labelW}" height="${H}"/></clipPath></defs>`,
    );
    s.push(`<text class="mn-lbl" x="8" y="${r1(H / 2 + 4)}">${esc(str('money.title'))}</text>`);
    s.push(`<g clip-path="url(#rs-clip-money)">`);
    if (lo < 0) {
      s.push(
        `<rect class="mn-debt" x="${labelW}" y="${y(0)}" width="${totalW - labelW}" height="${r1(H - y(0))}"/>`,
      );
    }
    s.push(`<line class="mn-zero" x1="${labelW}" y1="${y(0)}" x2="${totalW}" y2="${y(0)}"/>`);
    s.push(`<path class="mn-line" d="${path}"/>`);
    for (const b of l.bounties) {
      const tip = esc(str('money.bountyTip', { money: formatMoney(b.amount) }));
      s.push(
        `<circle class="mn-bounty" cx="${x(b.tick)}" cy="${y(balanceAt(l, b.tick))}" r="2.5" data-tip="${tip}"/>`,
      );
    }
    for (const p of l.purchases) {
      const tip = esc(
        str('money.purchaseTip', {
          role: str(roleDef(p.roleId).nameKey),
          money: formatMoney(p.cost),
        }),
      );
      s.push(
        `<circle class="mn-buy" cx="${x(p.tick)}" cy="${y(balanceAt(l, p.tick))}" r="3.5" data-tip="${tip}"/>`,
      );
    }
    if (sel?.kind === 'new') {
      const gx = x(sel.entryTick);
      const v = balanceAt(l, sel.entryTick);
      s.push(`<line class="guide" x1="${gx}" y1="0" x2="${gx}" y2="${H}"/>`);
      s.push(
        `<g class="mn-sel" data-tip="${esc(moneyTip(l, sel.entryTick))}"><circle cx="${gx}" cy="${y(v)}" r="4.5"/>` +
          `<text x="${gx + 7}" y="${Math.max(11, y(v) - 6)}">${esc(formatMoney(v))}</text></g>`,
      );
    }
    s.push(`</g>`);
    this.moneyEl.innerHTML = `<svg class="rs-money-svg" width="${totalW}" height="${H}">${s.join('')}</svg>`;
  }

  private rowSvg(
    r: LaneRow,
    i: number,
    y0: number,
    rowH: number,
    totalW: number,
    x: (t: number) => number,
    sel: SpawnOption | null,
    t: number,
  ): string {
    const cy = r1(y0 + rowH / 2);
    const lane = r.lane;
    const isSel = sel?.kind === 'resume' && sel.soldierId === r.soldierId;
    const pulse = this.pulses.get(r.soldierId);
    const pulseAge = pulse ? t - pulse.start : Infinity;
    const cls = [
      'row',
      i % 2 ? 'odd' : 'even',
      isSel ? 'sel' : '',
      r.neverSpawned ? 'never' : '',
      pulseAge < PULSE_MS ? 'pulse' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const delay = pulseAge < PULSE_MS ? ` style="animation-delay:${-Math.round(pulseAge)}ms"` : '';
    const s: string[] = [];
    s.push(`<g class="${cls}" data-row="${esc(r.soldierId)}">`);
    s.push(`<rect class="row-bg"${delay} x="0" y="${y0}" width="${totalW}" height="${rowH}"/>`);
    s.push(`<g clip-path="url(#rs-clip)">`);
    const bar = Math.max(4, Math.min(8, rowH * 0.18));
    for (const sp of displaySpans(lane.spans)) {
      const x1 = x(sp.from);
      const x2 = Math.max(x1 + 1, x(sp.to + 1));
      const c = spanClass(sp.kind);
      if (sp.kind === 'alive') {
        s.push(
          `<rect class="${c}" x="${x1}" y="${r1(cy - bar / 2)}" width="${r1(x2 - x1)}" height="${r1(bar)}" rx="${r1(bar / 2)}"/>`,
        );
      } else if (sp.kind === 'unresolved') {
        s.push(
          `<rect class="${c}" x="${x1}" y="${r1(cy - bar * 0.75)}" width="${r1(x2 - x1)}" height="${r1(bar * 1.5)}" fill="url(#rs-hatch)"/>`,
        );
      } else {
        s.push(`<line class="${c}" x1="${x1}" y1="${cy}" x2="${x2}" y2="${cy}"/>`);
      }
    }
    const flash = this.flashes.get(r.soldierId);
    if (flash && t - flash.start < FLASH_MS) {
      const d = -Math.round(t - flash.start);
      for (const fr of flash.ranges) {
        const x1 = x(fr.from);
        const x2 = Math.max(x1 + 2, x(fr.to + 1));
        s.push(
          `<rect class="flash fl-${fr.kind}" style="animation-delay:${d}ms" x="${x1}" y="${r1(cy - rowH * 0.32)}" width="${r1(x2 - x1)}" height="${r1(rowH * 0.64)}" rx="4"/>`,
        );
      }
    }
    // Spawn tick.
    if (!r.neverSpawned) {
      s.push(
        `<line class="start" x1="${x(lane.recordedFrom)}" y1="${r1(cy - bar)}" x2="${x(lane.recordedFrom)}" y2="${r1(cy + bar)}"/>`,
      );
    }
    // Subtle event markers.
    if (this.settings.eventMarkers && !r.neverSpawned) {
      for (const m of lane.markers) {
        if (!isEventMarker(m)) continue;
        const mx = x(m.tick);
        const tip = esc(markerTooltip(m, r.ordinal));
        if (m.kind === 'capture') {
          s.push(
            `<g class="mk mk-capture" data-tip="${tip}"><circle class="hit" cx="${mx}" cy="${cy}" r="10"/>` +
              flagSvg(mx, r1(cy - bar / 2 - 1), 13) +
              `</g>`,
          );
          continue;
        }
        s.push(
          `<g class="mk mk-${m.kind}" data-tip="${tip}"><circle class="hit" cx="${mx}" cy="${cy}" r="10"/>` +
            `<rect class="dot" x="${r1(mx - 3)}" y="${r1(cy - bar / 2 - 7)}" width="6" height="6" transform="rotate(45 ${mx} ${r1(cy - bar / 2 - 4)})"/></g>`,
        );
      }
    }
    // End glyph: X and O dominate.
    const es = endStyle(lane.end);
    // (PHASE12-d) Only an O that's actually offered can be picked (too hurt: [D76]).
    if (es.selectable) {
      es.selectable = this.props.options.some(
        (o) => o.kind === 'resume' && o.soldierId === r.soldierId,
      );
      if (!es.selectable) es.cls += ' weak';
    }
    // (PHASE12-d) HP left at the O: a small bar under it.
    if (lane.end.kind === 'open' && lane.end.hp !== undefined && es.tick !== null) {
      const hx = x(es.tick);
      const w = 22;
      const hpc = lane.end.hp > 0.5 ? 'hp-ok' : lane.end.hp > 0.25 ? 'hp-low' : 'hp-crit';
      s.push(
        `<rect class="hp-bg" x="${r1(hx - w / 2)}" y="${r1(cy + rowH * 0.32)}" width="${w}" height="3" rx="1.5"/>` +
          `<rect class="hp ${hpc}" x="${r1(hx - w / 2)}" y="${r1(cy + rowH * 0.32)}" width="${r1(w * lane.end.hp)}" height="3" rx="1.5"/>`,
      );
    }
    if (es.glyph && es.tick !== null) {
      const gx = x(es.tick);
      const g = Math.max(8, Math.min(15, rowH * 0.34));
      const tip = esc(endTooltip(lane.end, r.ordinal));
      if (es.selectable) {
        const key = `resume:${r.soldierId}`;
        s.push(
          `<g class="end ${es.cls}${isSel ? ' sel' : ''}" data-select="${esc(key)}" data-tip="${tip}">` +
            (isSel ? `<circle class="sel-ring" cx="${gx}" cy="${cy}" r="${r1(g + 6)}"/>` : '') +
            glyphSvg(es.glyph, gx, cy, g) +
            `<circle class="hit" cx="${gx}" cy="${cy}" r="22"/></g>`,
        );
      } else {
        s.push(
          `<g class="end ${es.cls}" data-tip="${tip}">${glyphSvg(es.glyph, gx, cy, g)}<circle class="hit" cx="${gx}" cy="${cy}" r="14"/></g>`,
        );
      }
    } else if (lane.end.kind === 'unresolved') {
      s.push(
        `<g class="end" data-tip="${esc(endTooltip(lane.end, r.ordinal))}"><circle class="hit" cx="${x(lane.recordedTo)}" cy="${cy}" r="12"/><text class="q" x="${x(lane.recordedTo) + 8}" y="${cy + 5}">?</text></g>`,
      );
    }
    s.push(`</g></g>`);
    return s.join('');
  }

  /** A soldier's label: their role icon and number (PHASE12-c). */
  private labelSvg(row: LaneTimelineRow, labelW: number, sel: SpawnOption | null): string {
    const r = row.row;
    const { y: y0, h } = row;
    const isSel = sel?.kind === 'resume' && sel.soldierId === r.soldierId;
    const tip = esc(
      r.neverSpawned
        ? endTooltip(r.lane.end, r.ordinal)
        : `${str(roleDef(r.roleId).nameKey)} · ${r.label} · ${r.spawnName}`,
    );
    const icon = Math.min(18, h - 6);
    return (
      `<g class="lbl${isSel ? ' sel' : ''}${r.neverSpawned ? ' never' : ''}${row.interactive ? '' : ' inert'}" data-tip="${tip}">` +
      `<rect x="0" y="${y0}" width="${labelW}" height="${h}"/>` +
      roleIconG(r.roleId, 8, r1(y0 + (h - icon) / 2), icon) +
      `<text class="name" x="${12 + icon}" y="${r1(y0 + h / 2 + 5)}">${esc(str('respawn.timeline.soldierShort', { n: r.ordinal }))}</text>` +
      `</g>`
    );
  }

  /** (PHASE12-d) A folded soldier: a thin line from spawn to end, a dot for how it ends. */
  private compactRowSvg(row: LaneTimelineRow, totalW: number, x: (t: number) => number): string {
    const lane = row.row.lane;
    const cy = r1(row.y + row.h / 2);
    const es = endStyle(lane.end);
    const endT = es.tick ?? lane.recordedTo;
    return (
      `<g class="row compact" data-row="${esc(row.row.soldierId)}">` +
      `<rect class="row-bg" x="0" y="${row.y}" width="${totalW}" height="${row.h}"/>` +
      `<g clip-path="url(#rs-clip)">` +
      `<line class="cl-line" x1="${x(lane.recordedFrom)}" y1="${cy}" x2="${x(endT)}" y2="${cy}"/>` +
      (es.glyph ? `<circle class="cl-end ${es.cls}" cx="${x(endT)}" cy="${cy}" r="3"/>` : '') +
      `</g></g>`
    );
  }

  /**
   * (PHASE12-c) A spawn point's label: a fold toggle (▾ / ▸) and its name. Tapping the name
   * picks the spawn; tapping the toggle folds its soldiers into thin lines (PHASE12-d).
   */
  private spawnLabelSvg(row: SpawnTimelineRow, labelW: number, sel: SpawnOption | null): string {
    const isSel = sel?.kind === 'new' && sel.spawnPointId === row.spawnPointId;
    const pick = row.key ? ` data-select="${esc(row.key)}"` : '';
    const cy = r1(row.y + row.h / 2 + 4);
    const fold =
      row.count > 0
        ? `<g class="fold" data-fold="${esc(row.spawnPointId)}"><rect class="hit" x="0" y="${row.y}" width="18" height="${row.h}"/>` +
          `<text class="tw" x="4" y="${cy}">${row.collapsed ? '▸' : '▾'}</text></g>`
        : '';
    return (
      `<g class="lbl spawn${isSel ? ' sel' : ''}${row.option ? '' : ' closed'}">` +
      `<rect x="0" y="${row.y}" width="${labelW}" height="${row.h}"/>` +
      `<g${pick} data-tip="${esc(row.name)}"><rect class="hit" x="18" y="${row.y}" width="${labelW - 18}" height="${row.h}"/>` +
      `<text class="name" x="18" y="${cy}">${esc(row.name)}</text></g>` +
      fold +
      `</g>`
    );
  }

  /**
   * (PHASE12-c) A spawn point's row: a track from when it opened, ticks for the soldiers who
   * entered there, and the marker at its next entry slot ([D7]) — tap it to pick that spawn.
   * A point not offered right now (closed, lost) has no marker.
   */
  private spawnRowSvg(
    row: SpawnTimelineRow,
    labelW: number,
    totalW: number,
    x: (t: number) => number,
    plotRight: number,
    sel: SpawnOption | null,
  ): string {
    const { y: y0, h, option: o } = row;
    const cy = r1(y0 + h / 2);
    const isSel = sel?.kind === 'new' && sel.spawnPointId === row.spawnPointId;
    const s: string[] = [];
    s.push(`<g class="row spawnrow${isSel ? ' sel' : ''}${o ? '' : ' closed'}">`);
    s.push(`<rect class="row-bg" x="0" y="${y0}" width="${totalW}" height="${h}"/>`);
    s.push(`<g clip-path="url(#rs-clip)">`);
    const x0 = Math.max(labelW, x(row.openTick));
    s.push(`<line class="sp-track" x1="${x0}" y1="${cy}" x2="${plotRight}" y2="${cy}"/>`);
    for (const e of row.entries) {
      s.push(
        `<line class="sp-entry" x1="${x(e)}" y1="${r1(cy - 4)}" x2="${x(e)}" y2="${r1(cy + 4)}"/>`,
      );
    }
    if (o && row.key) {
      const money = optionMoney(o, this.props);
      const tip = esc(
        [
          str('respawn.spawn.rowTip', { place: row.name, time: formatBattleTime(o.entryTick) }),
          money?.text,
        ]
          .filter(Boolean)
          .join(' · '),
      );
      const mx = x(o.entryTick);
      const a = Math.max(6, Math.min(10, h * 0.32));
      s.push(
        `<g class="sp-next${isSel ? ' sel' : ''}" data-select="${esc(row.key)}" data-tip="${tip}">` +
          (isSel ? `<circle class="sel-ring" cx="${mx}" cy="${cy}" r="${r1(a + 5)}"/>` : '') +
          `<path class="sp-chev" d="M${r1(mx - a)} ${r1(cy + a * 0.6)}L${mx} ${r1(cy - a * 0.7)}L${r1(mx + a)} ${r1(cy + a * 0.6)}Z"/>` +
          `<circle class="hit" cx="${mx}" cy="${cy}" r="22"/></g>`,
      );
    }
    s.push(`</g></g>`);
    return s.join('');
  }

  /**
   * (PHASE12-d) Branch lines, like a git graph: from each spawn point's row down to each of its
   * soldiers, at the moment they entered.
   */
  private branchesSvg(rows: readonly TimelineRow[], x: (t: number) => number): string {
    const out: string[] = [];
    let spawn: SpawnTimelineRow | null = null;
    for (const r of rows) {
      if (r.kind === 'spawn') {
        spawn = r;
        continue;
      }
      if (!spawn || spawn.spawnPointId !== r.spawnPointId) continue;
      const bx = x(r.spawnTick);
      out.push(
        `<path class="branch${r.compact ? ' compact' : ''}" d="M${bx} ${r1(spawn.y + spawn.h / 2)}V${r1(r.y + r.h / 2)}"/>`,
      );
    }
    return `<g clip-path="url(#rs-clip)" class="branches">${out.join('')}</g>`;
  }
}

/** The four end glyphs, centered at (cx, cy) with radius g. */
export function glyphSvg(glyph: '✓' | 'X' | 'O' | '!', cx: number, cy: number, g: number): string {
  const c = (v: number) => r1(v);
  switch (glyph) {
    case 'X': {
      const d = g * 0.8;
      return (
        `<circle class="g-back" cx="${c(cx)}" cy="${c(cy)}" r="${c(g + 1)}"/>` +
        `<path class="g-x" d="M${c(cx - d)} ${c(cy - d)}L${c(cx + d)} ${c(cy + d)}M${c(cx + d)} ${c(cy - d)}L${c(cx - d)} ${c(cy + d)}"/>`
      );
    }
    case 'O':
      return `<circle class="g-o" cx="${c(cx)}" cy="${c(cy)}" r="${c(g * 0.85)}"/>`;
    case '!':
      return (
        `<circle class="g-bang" cx="${c(cx)}" cy="${c(cy)}" r="${c(g * 0.9)}"/>` +
        `<text class="g-bang-t" x="${c(cx)}" y="${c(cy + g * 0.42)}" font-size="${c(g * 1.3)}">!</text>`
      );
    case '✓':
      return (
        `<circle class="g-check" cx="${c(cx)}" cy="${c(cy)}" r="${c(g * 0.9)}"/>` +
        `<path class="g-check-t" d="M${c(cx - g * 0.45)} ${c(cy)}L${c(cx - g * 0.1)} ${c(cy + g * 0.38)}L${c(cx + g * 0.5)} ${c(cy - g * 0.38)}"/>`
      );
  }
}

/** (05-a) A little flag on a pole whose foot is at (x, y), `h` px tall. */
export function flagSvg(x: number, y: number, h: number): string {
  const c = (v: number) => r1(v);
  const top = y - h;
  return (
    `<line class="pole" x1="${c(x)}" y1="${c(y)}" x2="${c(x)}" y2="${c(top)}" stroke="#d6f5e0" stroke-width="1.5"/>` +
    `<path class="flag" d="M${c(x)} ${c(top)}L${c(x + h * 0.6)} ${c(top + h * 0.22)}L${c(x)} ${c(top + h * 0.45)}Z"/>`
  );
}
