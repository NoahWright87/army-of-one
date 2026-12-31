import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  TorusGeometry,
} from 'three';
import { BREAK_STYLES, PROP_BREAK_SHEET, type BreakStyle } from '../src/content/prop-destruction';
import { SPRITE_PX_PER_METER } from '../src/content/soldier-poses';
import type { SoldierSpriteRenderer } from '../src/render/soldier3d/sprite-renderer';

function piece(
  geometry: BoxGeometry | CylinderGeometry | DodecahedronGeometry | TorusGeometry,
  color: number,
) {
  const mesh = new Mesh(geometry, new MeshStandardMaterial({ color }));
  mesh.userData.paint = {};
  return mesh;
}

export function damageModel(root: Group, style: BreakStyle, width: number, depth: number) {
  if (style === 'drum') {
    // Replace the intact lid with an open lower shell. The interior is charred, with a torn rim.
    root.clear();
    const radius = width * 0.44;
    const base = piece(new CylinderGeometry(radius, radius, 15, 24), 0x623930);
    base.position.y = 7.5;
    const interior = piece(new CylinderGeometry(radius * 0.88, radius * 0.88, 0.8, 24), 0x372624);
    interior.position.y = 15.3;
    const rim = piece(new TorusGeometry(radius * 0.95, 2.2, 6, 24, Math.PI * 1.67), 0x9a5243);
    rim.rotation.x = Math.PI / 2;
    rim.rotation.y = 0.14;
    rim.position.y = 17.5;
    const torn = piece(new TorusGeometry(radius * 0.91, 1.75, 6, 10, Math.PI * 0.36), 0x673833);
    torn.rotation.x = Math.PI / 2;
    torn.rotation.z = -1.95;
    torn.position.y = 14;
    root.add(base, interior, rim, torn);
    return;
  }
  for (const [i, holder] of root.children.entries()) {
    const sign = i % 2 ? -1 : 1;
    holder.scale.y *= style === 'vehicle' ? 0.72 : 0.53;
    holder.rotation.y += sign * (style === 'vehicle' ? 0.04 : 0.15);
    holder.rotation.z = sign * (style === 'vehicle' ? 0.07 : 0.24);
    if (style === 'papers' && i === 0) holder.rotation.x += 0.68;
    holder.position.x += sign * width * 0.045;
    holder.position.y *= 0.35;
    holder.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.material = node.material.clone();
      node.material.color.multiplyScalar(style === 'vehicle' ? 0.28 : 0.64);
    });
  }
  const top = new Box3().setFromObject(root).max.y / root.scale.y + 1;
  if (style === 'vehicle') {
    for (const [x, z, radius] of [
      [-0.17, 0.11, 0.17],
      [0.07, 0.05, 0.23],
      [0.19, -0.06, 0.12],
    ]) {
      const scorch = piece(new DodecahedronGeometry(width * radius!, 0), 0x2c2623);
      scorch.scale.set(1, 0.045, 1.15);
      scorch.position.set(width * x!, top, depth * z!);
      root.add(scorch);
    }
  }
  if (style === 'server' || style === 'water') {
    const points = [
      [-0.31, -0.19],
      [-0.12, -0.02],
      [0.01, -0.17],
      [0.27, 0.13],
      [0.31, 0.34],
    ];
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!;
      const [bx, bz] = points[i]!;
      const dx = (bx! - ax!) * width;
      const dz = (bz! - az!) * depth;
      const crack = piece(new BoxGeometry(Math.hypot(dx, dz), 0.8, 1.6), 0x292729);
      crack.rotation.y = -Math.atan2(dz, dx);
      crack.position.set(ax! * width + dx / 2, top, az! * depth + dz / 2);
      root.add(crack);
    }
  }
  // Surface marks are small physical plates, porcelain chips or paperwork in the bake.
  const debrisColor = { papers: 0xe3d9b4, water: 0xf1e9d7, server: 0x262c2d, vehicle: 0x38302b }[
    style
  ];
  for (let i = 0; i < 6; i++) {
    const chip = piece(new BoxGeometry(width * 0.055, 2.5, depth * 0.09), debrisColor);
    chip.position.set(
      Math.cos(i * 2.4) * width * 0.31,
      3 + i * 3.4,
      Math.sin(i * 2.4) * depth * 0.27,
    );
    chip.rotation.y = i * 1.74;
    root.add(chip);
  }
}

const PALETTES = {
  papers: [0xe9dbad, 0xf5ebd8, 0xc69b63],
  water: [0x94dce4, 0xc5edf1, 0xe9faff],
  server: [0xffbb40, 0xffe88a, 0xff8039],
  drum: [0xa65137, 0xd88749, 0x713a31],
  vehicle: [0x7b7970, 0xa69a84, 0x594a43],
};

export function breakSheet(renderer: SoldierSpriteRenderer) {
  const { side, frames } = PROP_BREAK_SHEET;
  const sheet = document.createElement('canvas');
  sheet.width = side * frames;
  sheet.height = side * BREAK_STYLES.length;
  const ctx = sheet.getContext('2d')!;
  for (const [row, style] of BREAK_STYLES.entries()) {
    const root = new Group();
    root.scale.setScalar(1 / SPRITE_PX_PER_METER);
    const palette = PALETTES[style];
    const debris = Array.from({ length: style === 'water' ? 24 : 16 }, (_, i) => {
      const geometry =
        style === 'papers'
          ? new BoxGeometry(8 + (i % 4), 0.6, 6)
          : style === 'water'
            ? new DodecahedronGeometry(2.4 + (i % 4) * 0.55, 0)
            : style === 'server'
              ? new BoxGeometry(2.2, 2.4, 10 + (i % 7))
              : new DodecahedronGeometry(3 + (i % 4), 0);
      const mesh = piece(geometry, palette[i % palette.length]!);
      root.add(mesh);
      return mesh;
    });
    const splash =
      style === 'water'
        ? [0, 1].map((i) => {
            const ring = piece(
              new TorusGeometry(13, 1.25, 6, 28, Math.PI * (1.44 - 0.22 * i)),
              0xb8e2e8,
            );
            ring.rotation.x = Math.PI / 2;
            ring.rotation.z = i * 2.9;
            ring.position.y = 2;
            root.add(ring);
            return ring;
          })
        : [];
    const smoke =
      style === 'papers' || style === 'water'
        ? []
        : Array.from({ length: 6 }, (_, i) => {
            const mesh = piece(
              new DodecahedronGeometry(5 + (i % 3), 1),
              style === 'server' ? 0x6c7271 : 0x5b514a,
            );
            root.add(mesh);
            return mesh;
          });
    for (let frame = 0; frame < frames; frame++) {
      const t = (frame + 1) / frames;
      splash.forEach((ring, i) => {
        ring.visible = t > 0.23 + i * 0.14 && t < 0.8 + i * 0.1;
        ring.scale.setScalar(0.5 + Math.max(0, t - i * 0.14) * 2);
        ring.position.z = 9 * t;
      });
      debris.forEach((mesh, i) => {
        const angle = i * 2.399963 + (style === 'water' ? Math.sin(i * 1.18) * 0.9 : 0);
        const distance = (13 + ((i * 17) % 34)) * Math.sqrt(t);
        const forward = style === 'water' ? t * 15 : 0;
        mesh.position.set(
          Math.cos(angle) * distance,
          4 + Math.sin(t * Math.PI) * (18 + (i % 8)),
          Math.sin(angle) * distance + forward,
        );
        mesh.rotation.set(t * (2 + (i % 4)), angle, t * (3 + (i % 6)));
        const fade = Math.max(0, 1 - t ** (style === 'papers' ? 3 : 1.3));
        mesh.scale.setScalar(fade);
        mesh.visible = fade > 0 && (style !== 'server' || (i + frame * 2) % 7 < 4);
      });
      smoke.forEach((mesh, i) => {
        mesh.visible = frame > 0 && frame < frames - 1;
        mesh.position.set((i - 2.5) * 7 * t, 11 + i, Math.sin(i * 2) * t * 23);
        mesh.scale.setScalar((1 + 2.1 * t) * (1 - t ** 3));
      });
      const image = renderer.thing({ canvas: side, pivot: [0, 0] }, root).bare;
      ctx.putImageData(image, frame * side, row * side);
    }
  }
  return sheet.toDataURL();
}
