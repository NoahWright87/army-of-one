import { marks, paints, parseFlag, starter, styles, type Badge, type Flag } from './design';
const key = 'aoo:flag:v1';
let current: Flag | undefined;
export function armyFlag(): Flag {
  if (!current) {
    try {
      current = parseFlag(JSON.parse(localStorage.getItem(key) ?? 'null')) ?? starter();
    } catch {
      current = starter();
    }
  }
  return current;
}
export function saveFlag(flag: Flag) {
  current = flag;
  try {
    localStorage.setItem(key, JSON.stringify(flag));
  } catch {
    /* session only */
  }
  window.dispatchEvent(new Event('army-flag-change'));
}
export function flagCanvas(flag = armyFlag()) {
  const canvas = document.createElement('canvas');
  canvas.width = 450;
  canvas.height = 300;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(3, 3);
  const style = styles[flag.style]!;
  function draw(b: Badge, x: number, y: number, size: number) {
    if (!b.mark) return;
    ctx.font = size + 'px "DejaVu Sans", "Segoe UI Symbol", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const symbol = marks[b.mark]!;
    const metrics = ctx.measureText(symbol);
    const baseline = y + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2;
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.075;
    ctx.strokeStyle = '#0d1724';
    ctx.strokeText(symbol, x, baseline, size);
    ctx.fillStyle = paints[b.ink]!;
    ctx.fillText(symbol, x, baseline, size);
  }
  style.regions.forEach(([path, x, y, size], i) => {
    const region = new Path2D(path);
    const field = flag.fields[i]!;
    ctx.fillStyle = paints[field.fill]!;
    ctx.fill(region);
    ctx.strokeStyle = '#09141c55';
    ctx.lineWidth = 1;
    ctx.stroke(region);
    ctx.save();
    ctx.clip(region);
    draw(field, x, y, size);
    ctx.restore();
  });
  // Clip the central emblem to the silhouette too, even with tall fallback fonts.
  const silhouette = new Path2D();
  for (const [path] of style.regions) silhouette.addPath(new Path2D(path));
  ctx.clip(silhouette);
  draw(flag.badge, style.center, 50, flag.style === 4 ? 31 : 48);
  return canvas;
}
