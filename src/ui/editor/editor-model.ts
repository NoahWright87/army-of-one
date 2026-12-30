/**
 * (PHASE13-a) Editor state and edits for blocks and scenarios ([D88]). No DOM: the view turns
 * pointer/keys into these calls. Every edit goes through `edit()`, which keeps the undo stack; a
 * drag is one undo step (`beginGesture` … `endGesture`).
 */
import type { NpcKey } from '../../content/npcs';
import { PROPS, propImage, type PropKey } from '../../content/props';
import { defaultFacing } from '../../content/props';
import { heightLetter } from '../../sim/world/height-map';
import { type GroundKind } from '../../content/ground';
import {
  ALWAYS_KINDS,
  MAX_MIST_COATS,
  blockCols,
  blockRows,
  isRectItem,
  newBlock,
  validSide,
  type BlockDef,
  type BlockItem,
  type CellPoint,
  type CellRect,
  type GateRule,
  type ItemKind,
  type Priority,
  type Side,
} from '../../gen/block';
import { blockTotalCost, spendBudget, type SpendResult } from '../../gen/budget';

import { EditHistory } from './edit-history';

export type Tool = 'select' | 'paint' | 'place';

/** Placement and drag snapping, in cells. */
export const SNAP = 0.5;

/** A rule with one of its things renamed. */
const renamed = (r: GateRule, id: string, to: string): GateRule => ({
  ...r,
  ids: r.ids.map((x) => (x === id ? to : x)),
});

/** What a cue waits for, with one of its things renamed. */
const renamedRef = (r: string | string[], id: string, to: string) =>
  typeof r === 'string' ? (r === id ? to : r) : r.map((x) => (x === id ? to : x));

export const snap = (v: number) => Math.round(v / SNAP) * SNAP;

export class EditorModel {
  block: BlockDef;
  tool: Tool = 'paint';
  /** The height being painted, in steps. */
  paintSteps = 1;
  paintKind: GroundKind | 'mist' | 'eraseMist' = 'D';
  placeKind: ItemKind = 'rally';
  /** [D257] Which NPC the place tool puts down. */
  placeNpc: NpcKey = 'desk_clerk';
  /** [D257] A named prop the place tool stamps instead of `placeKind` (null: none). */
  placeProp: PropKey | null = null;
  /** (PHASE13) The squad new rally points join (the last one touched). */
  activeGroup: string | null = null;
  selected: string | null = null;
  /** (13-b) The budget slider ([D85]): null = everything spawns. Not part of the block. */
  budget: number | null = null;
  /** Seed for the order within a priority (Reshuffle). */
  spendSeed = 1;
  private spendCache: {
    block: BlockDef;
    budget: number | null;
    seed: number;
    res: SpendResult;
  } | null = null;
  private history = new EditHistory<BlockDef>();
  private gesture: BlockDef | null = null;
  private readonly mistStroke = new Set<number>();
  private listeners: (() => void)[] = [];

  constructor(block: BlockDef = newBlock()) {
    this.block = block;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  /** Something other than the block changed (tool, selection). */
  touch(): void {
    for (const fn of this.listeners) fn();
  }

  /** Replaces the block (new / open): clears history and selection. */
  load(block: BlockDef): void {
    this.block = block;
    this.history = new EditHistory<BlockDef>();
    this.selected = null;
    this.touch();
  }

  /** Applies an edit. Outside a gesture each edit is one undo step. */
  edit(next: BlockDef): void {
    if (next === this.block) return;
    if (!this.gesture) this.history.record(this.block);
    this.block = next;
    this.touch();
  }

  beginGesture(): void {
    this.gesture = this.block;
    this.mistStroke.clear();
  }

  endGesture(): void {
    if (this.gesture && this.gesture !== this.block) this.history.record(this.gesture);
    this.gesture = null;
    this.mistStroke.clear();
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  get cols(): number {
    return blockCols(this.block);
  }

  get rows(): number {
    return blockRows(this.block);
  }

  undo(): void {
    const prev = this.history.undo(this.block);
    if (!prev) return;
    this.block = prev;
    this.dropStaleSelection();
    this.touch();
  }

  redo(): void {
    const next = this.history.redo(this.block);
    if (!next) return;
    this.block = next;
    this.dropStaleSelection();
    this.touch();
  }

  private dropStaleSelection(): void {
    if (this.selected && !this.item(this.selected)) this.selected = null;
  }

  /** What spawns at the current budget (cached per block/budget/seed). */
  spend(): SpendResult {
    const c = this.spendCache;
    if (c && c.block === this.block && c.budget === this.budget && c.seed === this.spendSeed) {
      return c.res;
    }
    const res = spendBudget(this.block, this.budget, this.spendSeed);
    this.spendCache = { block: this.block, budget: this.budget, seed: this.spendSeed, res };
    return res;
  }

  totalCost(): number {
    return blockTotalCost(this.block);
  }

  item(id: string): BlockItem | undefined {
    return this.block.items.find((i) => i.id === id);
  }

  get selectedItem(): BlockItem | undefined {
    return this.selected ? this.item(this.selected) : undefined;
  }

  select(id: string | null): void {
    this.selected = id;
    const g = id ? this.item(id)?.group : undefined;
    if (g) this.activeGroup = g;
    this.touch();
  }

  // ---- Ground and edges

  /** Sets a tile's height, in steps ([D314]). Returns whether anything changed. */
  paintHeight(col: number, row: number): boolean {
    const { cols, rows } = this;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return false;
    const heights = [...(this.block.heights ?? Array<string>(rows).fill('.'.repeat(cols)))];
    const line = heights[row]!;
    const letter = heightLetter(this.paintSteps);
    if (line[col] === letter) return false;
    heights[row] = line.slice(0, col) + letter + line.slice(col + 1);
    const next: BlockDef = { ...this.block, heights };
    if (heights.every((r) => /^\.*$/.test(r))) delete next.heights; // all level again
    this.edit(next);
    return true;
  }

  /** Paints one tile. Returns whether anything changed. */
  paint(col: number, row: number): boolean {
    const { cols, rows } = this;
    if (col < 0 || row < 0 || col >= cols || row >= rows) return false;
    if (this.paintKind === 'mist' || this.paintKind === 'eraseMist') {
      const key = row * cols + col;
      if (this.gesture && this.mistStroke.has(key)) return false;
      if (this.gesture) this.mistStroke.add(key);
      const mist = this.block.mist
        ? [...this.block.mist]
        : Array<string>(rows).fill('0'.repeat(cols));
      const line = mist[row]!;
      const depth = Number(line[col]);
      const next = this.paintKind === 'eraseMist' ? 0 : Math.min(MAX_MIST_COATS, depth + 1);
      if (next === depth) return false;
      mist[row] = line.slice(0, col) + next + line.slice(col + 1);
      this.edit({ ...this.block, mist: mist.some((r) => /[1-3]/.test(r)) ? mist : undefined });
      return true;
    }
    // A bush or trench can also be a piece lying on the ground: painting over one replaces it.
    const items = this.block.items.filter(
      (i) =>
        !(
          (i.kind === 'bush' || i.kind === 'trench') &&
          !('prop' in i && i.prop) &&
          covers(i.rect, col, row)
        ),
    );
    const line = this.block.ground[row]!;
    const cleared = items.length < this.block.items.length;
    if (line[col] === this.paintKind && !cleared) return false;
    const ground = [...this.block.ground];
    ground[row] = line.slice(0, col) + this.paintKind + line.slice(col + 1);
    if (cleared && !items.some((i) => i.id === this.selected)) this.selected = null;
    this.edit({ ...this.block, ground, ...(cleared ? { items } : {}) });
    return true;
  }

  /**
   * (PHASE13) Paints a side's outer row of tiles with a preset edge ([D101]), read clockwise:
   * north west→east, east north→south, south east→west, west south→north.
   */
  applyEdgePreset(side: Side, profile: string): void {
    const n = profile.length;
    if (this.cols !== n || this.rows !== n) return;
    const rows = this.block.ground.map((r) => [...r]);
    for (let i = 0; i < n; i++) {
      const ch = profile[i]!;
      if (side === 'n') rows[0]![i] = ch;
      else if (side === 'e') rows[i]![n - 1] = ch;
      else if (side === 's') rows[n - 1]![n - 1 - i] = ch;
      else rows[n - 1 - i]![0] = ch;
    }
    this.edit({ ...this.block, ground: rows.map((r) => r.join('')), ...this.levelSide(side) });
  }

  /** The heights with one side level, like the standard edges ([D315]). */
  private levelSide(side: Side): Pick<BlockDef, 'heights'> {
    const { heights } = this.block;
    if (!heights) return {};
    const [w, h] = [this.cols - 1, this.rows - 1];
    const onSide = (x: number, y: number) =>
      side === 'n' ? y === 0 : side === 's' ? y === h : side === 'e' ? x === w : x === 0;
    return {
      heights: heights.map((r, y) => [...r].map((ch, x) => (onSide(x, y) ? '.' : ch)).join('')),
    };
  }

  setMeta(
    patch: Partial<Pick<BlockDef, 'id' | 'name' | 'role' | 'kind' | 'maxCount' | 'training'>>,
  ): void {
    const next = { ...this.block, ...patch };
    if (next.maxCount === undefined) delete next.maxCount;
    // Absent, not undefined: keeps saved JSON and the "unsaved changes" check stable.
    if (next.role === undefined) delete next.role;
    if (next.training === undefined) delete next.training;
    if (next.kind === undefined) delete next.kind;
    this.edit(next);
  }

  /**
   * Changes the ground to `cols` × `rows` tiles (new tiles grass), keeping the north-west
   * corner. False (nothing changes) when something placed would end up outside.
   */
  resize(cols: number, rows: number): boolean {
    if (!validSide(cols) || !validSide(rows)) return false;
    if (cols === this.cols && rows === this.rows) return true;
    const fits = this.block.items.every((it) => {
      const [x, y, w, h] = isRectItem(it) ? it.rect : [...it.at, 0, 0];
      return (
        x + w <= cols + 1e-8 && y + h <= rows + 1e-8 && (isRectItem(it) || (x < cols && y < rows))
      );
    });
    if (!fits) return false;
    const fit = (lines: readonly string[], pad: string) =>
      Array.from({ length: rows }, (_, y) => (lines[y] ?? '').slice(0, cols).padEnd(cols, pad));
    const next: BlockDef = { ...this.block, ground: fit(this.block.ground, 'G') };
    if (this.block.mist) next.mist = fit(this.block.mist, '0');
    if (this.block.heights) next.heights = fit(this.block.heights, '.');
    // A resized map is tiles again: an exact extent only described the old edge.
    delete next.extent;
    this.edit(next);
    return true;
  }

  // ---- Items

  // ---- Squads ([Q54])

  group(id: string) {
    return this.block.groups.find((g) => g.id === id);
  }

  /** A new squad (two riflemen to start) that new rally points join. */
  addGroup(): string {
    let n = this.block.groups.length + 1;
    while (this.group(`squad-${n}`)) n++;
    const id = `squad-${n}`;
    this.activeGroup = id;
    this.edit({
      ...this.block,
      groups: [
        ...this.block.groups,
        {
          id,
          units: [
            { role: 'rifleman', priority: 1 },
            { role: 'rifleman', priority: 2 },
          ],
        },
      ],
    });
    return id;
  }

  setGroupUnits(id: string, units: BlockDef['groups'][number]['units']): void {
    this.edit({
      ...this.block,
      groups: this.block.groups.map((g) => (g.id === id ? { ...g, units } : g)),
    });
  }

  /** Whether a squad holds its posts, and the ground its guns keep under fire. */
  setGroupOrders(
    id: string,
    orders: { hold?: true; noGrenades?: true; fireZone?: CellRect; arrives?: GateRule },
  ): void {
    this.edit({
      ...this.block,
      groups: this.block.groups.map((g) => {
        if (g.id !== id) return g;
        const { hold: _hold, noGrenades: _none, fireZone: _zone, arrives: _arrives, ...rest } = g;
        void [_hold, _none, _zone, _arrives];
        return {
          ...rest,
          ...(orders.hold ? { hold: true as const } : {}),
          ...(orders.noGrenades ? { noGrenades: true as const } : {}),
          ...(orders.fireZone ? { fireZone: orders.fireZone } : {}),
          ...(orders.arrives ? { arrives: orders.arrives } : {}),
        };
      }),
    });
  }

  /** Renames a squad, taking its rally points and held capture point along. */
  renameGroup(id: string, to: string): void {
    if (!to || to === id || this.group(to)) return;
    this.edit({
      ...this.block,
      groups: this.block.groups.map((g) => ({
        ...g,
        ...(g.id === id ? { id: to } : {}),
        ...(g.arrives?.when === 'squads' ? { arrives: renamed(g.arrives, id, to) } : {}),
      })),
      items: this.block.items.map((i) => {
        if (i.kind === 'gate' && i.opens?.when === 'squads')
          return { ...i, opens: renamed(i.opens, id, to) };
        // A cue can wait for a squad, unless a thing on the map has the same name.
        if (i.kind === 'cue' && !this.item(id))
          return {
            ...i,
            ...(i.of ? { of: renamedRef(i.of, id, to) } : {}),
            ...(i.until ? { until: renamedRef(i.until, id, to) } : {}),
          };
        return i.group === id ? ({ ...i, group: to } as BlockItem) : i;
      }),
    });
    if (this.activeGroup === id) this.activeGroup = to;
  }

  /** Deletes a squad and its rally points (a capture point it held stays, unheld). */
  deleteGroup(id: string): void {
    if (this.activeGroup === id) this.activeGroup = null;
    if (this.selected && this.item(this.selected)?.group === id) this.selected = null;
    this.edit({
      ...this.block,
      groups: this.block.groups.filter((g) => g.id !== id),
      items: this.block.items.flatMap((i) => {
        if (i.group !== id) return [i];
        if (i.kind === 'rally') return [];
        const { group: _g, ...rest } = i;
        void _g;
        return [rest as BlockItem];
      }),
    });
  }

  /** Places a new thing of `placeKind` centred on (x, y) and selects it. */
  place(x: number, y: number): BlockItem {
    // A rally point joins the active squad, or starts one.
    if (this.placeKind === 'rally' && !(this.activeGroup && this.group(this.activeGroup))) {
      this.beginGesture();
      this.addGroup();
      const it = this.placeItem(x, y);
      this.endGesture();
      return it;
    }
    return this.placeItem(x, y);
  }

  private placeItem(x: number, y: number): BlockItem {
    const it = this.placeProp
      ? namedPropItem(this.placeProp, this.freshId(this.placeProp), snap(x), snap(y))
      : defaultItem(this.placeKind, this.freshId(this.placeKind), snap(x), snap(y), this);
    this.edit({ ...this.block, items: [...this.block.items, it] });
    this.selected = it.id;
    this.touch();
    return it;
  }

  /**
   * Adds a drawn thing (the drag tools: walls, cover, areas, props…) with a fresh id and the
   * default priority, and selects it.
   */
  addItem(item: DistributiveOmit<BlockItem, 'id' | 'priority'>): BlockItem {
    const it = {
      ...item,
      id: this.freshId(item.kind),
      priority: ALWAYS_KINDS.has(item.kind) || !PRICED.has(item.kind) ? 0 : 1,
    } as BlockItem;
    this.edit({ ...this.block, items: [...this.block.items, it] });
    this.selected = it.id;
    this.touch();
    return it;
  }

  /**
   * A copy of the selected thing, all its settings included, one step along from it (east, or
   * whichever way is free and on the map), and selected: do it again and you get a row.
   * Null: nothing selected, nowhere to put it, or a scenario's one starting spawn.
   */
  duplicateSelected(): BlockItem | null {
    const it = this.selectedItem;
    if (!it || (it.kind === 'spawn' && this.block.kind === 'scenario')) return null;
    const [x, y, w, h] = isRectItem(it) ? it.rect : [...it.at, 0, 0];
    const taken = (nx: number, ny: number) =>
      this.block.items.some((o) => {
        if (o.kind !== it.kind) return false;
        const [ox, oy] = isRectItem(o) ? o.rect : o.at;
        return Math.abs(ox - nx) < 0.01 && Math.abs(oy - ny) < 0.01;
      });
    // Whole half tiles, so copies line up with everything else.
    const step = (size: number) => Math.max(SNAP, Math.ceil(size / SNAP - 1e-6) * SNAP) || 1;
    const dx = isRectItem(it) ? step(w) : 1;
    const dy = isRectItem(it) ? step(h) : 1;
    const ways = [
      [dx, 0],
      [0, dy],
      [-dx, 0],
      [0, -dy],
    ] as const;
    for (const [sx, sy] of ways) {
      for (let n = 1; ; n++) {
        const nx = x + sx * n;
        const ny = y + sy * n;
        const inside = isRectItem(it)
          ? nx >= 0 && ny >= 0 && nx + w <= this.cols + 1e-8 && ny + h <= this.rows + 1e-8
          : nx >= 0 && ny >= 0 && nx < this.cols && ny < this.rows;
        if (!inside) break;
        if (taken(nx, ny)) continue;
        const by = ([px, py]: CellPoint): CellPoint => [px + sx * n, py + sy * n];
        const copy = { ...it, id: this.copyId(it.id) } as BlockItem;
        if (isRectItem(copy)) copy.rect = [nx, ny, w, h];
        else copy.at = [nx, ny];
        // Places it points at come along.
        if (copy.kind === 'cue' && copy.stand) copy.stand = by(copy.stand);
        if (copy.kind === 'npc' && copy.to) copy.to = by(copy.to);
        if ((copy.kind === 'entrance' || copy.kind === 'spawn') && copy.arrival?.line)
          copy.arrival = { ...copy.arrival, line: copy.arrival.line.map(by) };
        this.selected = copy.id;
        this.edit({ ...this.block, items: [...this.block.items, copy] });
        return copy;
      }
    }
    return null;
  }

  /** `t-near` → `t-near-2`, `target-3` → the next free `target-n`. */
  private copyId(id: string): string {
    const base = id.replace(/-\d+$/, '');
    for (let n = 2; ; n++) if (!this.item(`${base}-${n}`)) return `${base}-${n}`;
  }

  /** Deletes one thing by id. */
  deleteItem(id: string): void {
    if (this.selected === id) this.selected = null;
    this.edit({ ...this.block, items: this.block.items.filter((i) => i.id !== id) });
  }

  freshId(kind: string): string {
    for (let n = 1; ; n++) {
      const id = `${kind}-${n}`;
      if (!this.item(id)) return id;
    }
  }

  updateItem(id: string, patch: Partial<BlockItem>): void {
    const items = this.block.items.map((i) =>
      i.id === id ? ({ ...i, ...patch } as BlockItem) : i,
    );
    this.edit({ ...this.block, items });
  }

  /** Renames an item, keeping levers that open it pointed at it. */
  renameItem(id: string, to: string): void {
    if (!to || to === id || this.item(to)) return;
    const items = this.block.items.map((i) => {
      let out = i.id === id ? ({ ...i, id: to } as BlockItem) : i;
      if (out.kind === 'lever' && out.target === id) out = { ...out, target: to };
      if (out.kind === 'gate' && out.opens && out.opens.when !== 'squads')
        out = { ...out, opens: renamed(out.opens, id, to) };
      if (out.kind === 'cue')
        out = {
          ...out,
          ...(out.of ? { of: renamedRef(out.of, id, to) } : {}),
          ...(out.until ? { until: renamedRef(out.until, id, to) } : {}),
          ...(out.light === id ? { light: to } : {}),
          ...(out.by === id ? { by: to } : {}),
          ...(out.who === id ? { who: to } : {}),
        };
      return out;
    });
    const groups = this.block.groups.map((g) =>
      g.arrives && g.arrives.when !== 'squads' ? { ...g, arrives: renamed(g.arrives, id, to) } : g,
    );
    this.edit({ ...this.block, items, groups });
    if (this.selected === id) this.selected = to;
  }

  /** Moves an item so its anchor point (rect: top-left, point: position) is at (x, y), snapped. */
  moveItemTo(id: string, x: number, y: number): void {
    const it = this.item(id);
    if (!it) return;
    const sx = snap(x);
    const sy = snap(y);
    if (isRectItem(it)) {
      const [, , w, h] = it.rect;
      if (it.rect[0] === sx && it.rect[1] === sy) return;
      this.updateItem(id, { rect: [sx, sy, w, h] });
    } else {
      if (it.at[0] === sx && it.at[1] === sy) return;
      this.updateItem(id, { at: [sx, sy] as CellPoint });
    }
  }

  deleteSelected(): void {
    const id = this.selected;
    if (!id) return;
    this.selected = null;
    this.edit({ ...this.block, items: this.block.items.filter((i) => i.id !== id) });
  }

  /** Rectangles and their pictures turn 90° clockwise together. Turrets turn 45°. */
  rotateSelected(): void {
    const it = this.selectedItem;
    if (!it) return;
    if (isRectItem(it)) {
      const [x, y, w, h] = it.rect;
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rect: CellRect = [cx - h / 2, cy - w / 2, h, w];
      if ('prop' in it && it.prop) {
        const facing = it.facing ?? defaultFacing(it.prop, w, h);
        this.updateItem(it.id, { rect, facing: (facing + 90) % 360 });
      } else this.updateItem(it.id, { rect });
    } else if (it.kind === 'turret' || it.kind === 'rally') {
      this.updateItem(it.id, { facing: ((it.facing ?? 90) + 45) % 360 });
    } else if ('facing' in it) {
      this.updateItem(it.id, { facing: ((it.facing ?? 0) + 45) % 360 });
    }
  }

  /**
   * The topmost thing under (x, y) in cells: points first (they sit on top), then rects.
   * `only` limits it to some things (the view's current layer).
   */
  hitTest(x: number, y: number, only?: (it: BlockItem) => boolean): BlockItem | undefined {
    const items = [...this.block.items].reverse().filter((i) => !only || only(i));
    const pts = items.find((i) => !isRectItem(i) && Math.hypot(i.at[0] - x, i.at[1] - y) <= 0.45);
    if (pts) return pts;
    return items.find((i) => {
      if (!isRectItem(i)) return false;
      const [rx, ry, w, h] = i.rect;
      const pad = 0.15; // thin walls are still clickable
      return x >= rx - pad && x <= rx + w + pad && y >= ry - pad && y <= ry + h + pad;
    });
  }
}

/** Does a piece cover the middle of this tile? */
const covers = ([x, y, w, h]: CellRect, col: number, row: number): boolean =>
  col + 0.5 >= x && col + 0.5 <= x + w && row + 0.5 >= y && row + 0.5 <= y + h;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Things a budget pays for: new ones start at priority 1 ([D85]). */
const PRICED: ReadonlySet<ItemKind> = new Set(['turret', 'mine']);

/** A new item with sensible defaults (the author tweaks them in the panel). */
export function defaultItem(
  kind: ItemKind,
  id: string,
  x: number,
  y: number,
  model?: EditorModel,
): BlockItem {
  const base = { id, priority: (ALWAYS_KINDS.has(kind) ? 0 : 1) as Priority };
  switch (kind) {
    case 'wall':
      return { ...base, priority: 0, kind, rect: [snap(x - 1), snap(y - 0.25), 2, 0.5] };
    case 'cover':
      return {
        ...base,
        priority: 0,
        kind,
        rect: [snap(x - 1.25), snap(y - 0.25), 2.5, 0.5],
        material: 'sandbags',
      };
    case 'roof':
    case 'bush':
    case 'trench':
      return { ...base, priority: 0, kind, rect: [snap(x - 1.5), snap(y - 0.75), 3, 1.5] };
    case 'gate':
      return { ...base, priority: 0, kind, rect: [snap(x - 1.5), snap(y - 0.25), 3, 0.5] };
    case 'lever': {
      const gate = model?.block.items.find((i) => i.kind === 'gate');
      return { ...base, priority: 0, kind, at: [x, y], target: gate?.id ?? '' };
    }
    case 'turret':
      return { ...base, priority: 2, kind, at: [x, y], facing: 90 };
    case 'mine':
      return { ...base, priority: 3, kind, at: [x, y] };
    case 'rally':
      return { ...base, kind, at: [x, y], group: model?.activeGroup ?? 'squad-1' };
    case 'capture':
    case 'objective':
    case 'spawn':
    case 'entrance':
      return { ...base, kind, at: [x, y] };
    case 'hill':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 5, 4) };
    case 'raised':
    case 'water':
    case 'mist':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 2, 2) };
    case 'target':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 1, 1) };
    case 'cue':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 4, 4), on: 'enter', say: [] };
    case 'ladder':
      return {
        ...base,
        priority: 0,
        kind,
        rect: rectAround(x, y, 1, 2),
        bottom: [0.5, 0.85],
        top: [0.5, 0.15],
      };
    case 'prop':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 1, 1), image: 'hub_banner' };
    case 'station':
      return { ...base, priority: 0, kind, rect: rectAround(x, y, 2, 1), station: 'campaign' };
    case 'npc':
      return { ...base, priority: 0, kind, at: [x, y], npc: model?.placeNpc ?? 'desk_clerk' };
  }
}

/**
 * [D257] A named prop ([D251]) at its real size (4 ft to a tile), as the piece it plays as: a wall
 * when solid, a bush when it hides you, cover of its material, or just a picture.
 */
export function namedPropItem(key: PropKey, id: string, x: number, y: number): BlockItem {
  const p = PROPS[key];
  const rect = rectAround(x, y, p.size[0] / 4, p.size[1] / 4);
  const base = { id, priority: 0 as Priority };
  switch (p.plays) {
    case 'none':
      return { ...base, kind: 'prop', rect, image: propImage(key) };
    case 'solid':
      return { ...base, kind: 'wall', rect, prop: key };
    case 'hedge':
      return { ...base, kind: 'bush', rect, prop: key };
    default:
      return { ...base, kind: 'cover', rect, material: p.plays, prop: key };
  }
}

function rectAround(x: number, y: number, w: number, h: number): CellRect {
  return [snap(x - w / 2), snap(y - h / 2), w, h];
}
