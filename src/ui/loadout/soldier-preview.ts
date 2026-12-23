/**
 * Draws the loadout screen's soldier: the baked 3D art, in the army's colors, on a strip of field
 * that scrolls by as he moves. What he does comes from `preview-model.ts`.
 */
import {
  ARMY_PRESETS,
  ARMY_PRESET_IDS,
  PAINT_SLOTS,
  type ArmyColors,
} from '../../content/army-colors';
import { classOf, sameColors } from '../../content/class-colors';
import { CLASSES } from '../../content/loadouts';
import { soldierLook } from '../../content/soldier-pack';
import { SPRITE_PX_PER_METER } from '../../content/soldier-poses';
import { str } from '../../content/strings';
import type { Tuning } from '../../content/tuning';
import { UNITS_PER_METER } from '../../content/units';
import type { RoleId } from '../../contracts/mission';
import {
  armsPictures,
  frameName,
  legsPictures,
  makeAtlas,
  type Made,
} from '../../render/soldier-pack/atlas';
import { SoldierMotion } from '../../render/soldier-pack/motion';
import { TICKS_PER_SECOND } from '../../sim/core/time';
import type { SettingsStore } from '../settings/registry';
import { SETTING_IDS } from '../settings/display-settings';
import { classColors, setClassColors } from '../settings/class-colors-store';
import { el, injectStyle } from '../dom';
import { ACT_NAME, PreviewModel, type Hand } from './preview-model';

const CSS = `
.aoo-look { position: sticky; top: 50px; z-index: 1; margin: 0 0 8px; padding: 6px 0 8px; background: #0d1014; }
.aoo-look .stage { position: relative; display: block; width: 100%; height: 150px; padding: 0; border: 2px solid #343c46;
  border-radius: 10px; overflow: hidden; background: #55662f; }
.aoo-look canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.aoo-look .act, .aoo-look .rounds { position: absolute; bottom: 6px; padding: 2px 8px; border-radius: 6px;
  background: #0d1014b8; font-size: 12px; pointer-events: none; }
.aoo-look .act { left: 6px; }
.aoo-look .act i { font-style: normal; color: #a9b0b7; }
.aoo-look .rounds { right: 6px; font-variant-numeric: tabular-nums; }
.aoo-look .rounds.busy { color: #ffd34d; }
.aoo-look .rounds:empty { display: none; }
.aoo-colors .set { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.aoo-colors button.dot { width: 40px; height: 40px; padding: 4px; border: 2px solid transparent; border-radius: 8px;
  background: none; }
.aoo-colors button.dot[aria-pressed='true'] { border-color: #ffd34d; }
.aoo-colors b { display: block; height: 100%; border-radius: 50%; box-shadow: inset 0 0 0 1px #0006; }
.aoo-colors .own { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 6px; }
.aoo-colors label { display: grid; gap: 3px; font-size: 11px; color: #c9d3dc; }
.aoo-colors input { width: 100%; height: 40px; padding: 3px; box-sizing: border-box; border: 2px solid #343c46;
  border-radius: 8px; background: #1a2026; cursor: pointer; }
.aoo-colors .h { align-items: center; }
.aoo-colors .all { min-height: 40px; margin-left: auto; padding: 0 12px; border: 1px solid #343c46; border-radius: 8px;
  background: none; font-size: 12px; }
@media (max-height: 500px) { .aoo-look { position: static; } }
`;

/** CSS px per world unit: a prone soldier just fits a phone. */
const PX_PER_UNIT = 2.2; // TUNE
/** Where he stands on the stage, from the left. */
const STANDS_AT = 0.4; // TUNE
const STRIPE = 220; // world units; `LAP` is a multiple of it
const FLASH_SECONDS = 0.05;
/** Shots start from the soldier's middle; the flash belongs where the barrel ends. World units. */
const MUZZLE = { ahead: 23, right: 6 }; // TUNE

interface Drawn {
  legs: Made;
  gun: Made;
  sidearm: Made | null;
}

interface Flash {
  x: number;
  y: number;
  angle: number;
  size: number;
  left: number;
}

export interface SoldierPreview {
  root: HTMLElement;
  /** The class's color controls, to go with the rest of its picks. */
  colors: HTMLElement;
  show(roleId: RoleId): void;
  hold(hand: Hand): void;
  destroy(): void;
}

/** null when the game is drawing the old soldiers: this would show something else. */
export function createSoldierPreview(
  tuning: Tuning,
  settings: SettingsStore,
): SoldierPreview | null {
  if (settings.get(SETTING_IDS.soldierArt) !== 'baked') return null;
  injectStyle('aoo-look-css', CSS);
  const root = el('div', 'aoo-look');
  const stage = el('button', 'stage');
  stage.type = 'button';
  const canvas = el('canvas');
  const actLabel = el('span', 'act');
  const rounds = el('span', 'rounds');
  stage.append(canvas, actLabel, rounds);
  root.append(stage);
  const colors = el('section', 'row aoo-colors');

  let model: PreviewModel | null = null;
  let motion = new SoldierMotion();
  let drawn: Drawn | null = null;
  let flashes: Flash[] = [];
  let tapped = false;
  /** Bumped by every change, so only the newest look is shown. */
  let wanted = 0;
  let making: Promise<void> = Promise.resolve();

  const mine = (): ArmyColors => classColors(classOf(model?.roleId));

  /** Make this look's pictures; the last ones stay up until they are ready. */
  const dress = (): void => {
    const turn = ++wanted;
    const look = model && soldierLook(model.roleId);
    if (!look) return;
    const options = { fps: 24, size: 1, colors: mine() };
    making = making
      .then(async () => {
        if (turn !== wanted) return;
        const legs = await makeAtlas(legsPictures(look), options);
        const gun = await makeAtlas(armsPictures(look, look.gun), options);
        const sidearm = look.sidearm
          ? await makeAtlas(armsPictures(look, look.sidearm), options)
          : null;
        if (turn === wanted) drawn = { legs, gun, sidearm };
      })
      .catch((e: unknown) => console.warn("The loadout's soldier didn't load.", e));
  };

  const label = (): void => {
    if (!model) return;
    const act = str(ACT_NAME[model.act.id]);
    actLabel.replaceChildren(act);
    if (!tapped) actLabel.append(el('i', '', ` · ${str('kit.preview.hint')}`));
    stage.setAttribute('aria-label', str('kit.preview', { act }));
  };

  const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
  const wear = (next: ArmyColors, everyone = false): void => {
    setClassColors(everyone ? CLASSES.map((c) => c.id) : [classOf(model?.roleId)], next);
    refreshColors();
    dress();
  };
  const dots = ARMY_PRESET_IDS.map((id) => {
    const { primary, secondary, tertiary } = ARMY_PRESETS[id];
    const b = el('button', 'dot');
    b.type = 'button';
    b.setAttribute('aria-label', str(`soldierLab.colors.${id}`));
    const dot = el('b');
    dot.style.background = `linear-gradient(135deg, ${css(primary)} 58%, ${css(secondary)} 58% 80%, ${css(tertiary)} 80%)`;
    b.append(dot);
    b.onclick = () => wear(ARMY_PRESETS[id]);
    return { b, id };
  });
  const pickers = PAINT_SLOTS.map((slot) => {
    const part = str(`soldierLab.colors.${slot}`);
    const label = el('label', '', part);
    const input = el('input');
    input.type = 'color';
    input.setAttribute('aria-label', str('kit.colors.pick', { part }));
    input.oninput = () => wear({ ...mine(), [slot]: parseInt(input.value.slice(1), 16) });
    label.append(input);
    return { label, input, slot };
  });
  const everyone = el('button', 'all', str('kit.colors.all'));
  everyone.type = 'button';
  everyone.onclick = () => wear(mine(), true);
  /** Changed in place: replacing an open color picker would close it. */
  const refreshColors = (): void => {
    const now = mine();
    for (const { b, id } of dots)
      b.setAttribute('aria-pressed', String(sameColors(now, ARMY_PRESETS[id])));
    for (const { input, slot } of pickers) input.value = css(now[slot]);
    everyone.disabled = CLASSES.every((c) => sameColors(classColors(c.id), now));
    everyone.style.opacity = everyone.disabled ? '0.4' : '';
  };
  const heading = el('div', 'h');
  heading.append(el('b', '', str('kit.colors')), everyone);
  const presets = el('div', 'set');
  presets.append(...dots.map((d) => d.b));
  const own = el('div', 'own');
  own.append(...pickers.map((p) => p.label));
  colors.append(heading, presets, own);

  stage.onclick = () => {
    tapped = true;
    model?.next();
    label();
  };
  const tick = (): void => {
    if (!model) return;
    for (const e of model.step()) {
      if (e.kind === 'shotFired' || e.kind === 'rocketLaunched') {
        motion.fired(e.tick);
        const loud = e.kind === 'shotFired' ? (e.loudness ?? 1) : 1.5;
        if (loud > 0.5)
          flashes.push({ x: e.fromX, y: e.fromY, angle: e.angle, size: loud, left: FLASH_SECONDS });
      } else if (e.kind === 'flameSprayed') motion.fired(e.tick);
      else if (e.kind === 'grenadeThrown') motion.fired(e.tick);
      if (e.kind === 'rocketLaunched' || e.kind === 'grenadeThrown') motion.reloads(e.tick + 24);
    }
    flashes = flashes.filter((f) => (f.left -= 1 / TICKS_PER_SECOND) > 0);
  };

  const ctx = canvas.getContext('2d')!;
  const draw = (): void => {
    const [width, height] = [canvas.clientWidth, canvas.clientHeight];
    if (!model || !width) return;
    const dpr = Math.min(devicePixelRatio || 1, 3);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const s = model.soldier;
    const before = model.previous.soldiers[0]!;
    const zoom = PX_PER_UNIT * dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#5b6d33';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // World units from here on, with the soldier always in the same place.
    ctx.setTransform(
      zoom,
      0,
      0,
      zoom,
      canvas.width * STANDS_AT - s.x * zoom,
      canvas.height / 2 - s.y * zoom,
    );
    const left = s.x - canvas.width / zoom;
    const tall = canvas.height / zoom;
    ctx.fillStyle = '#546530';
    for (
      let x = Math.floor(left / STRIPE) * STRIPE;
      x < left + (2 * canvas.width) / zoom;
      x += STRIPE
    )
      ctx.fillRect(x, s.y - tall, STRIPE / 2, tall * 2);

    const line = (x: number, y: number, angle: number, long: number, wide: number): void => {
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(x - Math.cos(angle) * long, y - Math.sin(angle) * long);
      ctx.lineTo(x, y);
      ctx.stroke();
    };
    const view = model.view;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffe066';
    for (const b of view.bullets ?? []) line(b.x, b.y, b.angle, 16, 1.6);
    ctx.strokeStyle = '#d9d4c4';
    for (const r of view.rockets ?? []) line(r.x, r.y, r.angle, 16, 5);
    for (const g of view.fireGlobs ?? []) {
      ctx.fillStyle = g.flown < 0.5 ? '#ffd34d' : '#ff8a3d';
      ctx.globalAlpha = 1 - g.flown * 0.7;
      ctx.beginPath();
      ctx.arc(g.x, g.y, 3 + g.flown * 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#2b2f24';
    for (const g of view.grenades ?? []) {
      ctx.beginPath();
      ctx.arc(g.x, g.y, 4 + g.z * 0.03, 0, Math.PI * 2);
      ctx.fill();
    }

    const pictures = motion.step({
      tick: view.tick,
      x: s.x,
      y: s.y,
      facing: s.facing,
      vx: Math.abs(s.x - before.x) < 30 ? (s.x - before.x) * TICKS_PER_SECOND : 0,
      vy: 0,
      prone: !!s.prone,
      ...(s.reloading !== undefined ? { reloading: s.reloading } : {}),
    });
    if (drawn) {
      const held = (s.sidearm && drawn.sidearm) || drawn.gun;
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.fillStyle = '#0003';
      ctx.beginPath();
      ctx.ellipse(1, 2, 13, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.rotate(s.facing);
      const scale = UNITS_PER_METER / SPRITE_PX_PER_METER;
      ctx.scale(scale, scale);
      ctx.imageSmoothingQuality = 'high';
      if ('whole' in pictures) {
        picture(ctx, held, frameName(held, pictures.over ?? pictures.whole));
      } else {
        picture(ctx, drawn.legs, frameName(drawn.legs, pictures.legs));
        picture(ctx, held, frameName(held, pictures.arms));
      }
      ctx.restore();
    }
    for (const f of flashes) {
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.translate(MUZZLE.ahead, MUZZLE.right);
      ctx.fillStyle = '#ffb648';
      ctx.beginPath();
      ctx.ellipse(9 * f.size, 0, 10 * f.size, 5 * f.size, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.ellipse(6 * f.size, 0, 6 * f.size, 2.6 * f.size, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const left0 = s.loadout?.rounds;
    const busy = s.reloading !== undefined;
    const text = busy ? str('kit.preview.reloading') : left0 ? `${left0.left} / ${left0.size}` : '';
    if (rounds.textContent !== text) rounds.textContent = text;
    rounds.classList.toggle('busy', busy);
  };

  let frame = 0;
  let last = performance.now();
  let owed = 0;
  const loop = (now: number): void => {
    frame = requestAnimationFrame(loop);
    owed = Math.min(owed + ((now - last) / 1000) * TICKS_PER_SECOND, 6);
    last = now;
    for (; owed >= 1; owed--) tick();
    draw();
  };
  frame = requestAnimationFrame(loop);
  return {
    root,
    colors,
    show(roleId) {
      if (model?.roleId === roleId) return;
      model = new PreviewModel(roleId, tuning, model?.act);
      motion = new SoldierMotion();
      flashes = [];
      label();
      refreshColors();
      dress();
    },
    hold(hand) {
      model?.hold(hand);
      label();
    },
    destroy() {
      cancelAnimationFrame(frame);
      wanted++;
    },
  };
}

function picture(ctx: CanvasRenderingContext2D, made: Made, name: string): void {
  const at = made.at.get(name);
  if (at === undefined) return;
  const [x, y] = made.spots[at]!;
  const box = made.boxes[at]!;
  ctx.drawImage(made.canvas, x, y, box.w, box.h, box.x, box.y, box.w, box.h);
}
