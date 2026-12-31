/**
 * The animations in `assets/models/quaternius/`, by their name in the pack: `ClimbUp_1m` is from
 * Universal Animation Library 2 (`climb.glb`), the rest from the first one (`animations.glb`). They
 * have no rifle animations: where a clip suits one, the rig keeps both hands on the gun and takes
 * the rest from the clip.
 */
export type ClipGroup = 'move' | 'fight' | 'react' | 'act';
export const CLIP_GROUPS: readonly ClipGroup[] = ['move', 'fight', 'react', 'act'];

export interface SoldierClip {
  group: ClipGroup;
  loop: boolean;
  /**
   * With a rifle in hand: `aim` keeps chest and gun pointing ahead while the legs move, `carry`
   * lets the gun go wherever the chest goes, `none` means the clip needs its hands.
   */
  rifle: 'aim' | 'carry' | 'none';
}

const clip = (group: ClipGroup, loop: boolean, rifle: SoldierClip['rifle']): SoldierClip => ({
  group,
  loop,
  rifle,
});

export const SOLDIER_CLIPS = {
  Idle_Loop: clip('move', true, 'aim'),
  Walk_Loop: clip('move', true, 'aim'),
  Walk_Formal_Loop: clip('move', true, 'aim'),
  Jog_Fwd_Loop: clip('move', true, 'aim'),
  Sprint_Loop: clip('move', true, 'carry'),
  Crouch_Idle_Loop: clip('move', true, 'aim'),
  Crouch_Fwd_Loop: clip('move', true, 'aim'),
  Roll: clip('move', false, 'carry'),
  Jump_Start: clip('move', false, 'carry'),
  Jump_Loop: clip('move', true, 'carry'),
  Jump_Land: clip('move', false, 'carry'),
  Swim_Fwd_Loop: clip('move', true, 'none'),
  Swim_Idle_Loop: clip('move', true, 'none'),
  Pistol_Idle_Loop: clip('fight', true, 'none'),
  Pistol_Aim_Neutral: clip('fight', false, 'none'),
  Pistol_Aim_Up: clip('fight', false, 'none'),
  Pistol_Aim_Down: clip('fight', false, 'none'),
  Pistol_Shoot: clip('fight', false, 'none'),
  Pistol_Reload: clip('fight', false, 'none'),
  Punch_Jab: clip('fight', false, 'none'),
  Punch_Cross: clip('fight', false, 'none'),
  Sword_Idle: clip('fight', true, 'none'),
  Sword_Attack: clip('fight', false, 'none'),
  Spell_Simple_Enter: clip('fight', false, 'none'),
  Spell_Simple_Idle_Loop: clip('fight', true, 'none'),
  Spell_Simple_Shoot: clip('fight', false, 'none'),
  Spell_Simple_Exit: clip('fight', false, 'none'),
  Hit_Chest: clip('react', false, 'carry'),
  Hit_Head: clip('react', false, 'carry'),
  Death01: clip('react', false, 'none'),
  Interact: clip('act', false, 'none'),
  PickUp_Table: clip('act', false, 'none'),
  Fixing_Kneeling: clip('act', false, 'none'),
  Push_Loop: clip('act', true, 'none'),
  Driving_Loop: clip('act', true, 'none'),
  Idle_Talking_Loop: clip('act', true, 'none'),
  Idle_Torch_Loop: clip('act', true, 'none'),
  Sitting_Enter: clip('act', false, 'none'),
  Sitting_Idle_Loop: clip('act', true, 'none'),
  Sitting_Talking_Loop: clip('act', true, 'none'),
  Sitting_Exit: clip('act', false, 'none'),
  Dance_Loop: clip('act', true, 'none'),
  ClimbUp_1m: clip('move', false, 'carry'),
  // Not in the pack: blended from our own poses (`dropPose`).
  Go_Prone: clip('move', false, 'aim'),
  Stand_Up: clip('move', false, 'aim'),
  Crawl: clip('move', true, 'aim'),
  // Onto one knee, for bracing: the pack's crouch hardly shows from above.
  Kneel: clip('move', false, 'aim'),
} satisfies Record<string, SoldierClip>;

export type SoldierClipId = keyof typeof SOLDIER_CLIPS;
export const SOLDIER_CLIP_IDS = Object.keys(SOLDIER_CLIPS) as SoldierClipId[];
/** Clips made here rather than taken from the pack. */
export const OWN_CLIPS: readonly SoldierClipId[] = ['Go_Prone', 'Stand_Up', 'Crawl', 'Kneel'];

/** Sprite sheet speeds to choose from, in frames per second. */
export const SHEET_FPS = [8, 12, 16, 24, 30] as const;
export type SheetFps = (typeof SHEET_FPS)[number];

/** When to sample a clip. A loop leaves out its last moment, which is its first one again. */
export function frameTimes(seconds: number, fps: number, loop: boolean): number[] {
  const count = Math.max(loop ? 1 : 2, Math.round(seconds * fps));
  return Array.from({ length: count }, (_, i) => (i / (loop ? count : count - 1)) * seconds);
}

export const SHEET_COLUMNS = 8;

/** Frame sizes a sheet may use: the smallest that holds the whole animation. */
export const SHEET_FRAME_SIZES = [128, 192, 256, 384] as const;

/** `reach`: how far, in px, anything gets from the center of the frame. */
export function sheetFrameSize(reach: number): number {
  return SHEET_FRAME_SIZES.find((size) => size / 2 >= reach) ?? SHEET_FRAME_SIZES.at(-1)!;
}
