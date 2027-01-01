/** What a signpost says: its text, sizes and colors, its frame, and how it will look in Play. */
import {
  FRAME_STYLES,
  SIGN_KINDS,
  isFrameId,
  type FrameId,
  type SignKindId,
} from '../../content/sign-styles';
import { str, strDynamic } from '../../content/strings';
import { DEFAULT_WORLD_TEXT } from '../../content/world-text';
import type { SignText } from '../../gen/block';
import { assetUrl } from '../../render/assets/asset-urls';
import { fontStack, loadWorldTextFonts } from '../../render/worldtext/fonts';
import { COLORS, parseLine } from '../../render/worldtext/markup';
import { el, injectStyle } from '../dom';
import { toggleTag } from './sign-markup';

const css = `
.aoo-sign-tags { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-bottom: 4px; }
.aoo-sign-stage { display: grid; justify-items: center; padding: 12px 4px; background: #4d5a38; border-radius: 4px; }
.aoo-sign { position: relative; box-sizing: border-box; text-align: center; line-height: 1.15; }
.aoo-sign i { position: absolute; inset: 0; border-style: solid; }
.aoo-sign p { position: relative; margin: 0; color: inherit; white-space: pre-wrap; overflow-wrap: break-word;
  paint-order: stroke fill; }
`;

const FRAMES = Object.keys(FRAME_STYLES) as FrameId[];
const TAGS = ['big', 'small', ...(Object.keys(COLORS) as (keyof typeof COLORS)[])];

/** The frame and text as the game draws them, minus the effects' movement. */
function drawSign(stage: HTMLElement, text: string, frame: FrameId): void {
  const style = FRAME_STYLES[frame];
  const t = DEFAULT_WORLD_TEXT.sign;
  const sign = el('div', 'aoo-sign');
  sign.style.padding = `${style.padY}px ${style.padX}px`;
  sign.style.minWidth = `${style.slice * 2 + 8}px`;
  sign.style.minHeight = `${style.slice * 2}px`;
  const back = el('i');
  back.style.borderWidth = `${style.slice}px`;
  back.style.borderImage = `url("${assetUrl(style.image)}") ${style.slice} fill stretch`;
  const words = el('p');
  words.style.maxWidth = `${t.maxWidthPx}px`;
  words.style.font = `${t.fontPx}px ${fontStack(t.font)}`;
  words.style.color = style.ink;
  if (style.outline) words.style.webkitTextStroke = `3px ${style.outline}`;
  // Runs of letters that look the same share a span, so words still break where they should.
  let look = '';
  let span = el('span');
  for (const g of parseLine(text, DEFAULT_WORLD_TEXT.speech).glyphs) {
    const now = `${g.size} ${g.color}`;
    if (now !== look) {
      look = now;
      span = el('span');
      span.style.fontSize = `${g.size}em`;
      if (g.color) span.style.color = g.color;
      words.append(span);
    }
    span.append(g.ch);
  }
  sign.append(back, words);
  stage.replaceChildren(sign);
}

export function signSettings(
  post: SignKindId,
  sign: SignText | undefined,
  set: (sign: SignText | undefined) => void,
): HTMLElement {
  injectStyle('aoo-sign-settings-style', css);
  loadWorldTextFonts();
  const box = el('div');
  const text = el('textarea');
  text.rows = 4;
  text.value = sign?.text ?? '';
  const frame = el('select');
  for (const id of ['', ...FRAMES]) {
    const o = el('option', '', strDynamic(`editor.sign.frame.${id || 'own'}`));
    o.value = id;
    frame.append(o);
  }
  frame.value = sign?.frame ?? '';
  const stage = el('div', 'aoo-sign-stage');
  stage.setAttribute('aria-label', str('editor.sign.preview'));
  const empty = el('div', 'hint warning', str('editor.sign.empty'));
  const show = () => {
    const blank = !text.value.trim();
    stage.hidden = blank;
    stage.style.display = blank ? 'none' : '';
    empty.hidden = !blank;
    if (!blank)
      drawSign(stage, text.value, isFrameId(frame.value) ? frame.value : SIGN_KINDS[post].frame);
  };
  const commit = () => {
    const chosen = isFrameId(frame.value) ? frame.value : undefined;
    if (text.value === (sign?.text ?? '') && chosen === sign?.frame) return;
    set(
      text.value || chosen ? { text: text.value, ...(chosen ? { frame: chosen } : {}) } : undefined,
    );
  };
  text.oninput = show;
  frame.onchange = commit;
  // Saving redraws the whole panel, so it waits until you leave these controls: otherwise going
  // from the text to the frame list would take the list away under the pointer.
  box.addEventListener('focusout', (e) => {
    if (!box.contains(e.relatedTarget as Node | null)) commit();
  });
  const tags = el('div', 'aoo-sign-tags');
  for (const tag of TAGS) {
    const b = el('button', '', strDynamic(`editor.sign.${tag}`));
    b.type = 'button';
    if (COLORS[tag]) b.style.color = COLORS[tag];
    // Keeps the words selected.
    b.onpointerdown = (e) => e.preventDefault();
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => {
      if (!text.value) return;
      const next = toggleTag(text.value, text.selectionStart, text.selectionEnd, tag);
      text.value = next.text;
      text.focus();
      text.setSelectionRange(next.from, next.to);
      show();
    };
    tags.append(b);
  }
  const label = (words: string, control: HTMLElement) => {
    const l = el('label');
    l.append(words, control);
    return l;
  };
  box.append(
    label(str('editor.sign.text'), text),
    tags,
    el('div', 'hint', str('editor.sign.hint')),
    empty,
    stage,
    label(str('editor.sign.frame'), frame),
  );
  show();
  return box;
}
