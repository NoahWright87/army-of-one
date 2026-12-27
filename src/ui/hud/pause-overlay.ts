import { controlGlyph } from '../control-glyph';
/**
 * Pause button + "Paused" card + resume countdown. ([D263]) The card is also where everything you
 * rarely need lives: step out, settings, co-op, the way back to the HQ or the campaign. Where time
 * can't stop (the HQ, co-op) the same card opens as a plain menu.
 * Dumb view: the battle scene owns the pause (`render/pause-model.ts`) and calls `render`.
 */
import { str } from '../../content/strings';
import { el, injectStyle, setText } from '../dom';

const CSS = `
/* z-index above the touch controls' overlay (20): its full-screen zone otherwise eats the tap. */
.aoo-pausebtn { position: fixed; top: 10px; left: 10px; z-index: 25; width: 44px; height: 44px;
  border: 0; border-radius: 8px; background: rgba(255,255,255,.25); color: #fff; font: 700 18px system-ui;
  touch-action: none; cursor: pointer; }
.aoo-pausebtn[hidden], .aoo-pause[hidden], .aoo-pause [hidden] { display: none; }
.aoo-pause { position: fixed; inset: 0; z-index: 30; display: flex; overflow: auto;
  align-items: safe center; justify-content: safe center; gap: 14px 32px; padding: 12px; box-sizing: border-box;
  background: rgba(0,0,0,.6); color: #fff; font-family: system-ui, sans-serif; text-align: center; }
.aoo-pause .main { display: flex; flex-direction: column; align-items: center; gap: 14px; flex: 0 1 auto; min-width: 0; }
@media (orientation: portrait) { .aoo-pause { flex-direction: column; } }
.aoo-pause .t { font-size: min(56px, 13vh); line-height: 1.1; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
.aoo-pause button { font: 700 24px system-ui; padding: 14px 40px; border: 0; border-radius: 10px;
  background: #ffd34d; color: #111; cursor: pointer; }
.aoo-pause .more { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; max-width: 560px; }
.aoo-pause .more button { background: rgba(255,255,255,.2); color: #fff; font-size: 17px; padding: 0 22px; min-height: 46px; }
.aoo-pause .h { opacity: .7; font-size: 14px; }
body.aoo-touch-mode .aoo-pause .h { display: none; }
.aoo-pause .n { font-size: 140px; font-weight: 800; line-height: 1; text-shadow: 0 0 24px rgba(53,224,255,.8); }
.aoo-pause.resuming { background: rgba(0,0,0,.25); pointer-events: none; }
`;

/** A button on the card; `when` (default always) is asked each time it opens. */
export interface PauseAction {
  label: string;
  glyph?: Parameters<typeof controlGlyph>[0];
  run(): void;
  when?(): boolean;
  /** Leaves this page's battle: the card goes away first. */
  leaves?: boolean;
}

export class PauseOverlay {
  /** Wired by the scene: the button or the card was pressed. */
  onPause: () => void = () => {};
  onResume: () => void = () => {};
  /** (PHASE24, [D181]) Step out of the live soldier; null hides the button. */
  onStepOut: (() => void) | null = null;
  onDetails: (() => void) | null = null;
  /** ([D267]) The card opened or closed: fill or empty `mapSlot`. */
  onOpen: (open: boolean) => void = () => {};
  /** Beside the buttons (above them on an upright phone): the big map. */
  readonly mapSlot = el('div', 'map');
  private readonly btn = el('button', 'aoo-pausebtn');
  private readonly pauseGlyph = controlGlyph('pause', '⏸');
  private readonly card = el('div', 'aoo-pause');
  private readonly title = el('div', 't', str('pause.title'));
  private readonly resumeBtn = el('button');
  private readonly resumeLabel = el('span', '', str('pause.resume'));
  private readonly hint = el('div', 'h');
  private readonly more = el('div', 'more');
  private readonly num = el('div', 'n');
  private readonly actions: PauseAction[] = [];
  private mode: 'running' | 'paused' | 'resuming' | 'menu' = 'running';
  private menuOnly = false;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-pause-css', CSS);
    this.btn.append(this.pauseGlyph);
    this.hint.append(controlGlyph('pause', str('pause.hint')));
    this.resumeBtn.append(controlGlyph('interact'), this.resumeLabel);
    this.btn.setAttribute('aria-label', str('pause.button'));
    this.btn.hidden = true;
    this.card.hidden = true;
    const main = el('div', 'main');
    main.append(this.title, this.resumeBtn, this.more, this.hint, this.num);
    this.card.append(this.mapSlot, main);
    parent.append(this.btn, this.card);
    // pointerdown, not click: the game also listens for pointers and a touch must not fire a shot.
    this.btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.menuOnly) this.toggleMenu();
      else this.onPause();
    });
    this.resumeBtn.addEventListener('click', () => {
      if (this.mode === 'menu') this.toggleMenu();
      else this.onResume();
    });
    this.actions.push(
      {
        label: str('pause.stepOut'),
        glyph: 'stepOut',
        run: () => this.onStepOut?.(),
        when: () => this.mode === 'paused' && !!this.onStepOut,
      },
      {
        label: str('performance.title'),
        run: () => this.onDetails?.(),
        when: () => !!this.onDetails,
      },
    );
  }

  addAction(action: PauseAction): void {
    this.actions.push(action);
  }

  /**
   * Whether the on-screen button shows (only in a live battle). `menuOnly`: time can't stop here,
   * so it opens the card without pausing.
   */
  setAvailable(on: boolean, menuOnly = false): void {
    this.btn.hidden = !on;
    this.menuOnly = menuOnly;
    const icon = this.pauseGlyph.querySelector<HTMLElement>('.aoo-key-glyph');
    if (icon) setText(icon, menuOnly ? '☰' : '⏸');
    this.btn.setAttribute('aria-label', str(menuOnly ? 'pause.menu' : 'pause.button'));
    if (this.mode === 'menu' && !(on && menuOnly)) this.show('running');
  }

  get open(): boolean {
    return this.mode === 'paused' || this.mode === 'menu';
  }

  gamepadAction(direction: number, confirm: boolean): void {
    if (!this.open) return;
    const buttons = [
      this.resumeBtn,
      ...this.more.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
    ];
    const index = buttons.findIndex((button) => button === document.activeElement);
    if (direction) buttons[(index + direction + buttons.length) % buttons.length]?.focus();
    if (confirm)
      (buttons.find((button) => button === document.activeElement) ?? this.resumeBtn).click();
  }

  /** The menu where time can't stop. */
  toggleMenu(): void {
    this.show(this.mode === 'menu' ? 'running' : 'menu');
  }

  render(state: 'running' | 'paused' | 'resuming', countdown: number | null): void {
    if (state !== this.mode && !(state === 'running' && this.mode === 'menu')) this.show(state);
    if (countdown !== null) setText(this.num, String(countdown));
  }

  private show(mode: PauseOverlay['mode']): void {
    this.mode = mode;
    const open = mode === 'paused' || mode === 'menu';
    this.card.hidden = mode === 'running';
    this.card.classList.toggle('resuming', mode === 'resuming');
    this.title.hidden = this.resumeBtn.hidden = this.more.hidden = !open;
    this.hint.hidden = mode !== 'paused';
    this.num.hidden = mode !== 'resuming';
    this.mapSlot.hidden = !open;
    this.onOpen(open);
    if (!open) {
      this.resumeBtn.blur();
      return;
    }
    setText(this.title, str(mode === 'menu' ? 'pause.menu' : 'pause.title'));
    setText(this.resumeLabel, str(mode === 'menu' ? 'pause.close' : 'pause.resume'));
    this.more.replaceChildren(
      ...this.actions
        .filter((a) => a.when?.() ?? true)
        .map((a) => {
          const b = el('button', '', a.label);
          b.type = 'button';
          if (a.glyph) b.prepend(controlGlyph(a.glyph));
          b.addEventListener('click', () => {
            if (a.leaves) this.show('running');
            a.run();
          });
          return b;
        }),
    );
    this.resumeBtn.focus({ preventScroll: true });
  }
}
