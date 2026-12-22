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
  type SoldierLayer,
  type SoldierPoseId,
} from '../../content/soldier-poses';
import { str } from '../../content/strings';
import type { SoldierRig } from '../../render/soldier3d/rig';
import { SoldierSpriteRenderer, type SpriteLayer } from '../../render/soldier3d/sprite-renderer';
import { el, injectStyle } from '../dom';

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

export class SoldierLab {
  private poseId: SoldierPoseId = 'standing';
  private readonly worn = new Set<Gear>(GEAR);
  private readonly sprites: SoldierSpriteRenderer;
  private readonly gl = new WebGLRenderer({ antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  private readonly orbit = new OrbitControls(this.camera, this.gl.domElement);
  private readonly spriteBox = el('div', 'sprites');
  private readonly layerBox = el('div', 'layers');
  private readonly refreshers: (() => void)[] = [];
  private layers = new Map<SoldierLayer, SpriteLayer>();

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
    this.rig.apply(SOLDIER_POSES[this.poseId]);
    return files;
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

    const section = (title: string): HTMLElement => {
      const row = el('div', 'row');
      panel.append(el('h2', '', title), row);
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
            this.refresh();
          },
          () => this.poseId === id,
        ),
      ),
    );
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
    panel.append(el('h2', '', str('soldierLab.sprite')), this.spriteBox);
    panel.append(el('h2', '', str('soldierLab.layers')), this.layerBox);
    const save = el('div', 'row');
    save.style.marginTop = '12px';
    save.append(button(str('soldierLab.export'), () => this.save()));
    panel.append(save);

    const footer = el('footer', '', `${str('soldierLab.credits')}: `);
    CREDITS.filter((c) => c.by !== 'Phaser Studio Inc').forEach((c, i) => {
      const a = el('a', '', c.work);
      a.href = c.url;
      footer.append(i ? ', ' : '', a, ` (${c.by}, ${c.license})`);
    });
    panel.append(footer);
  }

  private look(view: 'orbit' | 'overhead'): void {
    const [x, z] = SOLDIER_POSES[this.poseId].pivot;
    const y = this.poseId === 'prone' ? 0.2 : 0.8;
    this.orbit.target.set(x, y, z);
    if (view === 'overhead') this.camera.position.set(x, y + 5, z + 0.0001);
    else this.camera.position.set(x + 3, y + 2.2, z + 4);
    this.orbit.update();
    this.draw();
  }

  private refresh(): void {
    const pose = SOLDIER_POSES[this.poseId];
    this.rig.apply(pose);
    this.rig.show('vest', this.worn.has('vest'));
    this.rig.show('gun', this.worn.has('weapon'));
    this.rig.show('helmet', this.worn.has('helmet'));
    for (const f of this.refreshers) f();
    this.orbit.target.y = this.poseId === 'prone' ? 0.2 : 0.8;
    this.orbit.update();
    this.draw();

    this.layers = new Map(SOLDIER_LAYERS.map((l) => [l, this.sprites.layer(pose, l)]));
    const shown = SOLDIER_LAYERS.filter((l) => l === 'body' || this.worn.has(l));
    const stack = this.stack(this.poseId, shown, (l) => this.layers.get(l)!);
    stack.className = 'big';
    const small = el('canvas');
    small.width = small.height = Math.round(stack.width * GAME_SCALE * devicePixelRatio);
    small.style.width = `${Math.round(stack.width * GAME_SCALE)}px`;
    const ctx = small.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(stack, 0, 0, small.width, small.height);
    this.spriteBox.replaceChildren(
      figure(stack, `${stack.width} × ${stack.height}`),
      figure(small, str('soldierLab.gameSize')),
    );
    this.layerBox.replaceChildren(
      ...SOLDIER_LAYERS.map((l) =>
        figure(canvasOf(this.layers.get(l)!.color), str(`soldierLab.layer.${l}`)),
      ),
    );
  }

  private draw(): void {
    this.gl.render(this.scene, this.camera);
  }

  private save(): void {
    for (const [layer, { color, mask }] of this.layers) {
      download(canvasOf(color), `${this.poseId}_${layer}.png`);
      download(canvasOf(mask), `mask_${this.poseId}_${layer}.png`);
    }
  }
}

function figure(content: HTMLElement, caption: string): HTMLElement {
  const f = el('figure');
  f.append(content, el('figcaption', '', caption));
  return f;
}

function download(canvas: HTMLCanvasElement, name: string): void {
  const a = el('a');
  a.href = canvas.toDataURL('image/png');
  a.download = name;
  a.click();
}
