/**
 * (PHASE27, [D232]) The loadout screen: pick a class, tap square tiles. Weapon, sidearm (only if
 * the weapon needs one), armor, and one gear row per slot the armor leaves. Every tap is saved.
 * Plain DOM over whatever page opened it (the campaign map, the HQ).
 */
import {
  CLASSES,
  kitId,
  startLoadout,
  type Loadout,
  type LoadoutSet,
} from '../../content/loadouts';
import { setSoldierPalette, soldierPalette } from '../../app/soldier-palette-storage';
import {
  previewPoses,
  SOLDIER_COLORS,
  type PreviewPose,
  type SoldierColor,
} from '../../content/loadout-art';
import { renderPortrait } from './soldier-portrait';
import { roleIconSvg } from '../../content/role-icons';
import { roleDef } from '../../content/roles';
import { str } from '../../content/strings';
import { DEFAULT_TUNING } from '../../content/tuning';
import { weaponSvg } from '../../content/ui-icons';
import type { ClassId } from '../../contracts/mission';
import { el, injectStyle } from '../dom';
import { createRoleCard, ROLE_CARD_CSS } from '../respawn/role-card-view';
import { draftOf, pick, rowsOf, type LoadoutDraft, type RowId, type Tile } from './loadout-model';

export interface LoadoutScreenOptions {
  set: LoadoutSet;
  /** Look only: a campaign under way ([D232]). */
  locked?: boolean;
  onChange?(set: LoadoutSet): void;
  onClose?(): void;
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
.aoo-kit .classes { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
.aoo-kit .classes button { min-width: 0; min-height: 58px; padding: 6px 0 4px; border: 2px solid #343c46;
  border-radius: 8px; background: #1a2026; display: flex; flex-direction: column; align-items: center;
  justify-content: space-between; font-size: 10px; overflow: hidden; }
.aoo-kit .classes button.on { border-color: #ffd34d; color: #ffd34d; }
.aoo-kit .equipment { display: grid; grid-template-columns: minmax(0, 1fr) clamp(100px, 35%, 184px);
  align-items: start; gap: 10px; }
.aoo-kit .appearance { position: sticky; top: 62px; margin-top: 12px; }
.aoo-kit .paint label { display: grid; gap: 3px; margin-top: 8px; font-size: 11px; }
.aoo-kit .paint select { width: 100%; min-height: 33px; border: 1px solid #343c46;
  border-radius: 6px; background: #1a2026; color: inherit; font: inherit; }
.aoo-kit .portrait-button { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: center; }
.aoo-kit .portrait-button:disabled { cursor: default; }
.aoo-kit .pose-label { display: block; margin-top: 4px; font-size: 11px; color: #d7dcd9; }
.aoo-kit .cycle-hint { display: block; font-size: 10px; color: #a5b0a9; }
.aoo-kit .cycle-hint[hidden] { display: none; }
.aoo-kit .portrait { display: block; position: relative; aspect-ratio: 1;
  border: 1px solid #343c46; border-radius: 12px;
  background: radial-gradient(ellipse, #3d4231, #23291f 62%, #192018); }
.aoo-kit .portrait :is(img, canvas) { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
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
  return t.icon.emoji;
}

/** Opens the screen over `host`. Returns a function that closes it. */
export function openLoadouts(host: HTMLElement, opts: LoadoutScreenOptions): () => void {
  injectStyle('aoo-kit-css', CSS);
  const drafts = Object.fromEntries(CLASSES.map((c) => [c.id, draftOf(opts.set[c.id])])) as Record<
    ClassId,
    LoadoutDraft
  >;
  let at: ClassId = CLASSES[0]!.id;
  const locked = !!opts.locked;
  let pose: PreviewPose = 'primary';

  const root = el('div', `aoo-kit${locked ? ' locked' : ''}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', str('kit.title'));
  const inner = el('div', 'in');
  const header = el('header');
  const done = el('button', 'done', str('kit.done'));
  done.type = 'button';
  header.append(el('h1', '', str('kit.title')), done);
  const classes = el('div', 'classes');
  const card = createRoleCard();
  const rows = el('div');
  const poseButton = el('button', 'portrait-button');
  poseButton.type = 'button';
  const poseLabel = el('span', 'pose-label');
  poseLabel.setAttribute('aria-live', 'polite');
  const cycleHint = el('span', 'cycle-hint', str('kit.pose.cycle'));
  const portrait = el('span', 'portrait');
  poseButton.append(portrait, poseLabel, cycleHint);
  const equipment = el('div', 'equipment');
  const appearance = el('div', 'appearance');
  const paint = el('div', 'paint');
  appearance.append(poseButton, paint);
  equipment.append(rows, appearance);
  const reset = el('button', 'reset', str('kit.reset'));
  reset.type = 'button';
  reset.hidden = locked;
  inner.append(header);
  if (locked) inner.append(el('p', 'lock', str('kit.locked')));
  inner.append(classes, card.root, equipment, reset);
  root.append(inner);

  const current = (): Loadout => drafts[at].loadout;
  const updatePortrait = () => {
    const loadout = current();
    const poses = previewPoses(loadout);
    if (!poses.includes(pose)) pose = 'primary';
    poseButton.disabled = poses.length < 2;
    cycleHint.hidden = poseButton.disabled;
    poseLabel.textContent = str(`kit.pose.${pose}`);
    poseButton.dataset['pose'] = pose;
    void renderPortrait(portrait, loadout, pose);
  };
  poseButton.onclick = () => {
    const poses = previewPoses(current());
    pose = poses[(poses.indexOf(pose) + 1) % poses.length]!;
    updatePortrait();
  };
  const change = (d: LoadoutDraft) => {
    if (locked) return;
    drafts[at] = d;
    opts.onChange?.(
      Object.fromEntries(CLASSES.map((c) => [c.id, drafts[c.id].loadout])) as LoadoutSet,
    );
    render();
  };

  const render = () => {
    // Keep the keyboard on the tile or class that was just pressed.
    const focus = (document.activeElement as HTMLElement | null)?.dataset['focus'];
    classes.replaceChildren(
      ...CLASSES.map((c) => {
        const b = el('button', c.id === at ? 'on' : '');
        b.type = 'button';
        b.dataset['focus'] = `class:${c.id}`;
        b.dataset['class'] = c.id;
        b.setAttribute('aria-pressed', String(c.id === at));
        b.innerHTML = roleIconSvg(kitId(drafts[c.id].loadout), 26, '');
        b.append(el('span', '', str(c.nameKey)));
        b.onclick = () => {
          at = c.id;
          pose = 'primary';
          render();
        };
        return b;
      }),
    );
    const id = kitId(current());
    const cost = roleDef(id).cost;
    card.show(DEFAULT_TUNING, id, cost > 0 ? str('money.cost', { n: cost }) : str('money.free'));
    updatePortrait();
    const palette = soldierPalette(at);
    paint.replaceChildren(
      ...([0, 1] as const).map((slot) => {
        const label = el('label', '', str(slot === 0 ? 'kit.primaryColor' : 'kit.secondaryColor'));
        const select = el('select');
        for (const color of SOLDIER_COLORS)
          select.add(new Option(str(`kit.color.${color}`), color));
        select.value = palette[slot];
        select.onchange = () => {
          const next = select.value as SoldierColor;
          const previous = soldierPalette(at);
          setSoldierPalette(at, slot === 0 ? [next, previous[1]] : [previous[0], next]);
          updatePortrait();
        };
        label.append(select);
        return label;
      }),
    );
    rows.replaceChildren(
      ...rowsOf(drafts[at]).map((r) => {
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
    b.disabled = locked;
    b.dataset['focus'] = `${row}:${t.id}`;
    b.dataset['tile'] = t.id;
    b.setAttribute('aria-pressed', String(t.on));
    const i = el('span', 'i');
    i.innerHTML = iconOf(t);
    b.append(i, el('span', 'n', str(t.nameKey)));
    b.onclick = () => change(pick(drafts[at], row, t.id));
    return b;
  };

  const onKey = (e: KeyboardEvent) => {
    // Nothing behind the screen should hear keys (the HQ's soldier walks on WASD).
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    root.remove();
    opts.onClose?.();
  };
  done.onclick = close;
  reset.onclick = () => change(draftOf(startLoadout(at)));
  window.addEventListener('keydown', onKey, true);
  host.append(root);
  render();
  done.focus();
  return close;
}
