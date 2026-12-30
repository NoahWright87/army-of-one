import { Box3, Color, Group, Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SoldierSpriteRenderer } from '../src/render/soldier3d/sprite-renderer';
import { SoldierRig } from '../src/render/soldier3d/rig';
import { SPRITE_PX_PER_METER } from '../src/content/soldier-poses';
import { propPixels } from '../src/content/props';
import {
  isBreakableProp,
  PROP_BREAKS,
  PROP_BREAK_SHEET,
  wreckImage,
} from '../src/content/prop-destruction';
import { breakSheet, damageModel } from './prop-damage-stage';
import { bakeNpcs } from './npc-stage';
import { recipes, source } from './prop-recipes';
// Offline turn around the front ground edge. The frame origin stays at the standing anchor.
function topple(
  renderer: SoldierSpriteRenderer,
  root: Group,
  depth: number,
  side: number,
  frames = 6,
) {
  const hinge = new Group();
  hinge.position.z = (depth - 5) / 2 / SPRITE_PX_PER_METER;
  root.position.z = -hinge.position.z;
  hinge.add(root);
  const strip = document.createElement('canvas');
  strip.width = frames * side;
  strip.height = side;
  for (let i = 0; i < frames; i++) {
    hinge.rotation.x = (Math.PI / 2) * (i / (frames - 1)) ** 2;
    strip
      .getContext('2d')!
      .putImageData(renderer.thing({ canvas: side, pivot: [0, 0] }, hinge).bare, i * side, 0);
  }
  return strip.toDataURL();
}
// The wreck sprite uses the lowered ramp. Sample the reverse movement at half scale for review.
function rampStrip(renderer: SoldierSpriteRenderer, root: Group) {
  const ramp = root.getObjectByName('BowRamp');
  if (!ramp) throw new Error('Landing craft has no bow ramp');
  const frames = 6;
  const side = 248;
  const strip = document.createElement('canvas');
  strip.width = frames * side;
  strip.height = side;
  const context = strip.getContext('2d')!;
  root.scale.multiplyScalar(0.5);
  for (let i = 0; i < frames; i++) {
    ramp.rotation.x = (1 - i / (frames - 1)) * 1.38;
    context.putImageData(renderer.thing({ canvas: side, pivot: [0, 0] }, root).bare, i * side, 0);
  }
  return strip.toDataURL();
}

async function bake() {
  const rig = await SoldierRig.load();
  const renderer = new SoldierSpriteRenderer(rig);
  const loader = new GLTFLoader();
  const output: Record<string, string> = {};
  for (const key of Object.keys(recipes) as (keyof typeof recipes)[]) {
    const { w, h } = propPixels(key);
    const root = new Group();
    for (const p of recipes[key]) {
      const obj = (await loader.loadAsync('../assets/models/' + source(p.model))).scene;
      obj.traverse((o) => {
        if (o instanceof Mesh) {
          o.userData.paint = {};
          if (p.model.endsWith('_pillows')) o.material.color.set(0xa7b996);
          if (p.tint !== 0xffffff) {
            o.material = o.material.clone();
            o.material.color.multiply(new Color(p.tint));
          }
        }
      });
      const holder = new Group();
      holder.add(obj);
      obj.rotation.y += (p.turn * Math.PI) / 2;
      obj.rotateOnWorldAxis(new Vector3(1, 0, 0), (p.pitch * Math.PI) / 180);
      const bounds = new Box3().setFromObject(obj);
      const size = bounds.getSize(new Vector3());
      obj.position.sub(bounds.min);
      holder.scale.set(p.w / size.x, p.height / size.y, p.h / size.z);
      holder.position.set(p.x - w / 2, p.base, p.y - h / 2);
      root.add(holder);
    }
    // Leave room for the soldier lab's ink around the silhouette.
    root.scale.set(
      (1 - 5 / w) / SPRITE_PX_PER_METER,
      1 / SPRITE_PX_PER_METER,
      (1 - 5 / h) / SPRITE_PX_PER_METER,
    );
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const side = Math.max(w, h);
    const capture = (model: Group) => {
      canvas
        .getContext('2d')!
        .putImageData(
          renderer.thing({ canvas: side, pivot: [0, 0] }, model).bare,
          (w - side) / 2,
          (h - side) / 2,
        );
      return canvas.toDataURL();
    };
    output[key] = capture(root);
    if (isBreakableProp(key)) {
      const wreck = root.clone();
      damageModel(wreck, PROP_BREAKS[key], w, h);
      output[wreckImage(key)] = capture(wreck);
    }
    if (key === 'landing_craft') output[key + '-ramp'] = rampStrip(renderer, root);
    if (key === 'sofa' || key === 'armchair' || key === 'desk')
      output[key + '-topple'] = topple(renderer, root, h, key === 'desk' ? 168 : 144);
  }
  output[PROP_BREAK_SHEET.key] = breakSheet(renderer);
  return { ...output, ...(await bakeNpcs(rig, renderer)) };
}
Object.assign(window, { bake });
