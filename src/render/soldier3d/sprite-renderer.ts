/** Renders the posed soldier from straight above into the game's transparent sprite layers. */
import {
  AmbientLight,
  Color,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  type Material,
} from 'three';
import {
  SPRITE_PX_PER_METER,
  type SoldierLayer,
  type SoldierPose,
} from '../../content/soldier-poses';
import { PAINT_WHITE } from '../../content/army-colors';
import type { Paint } from './gear';
import { inkCreases, inkOutline, shrink, flattenMask, type Pixels } from './ink';
import type { RigPart, SoldierRig } from './rig';

/** Render this many times larger, then shrink: smooth edges and even ink. */
const OVERSAMPLE = 4;
const OUTLINE_PX = 1.75; // TUNE
const CREASE_PX = 0.9; // TUNE
const CREASE_METERS = 0.06; // TUNE
const DEPTH_METERS = 2.4;

const LAYER_PARTS: Record<SoldierLayer, readonly RigPart[]> = {
  body: ['body'],
  vest: ['vest'],
  weapon: ['arms', 'gun'],
  helmet: ['helmet'],
};
const PARTS: readonly RigPart[] = ['body', 'arms', 'vest', 'worn', 'gun', 'helmet'];

/** What part of the ground a sprite shows. */
export type SpriteFrame = Pick<SoldierPose, 'canvas' | 'pivot'> & {
  /** Height of the lowest thing to draw, if it is below the ground. */
  low?: number;
};

export interface SpriteLayer {
  /** Finished, except that anything paintable is bare grey. */
  bare: ImageData;
  /** Which army color goes where: red primary, green secondary, blue tertiary. */
  mask: ImageData;
}

export class SoldierSpriteRenderer {
  private readonly gl = new WebGLRenderer({
    alpha: true,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, DEPTH_METERS);
  private readonly copy = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  })!;
  private readonly depth = new MeshDepthMaterial();
  private readonly holdOut = new MeshBasicMaterial({ colorWrite: false });
  private readonly masks = {
    primary: new MeshBasicMaterial({ color: new Color(1, 0, 0) }),
    secondary: new MeshBasicMaterial({ color: new Color(0, 1, 0) }),
    tertiary: new MeshBasicMaterial({ color: new Color(0, 0, 1) }),
    none: new MeshBasicMaterial({ color: new Color(0, 0, 0) }),
  };
  /** Bare grey for each brightness of paintable part, for the army colors to go on. */
  private readonly primer = new Map<number, MeshLambertMaterial>();

  constructor(private readonly rig: SoldierRig) {
    this.gl.setPixelRatio(1);
    this.gl.setClearColor(0, 0);
    // Sprites turn with the soldier, so light them from the camera: shape without a direction.
    const sun = new DirectionalLight(0xffffff, 2.5);
    sun.position.set(0, 1, 0);
    this.scene.add(sun, new AmbientLight(0xffffff, 0.64));
  }

  /**
   * One layer on its own. The body hides what is behind it, because every combination has one;
   * other kit is left out so any piece can be swapped without re-rendering the rest. The arms are
   * in the weapon layer, and stay when the soldier is not `armed`.
   */
  layer(frame: SpriteFrame, layer: SoldierLayer, armed = true): SpriteLayer {
    return this.render(frame, partsOf(layer, armed), layer === 'body' ? [] : ['body']);
  }

  /** Whatever gear the rig has on (`setWorn`), alone. */
  worn(frame: SpriteFrame): SpriteLayer {
    return this.render(frame, ['worn'], ['body']);
  }

  /** The soldier drawn in one go, wearing `layers`. */
  whole(frame: SpriteFrame, layers: readonly SoldierLayer[], armed = true): SpriteLayer {
    return this.render(
      frame,
      layers.flatMap((l) => partsOf(l, armed)),
      [],
    );
  }

  private render(
    frame: SpriteFrame,
    drawn: readonly RigPart[],
    hiding: readonly RigPart[],
  ): SpriteLayer {
    const home = this.rig.root.parent;
    const visible = PARTS.map((part) => this.rig.parts[part].map((o) => o.visible));
    this.scene.add(this.rig.root);
    const size = frame.canvas * OVERSAMPLE;
    this.gl.setSize(size, size, false);
    this.copy.canvas.width = this.copy.canvas.height = size;
    const half = frame.canvas / 2 / SPRITE_PX_PER_METER;
    Object.assign(this.camera, { left: -half, right: half, top: half, bottom: -half });
    this.camera.position.set(frame.pivot[0], DEPTH_METERS - 0.1 + (frame.low ?? 0), frame.pivot[1]);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(frame.pivot[0], -10, frame.pivot[1]);
    this.camera.updateProjectionMatrix();
    for (const part of PARTS) this.rig.show(part, drawn.includes(part) || hiding.includes(part));

    try {
      const color = this.pass(hiding, (mesh, own) =>
        this.primed(mesh.userData.paint as Paint, own),
      );
      const depth = this.pass(hiding, () => this.depth);
      const mask = this.pass(hiding, (mesh) => {
        const paint = mesh.userData.paint as Paint;
        return this.masks['slot' in paint ? paint.slot : 'none'];
      });
      inkCreases(color, depth, CREASE_PX * OVERSAMPLE, (CREASE_METERS / DEPTH_METERS) * 255);
      inkOutline(color, OUTLINE_PX * OVERSAMPLE);
      const smallMask = shrink(mask, OVERSAMPLE);
      flattenMask(smallMask);
      return { bare: toImage(shrink(color, OVERSAMPLE)), mask: toImage(smallMask) };
    } finally {
      PARTS.forEach((part, i) =>
        this.rig.parts[part].forEach((o, j) => (o.visible = visible[i]![j]!)),
      );
      if (home) home.add(this.rig.root);
      else this.rig.root.removeFromParent();
    }
  }

  private primed(paint: Paint, own: Material): Material {
    if (!('slot' in paint)) return own;
    let material = this.primer.get(paint.light);
    if (!material) {
      const grey = (PAINT_WHITE * paint.light) / 255;
      material = new MeshLambertMaterial();
      material.color.setRGB(grey, grey, grey, SRGBColorSpace);
      this.primer.set(paint.light, material);
    }
    return material;
  }

  private pass(hiding: readonly RigPart[], pick: (mesh: Mesh, own: Material) => Material): Pixels {
    const swapped: [Mesh, Material][] = [];
    for (const part of PARTS)
      for (const object of this.rig.parts[part])
        object.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          const own = o.material as Material;
          swapped.push([o, own]);
          const hides = hiding.includes(part);
          o.material = hides ? this.holdOut : pick(o, own);
          o.renderOrder = hides ? -1 : 0; // it must be in the depth buffer first
        });
    this.gl.render(this.scene, this.camera);
    for (const [mesh, own] of swapped) mesh.material = own;
    const { width, height } = this.copy.canvas;
    this.copy.clearRect(0, 0, width, height);
    this.copy.drawImage(this.gl.domElement, 0, 0);
    return this.copy.getImageData(0, 0, width, height);
  }
}

function partsOf(layer: SoldierLayer, armed: boolean): readonly RigPart[] {
  return LAYER_PARTS[layer].filter((part) => armed || part !== 'gun');
}

function toImage(p: Pixels): ImageData {
  const image = new ImageData(p.width, p.height);
  image.data.set(p.data);
  return image;
}
