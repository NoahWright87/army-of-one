/**
 * A bouncing hand beside a control, nothing dimmed: "press this", while the battle goes on. Asks
 * for its target again and again, so it follows the page (null: nothing to point at now).
 */
import { el, injectStyle } from '../dom';

const css = `
.aoo-pointer { position: fixed; z-index: 40; pointer-events: none; font-size: 38px; line-height: 1;
  filter: drop-shadow(0 2px 3px #000); }
.aoo-pointer[hidden] { display: none; }
.aoo-pointer span { display: block; animation: aoo-pointer-y .7s ease-in-out infinite; }
.aoo-pointer.side span { animation-name: aoo-pointer-x; }
@keyframes aoo-pointer-y { 0%,100% { transform: translateY(0); } 50% { transform: translateY(12px); } }
@keyframes aoo-pointer-x { 0%,100% { transform: translateX(0); } 50% { transform: translateX(-12px); } }
`;
const SIZE = 46;

export function pointAt(parent: HTMLElement, target: () => Element | null): void {
  injectStyle('aoo-pointer', css);
  const hand = el('span');
  const root = el('div', 'aoo-pointer');
  root.hidden = true;
  root.append(hand);
  parent.append(root);
  window.setInterval(() => {
    const r = target()?.getBoundingClientRect();
    root.hidden = !r?.width;
    if (!r?.width) return;
    // Left of it if there's room, else under it.
    const side = r.left > SIZE + 20;
    root.classList.toggle('side', side);
    hand.textContent = side ? '👉' : '👆';
    root.style.left = `${side ? r.left - SIZE - 6 : r.left + r.width / 2 - SIZE / 2}px`;
    root.style.top = `${side ? r.top + r.height / 2 - 19 : r.bottom + 4}px`;
  }, 100);
}
