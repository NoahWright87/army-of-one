/**
 * (2026-12) The arena's Tuning tab: the tactics AI's numbers (the heat map's danger and
 * opportunity, courage, spots, per-role rings, movement), changed by hand and applied to the
 * running fight at once, for one side or both. Changes live in `ArenaConfig.tune` (saved with
 * the setup, used by the headless batch too). Dev tool: keys shown as they are in `tuning.ts`.
 */
import { ROLES } from '../../content/roles';
import { roleIconSvg } from '../../content/role-icons';
import { str } from '../../content/strings';
import type { AiTactics, RoleRing } from '../../content/tuning';
import { presetSkill, type ArenaConfig, type ArenaTune } from '../../gen/arena';
import { el } from '../dom';

type Field = AiTactics['field'];
type FieldKey = keyof Field;

/** Sub-tabs of field values (anything not listed lands in "other"). */
const FIELD_GROUPS: readonly { id: TabId; keys: readonly FieldKey[] }[] = [
  {
    id: 'danger',
    keys: [
      'presenceDanger',
      'setUpDanger',
      'cones',
      'coneOutside',
      'rangeFalloff',
      'bulletDanger',
      'noiseDanger',
      'noiseSpread',
      'spotDanger',
      'spotLine',
      'mineDanger',
      'revealedDanger',
      'revealedMeters',
      'revealedSeconds',
      'shieldShare',
      'dangerFade',
    ],
  },
  {
    id: 'opportunity',
    keys: [
      'presenceOpportunity',
      'weakSide',
      'spotOpportunity',
      'helpOpportunity',
      'helpMeters',
      'braceOpportunity',
      'coverOpportunity',
      'coverDirectional',
      'threatMemorySeconds',
      'oppFade',
    ],
  },
  {
    id: 'friends',
    keys: [
      'crowdDanger',
      'crowdMeters',
      'supportDanger',
      'supportMeters',
      'courageAllies',
      'courageAlliesMeters',
    ],
  },
  {
    id: 'courage',
    keys: [
      'courage',
      'sprintSafeShare',
      'pathDanger',
      'pathDangerCap',
      'investigate',
      'investigateDanger',
      'investigateCourage',
      'retreatHp',
      'returnHp',
      'fleeCaution',
    ],
  },
  {
    id: 'spots',
    keys: [
      'repickSeconds',
      'searchMeters',
      'travelCost',
      'routeWeight',
      'claims',
      'claimCost',
      'moveGain',
      'stayShootingDanger',
      'shortStepMeters',
      'tuckMeters',
      'stayCovered',
      'onlyWhenMoving',
      'safeMaxDanger',
      'safeAwayMeters',
      'safeFoeMeters',
      'safeOpportunity',
      'focus',
    ],
  },
  {
    id: 'idle',
    keys: ['idleSpots', 'idleEverySeconds', 'idleMeters', 'idleCover', 'idleDanger', 'idleGain'],
  },
];

/** Read from the world's own settings: changed here, they apply from the next fight, both sides. */
const WORLD_KEYS: ReadonlySet<string> = new Set(['cellMeters', 'everySeconds', 'unit']);

type TabId =
  | 'danger'
  | 'opportunity'
  | 'friends'
  | 'rings'
  | 'courage'
  | 'spots'
  | 'idle'
  | 'tactics'
  | 'other';
const TABS: readonly TabId[] = [
  'danger',
  'opportunity',
  'friends',
  'rings',
  'courage',
  'spots',
  'idle',
  'tactics',
  'other',
];

export const TUNING_CSS = `
.aoo-arena .tabs { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 6px; }
.aoo-arena .tabs button.on { border-color: #ffd34d; background: #2b2a1d; }
.aoo-arena .tabs.top button { font-size: 14px; padding: 3px 10px; }
.aoo-arena .tabs.sub button { font-size: 12px; padding: 1px 6px; }
.aoo-arena .knobs { display: grid; grid-template-columns: 1fr 78px 22px; gap: 3px 4px; align-items: center; }
.aoo-arena .knobs label { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.aoo-arena .knobs label.changed { color: #ffd34d; }
.aoo-arena .knobs input[type=number] { width: 74px; background: #20262d; color: inherit;
  border: 1px solid #39414a; border-radius: 4px; font: inherit; font-size: 12px; padding: 1px 3px; }
.aoo-arena .knobs .undo { padding: 0 3px; font-size: 11px; }
.aoo-arena .rings { display: grid; grid-template-columns: 24px repeat(3, 1fr); gap: 3px; align-items: center; }
.aoo-arena .rings input { width: 100%; box-sizing: border-box; background: #20262d; color: inherit;
  border: 1px solid #39414a; border-radius: 4px; font: inherit; font-size: 12px; padding: 1px 3px; }
.aoo-arena .rings input.changed { border-color: #ffd34d; }
.aoo-arena .rings small { font-size: 11px; color: #9aa4ae; text-align: center; }
.aoo-arena .hint { font-size: 11px; color: #9aa4ae; margin: 4px 0 6px; }
`;

/** A deep partial as a plain record (what the tab edits). */
type Tree = Record<string, unknown>;

export class TuningTab {
  private tab: TabId = 'danger';

  constructor(
    private readonly cfg: () => ArenaConfig,
    /** The setup's tune changed (apply it live and save it). */
    private readonly changed: (tune: ArenaTune | undefined) => void,
  ) {}

  /** The values a side starts from (its preset's, before the tab's changes). */
  private base(): AiTactics {
    const c = this.cfg();
    const side = c.tune?.sides === 'right' ? c.right : c.left;
    return presetSkill(side.preset, true).tactics as AiTactics;
  }

  private tree(): Tree {
    return (this.cfg().tune?.tactics ?? {}) as Tree;
  }

  private get(path: readonly string[]): unknown {
    let t: unknown = this.tree();
    for (const k of path) t = t && typeof t === 'object' ? (t as Tree)[k] : undefined;
    return t;
  }

  private set(path: readonly string[], v: unknown): void {
    const c = this.cfg();
    const tactics = structuredClone(this.tree());
    let t = tactics;
    for (const k of path.slice(0, -1)) {
      if (!t[k] || typeof t[k] !== 'object') t[k] = {};
      t = t[k] as Tree;
    }
    const last = path[path.length - 1]!;
    if (v === undefined) delete t[last];
    else t[last] = v;
    prune(tactics);
    const empty = Object.keys(tactics).length === 0;
    this.changed(empty && !c.tune?.sides ? undefined : { ...c.tune, tactics });
  }

  render(): HTMLElement {
    const box = el('div');
    const c = this.cfg();
    // Whose soldiers get the changes: both sides, or one (compare against the preset).
    const sides = el('div', 'row');
    sides.append(el('span', '', str('arena.tune.sides')));
    for (const s of ['both', 'left', 'right'] as const) {
      const cur = c.tune?.sides ?? 'both';
      const b = el('button', cur === s ? 'on' : '', str(`arena.tune.sides.${s}`));
      b.onclick = () => {
        const tactics = (c.tune?.tactics ?? {}) as ArenaTune['tactics'];
        this.changed({ tactics, ...(s === 'both' ? {} : { sides: s }) });
      };
      sides.append(b);
    }
    const all = el('button', '', '↺');
    all.title = str('arena.tune.resetAll');
    all.onclick = () => this.changed(undefined);
    sides.append(all);
    box.append(sides);
    const tabs = el('div', 'tabs sub');
    for (const t of TABS) {
      const b = el('button', t === this.tab ? 'on' : '', str(`arena.tune.tab.${t}`));
      b.onclick = () => {
        this.tab = t;
        box.replaceWith(this.render());
      };
      tabs.append(b);
    }
    box.append(tabs);
    const base = this.base();
    if (this.tab === 'rings') box.append(this.rings(base.field.roleRings));
    else if (this.tab === 'tactics') {
      const keys = Object.keys(base).filter((k) => {
        const v = (base as unknown as Tree)[k];
        return k !== 'enabled' && (typeof v === 'number' || typeof v === 'boolean');
      });
      box.append(this.knobs([], keys, base as unknown as Tree));
    } else {
      const listed = new Set(FIELD_GROUPS.flatMap((g) => g.keys as readonly string[]));
      const keys =
        this.tab === 'other'
          ? Object.keys(base.field).filter((k) => !listed.has(k) && k !== 'roleRings')
          : (FIELD_GROUPS.find((g) => g.id === this.tab)?.keys ?? []);
      box.append(this.knobs(['field'], keys as readonly string[], base.field as unknown as Tree));
      if (this.tab === 'other') box.append(el('div', 'hint', str('arena.tune.worldHint')));
    }
    box.append(el('div', 'hint', str('arena.tune.hint')));
    return box;
  }

  private knobs(prefix: readonly string[], keys: readonly string[], base: Tree): HTMLElement {
    const grid = el('div', 'knobs');
    for (const k of keys) {
      const path = [...prefix, k];
      const def = base[k];
      const over = this.get(path);
      const cur = over ?? def;
      const label = el(
        'label',
        over === undefined ? '' : 'changed',
        k + (WORLD_KEYS.has(k) ? ' *' : ''),
      );
      label.title = k;
      let input: HTMLInputElement;
      if (typeof def === 'boolean') {
        input = el('input');
        input.type = 'checkbox';
        input.checked = cur === true;
        input.onchange = () => this.set(path, input.checked === def ? undefined : input.checked);
      } else {
        input = el('input');
        input.type = 'number';
        input.step = stepFor(Number(def));
        input.value = String(round(Number(cur)));
        input.onchange = () => {
          const v = Number(input.value);
          if (!Number.isFinite(v)) return;
          this.set(path, v === def ? undefined : v);
        };
      }
      const undo = el('button', 'undo', '↺');
      undo.title = String(def);
      undo.style.visibility = over === undefined ? 'hidden' : 'visible';
      undo.onclick = () => this.set(path, undefined);
      grid.append(label, input, undo);
    }
    return grid;
  }

  /** One row per role: its ring's opportunity, inner and outer radius (metres). */
  private rings(base: Record<string, RoleRing>): HTMLElement {
    const grid = el('div', 'rings');
    grid.append(
      el('span'),
      el('small', '', str('arena.tune.ring.opportunity')),
      el('small', '', str('arena.tune.ring.inner')),
      el('small', '', str('arena.tune.ring.outer')),
    );
    for (const role of ROLES) {
      const icon = el('span');
      icon.innerHTML = roleIconSvg(role.id, 18);
      icon.title = str(role.nameKey);
      grid.append(icon);
      const ring = base[role.id];
      for (const k of ['opportunity', 'innerMeters', 'outerMeters'] as const) {
        const path = ['field', 'roleRings', role.id, k];
        const def = ring?.[k] ?? 0;
        const over = this.get(path);
        const input = el('input', over === undefined ? '' : 'changed');
        input.type = 'number';
        input.step = k === 'opportunity' ? '0.1' : '0.5';
        input.value = String(round(Number(over ?? def)));
        input.title = String(def);
        input.onchange = () => {
          const v = Number(input.value);
          if (!Number.isFinite(v)) return;
          this.set(path, v === def ? undefined : v);
        };
        grid.append(input);
      }
    }
    return grid;
  }
}

/** Drops empty objects left behind by resets. */
function prune(t: Tree): void {
  for (const [k, v] of Object.entries(t)) {
    if (v && typeof v === 'object') {
      prune(v as Tree);
      if (Object.keys(v).length === 0) delete t[k];
    }
  }
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** A spinner step that suits the value's size. */
function stepFor(v: number): string {
  const a = Math.abs(v);
  if (a === 0) return '0.1';
  if (a < 0.1) return '0.01';
  if (a < 2) return '0.1';
  if (a < 20) return '1';
  return '10';
}
