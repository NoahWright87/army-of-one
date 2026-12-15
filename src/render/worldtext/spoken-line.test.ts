import { expect, it } from 'vitest';
import { DEFAULT_WORLD_TEXT } from '../../content/world-text';
import { soldierVoice } from './caption-voice';
import { parseLine } from './markup';
import { spokenLine } from './spoken-line';

const profile = soldierVoice('S1');
const line = (s: string) => parseLine(s, DEFAULT_WORLD_TEXT.speech);

it('keeps words and punctuation together even with a letter reveal', () => {
  const text = spokenLine(line('[letters]DON’T move!'), profile);
  expect(text.replace(/<[^>]+>/g, '')).toBe("don't move!");
  expect(text).toContain("don't");
});

it('honors authored pauses and prevents injected engine controls', () => {
  const text = spokenLine(line('Hold[p=600] on <pitch level="999">'), profile);
  expect(text).toContain('hold<break time="600ms"/>');
  expect(text).not.toContain('<pitch level="999">');
});

it('controls pitch separately from speed and responds to emphasis', () => {
  const normal = spokenLine(line('Move!'), profile);
  const fast = spokenLine(line('Move!'), { ...profile, speed: 1.65 });
  expect(fast).not.toEqual(normal);
  expect(fast.match(/<pitch[^>]+>/g)).toEqual(normal.match(/<pitch[^>]+>/g));
  expect(spokenLine(line('[shake]Move!'), profile)).not.toEqual(normal);
});
