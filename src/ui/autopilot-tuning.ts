import { AUTOPILOT_KNOB_GROUPS } from '../content/autopilot-tuning';
import { str } from '../content/strings';
import { CAMPAIGN_AUTOPILOT, type AutopilotTuning } from '../content/tuning';
import { el, injectStyle } from './dom';

const css = `
.aoo-pilot-tune { color: #e7e9ec; font: 13px/1.4 system-ui, sans-serif; }
.aoo-pilot-tune .pilot-row { display: grid; grid-template-columns: minmax(0,1fr) 78px 28px; align-items: center; gap: 6px; margin: 4px 0; }
.aoo-pilot-tune .pilot-row label { overflow-wrap: anywhere; }
.aoo-pilot-tune input { width: 100%; box-sizing: border-box; color: inherit; background: #20262d; border: 1px solid #39414a; border-radius: 4px; padding: 4px; font: inherit; }
.aoo-pilot-tune button { font: inherit; color: inherit; background: #20262d; border: 1px solid #525c67; border-radius: 4px; padding: 4px 8px; cursor: pointer; }
.aoo-pilot-tune .pilot-changed { color: #ffd34d; }
.aoo-pilot-tune details { margin: 8px 0; }
.aoo-pilot-tune summary { cursor: pointer; font-weight: 600; margin: 6px 0; }
.aoo-pilot-tune p { color: #aeb9c4; margin: 4px 0 10px; }
.aoo-pilot-dialog { background: #161a1f; color: #e7e9ec; border: 1px solid #39414a; border-radius: 10px; width: min(420px, 90vw); max-height: 85vh; z-index: 100; }
.aoo-pilot-dialog::backdrop { background: #0008; }
.aoo-pilot-dialog .close { float: right; }
`;

export function autopilotTuningPanel(
  initial: AutopilotTuning,
  changed: (tuning: AutopilotTuning) => void,
  arena = false,
): HTMLElement {
  injectStyle('aoo-pilot-tune-css', css);
  const box = el('div', 'aoo-pilot-tune');
  let current = structuredClone(initial);
  const hint = el('p', '', str(arena ? 'autopilot.tune.arenaHint' : 'autopilot.tune.hint'));
  const reset = el('button', '', str('autopilot.tune.reset'));
  box.append(hint, reset);
  const refreshRows: (() => void)[] = [];
  for (const group of AUTOPILOT_KNOB_GROUPS) {
    const details = el('details');
    details.open = group.id === 'combat';
    details.append(el('summary', '', str(`autopilot.tune.${group.id}`)));
    for (const knob of group.knobs) {
      const row = el('div', 'pilot-row');
      const label = el('label', '', knob.key + (knob.unit ? ` (${knob.unit})` : ''));
      const input = el('input');
      input.type = 'number';
      input.min = String(knob.min);
      input.max = String(knob.max);
      input.step = String(knob.step);
      input.setAttribute('aria-label', label.textContent ?? knob.key);
      const undo = el('button', '', '↺');
      undo.title = str('autopilot.tune.resetValue');
      undo.setAttribute('aria-label', `${undo.title} ${knob.key}`);
      const def = knob.get(CAMPAIGN_AUTOPILOT);
      const refresh = () => {
        const value = knob.get(current);
        input.value = String(Number(value.toFixed(5)));
        label.classList.toggle('pilot-changed', value !== def);
        undo.disabled = value === def;
      };
      const update = (value: number) => {
        knob.set(current, value);
        changed(structuredClone(current));
        refresh();
      };
      input.onchange = () => {
        if (
          !Number.isFinite(input.valueAsNumber) ||
          input.valueAsNumber < knob.min ||
          input.valueAsNumber > knob.max ||
          (knob.step === 1 && !Number.isInteger(input.valueAsNumber))
        ) {
          refresh();
          return;
        }
        update(input.valueAsNumber);
      };
      undo.onclick = () => update(def);
      row.append(label, input, undo);
      details.append(row);
      refreshRows.push(refresh);
      refresh();
    }
    box.append(details);
  }
  reset.onclick = () => {
    current = structuredClone(CAMPAIGN_AUTOPILOT);
    changed(structuredClone(current));
    refreshRows.forEach((refresh) => refresh());
  };
  return box;
}

export function openAutopilotTuning(
  host: HTMLElement,
  tuning: AutopilotTuning,
  changed: (tuning: AutopilotTuning) => void,
  closed?: () => void,
): void {
  const dialog = el('dialog', 'aoo-pilot-dialog');
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  const close = el('button', 'close', str('campaign.close'));
  close.onclick = () => dialog.close();
  dialog.append(
    close,
    el('h2', '', str('autopilot.tune.title')),
    autopilotTuningPanel(tuning, changed),
  );
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      closed?.();
    },
    { once: true },
  );
  host.append(dialog);
  dialog.showModal();
}
