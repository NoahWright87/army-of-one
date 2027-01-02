/**
 * After a won campaign battle, over the results: everyone who lived, with their experience
 * filling up, the best of them on top, and the fallen in grey at the bottom. A tap skips to the
 * end, the next one closes it.
 */
import { roleIconSvg } from '../../content/role-icons';
import { str } from '../../content/strings';
import type { Tuning } from '../../content/tuning';
import { levelAt, type ServiceRow } from '../../timeline/veterans';
import { el, injectStyle, setText } from '../dom';
import { veteranName } from '../respawn/respawn-model';

const FILL_MS = 1800; // TUNE

const CSS = `
.aoo-promo { position: fixed; inset: 0; z-index: 26; display: flex; align-items: center; justify-content: center;
  background: rgba(8,11,15,.82); color: #e6e9ec; font: 14px system-ui, sans-serif; cursor: pointer; }
.aoo-promo[hidden] { display: none; }
.aoo-promo .box { box-sizing: border-box; width: min(460px, calc(100% - 16px)); max-height: calc(100% - 16px);
  display: flex; flex-direction: column; background: #12171d; border: 1px solid #39424c; border-radius: 10px; padding: 12px 14px; }
.aoo-promo h1 { margin: 0 0 8px; font-size: 20px; color: #ffd34d; }
.aoo-promo .list { overflow-y: auto; min-height: 0; flex: 1; }
.aoo-promo .row { display: grid; grid-template-columns: 24px 1fr 70px; gap: 2px 8px; align-items: center; padding: 5px 4px; border-radius: 6px; }
.aoo-promo .row svg { grid-row: span 2; }
.aoo-promo .name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.aoo-promo .lv { text-align: right; transform-origin: 100% 50%; font-weight: 700; color: #ffd34d; font-variant-numeric: tabular-nums; }
.aoo-promo .bar { height: 8px; border-radius: 4px; background: #2a323b; overflow: hidden; }
.aoo-promo .bar i { display: block; height: 100%; background: #ffd34d; transform-origin: 0 50%; }
.aoo-promo .xp { font-size: 12px; color: #9ee59a; text-align: right; font-variant-numeric: tabular-nums; }
.aoo-promo .mvp { background: #222a32; border: 1px solid #ffd34d; padding: 10px; margin-bottom: 6px; grid-template-columns: 40px 1fr 70px; }
.aoo-promo .mvp .name { font-size: 18px; }
.aoo-promo .mvp .bar { height: 12px; }
.aoo-promo .tag { margin-left: 8px; padding: 1px 6px; border-radius: 4px; background: #ffd34d; color: #1a1406; font-size: 11px; }
.aoo-promo .up .lv { animation: aoo-promo-up .5s ease-out; }
.aoo-promo .up .xp { color: #ffd34d; font-weight: 700; }
@keyframes aoo-promo-up { 0% { transform: scale(1.8); color: #fff; } }
.aoo-promo h2 { margin: 10px 4px 2px; font-size: 13px; color: #7c8792; }
.aoo-promo .fallen { color: #7c8792; }
.aoo-promo .fallen .lv { color: #7c8792; }
.aoo-promo .fallen .bar i { background: #56606a; }
.aoo-promo .fallen svg { opacity: .4; }
.aoo-promo .go { margin-top: 10px; min-height: 46px; border: 0; border-radius: 8px; background: #ffd34d; color: #1a1406;
  font: 900 16px system-ui, sans-serif; cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .aoo-promo .up .lv { animation: none; } }
`;

export class PromotionScreen {
  private readonly root = el('div', 'aoo-promo');
  private raf = 0;

  constructor(parent: HTMLElement) {
    injectStyle('aoo-promo-css', CSS);
    this.root.hidden = true;
    parent.append(this.root);
  }

  show(rows: readonly ServiceRow[], tuning: Tuning): void {
    const alive = rows.filter((r) => !r.fallen);
    if (!alive.length) return;
    cancelAnimationFrame(this.raf);
    const t = tuning.veterans;
    const list = el('div', 'list');
    const paint: ((share: number) => void)[] = [];
    rows.forEach((r, i) => {
      const earned = r.xpAfter - r.xpBefore;
      const best = i === 0 && earned > 0;
      const row = el('div', `row${r.fallen ? ' fallen' : ''}${best ? ' mvp' : ''}`);
      const icon = el('span');
      icon.innerHTML = roleIconSvg(r.before, best ? 36 : 22, '');
      const name = el('div', 'name', veteranName(r.before)!);
      const who = name.firstChild as Text;
      if (best) name.append(el('span', 'tag', str('veteran.mvp')));
      const level = el('div', 'lv');
      const bar = el('div', 'bar');
      const fill = el('i');
      bar.append(fill);
      const xp = el('div', 'xp', r.fallen ? '' : str('veteran.xp', { n: earned }));
      row.append(...icon.childNodes, name, level, bar, xp);
      if (r.fallen && !rows[i - 1]?.fallen) list.append(el('h2', '', str('veteran.fallen')));
      list.append(row);
      const first = levelAt(r.xpBefore, t).level;
      paint.push((share) => {
        const at = levelAt(r.xpBefore + earned * share, t);
        fill.style.transform = `scaleX(${at.share.toFixed(3)})`;
        setText(level, str('veteran.level', { n: at.level }));
        if (at.level > first && !row.classList.contains('up')) {
          row.classList.add('up');
          xp.textContent = str('veteran.up');
          who.data = veteranName(r.after)!;
        }
      });
    });
    const go = el('button', 'go', str('veteran.continue'));
    const box = el('div', 'box');
    box.append(el('h1', '', str('veteran.title')), list, go);
    this.root.replaceChildren(box);
    this.root.hidden = false;

    let done = false;
    const draw = (share: number) => {
      done = share >= 1;
      for (const p of paint) p(share);
    };
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const step = (now: number) => {
      if (done) return;
      const x = calm ? 1 : Math.min(1, Math.max(0, (now - start) / FILL_MS));
      draw(1 - (1 - x) ** 2);
      if (!done) this.raf = requestAnimationFrame(step);
    };
    draw(0);
    this.raf = requestAnimationFrame(step);
    this.root.onclick = (e) => {
      if (!done) draw(1);
      else if (e.target === go || e.target === this.root) this.root.hidden = true;
    };
    go.focus();
  }
}
