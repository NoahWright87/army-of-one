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
.aoo-ask.aoo-sign-edit { align-items: flex-start; overflow-y: auto; padding: 12px 0; box-sizing: border-box; }
.aoo-sign-edit .panel { display: grid; gap: 8px; padding: 12px; box-sizing: border-box; }
.aoo-sign-edit header { display: flex; align-items: center; justify-content: space-between; }
.aoo-sign-edit textarea, .aoo-sign-edit select { font: 16px/1.35 system-ui, sans-serif; color: inherit;
  background: #232930; border: 1px solid #343c46; border-radius: 4px; padding: 6px; width: 100%;
  box-sizing: border-box; resize: vertical; }
.aoo-sign-edit label { display: grid; gap: 4px; color: #aeb6c0; }
.aoo-sign-edit .hint { color: #7d8792; font-size: 12px; }
.aoo-sign-tags { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.aoo-sign-tags button { padding: 6px 2px; }
.aoo-sign-stage { display: grid; place-items: center; min-height: 72px; padding: 12px 4px;
  background: #4d5a38; border-radius: 4px; text-align: center; }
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

/**
 * Writing a sign, on top of the map: the panel under it has no room on a phone. However it's
 * closed, what you wrote is kept (Undo takes it back in one go).
 */
export function openSignEditor(
  post: SignKindId,
  sign: SignText | undefined,
  set: (sign: SignText | undefined) => void,
): void {
  injectStyle('aoo-sign-settings-style', css);
  loadWorldTextFonts();
  const text = el('textarea');
  text.rows = 3;
  text.value = sign?.text ?? '';
  const frame = el('select');
  for (const id of ['', ...FRAMES]) {
    const o = el('option', '', strDynamic(`editor.sign.frame.${id || 'own'}`));
    o.value = id;
    frame.append(o);
  }
  frame.value = sign?.frame ?? '';
  const chosen = () => (isFrameId(frame.value) ? frame.value : undefined);
  const stage = el('div', 'aoo-sign-stage');
  stage.setAttribute('aria-label', str('editor.sign.preview'));
  const show = () => {
    if (text.value.trim()) drawSign(stage, text.value, chosen() ?? SIGN_KINDS[post].frame);
    else stage.replaceChildren(el('span', '', str('editor.sign.empty')));
  };
  text.oninput = frame.onchange = show;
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

  // `aoo-ask`: the editor's own keys wait while it's open.
  const overlay = el('div', 'aoo-ask aoo-sign-edit');
  const panel = el('div', 'panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', str('editor.sign.edit'));
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
    const f = chosen();
    if (text.value === (sign?.text ?? '') && f === sign?.frame) return;
    set(text.value || f ? { text: text.value, ...(f ? { frame: f } : {}) } : undefined);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  window.addEventListener('keydown', onKey, true);
  overlay.onclick = (e) => {
    if (e.target === overlay) close();
  };
  const done = el('button', 'go', str('editor.sign.done'));
  done.type = 'button';
  done.onclick = close;
  // At the top: a phone's keyboard covers the bottom.
  const head = el('header');
  head.append(el('b', '', str('editor.sign.text')), done);
  text.setAttribute('aria-label', str('editor.sign.text'));
  const frameLabel = el('label');
  frameLabel.append(str('editor.sign.frame'), frame);
  panel.append(head, text, tags, stage, frameLabel, el('div', 'hint', str('editor.sign.hint')));
  overlay.append(panel);
  document.body.append(overlay);
  show();
  text.focus();
}
