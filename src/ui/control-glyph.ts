import { PAD_LABEL } from '../render/input/gamepad';
import { el, injectStyle } from './dom';

type GamepadAction = keyof typeof PAD_LABEL;

/** An inline hint that follows the most recently used input device. */
export function controlGlyph(action: GamepadAction, keyboard = ''): HTMLElement {
  injectStyle(
    'aoo-control-glyph-css',
    `
    .aoo-pad-glyph, .aoo-pad-text { display: none; }
    body.aoo-gamepad .aoo-pad-text { display: inline; }
    body.aoo-gamepad .aoo-key-glyph { display: none; }
    body.aoo-gamepad .aoo-pad-glyph { display: inline-block; position: relative;
      box-sizing: border-box; min-width: 1.5em; padding: .15em .33em; margin-inline: .12em;
      border: 1px solid #aab6c2; border-radius: .45em; background: #222b33; color: #fff;
      text-align: center; font: 800 .85em/1 system-ui, sans-serif; vertical-align: .07em; }
    body.aoo-gamepad .aoo-pad-glyph.face { border-radius: 50%; }
  `,
  );
  const root = el('span', 'aoo-control-glyph');
  if (keyboard) root.append(el('span', 'aoo-key-glyph', keyboard));
  const label = PAD_LABEL[action];
  root.append(el('span', `aoo-pad-glyph${/^[ABXY]$/.test(label) ? ' face' : ''}`, label));
  return root;
}
