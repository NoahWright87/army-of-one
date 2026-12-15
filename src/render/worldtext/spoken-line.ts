import type { CaptionVoiceProfile } from '../../content/caption-voices';
import type { ParsedLine } from './markup';

// Give Pico complete phrases for pronunciation, stress and punctuation.
// Only emit our own control tags, even when the lab input contains markup.
export function spokenLine({ glyphs, pauses }: ParsedLine, profile: CaptionVoiceProfile) {
  const pitch = (accent: number) =>
    Math.max(
      50,
      Math.min(
        200,
        Math.round(
          (profile.bank === 'low' ? 82 : 107) *
            2 ** ((profile.pitch * 0.72 + accent * profile.expression) / 12),
        ),
      ),
    );
  let text = '';
  let current = 0;
  let pause = 0;
  for (const [i, g] of glyphs.entries()) {
    while (pauses[pause]?.glyphIndex === i) {
      text += '<break time="' + Math.min(10000, Math.max(0, pauses[pause++]!.durationMs)) + 'ms"/>';
    }
    const strong = g.effects.includes('shake') || g.effects.includes('slam');
    const next = pitch(
      (strong ? 3 : 0) +
        (g.size - 1) * 4 +
        (g.effects.includes('wave') ? 2 * Math.sin(g.word) : 0) +
        (g.word % 2 === 1 ? 0.8 : -0.8),
    );
    if (next !== current && /[a-z0-9]/i.test(g.ch)) {
      if (current) text += '</pitch>';
      text += '<pitch level="' + next + '">';
      current = next;
    }
    text += g.ch.replace(/[<>]/g, ' ').replace(/[’‘]/g, "'").replace(/\n/g, ', ');
  }
  return (
    '<volume level="70"><speed level="' +
    Math.round(112 * profile.speed) +
    '">' +
    text.toLowerCase() +
    (current ? '</pitch>' : '') +
    '</speed></volume>'
  );
}

let worker: Worker | undefined;
let sequence = 0;
const pending = new Map<number, (samples?: Float32Array) => void>();
export function synthesize(text: string) {
  return new Promise<Float32Array | undefined>((resolve) => {
    if (!worker) {
      worker = new Worker(new URL('./pico-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        pending.get(data.id)?.(data.samples);
        pending.delete(data.id);
      };
      worker.onerror = () => {
        worker?.terminate();
        worker = undefined;
        for (const finish of pending.values()) finish();
        pending.clear();
      };
    }
    const id = ++sequence;
    pending.set(id, resolve);
    worker.postMessage({
      id,
      text,
      base: new URL(import.meta.env.BASE_URL + 'pico/', document.baseURI).href,
    });
  });
}
