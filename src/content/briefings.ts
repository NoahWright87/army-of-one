/**
 * The briefing before a mission from a real battle: a folder with a few pages, orders on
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
  brecourt: {
    name: 'map.brecourt.name',
    date: 'brief.brecourt.date',
    pages: [
      {
        title: 'brief.brecourt.1.title',
        lines: ['brief.brecourt.1.a', 'brief.brecourt.1.b'],
        pictures: [
          {
            kind: 'photo',
            file: 'eisenhower-101st.webp',
            caption: 'brief.brecourt.photo.jump',
            credit: 'US Army, Library of Congress',
            focus: '50% 25%',
          },
        ],
      },
      {
        title: 'brief.brecourt.2.title',
        lines: ['brief.brecourt.2.a', 'brief.brecourt.2.b', 'brief.brecourt.2.c'],
        pictures: [
          {
            kind: 'map',
            caption: 'brief.brecourt.map',
            rows: [4, 100],
            notes: [
              note('brief.note.gun4', 20, 32, 'left', 'goal'),
              note('brief.note.gun3', 27, 44, 'left', 'goal'),
              note('brief.note.gun2', 30, 52, 'left', 'goal'),
              note('brief.note.gun1', 27, 60, 'left', 'goal'),
              note('brief.note.mgs', 40, 22, 'right', 'danger'),
              note('brief.note.mgs', 52, 38, 'right', 'danger'),
              note('brief.note.landHere', 68, 56, 'right', 'ours'),
              note('brief.note.patrols', 36, 73, 'left', 'danger'),
              note('brief.note.landHere', 36, 86, 'right', 'ours'),
            ],
          },
        ],
      },
      {
        title: 'brief.brecourt.3.title',
        lines: ['brief.brecourt.3.a', 'brief.brecourt.3.b', 'brief.brecourt.3.c'],
        pictures: [{ kind: 'shot', file: 'brecourt-gun.webp', caption: 'brief.brecourt.shot' }],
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
