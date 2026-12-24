import { str, strDynamic } from '../../content/strings';
import { el, injectStyle } from '../dom';
import { marks, paints, starter, styles, usedColors } from './design';
import { armyFlag, flagCanvas, saveFlag } from './flag';

const css = `
.armory {width:min(760px,94vw);max-height:92dvh;padding:0;border:1px solid #718081;border-radius:14px;background:#172128;color:#f6f4df;font:600 15px system-ui;pointer-events:auto;cursor:auto}
.armory::backdrop{background:#071017cc}
.armory section{display:grid;grid-template-columns:40% 60%;align-items:start}
.armory header,.armory footer,.armory nav{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.armory header,.armory footer{padding:12px 18px;background:#243339;justify-content:space-between}
.armory header{font-size:21px;position:sticky;top:0;z-index:1}
.armory article,.armory aside{padding:14px;min-width:0}
.armory aside{background:#10191e;align-self:stretch}
.armory strong{display:block;color:#c0cfcb;margin:12px 0 7px}
.armory button{color:inherit;background:#2b3b42;border-radius:6px;min-height:38px;min-width:36px;font:inherit;border:1px solid #56676c;padding:5px 9px;cursor:pointer}
.armory button:hover,.armory button[aria-pressed=true]{outline:2px solid #ffd35b;outline-offset:1px}
.armory .gold{background:#ffcf56;color:#19262b}
.armory canvas{display:block;width:100%;height:auto;filter:drop-shadow(0 3px 4px #0006)}
.armory header canvas{width:54px}
.armory aside>canvas{cursor:pointer;width:85%;margin:12px auto 24px}
.armory aside button{width:calc(25% - 5px);padding:5px}
.armory .mark{font:22px "DejaVu Sans","Segoe UI Symbol",sans-serif;padding:2px;width:calc(12.5% - 6px)}
.armory .paint{width:calc(10% - 6px);min-width:24px;padding:0}
@media(max-width:590px){.armory section{display:block}.armory aside>canvas{width:132px;margin:0 auto}.armory aside nav{flex-wrap:nowrap}.armory article{padding-top:0}.armory aside{padding:10px}}
`;
export function editFlag() {
  if (document.querySelector('dialog.armory')) return;
  injectStyle('army-flag-css', css);
  const dialog = el('dialog', 'armory');
  dialog.setAttribute('aria-label', str('flag.title'));
  const draft = structuredClone(armyFlag());
  let selected = -1;
  let fill = false;
  function render() {
    const focus =
      document.activeElement instanceof HTMLButtonElement && dialog.contains(document.activeElement)
        ? document.activeElement.title || document.activeElement.textContent
        : null;
    const header = el('header', '', str('flag.title'));
    header.append(flagCanvas(draft));
    const body = el('section'),
      left = el('aside'),
      right = el('article'),
      footer = el('footer');
    body.append(left, right);
    function button(label: string, run: () => void, on?: boolean) {
      const b = el('button', '', label);
      if (on !== undefined) b.setAttribute('aria-pressed', String(on));
      b.onclick = () => {
        run();
        if (dialog.open) render();
      };
      return b;
    }
    function row(parent: HTMLElement, label: string) {
      const nav = el('nav');
      parent.append(el('strong', '', label), nav);
      return nav;
    }
    const style = styles[draft.style]!;
    const preview = flagCanvas(draft);
    preview.onclick = (event) => {
      const rect = preview.getBoundingClientRect();
      const x = ((event.clientX - rect.left) * preview.width) / rect.width;
      const y = ((event.clientY - rect.top) * preview.height) / rect.height;
      const ctx = preview.getContext('2d')!;
      selected = style.regions.findIndex(([path]) => ctx.isPointInPath(new Path2D(path), x, y));
      fill = selected >= 0;
      render();
    };
    left.append(preview);
    const choices = row(left, strDynamic('flag.style' + draft.style));
    styles.forEach((_, i) => {
      const b = button(
        '',
        () => {
          draft.style = i;
          selected = -1;
          fill = false;
        },
        draft.style === i,
      );
      b.title = strDynamic('flag.style' + i);
      b.setAttribute('aria-label', b.title);
      const sample = starter();
      sample.style = i;
      sample.badge.mark = 0;
      sample.fields.forEach((f, j) => (f.fill = [2, 5, 13, 7][j]!));
      b.append(flagCanvas(sample));
      choices.append(b);
    });
    const areas = row(right, str('flag.edit'));
    for (let i = -1; i < style.regions.length; i++) {
      areas.append(
        button(
          i < 0 ? str('flag.whole') : str('flag.area', { n: i + 1 }),
          () => {
            selected = i;
            fill = i >= 0;
          },
          selected === i,
        ),
      );
    }
    const field = draft.fields[selected];
    const target = field ?? draft.badge;
    const symbols = row(right, str('flag.symbol'));
    marks.forEach((mark, i) => {
      const b = button(
        mark || '∅',
        () => {
          target.mark = i;
          fill = false;
        },
        target.mark === i,
      );
      b.className = 'mark';
      b.title = strDynamic('flag.mark' + i);
      b.setAttribute('aria-label', b.title);
      symbols.append(b);
    });
    const colors = row(right, str('flag.color'));
    if (field) colors.append(button(str('flag.field'), () => (fill = true), fill));
    colors.append(button(str('flag.symbol'), () => (fill = false), !fill));
    function swatch(i: number) {
      const active = (fill && field ? field.fill : target.ink) === i;
      const b = button(
        active ? '✓' : '',
        () => {
          if (fill && field) field.fill = i;
          else target.ink = i;
        },
        active,
      );
      b.title = strDynamic('flag.paint' + i);
      b.setAttribute('aria-label', b.title);
      b.className = 'paint';
      b.style.background = paints[i]!;
      b.style.textShadow = '0 1px 3px black,0 0 3px black';
      return b;
    }
    row(right, str('flag.used')).append(...usedColors(draft).map(swatch));
    row(right, str('flag.palette')).append(...paints.map((_, i) => swatch(i)));
    const save = button(str('flag.save'), () => {
      saveFlag(draft);
      dialog.close();
    });
    save.className = 'gold';
    footer.append(
      button(str('flag.cancel'), () => dialog.close()),
      button(str('flag.random'), () => {
        const pick = (n: number) => Math.floor(Math.random() * n);
        draft.style = pick(styles.length);
        draft.badge = { mark: 1 + pick(marks.length - 1), ink: 4 + pick(2) };
        const a = pick(paints.length),
          b = (a + 1 + pick(paints.length - 1)) % paints.length;
        draft.fields.forEach((f, i) => {
          f.fill = i === 0 || i === 3 ? a : b;
          f.mark = 0;
        });
        selected = -1;
        fill = false;
      }),
      save,
    );
    dialog.replaceChildren(header, body, footer);
    if (focus)
      Array.from(dialog.querySelectorAll('button'))
        .find((b) => (b.title || b.textContent) === focus)
        ?.focus({ preventScroll: true });
  }
  dialog.onclose = () => dialog.remove();
  for (const type of ['keydown', 'pointerdown', 'mousedown', 'touchstart'])
    dialog.addEventListener(type, (e) => e.stopPropagation());
  document.body.append(dialog);
  render();
  dialog.showModal();
}
