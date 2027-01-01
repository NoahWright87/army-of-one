/**
 * The loadout screen: pick a class, tap square tiles. Weapon, sidearm (only if
 * the weapon needs one), armor, and one gear row per slot the armor leaves. Every tap is saved.
 * A second tab does the same for the vehicles: weapon and body.
 * Plain DOM over whatever page opened it (the campaign map, the HQ).
 */
import {
  CLASSES,
  kitId,
  rigId,
  startLoadout,
  startRig,
  VEHICLES,
  type LoadoutSet,
  type Rig,
} from '../../content/loadouts';
import { gearIcon } from '../gear-icon';
import { roleIconSvg } from '../../content/role-icons';
import { roleDef } from '../../content/roles';
import { str } from '../../content/strings';
import { DEFAULT_TUNING, type Tuning } from '../../content/tuning';
import { weaponSvg } from '../../content/ui-icons';
import type { ClassId, KitId, RosterKey, VehicleRoleId } from '../../contracts/mission';
import { el, injectStyle } from '../dom';
import type { SettingsStore } from '../settings/registry';
import { createSoldierPreview } from './soldier-preview';
import { createRoleCard, ROLE_CARD_CSS } from '../respawn/role-card-view';
import { timerText } from '../respawn/respawn-model';
import { baseTimerSeconds } from '../../content/spawn-timers';
import {
  draftOf,
  pick,
  pickRig,
  rigRows,
  rowsOf,
  type LoadoutDraft,
  type RowId,
  type Tile,
} from './loadout-model';

export interface LoadoutScreenOptions {
  set: LoadoutSet;
  /** Look only: a campaign under way. */
  locked?: boolean;
  /** The class or vehicle to show first. */
  at?: RosterKey;
  onChange?(set: LoadoutSet): void;
  onClose?(): void;
  /** With these, the soldier is shown as he'll look in battle, with the army's colors to pick. */
  settings?: SettingsStore;
  /** The numbers he fights with in the preview. */
  tuning?: Tuning;
}

const CSS = `
.aoo-kit { position: fixed; inset: 0; z-index: 60; overflow: auto; overscroll-behavior: contain;
  background: #0d1014; color: #e7e9ec; font: 14px/1.35 system-ui, sans-serif;
  padding: max(10px, env(safe-area-inset-top)) 12px max(16px, env(safe-area-inset-bottom)); }
.aoo-kit .in { max-width: 560px; margin: 0 auto; }
.aoo-kit header { position: sticky; top: calc(-1 * max(10px, env(safe-area-inset-top))); z-index: 2;
  background: #0d1014; padding: 6px 0; display: flex; align-items: center; gap: 10px; }
.aoo-kit h1 { flex: 1; margin: 0; font-size: 20px; color: #ffd34d; }
.aoo-kit button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; }
.aoo-kit .done { min-height: 44px; padding: 0 20px; border: 0; border-radius: 8px; background: #ffd34d;
  color: #10140f; font-weight: 700; font-size: 16px; }
.aoo-kit .lock { margin: 0 0 8px; color: #f0b37e; }
.aoo-kit .tabs { display: flex; gap: 6px; margin-bottom: 8px; }
.aoo-kit .tabs button { flex: 1; min-height: 44px; border: 0; border-bottom: 3px solid #343c46;
  background: none; color: #9aa6b2; font-weight: 700; }
.aoo-kit .tabs button.on { border-color: #ffd34d; color: #ffd34d; }
.aoo-kit .classes { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.aoo-kit .classes button { min-width: 0; min-height: 58px; padding: 6px 0 4px; border: 2px solid #343c46;
  border-radius: 8px; background: #1a2026; display: flex; flex-direction: column; align-items: center;
  justify-content: space-between; font-size: 10px; overflow: hidden; }
.aoo-kit .classes button.on { border-color: #ffd34d; color: #ffd34d; }
.aoo-kit .row { margin-top: 12px; }
.aoo-kit .row .h { display: flex; gap: 8px; align-items: baseline; margin-bottom: 5px; min-height: 19px; }
.aoo-kit .row .h b { font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: #9aa6b2; }
.aoo-kit .row .h span { color: #c9d3dc; }
.aoo-kit .row .h .empty { color: #ffd34d; }
.aoo-kit .tiles { display: flex; flex-wrap: wrap; gap: 6px; }
.aoo-kit .tile { width: 66px; height: 66px; padding: 4px 2px; box-sizing: border-box; border: 2px solid #343c46;
  border-radius: 8px; background: #1a2026; display: flex; flex-direction: column; align-items: center;
  justify-content: center; gap: 3px; }
.aoo-kit .tile .i { height: 28px; display: grid; place-items: center; font-size: 23px; line-height: 1; }
.aoo-kit .tile .i svg { max-height: 28px; }
.aoo-kit .tile .i img { margin: -4px 0; }
.aoo-kit .tile .n { font-size: 10px; line-height: 1.05; text-align: center; }
.aoo-kit .tile.on { border-color: #ffd34d; background: #332e17; color: #ffe07a; }
.aoo-kit .tile.taken { opacity: .4; }
.aoo-kit.locked .tile { cursor: default; }
.aoo-kit.locked .tile:not(.on) { opacity: .25; }
.aoo-kit .reset { margin-top: 12px; min-height: 44px; padding: 0 14px; border: 1px solid #343c46;
  border-radius: 8px; background: none; color: #9aa6b2; }
@media (max-width: 430px) { .aoo-kit .classes span { font-size: 9px; letter-spacing: -.02em; } }
${ROLE_CARD_CSS}
.aoo-kit .rs-card button { min-height: 40px; }
`;

function iconOf(t: Tile): string {
  if ('role' in t.icon) return roleIconSvg(t.icon.role, 26, '');
  if ('pistol' in t.icon)
    return `<span style="width:11px">${weaponSvg('pistol', 'currentColor')}</span>`;
  return gearIcon(t.icon.gear, 36).outerHTML;
}

/** Opens the screen over `host`. Returns a function that closes it. */
export function openLoadouts(host: HTMLElement, opts: LoadoutScreenOptions): () => void {
  injectStyle('aoo-kit-css', CSS);
  const drafts = Object.fromEntries(CLASSES.map((c) => [c.id, draftOf(opts.set[c.id])])) as Record<
    ClassId,
    LoadoutDraft
  >;
  const rigs = Object.fromEntries(VEHICLES.map((v) => [v.id, opts.set[v.id]])) as Record<
    VehicleRoleId,
    Rig
  >;
  // Each tab remembers what it was showing.
  let klass: ClassId = CLASSES[0]!.id;
  let vehicle: VehicleRoleId = VEHICLES[0]!.id;
  let tab: 'soldiers' | 'vehicles' = 'soldiers';
  if (opts.at && opts.at in rigs) {
    tab = 'vehicles';
    vehicle = opts.at as VehicleRoleId;
  } else if (opts.at) klass = opts.at as ClassId;
  const locked = !!opts.locked;

  const root = el('div', `aoo-kit${locked ? ' locked' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', str('kit.title'));
  const inner = el('div', 'in');
  const header = el('header');
  const done = el('button', 'done', str('kit.done'));
  done.type = 'button';
  header.append(el('h1', '', str('kit.title')), done);
  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const classes = el('div', 'classes');
  const card = createRoleCard();
  const rows = el('div');
  const reset = el('button', 'reset', str('kit.reset'));
  reset.type = 'button';
  reset.hidden = locked;
  inner.append(header);
  if (locked) inner.append(el('p', 'lock', str('kit.locked')));
  const preview = opts.settings
    ? createSoldierPreview(opts.tuning ?? DEFAULT_TUNING, opts.settings)
    : null;
  inner.append(tabs);
  if (preview) inner.append(preview.root);
  inner.append(classes, card.root, rows, ...(preview ? [preview.colors] : []), reset);
  root.append(inner);

  const change = (edit: () => void) => {
    if (locked) return;
    edit();
    opts.onChange?.({
      ...Object.fromEntries(CLASSES.map((c) => [c.id, drafts[c.id].loadout])),
      ...rigs,
    } as LoadoutSet);
    render();
  };

  /** What the open tab lists: six classes, or the vehicles. */
  const entries = (): { key: RosterKey; id: KitId; on: boolean; show(): void }[] =>
    tab === 'soldiers'
      ? CLASSES.map((c) => ({
          key: c.id,
          id: kitId(drafts[c.id].loadout),
          on: c.id === klass,
          show: () => (klass = c.id),
        }))
      : VEHICLES.map((v) => ({
          key: v.id,
          id: rigId(rigs[v.id]),
          on: v.id === vehicle,
          show: () => (vehicle = v.id),
        }));

  const render = () => {
    // Keep the keyboard on the tile or class that was just pressed.
    const focus = (document.activeElement as HTMLElement | null)?.dataset['focus'];
    tabs.replaceChildren(
      ...(['soldiers', 'vehicles'] as const).map((t) => {
        const b = el('button', t === tab ? 'on' : '', str(`kit.tab.${t}`));
        b.type = 'button';
        b.dataset['focus'] = `tab:${t}`;
        b.dataset['tab'] = t;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(t === tab));
        b.onclick = () => {
          tab = t;
          render();
        };
        return b;
      }),
    );
    const list = entries();
    classes.replaceChildren(
      ...list.map((e) => {
        const b = el('button', e.on ? 'on' : '');
        b.type = 'button';
        b.dataset['focus'] = `class:${e.key}`;
        b.dataset['class'] = e.key;
        b.setAttribute('aria-pressed', String(e.on));
        b.innerHTML = roleIconSvg(e.id, 26, '');
        b.append(el('span', '', str(roleDef(e.id).nameKey)));
        b.onclick = () => {
          e.show();
          render();
        };
        return b;
      }),
    );
    reset.textContent = str(tab === 'soldiers' ? 'kit.reset' : 'kit.resetVehicle');
    const id = list.find((e) => e.on)!.id;
    preview?.show(id);
    card.show(DEFAULT_TUNING, id, timerText(baseTimerSeconds(id, DEFAULT_TUNING.spawnTimers)));
    rows.replaceChildren(
      ...(tab === 'soldiers' ? rowsOf(drafts[klass]) : rigRows(rigs[vehicle])).map((r) => {
        const row = el('section', 'row');
        row.dataset['row'] = r.id;
        const h = el('div', 'h');
        h.append(
          el('b', '', str(r.labelKey)),
          r.blurbKey ? el('span', '', str(r.blurbKey)) : el('span', 'empty', str('kit.empty')),
        );
        const tiles = el('div', 'tiles');
        for (const t of r.tiles) tiles.append(tile(r.id, t));
        row.append(h, tiles);
        return row;
      }),
    );
    if (focus) root.querySelector<HTMLElement>(`[data-focus="${focus}"]`)?.focus();
  };

  const tile = (row: RowId, t: Tile): HTMLButtonElement => {
    const b = el('button', `tile${t.on ? ' on' : ''}${t.taken ? ' taken' : ''}`);
    b.type = 'button';
    // A tap on a gun puts it in the preview's hands, also on the ones he already has.
    const gun = row === 'weapon' || row === 'sidearm';
    b.disabled = locked && !(gun && t.on && preview);
    b.dataset['focus'] = `${row}:${t.id}`;
    b.dataset['tile'] = t.id;
    b.setAttribute('aria-pressed', String(t.on));
    const i = el('span', 'i');
    i.innerHTML = iconOf(t);
    b.append(i, el('span', 'n', str(t.nameKey)));
    b.onclick = () => {
      if (!(gun && t.on))
        change(() => {
          if (tab === 'soldiers') drafts[klass] = pick(drafts[klass], row, t.id);
          else rigs[vehicle] = pickRig(rigs[vehicle], row, t.id);
        });
      if (gun) preview?.hold(row === 'weapon' ? 'gun' : 'sidearm');
    };
    return b;
  };

  const onKey = (e: KeyboardEvent) => {
    // Nothing behind the screen should hear keys (the HQ's soldier walks on WASD).
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    preview?.destroy();
    root.remove();
    opts.onClose?.();
  };
  done.onclick = close;
  reset.onclick = () =>
    change(() => {
      if (tab === 'soldiers') drafts[klass] = draftOf(startLoadout(klass));
      else rigs[vehicle] = startRig(vehicle);
    });
  window.addEventListener('keydown', onKey, true);
  host.append(root);
  render();
  done.focus();
  return close;
}
