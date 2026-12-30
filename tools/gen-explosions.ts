// Bake overhead effects offline. The game loads the resulting sheets as ordinary sprites.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { EXPLOSION_SHEETS } from '../src/content/explosions';

const TAU = Math.PI * 2;
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const styles = [
  { lobes: 11, spread: 0.46, smoke: [81, 66, 59], fire: [255, 107, 29], sparks: 26 },
  { lobes: 16, spread: 0.61, smoke: [115, 96, 74], fire: [239, 153, 60], sparks: 39 },
  { lobes: 7, spread: 0.55, smoke: [79, 70, 75], fire: [248, 79, 23], sparks: 19 },
];
const growth = [0.16, 0.32, 0.56, 0.71, 0.83, 0.9, 0.96, 1];
const heat = [1, 1, 0.93, 0.65, 0.36, 0.11, 0, 0];
const opacity = [1, 1, 1, 0.93, 0.68, 0.41, 0.18, 0.055];

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

for (const [size, spec] of Object.entries(EXPLOSION_SHEETS)) {
  const { frameWidth: width, frameHeight: height, columns, rows } = spec;
  const png = new PNG({ width: width * columns, height: height * rows });
  for (const [row, style] of styles.entries()) {
    const big = size === 'large';
    const random = seeded(5407 + row * 159 + (big ? 881 : 0));
    const clouds = Array.from({ length: style.lobes }, (_, i) => {
      const angle = ((i + random() * 0.8) / style.lobes) * TAU;
      const distance = style.spread * (0.45 + random() * 0.55);
      return {
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
        radius: 0.2 + random() * 0.19,
      };
    });
    clouds.push({ x: 0, y: 0, radius: row === 1 ? 0.39 : 0.52 });
    const sparks = Array.from({ length: style.sparks + (big ? 12 : 0) }, () => ({
      angle: random() * TAU,
      speed: 0.58 + random() * 0.62,
      radius: 0.009 + random() * 0.017,
      life: 0.38 + random() * 0.44,
    }));

    for (let frame = 0; frame < columns; frame++) {
      const scale = growth[frame]!;
      const time = frame / (columns - 1);
      for (let y = 2; y < height - 2; y++) {
        for (let x = 2; x < width - 2; x++) {
          const px = (x + 0.5 - width / 2) / ((width / 2 - 3) * scale);
          const py = (y + 0.5 - height / 2) / ((height / 2 - 3) * scale);
          let edge = -1;
          let density = 0;
          for (const cloud of clouds) {
            const dist = Math.hypot(px - cloud.x, py - cloud.y);
            const inside = cloud.radius - dist;
            edge = Math.max(edge, inside);
            density += clamp(inside * 3);
          }
          // Intersecting lobes show brighter interiors. Distortion breaks up the round edges.
          const turbulence =
            Math.sin(px * 21 + Math.sin(py * 19) * 2) * Math.cos(py * 24 - px * 7) * 0.038 +
            Math.sin(px * 52 + py * 39) * Math.cos(py * 63) * 0.012;
          const shape = edge + turbulence;
          let alpha = clamp((shape + 0.04) * 12) * opacity[frame]!;
          const glow = clamp((shape + density * 0.08) * 3.7) * heat[frame]!;
          const core = clamp((glow - 0.48) * 2.15);
          let spark = 0;
          if (time < 0.82) {
            for (const particle of sparks) {
              const distance = Math.min(0.9, particle.speed * (0.36 + time * 0.76));
              const dx = px * scale - Math.cos(particle.angle) * distance;
              const dy = py * scale - Math.sin(particle.angle) * distance;
              const along = dx * Math.cos(particle.angle) + dy * Math.sin(particle.angle);
              const across = dy * Math.cos(particle.angle) - dx * Math.sin(particle.angle);
              const streak = Math.hypot(along * 0.35, across);
              spark = Math.max(
                spark,
                clamp((1 - streak / particle.radius) * 2) *
                  clamp((particle.life - time) * 6) *
                  clamp(time * 8),
              );
            }
          }
          alpha = Math.max(alpha, spark);
          if (alpha < 1 / 255) continue;
          const offset = ((row * height + y) * png.width + frame * width + x) * 4;
          for (let c = 0; c < 3; c++) {
            const smoke = style.smoke[c]! * (0.75 + clamp(density) * 0.38 + turbulence * 3);
            const fire = mix(smoke, style.fire[c]!, clamp(glow * 2.4));
            const center = mix(fire, [255, 240, 172][c]!, core);
            png.data[offset + c] = Math.round(mix(center, [255, 199, 108][c]!, spark));
          }
          png.data[offset + 3] = Math.round(alpha * 255);
        }
      }
    }
  }
  writeFileSync(new URL(`../assets/${spec.file}`, import.meta.url), PNG.sync.write(png));
}
