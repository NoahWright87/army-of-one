/**
 * ([D265]) The settings a player sees, from the pause card: a few rows of big buttons. The long
 * list (`SettingsPanel`, F2) is for development.
 */
import { str } from '../../content/strings';
import { el, injectStyle } from '../dom';

const CSS = `
.aoo-options { position: fixed; inset: 0; z-index: 31; display: flex; flex-direction: column; overflow: auto;
  align-items: center; justify-content: safe center; gap: 16px; padding: 12px; box-sizing: border-box;
  background: #0d1116; color: #fff; font-family: system-ui, sans-serif; text-align: center; }
.aoo-options[hidden] { display: none; }
.aoo-options h2 { margin: 0; font-size: 28px; }
.aoo-options .label { font: 700 16px system-ui; opacity: .8; margin-bottom: 6px; }
.aoo-options .choices { display: flex; border: 2px solid rgba(255,255,255,.35); border-radius: 10px; overflow: hidden; }
.aoo-options button { font: 700 16px system-ui; min-height: 48px; border: 0; padding: 0 16px; cursor: pointer;
  background: rgba(255,255,255,.12); color: #fff; }
.aoo-options .choices button { flex: 1 1 auto; }
.aoo-options .choices button + button { border-left: 2px solid rgba(255,255,255,.35); }
.aoo-options .choices button[aria-pressed=true], .aoo-options .done { background: #ffd34d; color: #111; }
.aoo-options .done { border-radius: 10px; padding: 0 40px; font-size: 20px; }
.aoo-options .dev { background: none; opacity: .6; font-size: 13px; min-height: 40px; }
`;

export interface OptionRow {
  label: string;
  choices: readonly { value: string; label: string }[];
  get(): string;
  set(value: string): void;
}

export class PlayerSettingsScreen {
  private readonly root = el('div', 'aoo-options');
  private readonly body = el('div', 'body');

  /** `openDev`: a way to the long list, for builds that are for testing. */
  constructor(
    parent: HTMLElement,
    private readonly rows: readonly OptionRow[],
    openDev?: () => void,
  ) {
    injectStyle('aoo-options-css', CSS);
    this.body.style.display = 'grid';
    this.body.style.gap = '16px';
    const done = this.button(str('options.done'), () => this.close());
    done.className = 'done';
    this.root.append(el('h2', '', str('settings.title')), this.body, done);
    if (openDev) {
      const dev = this.button(str('options.dev'), () => {
        this.close();
        openDev();
      });
      dev.className = 'dev';
      this.root.append(dev);
    }
    this.root.hidden = true;
    parent.append(this.root);
    // While it's open the keys are its own: Esc closes it, not the pause card behind it.
    document.addEventListener(
      'keydown',
      (e) => {
        if (this.root.hidden || e.key === 'F2') return;
        e.stopPropagation();
        if (e.key === 'Escape') this.close();
      },
      true,
    );
  }

  open(): void {
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
  }

  private button(label: string, run: () => void): HTMLButtonElement {
    const b = el('button', '', label);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  }

  private render(): void {
    this.body.replaceChildren(
      ...this.rows.map((row) => {
        const box = el('div');
        const choices = el('div', 'choices');
        const now = row.get();
        choices.append(
          ...row.choices.map((c) => {
            const b = this.button(c.label, () => {
              row.set(c.value);
              this.render();
            });
            b.setAttribute('aria-pressed', String(c.value === now));
            return b;
          }),
        );
        box.append(el('div', 'label', row.label), choices);
        return box;
      }),
    );
  }
}
