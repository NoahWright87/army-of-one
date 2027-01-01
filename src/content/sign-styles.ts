/**
 * Signpost kinds: what the sign looks like in the world, and the frame its text opens in. A sign
 * uses its kind's frame unless it names another (`SignDef.frame`). Add a kind by adding a post
 * image and a 9-slice frame image to the asset manifest and an entry here.
 *
 * Plain data only.
 */
import type { ImageKey } from './assets';

export interface FrameStyle {
  /** 9-slice image; `slice` px corners stay unstretched. */
  image: ImageKey;
  slice: number;
  /** Text inset from the frame's edge (px). */
  padX: number;
  padY: number;
  /** Text colour, and its outline (null: no outline, e.g. ink on paper). */
  ink: string;
  outline: string | null;
}

export const FRAME_STYLES = {
  plain: {
    image: 'frame_plain',
    slice: 24,
    padX: 16,
    padY: 12,
    ink: '#ffffff',
    outline: '#000000',
  },
  wood: { image: 'frame_wood', slice: 24, padX: 20, padY: 16, ink: '#fff3d6', outline: '#2a1a0c' },
  clipboard: {
    image: 'frame_clipboard',
    slice: 24,
    padX: 18,
    padY: 16,
    ink: '#1d232b',
    outline: null,
  },
  plate: {
    image: 'frame_plate',
    slice: 24,
    padX: 18,
    padY: 14,
    ink: '#efe6c8',
    outline: '#1d2212',
  },
} as const satisfies Record<string, FrameStyle>;

export type FrameId = keyof typeof FRAME_STYLES;

export interface SignKind {
  /** The object in the world. */
  post: ImageKey;
  /** Its frame when read. */
  frame: FrameId;
}

export const SIGN_KINDS = {
  plain: { post: 'sign_post_plain', frame: 'plain' },
  wood: { post: 'sign_post_wood', frame: 'wood' },
  clipboard: { post: 'sign_clipboard', frame: 'clipboard' },
  plate: { post: 'sign_plate', frame: 'plate' },
  // HQ furniture you read like a sign.
  mapTable: { post: 'sign_map_table', frame: 'wood' },
  tv: { post: 'sign_tv', frame: 'plain' },
  trophy: { post: 'sign_trophy', frame: 'wood' },
  guns: { post: 'sign_gun_table', frame: 'plate' },
  // HQ stations.
  campaignTable: { post: 'campaign_table', frame: 'wood' },
  missionTable: { post: 'mission_table', frame: 'plate' },
  projector: { post: 'projector', frame: 'plain' },
  recordsDesk: { post: 'records_desk', frame: 'clipboard' },
  statsDesk: { post: 'stats_desk', frame: 'clipboard' },
  labTerminal: { post: 'lab_terminal', frame: 'plain' },
  armory: { post: 'armory_rack', frame: 'plain' },
  flagStand: { post: 'flag_stand', frame: 'plain' },
  comms: { post: 'comms_desk', frame: 'plain' },
  editorTable: { post: 'editor_table', frame: 'wood' },
  weaponBench: { post: 'weapon_bench', frame: 'plate' },
  arenaTable: { post: 'arena_table', frame: 'wood' },
  mannequin: { post: 'mannequin', frame: 'plain' },
} as const satisfies Record<string, SignKind>;

export type SignKindId = keyof typeof SIGN_KINDS;

/** The posts the map editor lets you write on. */
export const SIGNPOSTS = ['wood', 'plain', 'plate', 'clipboard'] as const satisfies SignKindId[];

/** The signpost this picture is, if it is one. */
export const signpostOf = (image: ImageKey): (typeof SIGNPOSTS)[number] | undefined =>
  SIGNPOSTS.find((k) => SIGN_KINDS[k].post === image);

export const isFrameId = (v: unknown): v is FrameId =>
  typeof v === 'string' && Object.hasOwn(FRAME_STYLES, v);

/** A readable sign placed in the world. */
export type SignDef = SignPlace &
  (
    | {
        /** strings.ts key of its text (speech markup works: colours, sizes, effects). */
        textKey: string;
        text?: undefined;
      }
    /** Or the text itself, written in the map editor. */
    | { text: string; textKey?: undefined }
  );

interface SignPlace {
  id: string;
  x: number;
  y: number;
  kind: SignKindId;
  /** A different frame than the kind's. */
  frame?: FrameId;
  /** World width of the object (default 30): a big table is much wider than a post. */
  size?: number;
  /** Read from this far (world units) instead of `tuning.sign.readRadius` (big objects). */
  radius?: number;
  /** The map's scenery already shows the post: only its frame is drawn. */
  inScenery?: true;
}
