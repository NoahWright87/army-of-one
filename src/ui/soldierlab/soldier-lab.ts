/**
 * The soldier lab (`?scene=soldier-lab`): look at the 3D soldier from any side; dress, pose, paint
 * and animate it; and see the sprites the game would get, at full and in-game size. Dev tool:
 * plain look.
 */
import {
  AmbientLight,
  Color,
  DirectionalLight,
  GridHelper,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ARMY_PRESETS,
  ARMY_PRESET_IDS,
  PAINT_SLOTS,
  paintArmy,
  type ArmyColors,
} from '../../content/army-colors';
import { CREDITS } from '../../content/credits';
import {
  SOLDIER_ACTIONS,
  SOLDIER_ACTION_IDS,
  actionSeconds,
  type SoldierActionId,
} from '../../content/soldier-actions';
import {
  CLIP_GROUPS,
  SHEET_FPS,
  SOLDIER_CLIPS,
  SOLDIER_CLIP_IDS,
  frameTimes,
  sheetFrameSize,
  type SheetFps,
  type SoldierClipId,
} from '../../content/soldier-clips';
import {
  ARMOR_HELMET,
  ARMOR_IDS,
  GUN_IDS,
  HELMET_IDS,
  type ArmorId,
  type GunId,
  type HelmetId,
} from '../../content/soldier-gear';
import {
  SOLDIER_LAYERS,
  SOLDIER_POSES,
  SOLDIER_POSE_IDS,
  SPRITE_PX_PER_METER,
  type SoldierLayer,
  type SoldierPoseId,
} from '../../content/soldier-poses';
import { str } from '../../content/strings';
import type { SoldierRig } from '../../render/soldier3d/rig';
import {
  SoldierSpriteRenderer,
  type SpriteFrame,
  type SpriteLayer,
} from '../../render/soldier3d/sprite-renderer';
import { el, injectStyle } from '../dom';
import { breathe, drawFrame, paintSheet, renderSheet, sheetColumns, type Sheet } from './sheet';

/** A soldier's 100 px of art is about 32 px on a normal screen (docs/art/PIECE-SPEC.md). */
const GAME_SCALE = 0.32;

const css = `
.sol-lab { position: fixed; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr) 340px;
  background: #161a1f; color: #e7e9ec; font: 14px/1.35 system-ui, sans-serif; }
.sol-lab .stage { position: relative; min-width: 0; min-height: 0; }
.sol-lab .stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
.sol-lab .panel { overflow-y: auto; padding: 12px; border-left: 1px solid #262c33; }
.sol-lab header { display: flex; gap: 12px; align-items: baseline; margin-bottom: 8px; }
.sol-lab a { color: #9cc7ff; }
.sol-lab h1 { font-size: 16px; margin: 0; color: #ffd34d; }
.sol-lab h2 { font-size: 12px; margin: 12px 0 4px; color: #a9b0b7; }
.sol-lab .row { display: flex; flex-wrap: wrap; gap: 6px; }
.sol-lab button { min-height: 40px; padding: 0 14px; background: #20262d; color: inherit;
  border: 1px solid #39414a; border-radius: 8px; font: inherit; cursor: pointer; }
.sol-lab button[aria-pressed='true'] { border-color: #ffd34d; color: #ffd34d; }
.sol-lab .sprites { display: flex; align-items: center; justify-content: space-around; gap: 12px;
  background: #5f7434; border-radius: 8px; padding: 8px; }
.sol-lab .sprites figure, .sol-lab .layers figure { margin: 0; text-align: center; font-size: 11px; }
.sol-lab .big { width: 192px; height: 192px; image-rendering: pixelated; }
.sol-lab .layers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.sol-lab .layers canvas { width: 100%; background: #5f7434; border-radius: 6px; }
.sol-lab select { min-height: 40px; width: 100%; padding: 0 10px; background: #20262d; color: inherit;
  border: 1px solid #39414a; border-radius: 8px; font: inherit; font-size: 16px; }
.sol-lab select.on { border-color: #ffd34d; color: #ffd34d; }
.sol-lab .player { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.sol-lab .player input { flex: 1; min-width: 0; min-height: 40px; accent-color: #ffd34d; }
.sol-lab .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sol-lab .choices label, .sol-lab .paints label { display: grid; gap: 4px; font-size: 12px; color: #a9b0b7; }
.sol-lab .paints { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 8px; }
.sol-lab input[type='color'] { width: 100%; height: 40px; padding: 3px; background: #20262d;
  border: 1px solid #39414a; border-radius: 8px; cursor: pointer; }
.sol-lab .preset { display: flex; align-items: center; gap: 8px; padding: 0 10px; }
.sol-lab .preset i { width: 10px; height: 18px; margin-right: -8px; }
.sol-lab .preset i:last-of-type { margin-right: 0; }
.sol-lab .sheet { overflow: auto; background: #5f7434; border-radius: 8px; }
.sol-lab .sheet canvas { display: block; max-width: 100%; }
.sol-lab button:disabled { opacity: 0.5; cursor: default; }
.sol-lab fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.sol-lab .generate { width: 100%; margin-top: 14px; font-weight: 600; }
.sol-lab .generate:not(:disabled) { background: #ffd34d; border-color: #ffd34d; color: #161a1f; }
.sol-lab .stale .sprites, .sol-lab .stale .layers, .sol-lab .stale .sheet { opacity: 0.35; }
.sol-lab .note { margin: 8px 0 0; font-size: 12px; color: #a9b0b7; }
.sol-lab .generate { display: flex; align-items: center; justify-content: center; gap: 10px; }
.sol-lab .generate[aria-busy='true'] { opacity: 1; color: #ffd34d; }
.sol-lab .generate .sol-spinner { width: 18px; height: 18px; border-width: 3px; }
.sol-lab [hidden] { display: none; }
.sol-spinner { width: 36px; height: 36px; border: 4px solid #39414a; border-top-color: #ffd34d;
  border-radius: 50%; animation: sol-spin 0.8s linear infinite; will-change: transform; }
@keyframes sol-spin { to { transform: rotate(1turn); } }
.sol-loading { position: fixed; inset: 0; display: grid; place-content: center; justify-items: center;
  gap: 10px; background: #161a1f; color: #a9b0b7; font: 14px/1.35 system-ui, sans-serif; }
.sol-lab footer { margin-top: 14px; font-size: 11px; color: #a9b0b7; }
@media (max-width: 719px) {
  .sol-lab { grid-template-columns: none; grid-template-rows: 38% minmax(0, 1fr); }
  .sol-lab .panel { border-left: 0; border-top: 1px solid #262c33; }
}
`;

/** Everything that decides how the soldier looks, colors aside. */
export interface Look {
  pose: SoldierPoseId;
  /** An animation from the pack, instead of the pose. */
  clip: SoldierClipId | null;
  /** Something done with the gun on top of either. */
  action: SoldierActionId | null;
  armor: ArmorId;
  gun: GunId | null;
  helmet: HelmetId | null;
}

export const DEFAULT_LOOK: Look = {
  pose: 'standing',
  clip: null,
  action: null,
  armor: 'medium',
  gun: 'rifle',
  helmet: ARMOR_HELMET.medium,
};

type Button = (label: string, act: () => void, pressed?: () => boolean) => HTMLButtonElement;

function canvasOf(image: ImageData): HTMLCanvasElement {
  const canvas = el('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
}

function paintedCanvas({ bare, mask }: SpriteLayer, colors: ArmyColors): HTMLCanvasElement {
  const image = new ImageData(bare.width, bare.height);
  image.data.set(bare.data);
  paintArmy(image.data, mask.data, colors);
  return canvasOf(image);
}

/** Full-screen spinner for while the model downloads. */
export function soldierLabLoading(): HTMLElement {
  injectStyle('soldier-lab-css', css);
  const box = el('div', 'sol-loading');
  box.setAttribute('role', 'status');
  box.append(el('div', 'sol-spinner'), el('div', '', str('soldierLab.loading')));
  return box;
}

export class SoldierLab {
  private look: Look = { ...DEFAULT_LOOK };
  private colors: ArmyColors = { ...ARMY_PRESETS.olive };
  /** The gun to go back to when one is needed again. */
  private lastGun: GunId = 'rifle';
  private time = 0;
  private playing = true;
  private lastTick = 0;
  private fps: SheetFps = 12;

  /** What is on show below the button: a still pose's layers, or a sheet. */
  private still: Map<SoldierLayer, SpriteLayer> | null = null;
  private sheet: Sheet | null = null;
  /** The look those were made for. */
  private madeFor: Look | null = null;
  private madeKey = '';
  /** The sheet frames on screen, played side by side with the model. */
  private players: HTMLCanvasElement[] = [];
  /** Still layers don't depend on colors, so each is rendered once. */
  private readonly rendered = new Map<string, Map<SoldierLayer, SpriteLayer>>();

  private busy = false;
  private stopAsked = false;
  private progress = '';

  private readonly sprites: SoldierSpriteRenderer;
  private readonly gl = new WebGLRenderer({ antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  private readonly orbit = new OrbitControls(this.camera, this.gl.domElement);
  private readonly controls = el('fieldset');
  private readonly scrubber = el('input');
  private readonly spriteBox = el('div', 'sprites');
  private readonly layerBox = el('div', 'layers');
  private readonly layerTitle = el('h2');
  private readonly output = el('div', 'output');
  private readonly note = el('p', 'note', str('soldierLab.stale'));
  private readonly generateButton = el('button', 'generate');
  private readonly saveButton = el('button');
  private readonly saveLayersButton = el('button', '', str('soldierLab.exportLayers'));
  private readonly refreshers: (() => void)[] = [];

  constructor(
    root: HTMLElement,
    private readonly rig: SoldierRig,
  ) {
    this.sprites = new SoldierSpriteRenderer(rig);
    injectStyle('soldier-lab-css', css);
    const lab = el('div', 'sol-lab');
    const stage = el('div', 'stage');
    const panel = el('div', 'panel');
    lab.append(stage, panel);
    root.append(lab);
    stage.append(this.gl.domElement);
    this.buildPanel(panel);

    this.scene.background = new Color(0x2a3036);
    const sun = new DirectionalLight(0xffffff, 2.4);
    sun.position.set(1, 3, 1.5);
    this.scene.add(sun, new AmbientLight(0xffffff, 1), new GridHelper(4, 16, 0x59636e, 0x3a424b));
    this.scene.add(rig.root);
    this.orbit.addEventListener('change', () => this.draw());
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = stage;
      if (!w || !h) return;
      this.gl.setSize(w, h, false);
      const tall = 2.5 * Math.max(1, h / w);
      Object.assign(this.camera, {
        top: tall / 2,
        bottom: -tall / 2,
        left: (-tall / 2) * (w / h),
        right: (tall / 2) * (w / h),
      });
      this.camera.updateProjectionMatrix();
      this.draw();
    }).observe(stage);
    rig.setColors(this.colors);
    this.view('orbit');
    this.refresh();
    requestAnimationFrame((now) => this.tick(now));
  }

  // --- For tools/render-soldiers.ts ---

  /** Every layer of a still pose in some armor, by file name. */
  exportPose(pose: SoldierPoseId, armor: ArmorId): Map<string, HTMLCanvasElement> {
    const id = `${pose}_${armor}`;
    const look: Look = { ...DEFAULT_LOOK, pose, armor, helmet: ARMOR_HELMET[armor] };
    this.wear(look);
    this.strike(look, 0);
    const frame = this.frameFor(look);
    const files = new Map<string, HTMLCanvasElement>();
    const layers = new Map(SOLDIER_LAYERS.map((l) => [l, this.sprites.layer(frame, l)]));
    files.set(`${id}_all`, this.stack(look, layers));
    files.set(`${id}_whole`, paintedCanvas(this.sprites.whole(frame, SOLDIER_LAYERS), this.colors));
    for (const [layer, sprite] of layers) this.addLayerFiles(files, `${id}_${layer}`, sprite);
    this.refresh();
    return files;
  }

  /** One animation as sprite sheets: the soldier drawn whole, then each layer for swapping gear. */
  async exportSheets(
    change: Partial<Look>,
  ): Promise<{ sheets: Map<string, HTMLCanvasElement>; info: SheetFacts }> {
    const look: Look = { ...DEFAULT_LOOK, ...change };
    if (look.clip && !look.action && SOLDIER_CLIPS[look.clip].rifle === 'none') look.gun = null;
    const sheets = new Map<string, HTMLCanvasElement>();
    const add = async (layer: SoldierLayer | null): Promise<Sheet> => {
      const sheet = (await this.makeSheet(look, layer, () => true))!;
      this.addSheetFiles(sheets, sheet, layer);
      return sheet;
    };
    const { info } = await add(null);
    for (const layer of SOLDIER_LAYERS) await add(layer);
    this.refresh();
    return { sheets, info };
  }

  private addLayerFiles(
    files: Map<string, HTMLCanvasElement>,
    name: string,
    sprite: SpriteLayer,
  ): void {
    files.set(name, paintedCanvas(sprite, this.colors));
    files.set(`bare_${name}`, canvasOf(sprite.bare));
    files.set(`mask_${name}`, canvasOf(sprite.mask));
  }

  private addSheetFiles(
    files: Map<string, HTMLCanvasElement>,
    sheet: Sheet,
    layer: SoldierLayer | null,
  ): void {
    const name = layer ? `${sheet.info.animation}_${layer}` : sheet.info.animation;
    files.set(name, sheet.color);
    files.set(`bare_${name}`, sheet.bare);
    files.set(`mask_${name}`, sheet.mask);
  }

  // --- The soldier ---

  private moves(look: Look): boolean {
    return look.clip !== null || look.action !== null;
  }

  /** How long the look's animation runs. An action sets the pace; a clip under it just loops. */
  private seconds(look: Look): number {
    if (look.action) return actionSeconds(look.action);
    return look.clip ? this.rig.clipSeconds(look.clip) : 0;
  }

  private loops(look: Look): boolean {
    if (look.action) return SOLDIER_ACTIONS[look.action].loop;
    return look.clip !== null && SOLDIER_CLIPS[look.clip].loop;
  }

  /** Put the rig in a look, `time` seconds into its animation. */
  private strike(look: Look, time: number): void {
    const action = look.action && look.gun ? { id: look.action, at: time } : undefined;
    if (look.clip) {
      const at = look.action ? time % this.rig.clipSeconds(look.clip) : time;
      this.rig.applyClip(look.clip, at, look.gun !== null, action);
    } else this.rig.apply(SOLDIER_POSES[look.pose], action);
  }

  private wear(look: Look): void {
    if (look.gun) this.rig.setGun(look.gun);
    if (look.helmet) this.rig.setHelmet(look.helmet);
    this.rig.setArmor(look.armor);
    for (const part of ['body', 'arms', 'vest'] as const) this.rig.show(part, true);
    this.rig.show('gun', look.gun !== null);
    this.rig.show('helmet', look.helmet !== null);
  }

  /** What a sprite of this look has to show: big enough for the whole animation. */
  private frameFor(look: Look): SpriteFrame {
    if (look.clip) {
      const { reach, low } = this.rig.clipRoom(look.clip, look.gun !== null);
      return { canvas: sheetFrameSize(reach * SPRITE_PX_PER_METER), pivot: [0, 0], low };
    }
    const { canvas, pivot } = SOLDIER_POSES[look.pose];
    if (!look.gun) return { canvas, pivot };
    this.strike({ ...look, action: null }, 0);
    const muzzle = sheetFrameSize(this.rig.muzzleReach(pivot) * SPRITE_PX_PER_METER);
    return { canvas: Math.max(canvas, muzzle), pivot };
  }

  private drawnLayers(look: Look): SoldierLayer[] {
    // The arms live in the weapon layer, so it is always drawn; the gun itself is left out.
    return SOLDIER_LAYERS.filter(
      (l) =>
        l === 'body' ||
        l === 'weapon' ||
        (l === 'vest' && look.armor !== 'none') ||
        (l === 'helmet' && look.helmet !== null),
    );
  }

  /** `only` picks a single layer; otherwise the soldier is drawn whole. */
  private async makeSheet(
    look: Look,
    only: SoldierLayer | null,
    keepGoing: (done: number, of: number) => boolean,
  ): Promise<Sheet | null> {
    this.wear(look);
    const times = frameTimes(this.seconds(look), this.fps, this.loops(look));
    const frame = this.frameFor(look);
    const armed = look.gun !== null;
    const sheet = await renderSheet(
      {
        animation: sheetName(look),
        frameWidth: frame.canvas,
        frameHeight: frame.canvas,
        frames: times.length,
        columns: sheetColumns(times.length),
        fps: this.fps,
        loop: this.loops(look),
      },
      (i) => {
        this.strike(look, times[i]!);
        return only
          ? this.sprites.layer(frame, only, armed)
          : this.sprites.whole(frame, this.drawnLayers(look), armed);
      },
      (done) => keepGoing(done, times.length),
    );
    if (sheet) paintSheet(sheet, this.colors);
    return sheet;
  }

  private stack(look: Look, layers: ReadonlyMap<SoldierLayer, SpriteLayer>): HTMLCanvasElement {
    const canvas = el('canvas');
    canvas.width = canvas.height = layers.get('body')!.bare.width;
    const ctx = canvas.getContext('2d')!;
    const shown = this.drawnLayers(look);
    for (const layer of SOLDIER_POSES[look.pose].layers)
      if (shown.includes(layer))
        ctx.drawImage(paintedCanvas(layers.get(layer)!, this.colors), 0, 0);
    return canvas;
  }

  // --- The panel ---

  private buildPanel(panel: HTMLElement): void {
    const header = el('header');
    const back = el('a', '', str('soldierLab.back'));
    back.href = './';
    header.append(el('h1', '', str('soldierLab.title')), back);
    panel.append(header, this.controls);

    const section = (title: string, ...content: HTMLElement[]): void => {
      this.controls.append(el('h2', '', title), ...content);
    };
    const row = (...content: HTMLElement[]): HTMLElement => {
      const box = el('div', 'row');
      box.append(...content);
      return box;
    };
    const button: Button = (label, act, pressed) => {
      const b = el('button', '', label);
      b.onclick = act;
      if (pressed) this.refreshers.push(() => b.setAttribute('aria-pressed', String(pressed())));
      return b;
    };

    section(
      str('soldierLab.pose'),
      row(
        ...SOLDIER_POSE_IDS.map((id) =>
          button(
            str(`soldierLab.pose.${id}`),
            () => this.change({ pose: id, clip: null }),
            () => !this.look.clip && this.look.pose === id,
          ),
        ),
      ),
    );
    section(str('soldierLab.animation'), this.clipPicker());
    section(
      str('soldierLab.action'),
      row(
        ...SOLDIER_ACTION_IDS.map((id) =>
          button(
            str(`soldierLab.action.${id}`),
            () =>
              this.change(
                this.look.action === id
                  ? { action: null }
                  : { action: id, gun: this.look.gun ?? this.lastGun },
              ),
            () => this.look.action === id,
          ),
        ),
      ),
      this.player(button),
    );
    section(str('soldierLab.gear'), this.gearPicker());
    section(str('soldierLab.colors'), ...this.colorPicker(row));
    section(
      str('soldierLab.view'),
      row(
        button(str('soldierLab.view.orbit'), () => this.view('orbit')),
        button(str('soldierLab.view.overhead'), () => this.view('overhead')),
      ),
    );

    this.generateButton.onclick = () => {
      if (this.busy) this.stopAsked = true;
      else void this.generate();
    };
    this.saveButton.onclick = () => this.save();
    this.saveLayersButton.onclick = () => void this.saveSheetLayers();
    const save = row(this.saveButton, this.saveLayersButton);
    save.style.marginTop = '12px';
    this.output.append(
      el('h2', '', str('soldierLab.sprite')),
      this.spriteBox,
      this.layerTitle,
      this.layerBox,
    );
    panel.append(this.generateButton, this.note, this.output, save);

    const footer = el('footer', '', `${str('soldierLab.credits')}: `);
    CREDITS.filter((c) => c.by !== 'Phaser Studio Inc' && !c.use.includes('briefing:')).forEach(
      (c, i) => {
        const a = el('a', '', c.work);
        a.href = c.url;
        footer.append(i ? ', ' : '', a, ` (${c.by}, ${c.license})`);
      },
    );
    panel.append(footer);
  }

  private clipPicker(): HTMLElement {
    const select = el('select');
    select.setAttribute('aria-label', str('soldierLab.animation'));
    select.append(option('', str('soldierLab.pickAnimation')));
    for (const group of CLIP_GROUPS) {
      const box = el('optgroup');
      box.label = str(`soldierLab.clips.${group}`);
      box.append(
        ...SOLDIER_CLIP_IDS.filter((c) => SOLDIER_CLIPS[c].group === group).map((id) =>
          option(id, id.replaceAll('_', ' ')),
        ),
      );
      select.append(box);
    }
    select.onchange = () => {
      const clip = (select.value || null) as SoldierClipId | null;
      if (!clip) this.change({ clip });
      // Start with a gun only where the animation leaves the hands free for one.
      else if (SOLDIER_CLIPS[clip].rifle === 'none') this.change({ clip, action: null, gun: null });
      else this.change({ clip, gun: this.look.gun ?? this.lastGun });
    };
    this.refreshers.push(() => {
      select.value = this.look.clip ?? '';
      select.classList.toggle('on', this.look.clip !== null);
    });
    return select;
  }

  private player(button: Button): HTMLElement {
    const play = button('', () => {
      this.playing = !this.playing;
      this.showStatus();
    });
    this.scrubber.type = 'range';
    this.scrubber.max = '1';
    this.scrubber.step = 'any';
    this.scrubber.setAttribute('aria-label', str('soldierLab.scrub'));
    this.scrubber.oninput = () => {
      this.playing = false;
      this.time = Number(this.scrubber.value) * this.seconds(this.look);
      this.showSoldier();
      this.showStatus();
    };
    const bar = el('div', 'player');
    bar.append(play, this.scrubber);
    const speed = el('div', 'row');
    speed.style.marginTop = '8px';
    speed.append(
      ...SHEET_FPS.map((fps) =>
        button(
          `${fps} ${str('soldierLab.fps')}`,
          () => {
            this.fps = fps;
            this.showStatus();
          },
          () => this.fps === fps,
        ),
      ),
    );
    const box = el('div');
    box.append(bar, speed);
    this.refreshers.push(() => {
      box.hidden = !this.moves(this.look);
      play.textContent = str(this.playing ? 'soldierLab.pause' : 'soldierLab.play');
    });
    return box;
  }

  private gearPicker(): HTMLElement {
    const box = el('div', 'choices');
    const pick = <T extends string>(
      name: 'armor' | 'gun' | 'helmet',
      ids: readonly T[],
      label: (id: T) => string,
      choose: (id: T | null) => void,
      optional = true,
    ): HTMLElement => {
      const select = el('select');
      select.append(
        ...ids.map((id) => option(id, label(id))),
        ...(optional ? [option('', str('soldierLab.nothing'))] : []),
      );
      select.setAttribute('aria-label', str(`soldierLab.${name}`));
      select.onchange = () => choose((select.value || null) as T | null);
      this.refreshers.push(() => (select.value = this.look[name] ?? ''));
      const wrap = el('label', '', str(`soldierLab.${name}`));
      wrap.append(select);
      return wrap;
    };
    const armor = pick(
      'armor',
      ARMOR_IDS,
      (id) => str(`soldierLab.armor.${id}`),
      (id) => id && this.change({ armor: id, helmet: ARMOR_HELMET[id] }),
      false,
    );
    armor.style.gridColumn = '1 / -1';
    box.append(
      armor,
      pick(
        'gun',
        GUN_IDS,
        (id) => str(`soldierLab.gun.${id}`),
        (gun) => this.change(gun ? { gun } : { gun, action: null }),
      ),
      pick(
        'helmet',
        HELMET_IDS,
        (id) => str(`soldierLab.helmet.${id}`),
        (helmet) => this.change({ helmet }),
      ),
    );
    return box;
  }

  private colorPicker(row: (...content: HTMLElement[]) => HTMLElement): HTMLElement[] {
    const presets = ARMY_PRESET_IDS.map((id) => {
      const b = el('button', 'preset');
      for (const slot of PAINT_SLOTS) {
        const chip = el('i');
        chip.style.background = hex(ARMY_PRESETS[id][slot]);
        b.append(chip);
      }
      b.append(str(`soldierLab.colors.${id}`));
      b.onclick = () => this.paint({ ...ARMY_PRESETS[id] });
      this.refreshers.push(() => {
        const on = PAINT_SLOTS.every((s) => ARMY_PRESETS[id][s] === this.colors[s]);
        b.setAttribute('aria-pressed', String(on));
      });
      return b;
    });
    const paints = el('div', 'paints');
    for (const slot of PAINT_SLOTS) {
      const input = el('input');
      input.type = 'color';
      input.oninput = () =>
        this.paint({ ...this.colors, [slot]: parseInt(input.value.slice(1), 16) });
      this.refreshers.push(() => (input.value = hex(this.colors[slot])));
      const label = el('label', '', str(`soldierLab.colors.${slot}`));
      label.append(input);
      paints.append(label);
    }
    return [row(...presets), paints];
  }

  // --- What happens when something changes ---

  /** Dress or move the 3D soldier. Sprites wait for the button: they are slow. */
  private change(change: Partial<Look>): void {
    const restart = 'clip' in change || 'action' in change;
    this.look = { ...this.look, ...change };
    if (this.look.gun) this.lastGun = this.look.gun;
    if (restart) {
      this.time = 0;
      this.playing = true;
    }
    this.refresh();
  }

  /** New colors go on at once, on the model and on sprites already made. */
  private paint(colors: ArmyColors): void {
    this.colors = colors;
    this.rig.setColors(colors);
    this.draw();
    if (this.sheet) paintSheet(this.sheet, colors);
    if (this.still) this.showStill();
    this.showStatus();
  }

  private refresh(): void {
    this.wear(this.look);
    this.showSoldier();
    this.orbit.target.y = this.middle()[1];
    this.orbit.update();
    this.draw();
    this.showStatus();
  }

  private showSoldier(): void {
    this.strike(this.look, this.time);
    this.draw();
  }

  /** Move the animation on, unless sprites are being made: they need the rig to themselves. */
  private tick(now: number): void {
    const passed = Math.min((now - this.lastTick) / 1000, 0.1);
    this.lastTick = now;
    if (this.moves(this.look) && this.playing && !this.busy) {
      const seconds = this.seconds(this.look);
      this.time = (this.time + passed) % seconds;
      this.scrubber.value = String(this.time / seconds);
      this.showSoldier();
    }
    if (this.sheet && !this.output.hidden) {
      const { frames, fps } = this.sheet.info;
      const index = Math.floor((now / 1000) * fps) % frames;
      for (const canvas of this.players) drawFrame(canvas, this.sheet, index);
    }
    requestAnimationFrame((next) => this.tick(next));
  }

  /** The middle of what the camera looks at. */
  private middle(): [number, number, number] {
    if (this.look.clip) return [0, 0.8, 0];
    const [x, z] = SOLDIER_POSES[this.look.pose].pivot;
    return [x, this.look.pose === 'prone' ? 0.2 : 0.8, z];
  }

  private view(from: 'orbit' | 'overhead'): void {
    const [x, y, z] = this.middle();
    this.orbit.target.set(x, y, z);
    if (from === 'overhead') this.camera.position.set(x, y + 5, z + 0.0001);
    else this.camera.position.set(x + 3, y + 2.2, z + 4);
    this.orbit.update();
    this.draw();
  }

  private draw(): void {
    this.gl.render(this.scene, this.camera);
  }

  private key(look: Look): string {
    return JSON.stringify([look, this.moves(look) && this.fps]);
  }

  private showStatus(): void {
    for (const f of this.refreshers) f();
    const made = this.madeFor !== null;
    const current = made && this.madeKey === this.key(this.look);
    this.output.hidden = !made;
    this.output.classList.toggle('stale', !current);
    this.generateButton.setAttribute('aria-busy', String(this.busy));
    this.generateButton.replaceChildren(
      ...(this.busy
        ? [el('div', 'sol-spinner'), `${str('soldierLab.generating')} ${this.progress}`]
        : [str(this.moves(this.look) ? 'soldierLab.generateSheet' : 'soldierLab.generate')]),
    );
    // While a sheet is being made, the same button stops it.
    this.generateButton.disabled = this.busy ? this.stopAsked || !this.progress : current;
    this.saveButton.disabled = this.saveLayersButton.disabled = !current || this.busy;
    this.saveButton.textContent = str(this.sheet ? 'soldierLab.exportSheet' : 'soldierLab.export');
    this.saveLayersButton.hidden = !this.sheet;
    this.saveButton.hidden = !made;
    this.note.hidden = !made || current || this.busy;
  }

  // --- Making sprites ---

  /** Lend the soldier to the bake tool, and take him back as he was. */
  withRig<T>(use: (rig: SoldierRig, sprites: SoldierSpriteRenderer) => T): T {
    try {
      return use(this.rig, this.sprites);
    } finally {
      this.refresh();
    }
  }

  /** Run something slow. The rig is shared, so nothing else may move it until this is done. */
  private async work(job: () => Promise<void>): Promise<void> {
    this.controls.disabled = true;
    this.busy = true;
    this.stopAsked = false;
    this.showStatus();
    try {
      await job();
    } finally {
      this.controls.disabled = false;
      this.busy = false;
      this.progress = '';
      this.refresh();
    }
  }

  private report(done: number, of: number): boolean {
    this.progress = str('soldierLab.progress')
      .replace('{done}', String(done))
      .replace('{of}', String(of));
    this.showStatus();
    return !this.stopAsked;
  }

  private async generate(): Promise<void> {
    const look = this.look;
    await this.work(async () => {
      if (this.moves(look)) {
        const sheet = await this.makeSheet(look, null, (done, of) => this.report(done, of));
        if (!sheet) return;
        this.sheet = sheet;
        this.still = null;
      } else {
        this.still = await this.makeStill(look);
        this.sheet = null;
      }
      this.madeFor = look;
      this.madeKey = this.key(look);
      if (this.sheet) this.showSheet(this.sheet);
      else this.showStill();
    });
  }

  private async makeStill(look: Look): Promise<Map<SoldierLayer, SpriteLayer>> {
    const key = JSON.stringify([look.pose, look.gun, look.armor, look.helmet]);
    const known = this.rendered.get(key);
    if (known) return known;
    const frame = this.frameFor(look);
    const layers = new Map<SoldierLayer, SpriteLayer>();
    for (const layer of SOLDIER_LAYERS) {
      await breathe();
      layers.set(layer, this.sprites.layer(frame, layer, look.gun !== null));
    }
    this.rendered.set(key, layers);
    return layers;
  }

  private showStill(): void {
    if (!this.still || !this.madeFor) return;
    const stack = this.stack(this.madeFor, this.still);
    stack.className = 'big';
    const small = smallCanvas(stack.width);
    const ctx = small.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(stack, 0, 0, small.width, small.height);
    this.players = [];
    this.spriteBox.replaceChildren(
      figure(stack, `${stack.width} × ${stack.height}`),
      figure(small, str('soldierLab.gameSize')),
    );
    this.layerTitle.textContent = str('soldierLab.layers');
    this.layerBox.className = 'layers';
    this.layerBox.replaceChildren(
      ...[...this.still].map(([layer, sprite]) =>
        figure(paintedCanvas(sprite, this.colors), str(`soldierLab.layer.${layer}`)),
      ),
      ...[...this.still].map(([, { mask }]) => figure(canvasOf(mask), str('soldierLab.colorMap'))),
    );
  }

  private showSheet(sheet: Sheet): void {
    const { frameWidth, frames, fps } = sheet.info;
    const big = el('canvas', 'big');
    big.width = big.height = frameWidth;
    const small = smallCanvas(frameWidth);
    this.players = [big, small];
    this.spriteBox.replaceChildren(
      figure(big, `${frames} × ${frameWidth} px, ${fps} ${str('soldierLab.fps')}`),
      figure(small, str('soldierLab.gameSize')),
    );
    this.layerTitle.textContent = str('soldierLab.sheet');
    this.layerBox.className = 'sheet';
    this.layerBox.replaceChildren(sheet.color);
  }

  private save(): void {
    const files = new Map<string, HTMLCanvasElement>();
    if (this.sheet) {
      this.addSheetFiles(files, this.sheet, null);
      const { info } = this.sheet;
      const json = new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' });
      download(URL.createObjectURL(json), `${info.animation}.json`);
    } else if (this.madeFor)
      for (const [layer, sprite] of this.still ?? [])
        this.addLayerFiles(files, `${this.madeFor.pose}_${this.madeFor.armor}_${layer}`, sprite);
    saveAll(files);
  }

  /** One sheet per layer, for swapping gear in the game. Slow, so only made when asked for. */
  private async saveSheetLayers(): Promise<void> {
    const look = this.look;
    await this.work(async () => {
      const files = new Map<string, HTMLCanvasElement>();
      for (const [i, layer] of SOLDIER_LAYERS.entries()) {
        const sheet = await this.makeSheet(look, layer, (done, of) =>
          this.report(i * of + done, SOLDIER_LAYERS.length * of),
        );
        if (!sheet) return;
        this.addSheetFiles(files, sheet, layer);
      }
      saveAll(files);
    });
  }
}

export type SheetFacts = Sheet['info'];

function sheetName(look: Look): string {
  const base = look.clip ?? (look.action ? look.pose : null);
  return [base, look.action, look.armor].filter(Boolean).join('_');
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

function option(value: string, label: string): HTMLOptionElement {
  const o = el('option', '', label);
  o.value = value;
  return o;
}

/** A canvas shown at the size a sprite has in the game. */
function smallCanvas(size: number): HTMLCanvasElement {
  const canvas = el('canvas');
  canvas.width = canvas.height = Math.round(size * GAME_SCALE * devicePixelRatio);
  canvas.style.width = `${Math.round(size * GAME_SCALE)}px`;
  return canvas;
}

function figure(content: HTMLElement, caption: string): HTMLElement {
  const f = el('figure');
  f.append(content, el('figcaption', '', caption));
  return f;
}

function saveAll(files: ReadonlyMap<string, HTMLCanvasElement>): void {
  for (const [name, canvas] of files) download(canvas.toDataURL('image/png'), `${name}.png`);
}

function download(url: string, name: string): void {
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();
}
