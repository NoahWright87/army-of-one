import { controlGlyph } from '../control-glyph';
/**
 * ([D264]) What your soldier can shout. Touch: press the 💬 bubble (bottom centre), slide to a line,
 * let go; let go in the middle to say nothing. A quick tap leaves it open, to tap a line instead.
 * Mouse and keyboard: hold Q, the lines open round your soldier, move the mouse to one, release.
 */
import type { EmoteId } from '../../contracts/mission';
import type { Vec2 } from '../../sim/core/vec';
import { str } from '../../content/strings';
import { isTap } from '../../render/input/twin-aim';
import { el, injectStyle } from '../dom';
import { CHAT_FAN, CHAT_OPTIONS, CHAT_RING, pickOption } from './chat-model';

const CSS = `
.aoo-chat { position: fixed; inset: 0; z-index: 26; pointer-events: none; user-select: none;
  -webkit-user-select: none; -webkit-touch-callout: none; font: 700 15px system-ui, sans-serif; color: #fff; }
.aoo-chat[hidden], .aoo-chat .lines[hidden] { display: none; }
.aoo-chat .bubble { position: absolute; left: 50%; bottom: 22px; width: 48px; height: 48px; margin-left: -24px;
  padding: 0; border: 0; border-radius: 50%; background: rgba(0,0,0,.35); color: inherit; font-size: 24px;
  pointer-events: auto; touch-action: none; cursor: pointer; }
.aoo-chat .bubble .key { position: absolute; left: 2px; bottom: 0; font: 700 11px/1 system-ui, sans-serif;
  color: rgba(255,255,255,.7); text-shadow: 0 1px 2px #000; }
@media (max-width: 370px) { .aoo-chat .bubble { left: 43%; } }
body.aoo-touch-mode .aoo-chat .key { display: none; }
.aoo-chat .lines { position: absolute; width: 0; height: 0; }
.aoo-chat .lines button { position: absolute; transform: translate(-50%, -50%); min-height: 40px; padding: 0 14px;
  border: 2px solid rgba(255,255,255,.35); border-radius: 20px; background: rgba(20,25,31,.88); color: inherit;
  font: inherit; white-space: nowrap; pointer-events: auto; touch-action: none; cursor: pointer; }
.aoo-chat .lines button.on { background: #ffd34d; border-color: #ffd34d; color: #111; }
.aoo-chat .lines .dot { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%;
  background: rgba(255,255,255,.8); }
`;

export class ChatRadial {
  onSelect: (emote: EmoteId) => void = () => {};
  private readonly root = el('div', 'aoo-chat');
  private readonly bubble = el('button', 'bubble', '💬');
  private readonly lines = el('div', 'lines');
  private readonly dot = el('div', 'dot');
  private readonly buttons: HTMLButtonElement[];
  private picked: number | null = null;
  /** Where the slide (or the mouse) started; null: open for a tap, or closed. */
  private from: Vec2 | null = null;
  private pointer: { id: number; ms: number; travel: number } | null = null;
  /** Opened with the key: the first mouse position seen is the middle. */
  private keyed = false;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-chat-css', CSS);
    this.bubble.type = 'button';
    this.bubble.setAttribute('aria-label', str('emote.button'));
    const key = el('span', 'key');
    key.append(controlGlyph('callouts', 'Q'));
    this.bubble.append(key);
    this.buttons = CHAT_OPTIONS.map((emote) => {
      const b = el('button', '', str(`emote.${emote}`));
      b.type = 'button';
      if (emote === 'countdown' || emote === 'cover' || emote === 'hold')
        b.prepend(controlGlyph(emote));
      b.addEventListener('click', () => this.say(emote));
      return b;
    });
    this.lines.append(...this.buttons, this.dot);
    this.root.append(this.lines, this.bubble);
    parent.append(this.root);
    this.root.hidden = this.lines.hidden = true;
    for (const event of ['pointerdown', 'mousedown', 'touchstart'] as const) {
      this.root.addEventListener(event, (e) => e.stopPropagation());
    }

    let wasOpen = false;
    this.bubble.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.pointer) return;
      this.bubble.setPointerCapture?.(e.pointerId);
      wasOpen = this.open;
      this.pointer = { id: e.pointerId, ms: e.timeStamp, travel: 0 };
      this.show('fan');
      this.from = { x: e.clientX, y: e.clientY };
    });
    this.bubble.addEventListener('pointermove', (e) => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId || !this.from) return;
      p.travel = Math.max(p.travel, Math.hypot(e.clientX - this.from.x, e.clientY - this.from.y));
      this.slideTo({ x: e.clientX, y: e.clientY });
    });
    const up = (e: PointerEvent) => {
      const p = this.pointer;
      if (!p || p.id !== e.pointerId) return;
      this.pointer = null;
      const tapped = isTap(p.ms, e.timeStamp, p.travel);
      if (e.type === 'pointerup' && tapped && !wasOpen)
        this.from = null; // stays open for a tap
      else this.finish(e.type === 'pointerup');
    };
    this.bubble.addEventListener('pointerup', up);
    this.bubble.addEventListener('pointercancel', up);
    // Enter / Space on the focused bubble.
    this.bubble.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      if (this.open) this.close();
      else this.show('fan');
    });
    // Left open by a tap: touching anything else closes it.
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (this.open && !this.keyed && !e.composedPath().includes(this.root)) this.close();
      },
      true,
    );
    window.addEventListener('pointermove', (e) => {
      if (!this.keyed) return;
      this.from ??= { x: e.clientX, y: e.clientY };
      this.slideTo({ x: e.clientX, y: e.clientY });
    });
    window.addEventListener('blur', () => this.close());
  }

  dismissCallouts(): void {
    if (this.open) this.close();
  }

  toggleCallouts(): void {
    if (!this.root.hidden) this.bubble.click();
  }

  get open(): boolean {
    return !this.lines.hidden;
  }

  /** Open round the soldier (the key is held). */
  get around(): boolean {
    return this.keyed;
  }

  setAvailable(available: boolean): void {
    if (this.root.hidden === !available) return;
    this.root.hidden = !available;
    if (!available) this.close();
  }

  /** The key went down: opens round the soldier; `follow` keeps it there. */
  openAround(at: Vec2): void {
    if (this.root.hidden || this.open) return;
    this.show('ring');
    this.keyed = true;
    this.follow(at);
  }

  follow(at: Vec2): void {
    if (!this.keyed) return;
    this.lines.style.left = `${at.x}px`;
    this.lines.style.top = `${at.y}px`;
  }

  /** The key came up: says the line the mouse went to, if any. */
  releaseAround(): void {
    if (this.keyed) this.finish(true);
  }

  private show(kind: 'fan' | 'ring'): void {
    const spots = kind === 'fan' ? CHAT_FAN : CHAT_RING;
    this.lines.style.left = '50%';
    this.lines.style.top = 'calc(100% - 46px)';
    this.buttons.forEach((b, i) => {
      b.style.left = `${spots[i]!.x}px`;
      b.style.top = `${spots[i]!.y}px`;
    });
    this.mark(null);
    this.dot.hidden = kind === 'fan';
    this.dot.style.transform = '';
    this.lines.hidden = false;
  }

  private slideTo(p: Vec2): void {
    if (!this.from) return;
    const drag = { x: p.x - this.from.x, y: p.y - this.from.y };
    this.mark(pickOption(drag, this.keyed ? CHAT_RING : CHAT_FAN));
    const k = Math.min(1, 60 / Math.max(1, Math.hypot(drag.x, drag.y)));
    this.dot.style.transform = `translate(${drag.x * k}px, ${drag.y * k}px)`;
  }

  private mark(i: number | null): void {
    this.picked = i;
    this.buttons.forEach((b, j) => b.classList.toggle('on', i === j));
  }

  private finish(say: boolean): void {
    const emote = this.picked === null ? undefined : CHAT_OPTIONS[this.picked];
    this.close();
    if (say && emote) this.onSelect(emote);
  }

  private say(emote: EmoteId): void {
    this.close();
    this.onSelect(emote);
  }

  private close(): void {
    this.lines.hidden = true;
    this.from = null;
    this.pointer = null;
    this.keyed = false;
    this.mark(null);
  }
}
