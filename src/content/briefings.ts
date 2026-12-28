/**
 * ([D268]) The briefing before a mission from a real battle: a folder with a few pages, orders on
 * the left, pictures on the right. All words are in strings.ts. A mission with an entry here gets
 * one; nothing else to wire.
 *
 * Pictures live in `assets/briefing/<file>`. A photo needs a source and a licence that lets us use
 * it commercially: put both in credits.ts. Maps are drawn from the mission
 * itself, so they can't go out of date; enemies are never drawn, only what intelligence suspects.
 */
import type { StringKey } from './strings';

/** `photo`: a real one. `shot`: a picture of the game. */
export interface BriefingImage {
  kind: 'photo' | 'shot';
  /** In `assets/briefing/`. */
  file: string;
  caption: StringKey;
  /** Photos: who to credit, printed in the corner. Also goes in credits.ts. */
  credit?: string;
  /** Which part to keep when it's cropped (CSS `object-position`). */
  focus?: string;
}

export interface BriefingNote {
  text: StringKey;
  /** What it points at, in tiles. */
  at: readonly [number, number];
  /** Which edge of the map the words sit at. */
  side: 'left' | 'right';
  /** `goal`: ours to take. `danger`: red. `ours`: where we come in. */
  tone: 'goal' | 'danger' | 'ours';
}

export interface BriefingMap {
  kind: 'map';
  caption: StringKey;
  /** The rows of the mission to show (tiles). */
  rows: readonly [number, number];
  notes: readonly BriefingNote[];
}

export type BriefingPicture = BriefingImage | BriefingMap;

export interface BriefingPage {
  title: StringKey;
  /** A few short orders: they are read at a glance or not at all. */
  lines: readonly StringKey[];
  pictures: readonly BriefingPicture[];
}

export interface BriefingDef {
  /** On the folder's tab. */
  name: StringKey;
  /** Stamped under it. */
  date: StringKey;
  pages: readonly BriefingPage[];
}

const note = (
  text: StringKey,
  col: number,
  row: number,
  side: BriefingNote['side'],
  tone: BriefingNote['tone'],
): BriefingNote => ({ text, at: [col, row], side, tone });

export const BRIEFINGS: Readonly<Record<string, BriefingDef>> = {
  omaha: {
    name: 'map.omaha.name',
    date: 'brief.omaha.date',
    pages: [
      {
        title: 'brief.omaha.1.title',
        lines: ['brief.omaha.1.a', 'brief.omaha.1.b', 'brief.omaha.1.c'],
        pictures: [
          {
            kind: 'photo',
            file: 'omaha-landing.webp',
            caption: 'brief.omaha.photo.landing',
            credit: 'US Coast Guard, US Army Center of Military History',
            focus: '40% 80%',
          },
        ],
      },
      {
        title: 'brief.omaha.2.title',
        lines: ['brief.omaha.2.a', 'brief.omaha.2.b', 'brief.omaha.2.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.omaha.map.beach',
            rows: [76, 150],
            notes: [
              note('brief.note.smoke', 35, 94, 'left', 'ours'),
              note('brief.note.88', 5, 114, 'left', 'goal'),
              note('brief.note.88', 95, 114, 'right', 'goal'),
              note('brief.note.mgs', 35, 118, 'left', 'danger'),
              note('brief.note.mines', 58, 100, 'right', 'danger'),
              note('spawn.omaha.white', 37, 139, 'left', 'ours'),
              note('spawn.omaha.green', 66, 139, 'right', 'ours'),
            ],
          },
        ],
      },
      {
        title: 'brief.omaha.3.title',
        lines: ['brief.omaha.3.a', 'brief.omaha.3.b'],
        pictures: [{ kind: 'shot', file: 'omaha-wire.webp', caption: 'brief.omaha.shot' }],
      },
      {
        title: 'brief.omaha.4.title',
        lines: ['brief.omaha.4.a', 'brief.omaha.4.b'],
        pictures: [
          {
            kind: 'photo',
            file: 'omaha-pillbox.webp',
            caption: 'brief.omaha.photo.pillbox',
            credit: 'US Army Center of Military History',
            focus: '40% 40%',
          },
        ],
      },
      {
        title: 'brief.omaha.5.title',
        lines: ['brief.omaha.5.a', 'brief.omaha.5.b', 'brief.omaha.5.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.omaha.map.inland',
            rows: [10, 118],
            notes: [
              note('capture.omaha.village', 76, 31, 'right', 'goal'),
              note('brief.note.patrols', 60, 58, 'left', 'danger'),
              note('brief.note.howitzer', 62, 80, 'right', 'goal'),
              note('brief.note.roadOut', 78, 93, 'right', 'goal'),
              note('capture.omaha.crest', 36, 79, 'left', 'ours'),
            ],
          },
        ],
      },
    ],
  },
  normandy: {
    name: 'map.normandy.name',
    date: 'brief.normandy.date',
    pages: [
      {
        title: 'brief.normandy.1.title',
        lines: ['brief.normandy.1.a', 'brief.normandy.1.b', 'brief.normandy.1.c'],
        pictures: [
          {
            kind: 'photo',
            file: 'utah-sea-wall.webp',
            caption: 'brief.normandy.photo.wall',
            credit: 'US Army, US National Archives (SC 190062)',
            focus: '60% 40%',
          },
        ],
      },
      {
        title: 'brief.normandy.2.title',
        lines: ['brief.normandy.2.a', 'brief.normandy.2.b', 'brief.normandy.2.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.normandy.map.beach',
            rows: [130, 248],
            notes: [
              note('brief.note.exit2', 39, 138, 'right', 'goal'),
              note('brief.note.flooded', 70, 168, 'right', 'danger'),
              note('brief.note.flak', 27, 201, 'left', 'goal'),
              note('brief.note.mortars', 70, 208, 'right', 'danger'),
              note('brief.note.mgs', 47, 214, 'left', 'danger'),
              note('brief.note.mines', 60, 226, 'right', 'danger'),
              note('brief.note.landHere', 30, 238, 'left', 'ours'),
            ],
          },
        ],
      },
      {
        title: 'brief.normandy.3.title',
        lines: ['brief.normandy.3.a', 'brief.normandy.3.b'],
        pictures: [{ kind: 'shot', file: 'normandy-wall.webp', caption: 'brief.normandy.shot' }],
      },
      {
        title: 'brief.normandy.4.title',
        lines: ['brief.normandy.4.a', 'brief.normandy.4.b'],
        pictures: [
          {
            kind: 'photo',
            file: 'eisenhower-101st.webp',
            caption: 'brief.normandy.photo.jump',
            credit: 'US Army, Library of Congress',
            focus: '50% 25%',
          },
        ],
      },
      {
        title: 'brief.normandy.5.title',
        lines: ['brief.normandy.5.a', 'brief.normandy.5.b', 'brief.normandy.5.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.normandy.map.inland',
            rows: [4, 146],
            notes: [
              note('brief.note.drop', 50, 24, 'right', 'ours'),
              note('brief.note.patrols', 26, 66, 'left', 'danger'),
              note('brief.note.sainteMarie', 26, 90, 'left', 'goal'),
              note('brief.note.howitzers', 72, 98, 'right', 'goal'),
              note('brief.note.exit2', 39, 138, 'right', 'goal'),
            ],
          },
        ],
      },
    ],
  },
  pegasus: {
    name: 'map.pegasus.name',
    date: 'brief.pegasus.date',
    pages: [
      {
        title: 'brief.pegasus.1.title',
        lines: ['brief.pegasus.1.a', 'brief.pegasus.1.b', 'brief.pegasus.1.c'],
        pictures: [
          {
            kind: 'photo',
            file: 'pegasus-bridge.webp',
            caption: 'brief.pegasus.photo.bridge',
            credit: 'British Army, Imperial War Museums (B 5288)',
            focus: '50% 38%',
          },
        ],
      },
      {
        title: 'brief.pegasus.2.title',
        lines: ['brief.pegasus.2.a', 'brief.pegasus.2.b'],
        pictures: [
          {
            kind: 'photo',
            file: 'horsa-glider.webp',
            caption: 'brief.pegasus.photo.glider',
            credit: 'British Army, Imperial War Museums (B 7035)',
            focus: '55% 70%',
          },
        ],
      },
      {
        title: 'brief.pegasus.3.title',
        lines: ['brief.pegasus.3.a', 'brief.pegasus.3.b', 'brief.pegasus.3.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.pegasus.map',
            rows: [4, 126],
            notes: [
              note('brief.note.tanks', 32, 10, 'right', 'danger'),
              note('brief.note.sniper', 13, 24, 'left', 'danger'),
              note('brief.note.cafe', 32, 46, 'right', 'ours'),
              note('brief.note.mgs', 26, 53, 'left', 'danger'),
              note('brief.note.bridge', 32, 59, 'right', 'goal'),
              note('brief.note.pillbox', 42, 67, 'right', 'danger'),
              note('brief.note.landHere', 22, 81, 'left', 'ours'),
              note('brief.note.landHere', 43, 88, 'right', 'ours'),
              note('brief.note.riverBridge', 32, 112, 'left', 'goal'),
              note('brief.note.mgs', 40, 117, 'right', 'danger'),
            ],
          },
        ],
      },
      {
        title: 'brief.pegasus.4.title',
        lines: ['brief.pegasus.4.a', 'brief.pegasus.4.b', 'brief.pegasus.4.c'],
        pictures: [{ kind: 'shot', file: 'pegasus-tanks.webp', caption: 'brief.pegasus.shot' }],
      },
    ],
  },
};
