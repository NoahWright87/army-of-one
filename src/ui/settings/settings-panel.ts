/**
 * Dev settings panel (DOM overlay, F2). One tab per settings group (the last one picked is
 * remembered), a control per type. Changes go straight to the SettingsStore (which persists them).
 * Big tabs (sim tuning) get a filter box and sub-headings by their first path segment.
 */
import { hasString, str, strDynamic } from '../../content/strings';
import { el, injectStyle } from '../dom';
import type { SettingDef, SettingsStore } from './registry';

export interface PanelAction {
  label: string;
  run: () => void;
}

/** Tabs with more rows than this get a filter box. */
const FILTER_FROM = 25;
const TAB_KEY = 'aoo:settings:tab';

const PANEL_CSS = `
.aoo-settings { position: fixed; top: 12px; right: 12px; width: 360px; max-width: calc(100% - 24px);
  max-height: calc(100% - 24px); display: flex; flex-direction: column;
  background: rgba(16,20,24,.96); color: #e6e9ec; font: 12px/1.35 system-ui, sans-serif;
  border: 1px solid #39424c; border-radius: 6px; z-index: 30; box-sizing: border-box; }
.aoo-settings[hidden] { display: none; }
.aoo-settings .head { padding: 10px 12px 0; flex: none; }
.aoo-settings .title { display: flex; align-items: baseline; gap: 8px; }
.aoo-settings h2 { font-size: 14px; margin: 0; }
.aoo-settings .hint { color: #8a96a3; flex: 1; }
.aoo-settings .close { padding: 0 7px; cursor: pointer; font-size: 14px; }
.aoo-settings .tabs { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 8px;
  border-bottom: 1px solid #2b333b; }
.aoo-settings .tab { padding: 5px 8px; cursor: pointer; border-radius: 4px 4px 0 0;
  border: 1px solid transparent; border-bottom: 0; background: none; color: #9fb3c8; }
.aoo-settings .tab:hover { color: #e6e9ec; }
.aoo-settings .tab.on { background: #222a32; border-color: #3c4650; color: #fff; }
.aoo-settings .tab .dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%;
  background: #ffd34d; margin-left: 4px; vertical-align: middle; }
.aoo-settings .filter { width: 100%; box-sizing: border-box; margin: 8px 0 0; padding: 4px 6px; }
.aoo-settings .body { overflow: auto; padding: 4px 12px 10px; flex: 1 1 auto; min-height: 0; }
.aoo-settings .note { color: #8a96a3; margin: 6px 0 2px; }
.aoo-settings h3 { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #9fb3c8;
  margin: 10px 0 4px; border-bottom: 1px solid #2b333b; padding-bottom: 2px; }
.aoo-settings .row { display: grid; grid-template-columns: 1fr auto 16px; gap: 6px; align-items: center;
  padding: 2px 0; }
.aoo-settings .row.changed label { color: #ffd34d; }
.aoo-settings .ctl { display: flex; align-items: center; gap: 4px; justify-content: flex-end; }
.aoo-settings input[type=range] { width: 100px; }
.aoo-settings .num { width: 44px; text-align: right; font-variant-numeric: tabular-nums; color: #c8d0d8; }
.aoo-settings select, .aoo-settings button, .aoo-settings input[type=search] { font: inherit;
  background: #222a32; color: #e6e9ec; border: 1px solid #3c4650; border-radius: 3px; }
.aoo-settings select { max-width: 170px; }
.aoo-settings .reset { padding: 0 3px; cursor: pointer; visibility: hidden; }
.aoo-settings .row.changed .reset { visibility: visible; }
.aoo-settings .empty { color: #8a96a3; padding: 8px 0; }
.aoo-settings .actions { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 12px 10px;
  border-top: 1px solid #2b333b; flex: none; }
`;

/** Settings grouped by `group`, in registration order. */
export function groupSettings(defs: readonly SettingDef[]): Map<string, SettingDef[]> {
  const groups = new Map<string, SettingDef[]>();
  for (const d of defs) {
    const g = groups.get(d.group) ?? [];
    g.push(d);
    groups.set(d.group, g);
  }
  return groups;
}

/** Rows whose label or id contain every word of `query` (case-insensitive). */
export function filterSettings(defs: readonly SettingDef[], query: string): SettingDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...defs];
  return defs.filter((d) => {
    const hay = `${d.label} ${d.id}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Sub-heading for a row in a big tab: the first segment of a dotted label ("soldier.speed"). */
export function subGroupOf(def: SettingDef): string | null {
  const i = def.label.indexOf('.');
  return i > 0 && !def.label.includes(' ') ? def.label.slice(0, i) : null;
}

/** A tab's short name: `<group>.tab` if there is one, else the group's label. */
function tabLabel(group: string): string {
  const short = `${group}.tab`;
  return hasString(short) ? str(short) : strDynamic(group);
}

function loadTab(): string | null {
  try {
    return window.localStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
}

function saveTab(tab: string): void {
  try {
    window.localStorage.setItem(TAB_KEY, tab);
  } catch {
    // Not remembered; fine.
  }
}

export class SettingsPanel {
  readonly root: HTMLDivElement;
  private actions: PanelAction[] = [];
  private tab: string | null = loadTab();
  private readonly tabsEl = el('div', 'tabs');
  private readonly filterEl = el('input', 'filter');
  private readonly bodyEl = el('div', 'body');
  private readonly actionsEl = el('div', 'actions');
  /** Filter text per tab, so switching tabs doesn't lose it. */
  private readonly queries = new Map<string, string>();

  constructor(
    parent: HTMLElement,
    private readonly store: SettingsStore,
  ) {
    injectStyle('aoo-settings-css', PANEL_CSS);
    this.root = el('div', 'aoo-settings');
    this.root.hidden = true;
    const close = el('button', 'close', '×');
    close.title = str('settings.close');
    close.onclick = () => this.toggle(false);
    const title = el('div', 'title');
    title.append(
      el('h2', '', str('settings.title')),
      el('div', 'hint', str('settings.hint')),
      close,
    );
    this.filterEl.type = 'search';
    this.filterEl.placeholder = str('settings.filter');
    this.filterEl.oninput = () => {
      if (this.tab) this.queries.set(this.tab, this.filterEl.value);
      this.renderBody();
    };
    const head = el('div', 'head');
    head.append(title, this.tabsEl, this.filterEl);
    this.root.append(head, this.bodyEl, this.actionsEl);
    parent.appendChild(this.root);
    // Keep keyboard input inside the panel from steering the soldier.
    for (const t of ['keydown', 'keyup'] as const) {
      this.root.addEventListener(t, (e) => {
        if ((e as KeyboardEvent).key !== 'F2') e.stopPropagation();
      });
    }
    store.subscribe(() => {
      if (!this.root.hidden) this.render();
    });
  }

  addAction(action: PanelAction): void {
    this.actions.push(action);
    if (!this.root.hidden) this.render();
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  toggle(force?: boolean): void {
    this.root.hidden = !(force ?? this.root.hidden);
    if (!this.root.hidden) this.render();
  }

  private groups(): Map<string, SettingDef[]> {
    return groupSettings(this.store.definitions());
  }

  private render(): void {
    const groups = this.groups();
    if (!this.tab || !groups.has(this.tab)) this.tab = groups.keys().next().value ?? null;
    this.tabsEl.replaceChildren();
    for (const [group, defs] of groups) {
      const b = el('button', 'tab' + (group === this.tab ? ' on' : ''), tabLabel(group));
      b.title = strDynamic(group);
      // A dot on tabs with something changed from its default.
      if (defs.some((d) => !this.store.isDefault(d.id))) b.append(el('span', 'dot'));
      b.onclick = () => {
        this.tab = group;
        saveTab(group);
        this.render();
        this.bodyEl.scrollTop = 0;
      };
      this.tabsEl.append(b);
    }
    this.renderBody();
    this.actionsEl.replaceChildren();
    for (const a of this.actions) {
      const b = el('button', '', a.label);
      b.onclick = () => a.run();
      this.actionsEl.append(b);
    }
    const resetAll = el('button', '', str('settings.resetAll'));
    resetAll.onclick = () => this.store.reset();
    this.actionsEl.append(resetAll);
  }

  private renderBody(): void {
    const focusId = (document.activeElement as HTMLElement | null)?.dataset?.settingId;
    const scroll = this.bodyEl.scrollTop;
    const tab = this.tab;
    const defs = (tab && this.groups().get(tab)) || [];
    const big = defs.length > FILTER_FROM;
    this.filterEl.hidden = !big;
    const query = big && tab ? (this.queries.get(tab) ?? '') : '';
    if (this.filterEl.value !== query) this.filterEl.value = query;
    this.bodyEl.replaceChildren();
    // The tab's full name, when the tab shows a short one (e.g. "applies on restart").
    if (tab && tabLabel(tab) !== strDynamic(tab)) {
      this.bodyEl.append(el('div', 'note', strDynamic(tab)));
    }
    const shown = filterSettings(defs, query);
    let sub: string | null = null;
    for (const def of shown) {
      const s = big ? subGroupOf(def) : null;
      if (s && s !== sub) this.bodyEl.append(el('h3', '', s));
      sub = s;
      this.bodyEl.append(this.row(def));
    }
    if (shown.length === 0) this.bodyEl.append(el('div', 'empty', str('settings.noMatch')));
    this.bodyEl.scrollTop = scroll;
    if (focusId) {
      this.bodyEl.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(focusId)}"]`)?.focus();
    }
  }

  private row(def: SettingDef): HTMLElement {
    const row = el('div', 'row' + (this.store.isDefault(def.id) ? '' : ' changed'));
    const label = el('label', '', def.label);
    label.title = def.id;
    const ctl = el('div', 'ctl');
    const value = this.store.get(def.id);
    if (def.type === 'boolean') {
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = value === true;
      cb.dataset.settingId = def.id;
      cb.onchange = () => this.store.set(def.id, cb.checked);
      ctl.append(cb);
    } else if (def.type === 'number') {
      const range = el('input');
      range.type = 'range';
      range.min = String(def.min);
      range.max = String(def.max);
      range.step = String(def.step);
      range.value = String(value);
      range.dataset.settingId = def.id;
      const num = el('span', 'num', formatNumber(value as number, def.step));
      range.oninput = () => {
        num.textContent = formatNumber(Number(range.value), def.step);
      };
      range.onchange = () => this.store.set(def.id, Number(range.value));
      ctl.append(range, num);
    } else {
      const sel = el('select');
      sel.dataset.settingId = def.id;
      for (const o of def.options) {
        const opt = el('option', '', o.label);
        opt.value = o.value;
        opt.selected = o.value === value;
        sel.append(opt);
      }
      sel.onchange = () => this.store.set(def.id, sel.value);
      ctl.append(sel);
    }
    const reset = el('button', 'reset', '↺');
    reset.title = str('settings.reset');
    reset.onclick = () => this.store.reset(def.id);
    row.append(label, ctl, reset);
    return row;
  }
}

export function formatNumber(v: number, step: number): string {
  const decimals = Math.max(0, Math.min(4, -Math.floor(Math.log10(step))));
  return v.toFixed(decimals);
}
