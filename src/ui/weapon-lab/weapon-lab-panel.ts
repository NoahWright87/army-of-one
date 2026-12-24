/**
 * ([D238]) The weapon lab: a panel over the HQ's range. Pick a weapon and it's in your hands;
 * change a number and the next shot has it; copy every change as JSON. Dev tool: plain look.
 * What the numbers are and mean is `weapon-lab-model.ts`.
 */
import { str, strDynamic, type StringKey } from '../../content/strings';
import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import type { LabTarget } from '../../app/hub';
import { el, injectStyle, setText } from '../dom';
import {
  changedStats,
  DamageMeter,
  exportStats,
  fromShown,
  gunSummary,
  importStats,
  LAB_ITEMS,
  readPath,
  splitPaths,
  statKey,
  stepOf,
  toShown,
  unitOf,
  type LabItem,
  type StatChanges,
} from './weapon-lab-model';

export interface WeaponLabHooks {
  tuning(): Tuning;
  /** These, and nothing else, differ from the official numbers from now on. */
  apply(changes: StatChanges): void;
  take(item: LabItem): void;
  targets(kind: LabTarget): void;
  /** Which build this is, for the JSON. */
  build: string;
  onClose(): void;
}

const TARGETS: readonly LabTarget[] = ['soldier', 'heavy', 'truck', 'tank'];

const CSS = `
.aoo-lab { position: fixed; top: 12px; right: 12px; width: 310px; max-height: calc(100% - 150px); z-index: 28;
  display: flex; flex-direction: column; box-sizing: border-box; background: rgba(16,20,24,.94); color: #e6e9ec;
  font: 13px/1.35 system-ui, sans-serif; border: 1px solid #39424c; border-radius: 8px; padding: 8px 10px; }
.aoo-lab header, .aoo-lab .pick, .aoo-lab .btns { display: flex; gap: 6px; align-items: center; }
.aoo-lab header b { flex: 1; color: #ffd34d; font-size: 15px; }
.aoo-lab button, .aoo-lab select, .aoo-lab input, .aoo-lab textarea { font: inherit; color: inherit; background: #20262d;
  border: 1px solid #3c4650; border-radius: 5px; box-sizing: border-box; }
.aoo-lab button { min-height: 32px; padding: 2px 9px; cursor: pointer; touch-action: manipulation; }
.aoo-lab button.main { background: #ffd34d; color: #10140f; font-weight: 700; }
.aoo-lab button:disabled { opacity: .45; cursor: default; }
.aoo-lab select { flex: 1; min-width: 0; min-height: 32px; }
.aoo-lab .body { overflow: auto; overscroll-behavior: contain; margin: 6px 0; min-height: 0; }
.aoo-lab .btns { flex-wrap: wrap; margin-top: 6px; }
.aoo-lab .btns span, .aoo-lab .pick span { color: #9aa4ae; }
.aoo-lab .sum { margin: 6px 0 0; color: #c9d3dc; }
.aoo-lab .meter { color: #8fd18f; min-height: 18px; }
.aoo-lab .hint { color: #9aa4ae; font-size: 12px; margin: 4px 0; }
.aoo-lab h4 { margin: 10px 0 3px; font-size: 12px; color: #9fb3c8; }
.aoo-lab .stat { display: grid; grid-template-columns: 1fr 76px 24px 28px; gap: 5px; align-items: center; padding: 1px 0; }
.aoo-lab .stat input { width: 100%; min-height: 26px; text-align: right; }
.aoo-lab .stat small { color: #9aa4ae; }
.aoo-lab .stat.changed label { color: #ffd34d; }
.aoo-lab .stat button { min-height: 26px; padding: 0; visibility: hidden; }
.aoo-lab .stat.changed button { visibility: visible; }
.aoo-lab textarea { width: 100%; height: 90px; font: 11px/1.3 ui-monospace, monospace; margin-top: 6px; }
.aoo-lab.small .body, .aoo-lab.small footer { display: none; }
.aoo-lab .targets { min-height: 28px; }
@media (max-width: 700px), (max-height: 500px) {
  .aoo-lab { top: max(6px, env(safe-area-inset-top)); right: 6px; max-height: 56%; overflow: auto;
    overscroll-behavior: contain; padding-top: 0; }
  /* Too little room for fixed rows: everything under the title scrolls. */
  .aoo-lab > * { flex: none; }
  .aoo-lab .body { overflow: visible; }
  .aoo-lab header { position: sticky; top: 0; z-index: 1; background: #101418; padding: 5px 0; }
  .aoo-lab button, .aoo-lab select { min-height: 36px; }
  .aoo-lab input, .aoo-lab select, .aoo-lab textarea { font-size: 16px; }
}
@media (max-width: 700px) and (orientation: portrait) { .aoo-lab { left: 6px; width: auto; } }
`;

const isField = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement ||
  t instanceof HTMLSelectElement ||
  t instanceof HTMLTextAreaElement;

export class WeaponLab {
  private readonly root = el('div', 'aoo-lab');
  private readonly body = el('div', 'body');
  private readonly select = el('select');
  private readonly summary = el('p', 'sum');
  private readonly meterLine = el('div', 'meter');
  private readonly count = el('span');
  private readonly status = el('div', 'hint');
  private readonly text = el('textarea');
  private readonly load = el('button', '', str('lab.load'));
  private readonly meter = new DamageMeter();
  private item: LabItem = LAB_ITEMS[0]!;
  private hovering = false;
  private pressing = false;
  private readonly undo: (() => void)[] = [];

  constructor(
    parent: HTMLElement,
    private readonly hooks: WeaponLabHooks,
  ) {
    injectStyle('aoo-lab-css', CSS);
    this.build();
    parent.append(this.root);
    this.listen();
    this.pick(this.item);
  }

  /** The mouse is on the panel: its clicks aren't shots. */
  blocksFire(): boolean {
    return this.hovering || this.pressing;
  }

  hit(amount: number, tick: number): void {
    this.meter.hit(amount, tick);
    this.showMeter();
  }

  close(): void {
    for (const f of this.undo) f();
    this.root.remove();
    this.hooks.onClose();
  }

  private listen(): void {
    const r = this.root;
    r.addEventListener('pointerenter', (e) => (this.hovering = e.pointerType === 'mouse'));
    r.addEventListener('pointerleave', () => (this.hovering = false));
    r.addEventListener('pointerdown', () => (this.pressing = true));
    const up = () => (this.pressing = false);
    // Back to the game: the next key steers the soldier, not the last number box.
    const away = (e: PointerEvent) => {
      const at = document.activeElement;
      if (at instanceof HTMLElement && r.contains(at) && !r.contains(e.target as Node)) at.blur();
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('pointerdown', away, true);
    this.undo.push(() => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('pointerdown', away, true);
    });
    // Typing a number doesn't walk or throw; a pressed button gives the keyboard back.
    for (const t of ['keydown', 'keyup'] as const) {
      r.addEventListener(t, (e) => {
        if (!isField(e.target)) return;
        e.stopPropagation();
        const leave = e.key === 'Escape' || (e.key === 'Enter' && e.target !== this.text);
        if (t === 'keydown' && leave) (e.target as HTMLElement).blur();
      });
    }
    r.addEventListener('click', (e) => {
      if (e.target instanceof HTMLButtonElement) e.target.blur();
    });
  }

  private button(key: StringKey, run: () => void, cls = ''): HTMLButtonElement {
    const b = el('button', cls, str(key));
    b.type = 'button';
    b.onclick = run;
    return b;
  }

  private build(): void {
    const header = el('header');
    const fold = this.button('lab.fold', () => {
      const small = this.root.classList.toggle('small');
      fold.textContent = str(small ? 'lab.unfold' : 'lab.fold');
    });
    header.append(
      el('b', '', str('lab.title')),
      fold,
      this.button('lab.close', () => this.close()),
    );

    const step = (by: number) => {
      const n = LAB_ITEMS.length;
      this.pick(LAB_ITEMS[(LAB_ITEMS.indexOf(this.item) + by + n) % n]!);
    };
    const row = el('div', 'pick');
    row.style.marginTop = '6px';
    this.select.setAttribute('aria-label', str('lab.weapon'));
    this.select.onchange = () => {
      this.pick(LAB_ITEMS.find((i) => i.id === this.select.value)!);
      this.select.blur();
    };
    row.append(
      this.button('lab.prev', () => step(-1)),
      this.select,
      this.button('lab.next', () => step(1)),
    );

    const targets = el('select');
    targets.className = 'targets';
    targets.setAttribute('aria-label', str('lab.targets'));
    for (const k of TARGETS) {
      const o = el('option', '', str(`lab.target.${k}` as StringKey));
      o.value = k;
      targets.append(o);
    }
    targets.onchange = () => {
      this.hooks.targets(targets.value as LabTarget);
      this.meter.clear();
      this.showMeter();
      targets.blur();
    };
    const second = el('div', 'pick');
    second.append(el('span', '', str('lab.targets')), targets);
    second.style.marginTop = '4px';

    const footer = el('footer');
    const btns = el('div', 'btns');
    this.load.type = 'button';
    this.load.hidden = this.text.hidden = true;
    this.text.spellcheck = false;
    this.text.setAttribute('aria-label', str('lab.json'));
    this.load.onclick = () => this.loadText();
    btns.append(
      this.button('lab.copy', () => this.copy(), 'main'),
      this.button('lab.paste', () => {
        this.text.value = '';
        this.text.hidden = this.load.hidden = false;
        setText(this.status, str('lab.pasteHint'));
        this.text.focus();
      }),
      this.load,
      this.button('lab.resetAll', () => {
        if (window.confirm(str('lab.resetConfirm'))) this.apply({});
      }),
      this.count,
    );
    footer.append(btns, this.text, this.status);
    this.root.append(header, row, second, this.meterLine, this.body, footer);
  }

  private changes(): StatChanges {
    return changedStats(this.hooks.tuning());
  }

  private apply(changes: StatChanges): void {
    this.hooks.apply(changes);
    this.meter.clear();
    this.render();
  }

  private set(path: string, v: number): void {
    this.apply({ ...this.changes(), [path]: v });
    // A fresh magazine of the new size.
    if (/ounds$/.test(path)) this.hooks.take(this.item);
  }

  private pick(item: LabItem): void {
    this.item = item;
    this.hooks.take(item);
    this.meter.clear();
    this.render();
    this.body.scrollTop = 0;
    this.root.scrollTop = 0;
  }

  private copy(): void {
    const json = exportStats(this.changes(), this.hooks.build);
    this.text.hidden = this.load.hidden = true;
    const byHand = () => {
      this.text.value = json;
      this.text.hidden = false;
      this.text.focus();
      this.text.select();
      setText(this.status, str('lab.copyByHand'));
    };
    if (!navigator.clipboard) return byHand();
    navigator.clipboard.writeText(json).then(() => setText(this.status, str('lab.copied')), byHand);
  }

  private loadText(): void {
    const got = importStats(this.text.value);
    if (!got) return setText(this.status, str('lab.badJson'));
    this.apply(got.changes);
    this.text.hidden = this.load.hidden = true;
    const n = Object.keys(got.changes).length;
    setText(
      this.status,
      got.skipped ? str('lab.loadedSome', { n, skipped: got.skipped }) : str('lab.loaded', { n }),
    );
  }

  private showMeter(): void {
    const m = this.meter;
    setText(
      this.meterLine,
      m.hits
        ? str('lab.meter', {
            damage: Math.round(m.damage),
            hits: m.hits,
            seconds: m.seconds.toFixed(1),
          })
        : str('lab.meterNone'),
    );
  }

  private render(): void {
    const t = this.hooks.tuning();
    const changes = this.changes();
    const n = Object.keys(changes).length;
    setText(this.count, str('lab.count', { n }));
    this.select.replaceChildren(
      ...LAB_ITEMS.map((i) => {
        const mark = splitPaths(i).own.some((p) => p in changes) ? ' •' : '';
        const o = el('option', '', str(i.nameKey) + mark);
        o.value = i.id;
        o.selected = i === this.item;
        return o;
      }),
    );
    this.showMeter();

    const s = gunSummary(t, this.item);
    this.summary.hidden = !s;
    if (s) {
      setText(
        this.summary,
        str('lab.summary', {
          shots: s.shotsToKill,
          seconds: s.secondsToKill.toFixed(2),
          rate: s.shotsPerSecond.toFixed(1),
          dps: Math.round(s.damagePerSecond),
          sustained: Math.round(s.sustained),
        }),
      );
    }
    const { own, shared, others } = splitPaths(this.item);
    const parts: HTMLElement[] = [this.summary];
    if (!this.item.variant) parts.push(el('div', 'hint', str('lab.enemies')));
    parts.push(...own.map((p) => this.stat(p, t, p in changes)));
    if (shared.length) {
      const names = others.map((o) => str(o.nameKey)).join(', ');
      parts.push(el('h4', '', str('lab.shared', { names })));
      parts.push(...shared.map((p) => this.stat(p, t, p in changes)));
    }
    if (own.some((p) => p in changes)) {
      const reset = this.button('lab.resetOne', () => {
        const rest = this.changes();
        for (const p of own) delete rest[p];
        this.apply(rest);
      });
      reset.style.marginTop = '8px';
      parts.push(reset);
    }
    parts.push(el('div', 'hint', str('lab.everywhere')));
    this.body.replaceChildren(...parts);
  }

  private stat(path: string, t: Tuning, changed: boolean): HTMLElement {
    const row = el('div', changed ? 'stat changed' : 'stat');
    const def = readPath(DEFAULT_TUNING, path)!;
    const shown = toShown(path, readPath(t, path)!);
    const key = statKey(path);
    const name = strDynamic(`lab.stat.${key}`).replace('lab.stat.', '');
    const label = el('label', '', name);
    label.title = path;
    const input = el('input');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.step = String(stepOf(path));
    input.value = String(shown);
    input.id = `lab:${path}`;
    label.htmlFor = input.id;
    input.onchange = () => {
      const v = input.value.trim() === '' ? null : fromShown(path, Number(input.value));
      if (v === null) {
        input.value = String(shown);
        return;
      }
      const focused = document.activeElement === input;
      this.set(path, v);
      // The arrows change it again and again: the new box keeps the keyboard.
      if (focused) document.getElementById(input.id)?.focus();
    };
    const undo = el('button', '', '↺');
    undo.type = 'button';
    undo.title = str('lab.official', { value: toShown(path, def) });
    undo.setAttribute('aria-label', undo.title);
    undo.onclick = () => this.set(path, def);
    row.append(label, input, el('small', '', unitOf(path)), undo);
    return row;
  }
}
