/**
 * The soldier lab (`?scene=soldier-lab`): look at the 3D soldier from any side, dress and pose it,
 * and see the sprite the game would get, at full and in-game size. Dev tool: plain look.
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
import { CREDITS } from '../../content/credits';
import {
  SOLDIER_LAYERS,
  SOLDIER_POSES,
  SOLDIER_POSE_IDS,
  SPRITE_PX_PER_METER,
  type SoldierLayer,
  type SoldierPoseId,
} from '../../content/soldier-poses';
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
import { str } from '../../content/strings';
import type { SoldierRig } from '../../render/soldier3d/rig';
import { SoldierSpriteRenderer, type SpriteLayer } from '../../render/soldier3d/sprite-renderer';
import { el, injectStyle } from '../dom';
import { breathe, drawFrame, renderSheet, sheetColumns, type Sheet } from './sheet';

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

type Gear = Exclude<SoldierLayer, 'body'>;
const GEAR: readonly Gear[] = ['vest', 'weapon', 'helmet'];

function canvasOf(image: ImageData): HTMLCanvasElement {
  const canvas = el('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return canvas;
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
  private poseId: SoldierPoseId = 'standing';
  /** The animation being shown, if it isn't a still pose. */
  private clipId: SoldierClipId | null = null;
  private clipTime = 0;
  private playing = true;
  private fps: SheetFps = 12;
  private sheet: Sheet | null = null;
  /** The sheet frames on screen, played side by side with the model. */
  private players: HTMLCanvasElement[] = [];
  private lastTick = 0;
  private stopAsked = false;
  private progress = '';
  private readonly scrubber = el('input');
  private readonly saveLayersButton = el('button', '', str('soldierLab.exportLayers'));
  private readonly worn = new Set<Gear>(GEAR);
  private readonly sprites: SoldierSpriteRenderer;
  private readonly gl = new WebGLRenderer({ antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  private readonly orbit = new OrbitControls(this.camera, this.gl.domElement);
  private readonly spriteBox = el('div', 'sprites');
  private readonly layerBox = el('div', 'layers');
  private readonly layerTitle = el('h2');
  private readonly output = el('div', 'output');
  private readonly note = el('p', 'note');
  private busy = false;
  private readonly controls = el('fieldset');
  private readonly generateButton = el('button', 'generate');
  private readonly saveButton = el('button', '', str('soldierLab.export'));
  private readonly refreshers: (() => void)[] = [];
  /** Gear only changes which layers are stacked, so a pose's layers are rendered once. */
  private readonly rendered = new Map<string, Map<SoldierLayer, SpriteLayer>>();
  /** The pose and gear the sprites on screen show. */
  private spriteOf: string | null = null;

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
    this.look('orbit');
    this.refresh();
    requestAnimationFrame((now) => this.tick(now));
  }

  /** Every layer of every pose, by file name: what the bulk script and Save write. */
  exportPose(id: SoldierPoseId): Map<string, HTMLCanvasElement> {
    const pose = SOLDIER_POSES[id];
    this.rig.apply(pose);
    const files = new Map<string, HTMLCanvasElement>();
    const stack = this.stack(id, SOLDIER_LAYERS, (layer) => this.sprites.layer(pose, layer));
    files.set(`${id}_all`, stack);
    files.set(`${id}_whole`, canvasOf(this.sprites.whole(pose, SOLDIER_LAYERS).color));
    for (const layer of SOLDIER_LAYERS) {
      const { color, mask } = this.sprites.layer(pose, layer);
      files.set(`${id}_${layer}`, canvasOf(color));
      files.set(`mask_${id}_${layer}`, canvasOf(mask));
    }
    this.refresh();
    return files;
  }

  /** One animation as sprite sheets: the soldier drawn whole, then each layer for swapping gear. */
  async exportClip(
    id: SoldierClipId,
  ): Promise<{ sheets: Map<string, HTMLCanvasElement>; info: object }> {
    const armed = SOLDIER_CLIPS[id].rifle !== 'none';
    const sheets = new Map<string, HTMLCanvasElement>();
    const add = async (layer: SoldierLayer | null): Promise<Sheet> => {
      const sheet = (await this.makeSheet(id, armed, SOLDIER_LAYERS, layer, () => true))!;
      const name = layer ? `${id}_${layer}` : id;
      sheets.set(name, sheet.color);
      sheets.set(`mask_${name}`, sheet.mask);
      return sheet;
    };
    const { info } = await add(null);
    for (const layer of SOLDIER_LAYERS) await add(layer);
    this.refresh();
    return { sheets, info };
  }

  /** `only` picks a single layer; otherwise the soldier is drawn whole, wearing `worn`. */
  private makeSheet(
    id: SoldierClipId,
    armed: boolean,
    worn: readonly SoldierLayer[],
    only: SoldierLayer | null,
    keepGoing: (done: number, of: number) => boolean,
  ): Promise<Sheet | null> {
    const seconds = this.rig.clipSeconds(id);
    const { loop } = SOLDIER_CLIPS[id];
    const times = frameTimes(seconds, this.fps, loop);
    const { reach, low } = this.rig.clipRoom(id, armed);
    const canvas = sheetFrameSize(reach * SPRITE_PX_PER_METER);
    const frame = { canvas, pivot: [0, 0] as const, low };
    return renderSheet(
      {
        animation: id,
        frameWidth: canvas,
        frameHeight: canvas,
        frames: times.length,
        columns: sheetColumns(times.length),
        fps: this.fps,
        loop,
      },
      (i) => {
        this.rig.applyClip(id, times[i]!, armed);
        return only
          ? this.sprites.layer(frame, only, armed)
          : this.sprites.whole(frame, worn, armed);
      },
      (done) => keepGoing(done, times.length),
    );
  }

  private stack(
    id: SoldierPoseId,
    shown: readonly SoldierLayer[],
    get: (layer: SoldierLayer) => SpriteLayer,
  ): HTMLCanvasElement {
    const pose = SOLDIER_POSES[id];
    const canvas = el('canvas');
    canvas.width = canvas.height = pose.canvas;
    const ctx = canvas.getContext('2d')!;
    for (const layer of pose.layers)
      if (shown.includes(layer)) ctx.drawImage(canvasOf(get(layer).color), 0, 0);
    return canvas;
  }

  private buildPanel(panel: HTMLElement): void {
    const header = el('header');
    const back = el('a', '', str('soldierLab.back'));
    back.href = './';
    header.append(el('h1', '', str('soldierLab.title')), back);
    panel.append(header);

    panel.append(this.controls);
    const section = (title: string): HTMLElement => {
      const row = el('div', 'row');
      this.controls.append(el('h2', '', title), row);
      return row;
    };
    const button = (label: string, act: () => void, pressed?: () => boolean): HTMLElement => {
      const b = el('button', '', label);
      b.onclick = act;
      if (pressed) this.refreshers.push(() => b.setAttribute('aria-pressed', String(pressed())));
      return b;
    };
    section(str('soldierLab.pose')).append(
      ...SOLDIER_POSE_IDS.map((id) =>
        button(
          str(`soldierLab.pose.${id}`),
          () => {
            this.poseId = id;
            this.clipId = null;
            this.refresh();
          },
          () => !this.clipId && this.poseId === id,
        ),
      ),
    );
    this.buildPlayer(section(str('soldierLab.animation')), button);
    section(str('soldierLab.gear')).append(
      ...GEAR.map((gear) =>
        button(
          str(`soldierLab.${gear}`),
          () => {
            if (!this.worn.delete(gear)) this.worn.add(gear);
            this.refresh();
          },
          () => this.worn.has(gear),
        ),
      ),
    );
    section(str('soldierLab.view')).append(
      button(str('soldierLab.view.orbit'), () => this.look('orbit')),
      button(str('soldierLab.view.overhead'), () => this.look('overhead')),
    );
    this.generateButton.onclick = () => {
      if (this.busy) this.stopAsked = true;
      else void this.generate();
    };
    this.saveButton.onclick = () => this.save();
    this.saveLayersButton.onclick = () => void this.saveSheetLayers();
    const save = el('div', 'row');
    save.style.marginTop = '12px';
    save.append(this.saveButton, this.saveLayersButton);
    this.output.append(
      el('h2', '', str('soldierLab.sprite')),
      this.spriteBox,
      this.layerTitle,
      this.layerBox,
    );
    panel.append(this.generateButton, this.note, this.output, save);

    const footer = el('footer', '', `${str('soldierLab.credits')}: `);
    CREDITS.filter((c) => c.by !== 'Phaser Studio Inc').forEach((c, i) => {
      const a = el('a', '', c.work);
      a.href = c.url;
      footer.append(i ? ', ' : '', a, ` (${c.by}, ${c.license})`);
    });
    panel.append(footer);
  }

  private buildPlayer(
    row: HTMLElement,
    button: (label: string, act: () => void, pressed?: () => boolean) => HTMLElement,
  ): void {
    const select = el('select');
    select.setAttribute('aria-label', str('soldierLab.animation'));
    const none = el('option', '', str('soldierLab.pickAnimation'));
    none.value = '';
    select.append(none);
    for (const group of CLIP_GROUPS) {
      const box = el('optgroup');
      box.label = str(`soldierLab.clips.${group}`);
      for (const id of SOLDIER_CLIP_IDS.filter((c) => SOLDIER_CLIPS[c].group === group)) {
        const option = el('option', '', id.replaceAll('_', ' '));
        option.value = id;
        box.append(option);
      }
      select.append(box);
    }
    select.onchange = () => {
      this.clipId = (select.value || null) as SoldierClipId | null;
      this.clipTime = 0;
      this.playing = true;
      if (this.clipId) {
        // Start with the rifle only where the animation leaves the hands free for one.
        if (SOLDIER_CLIPS[this.clipId].rifle === 'none') this.worn.delete('weapon');
        else this.worn.add('weapon');
      }
      this.refresh();
    };
    const play = button('', () => {
      this.playing = !this.playing;
      this.showStatus();
    });
    this.scrubber.type = 'range';
    this.scrubber.max = '1';
    this.scrubber.step = 'any';
    this.scrubber.setAttribute('aria-label', str('soldierLab.scrub'));
    this.scrubber.oninput = () => {
      if (!this.clipId) return;
      this.playing = false;
      this.clipTime = Number(this.scrubber.value) * this.rig.clipSeconds(this.clipId);
      this.strike();
      this.showStatus();
    };
    const player = el('div', 'player');
    player.append(play, this.scrubber);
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
    row.append(select);
    row.after(player, speed);
    this.refreshers.push(() => {
      select.value = this.clipId ?? '';
      select.classList.toggle('on', this.clipId !== null);
      player.hidden = speed.hidden = this.clipId === null;
      play.textContent = str(this.playing ? 'soldierLab.pause' : 'soldierLab.play');
    });
  }

  /** Move the animation on, unless sprites are being made: they need the rig to themselves. */
  private tick(now: number): void {
    const seconds = Math.min((now - this.lastTick) / 1000, 0.1);
    this.lastTick = now;
    if (this.clipId && this.playing && !this.busy) {
      this.clipTime = (this.clipTime + seconds) % this.rig.clipSeconds(this.clipId);
      this.scrubber.value = String(this.clipTime / this.rig.clipSeconds(this.clipId));
      this.strike();
    }
    if (this.sheet && !this.output.hidden) {
      const { frames, fps } = this.sheet.info;
      const index = Math.floor((now / 1000) * fps) % frames;
      for (const canvas of this.players) drawFrame(canvas, this.sheet, index);
    }
    requestAnimationFrame((next) => this.tick(next));
  }

  /** Put the 3D soldier in the chosen pose, or at this moment of the chosen animation. */
  private strike(): void {
    if (this.clipId) this.rig.applyClip(this.clipId, this.clipTime, this.worn.has('weapon'));
    else this.rig.apply(SOLDIER_POSES[this.poseId]);
    this.draw();
  }

  /** The middle of what the camera looks at. */
  private middle(): [number, number, number] {
    if (this.clipId) return [0, 0.8, 0];
    const [x, z] = SOLDIER_POSES[this.poseId].pivot;
    return [x, this.poseId === 'prone' ? 0.2 : 0.8, z];
  }

  private look(view: 'orbit' | 'overhead'): void {
    const [x, y, z] = this.middle();
    this.orbit.target.set(x, y, z);
    if (view === 'overhead') this.camera.position.set(x, y + 5, z + 0.0001);
    else this.camera.position.set(x + 3, y + 2.2, z + 4);
    this.orbit.update();
    this.draw();
  }

  /** Pose and dress the 3D soldier. Sprites wait for the button: they are slow. */
  private refresh(): void {
    this.strike();
    this.rig.show('vest', this.worn.has('vest'));
    this.rig.show('gun', this.worn.has('weapon'));
    this.rig.show('helmet', this.worn.has('helmet'));
    this.orbit.target.y = this.middle()[1];
    this.orbit.update();
    this.draw();
    this.showStatus();
  }

  private currentLook(): string {
    const subject = this.clipId ? `${this.clipId}@${this.fps}` : this.poseId;
    return [subject, ...GEAR.filter((g) => this.worn.has(g))].join('+');
  }

  private showStatus(): void {
    for (const f of this.refreshers) f();
    const current = this.spriteOf === this.currentLook();
    this.output.hidden = this.spriteOf === null;
    this.output.classList.toggle('stale', !current);
    this.generateButton.setAttribute('aria-busy', String(this.busy));
    this.generateButton.replaceChildren(
      ...(this.busy
        ? [el('div', 'sol-spinner'), `${str('soldierLab.generating')} ${this.progress}`]
        : [str(this.clipId ? 'soldierLab.generateSheet' : 'soldierLab.generate')]),
    );
    // While a sheet is being made, the same button stops it.
    this.generateButton.disabled = this.busy ? this.stopAsked || !this.progress : current;
    this.saveButton.disabled = this.saveLayersButton.disabled = !current || this.busy;
    this.saveButton.textContent = str(this.sheet ? 'soldierLab.exportSheet' : 'soldierLab.export');
    this.saveLayersButton.hidden = this.spriteOf === null || !this.sheet;
    this.saveButton.hidden = this.spriteOf === null;
    this.note.hidden = this.spriteOf === null || current || this.busy;
    this.note.textContent = str('soldierLab.stale');
  }

  private async generate(): Promise<void> {
    if (this.clipId) return this.generateSheet(this.clipId);
    const id = this.poseId;
    const armed = this.worn.has('weapon');
    await this.work(async () => {
      const key = `${id}:${armed}`;
      let layers = this.rendered.get(key);
      if (!layers) {
        layers = new Map();
        for (const layer of SOLDIER_LAYERS) {
          await breathe();
          layers.set(layer, this.sprites.layer(SOLDIER_POSES[id], layer, armed));
        }
        this.rendered.set(key, layers);
      }
      this.sheet = null;
      this.showSprites(id, layers);
      this.spriteOf = this.currentLook();
    });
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

  private drawnLayers(): SoldierLayer[] {
    // The arms live in the weapon layer, so it is always drawn; the gun itself is left out.
    return SOLDIER_LAYERS.filter((l) => l === 'body' || l === 'weapon' || this.worn.has(l));
  }

  private async generateSheet(id: SoldierClipId): Promise<void> {
    await this.work(async () => {
      const sheet = await this.makeSheet(
        id,
        this.worn.has('weapon'),
        this.drawnLayers(),
        null,
        (done, of) => this.report(done, of),
      );
      if (!sheet) return;
      this.sheet = sheet;
      this.showSheet(sheet);
      this.spriteOf = this.currentLook();
    });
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

  private showSprites(id: SoldierPoseId, layers: ReadonlyMap<SoldierLayer, SpriteLayer>): void {
    const stack = this.stack(id, this.drawnLayers(), (l) => layers.get(l)!);
    stack.className = 'big';
    const small = smallCanvas(stack.width);
    const ctx = small.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(stack, 0, 0, small.width, small.height);
    this.spriteBox.replaceChildren(
      figure(stack, `${stack.width} × ${stack.height}`),
      figure(small, str('soldierLab.gameSize')),
    );
    this.layerTitle.textContent = str('soldierLab.layers');
    this.layerBox.className = 'layers';
    this.layerBox.replaceChildren(
      ...SOLDIER_LAYERS.map((l) =>
        figure(canvasOf(layers.get(l)!.color), str(`soldierLab.layer.${l}`)),
      ),
    );
  }

  private draw(): void {
    this.gl.render(this.scene, this.camera);
  }

  private save(): void {
    if (this.sheet) {
      const { color, mask, info } = this.sheet;
      saveCanvas(color, `${info.animation}.png`);
      saveCanvas(mask, `mask_${info.animation}.png`);
      const json = new Blob([JSON.stringify(info, null, 2)], { type: 'application/json' });
      download(URL.createObjectURL(json), `${info.animation}.json`);
      return;
    }
    const layers = this.rendered.get(`${this.poseId}:${this.worn.has('weapon')}`);
    for (const [layer, { color, mask }] of layers ?? []) {
      saveCanvas(canvasOf(color), `${this.poseId}_${layer}.png`);
      saveCanvas(canvasOf(mask), `mask_${this.poseId}_${layer}.png`);
    }
  }

  /** One sheet per layer, for swapping gear in the game. Slow, so only made when asked for. */
  private async saveSheetLayers(): Promise<void> {
    const id = this.clipId;
    if (!id) return;
    const armed = this.worn.has('weapon');
    await this.work(async () => {
      const made: [SoldierLayer, Sheet][] = [];
      for (const [i, layer] of SOLDIER_LAYERS.entries()) {
        const sheet = await this.makeSheet(id, armed, SOLDIER_LAYERS, layer, (done, of) =>
          this.report(i * of + done, SOLDIER_LAYERS.length * of),
        );
        if (!sheet) return;
        made.push([layer, sheet]);
      }
      for (const [layer, { color, mask }] of made) {
        saveCanvas(color, `${id}_${layer}.png`);
        saveCanvas(mask, `mask_${id}_${layer}.png`);
      }
    });
  }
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

function saveCanvas(canvas: HTMLCanvasElement, name: string): void {
  download(canvas.toDataURL('image/png'), name);
}

function download(url: string, name: string): void {
  const a = el('a');
  a.href = url;
  a.download = name;
  a.click();
}
