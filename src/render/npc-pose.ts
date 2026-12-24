/**
 * [D257] Where an HQ NPC is and what it's doing at a moment (wall-clock ms): pure, so it can be
 * tested, and the renderer only draws the answer. NPCs are looks only: no sim, no recording.
 */
import { NPCS, isNpcKey, type NpcAct } from '../content/npcs';
import { NPC_LIFE } from '../content/tuning';
import type { MapDef } from '../sim/world/map';

type NpcPlacement = NonNullable<MapDef['npcs']>[number];

export interface NpcPose {
  x: number;
  y: number;
  /** Radians, like every facing. */
  facing: number;
  /** A shooter's shot, while it shows: from the muzzle to the target. */
  shot: { x: number; y: number } | null;
}

/** A small stable offset per NPC, so a row of them doesn't move in step. */
function phaseOf(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 1000) / 1000;
}

export function npcAct(n: NpcPlacement): NpcAct {
  return isNpcKey(n.npc) ? NPCS[n.npc].does : 'stand';
}

export function npcPose(n: NpcPlacement, nowMs: number): NpcPose {
  const act = npcAct(n);
  const still: NpcPose = { x: n.at.x, y: n.at.y, facing: n.facing, shot: null };
  const to = n.to;
  if (!to) return still;
  const dx = to.x - n.at.x;
  const dy = to.y - n.at.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return still;
  const toward = Math.atan2(dy, dx);
  if (act === 'shoot') {
    const every = NPC_LIFE.shotEveryMs;
    const t = (nowMs / every + phaseOf(n.id)) % 1;
    return { ...still, facing: toward, shot: t * every < NPC_LIFE.shotShowMs ? to : null };
  }
  if (act !== 'walk' && act !== 'jog') return { ...still, facing: toward };
  // There and back at a steady pace, turning at each end.
  const speed = act === 'jog' ? NPC_LIFE.jogSpeed : NPC_LIFE.walkSpeed; // units per second
  const lap = (2 * len) / speed;
  const s = ((nowMs / 1000 / lap + phaseOf(n.id)) % 1) * 2 * len;
  const out = s <= len;
  const along = out ? s : 2 * len - s;
  return {
    x: n.at.x + (dx * along) / len,
    y: n.at.y + (dy * along) / len,
    facing: out ? toward : toward + Math.PI,
    shot: null,
  };
}
