/**
 * ([D267]) The big map on the pause card: the whole battlefield, everyone's forecast, and a slider
 * for how far ahead it looks. Shows what the corner map shows, just larger.
 */
import { str } from '../../content/strings';
import { el, injectStyle } from '../dom';
import { Minimap } from './minimap';
import { MAX_FORECAST, type MinimapSettings } from './minimap-settings';

const CSS = `
.aoo-pausemap { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.aoo-pausemap[hidden] { display: none; }
.aoo-pausemap label { display: flex; align-items: center; gap: 10px; font: 600 15px system-ui; min-height: 40px; white-space: nowrap; }
.aoo-pausemap input { width: min(200px, 40vw); height: 32px; accent-color: #ffd34d; }
.aoo-pausemap output { min-width: 3em; text-align: left; }
`;

export class PauseMap {
  private readonly root = el('div', 'aoo-pausemap');
  private readonly slider = el('input');
  private readonly value = el('output');
  private readonly map: Minimap;

  /** `corner`: the map to enlarge. `setForecast`: the slider moved (seconds). */
  constructor(
    parent: HTMLElement,
    private readonly corner: Minimap,
    setForecast: (seconds: number) => void,
  ) {
    injectStyle('aoo-pausemap-css', CSS);
    this.map = new Minimap(this.root, { size: mapSize });
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = String(MAX_FORECAST);
    this.slider.step = '1';
    this.slider.addEventListener('input', () => setForecast(Number(this.slider.value)));
    const label = el('label');
    label.append(el('span', '', str('pause.forecast')), this.slider, this.value);
    this.root.append(label);
    this.root.hidden = true;
    parent.append(this.root);
  }

  setSettings(s: MinimapSettings): void {
    this.map.setSettings(s);
    this.slider.value = String(s.forecast);
    this.value.textContent = s.forecast
      ? str('pause.forecast.seconds', { n: s.forecast })
      : str('pause.forecast.off');
  }

  /** Nothing to show where there is no minimap (the HQ). */
  show(open: boolean): void {
    const now = open ? this.corner.showing : null;
    this.root.hidden = !now;
    if (now) this.map.start(now.src, now.sightings);
    else this.map.stop();
  }
}

/** The room the card leaves for it, slider aside. */
function mapSize(): { w: number; h: number } {
  const { innerWidth: w, innerHeight: h } = window;
  return h > w ? { w: w * 0.92, h: h * 0.45 } : { w: w * 0.55, h: h - 90 };
}
