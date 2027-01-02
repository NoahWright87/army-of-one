/** Village buildings the Normandy missions share. Sizes in feet. */
import type { FloorPlan } from '../../gen/floorplan';

export const cottage: FloorPlan = {
  id: 'cottage',
  name: 'Norman cottage',
  source: 'Drawn for this map after the usual one-storey Norman longhouse; not a real building.',
  walls: [
    {
      from: [0, 0],
      to: [24, 0],
      openings: [
        ['window', 4, 4],
        ['door', 13, 4],
      ],
    },
    {
      from: [0, 18],
      to: [24, 18],
      openings: [
        ['door', 6, 4],
        ['window', 15, 4],
      ],
    },
    { from: [0, 0], to: [0, 18], openings: [['window', 7, 4]] },
    { from: [24, 0], to: [24, 18], openings: [['window', 7, 4]] },
  ],
  fixtures: [{ name: 'breakfast table', rect: [17, 9, 4, 4] }],
  roofs: [[0, 0, 24, 18]],
};

export const church: FloorPlan = {
  id: 'church',
  name: 'Church of Sainte-Marie-du-Mont',
  source: 'Drawn for this map: nave, tower to the west. Not the real plan.',
  walls: [
    { from: [0, 10], to: [26, 10], openings: [['door', 10.5, 5]] },
    { from: [0, 46], to: [26, 46], openings: [['window', 11, 4]] },
    {
      from: [0, 10],
      to: [0, 46],
      openings: [
        ['window', 5, 4],
        ['window', 25, 4],
      ],
    },
    {
      from: [26, 10],
      to: [26, 46],
      openings: [
        ['window', 5, 4],
        ['door', 15, 5],
        ['window', 27, 4],
      ],
    },
    // The tower, open to the nave.
    { from: [7, 0], to: [19, 0] },
    { from: [7, 0], to: [7, 10], openings: [['window', 3, 4]] },
    { from: [19, 0], to: [19, 10], openings: [['window', 3, 4]] },
  ],
  fixtures: [16, 21, 31, 36].flatMap((y) => [
    { name: 'church pew', rect: [3, y, 7, 2] as [number, number, number, number] },
    { name: 'church pew', rect: [15.5, y, 7, 2] as [number, number, number, number] },
  ]),
  roofs: [
    [0, 10, 26, 36],
    [7, 0, 12, 10],
  ],
};

export const manor: FloorPlan = {
  id: 'manor',
  name: 'Manor house',
  source: 'Drawn for the Brécourt Manor mission; not its real plan.',
  walls: [
    {
      from: [0, 0],
      to: [40, 0],
      openings: [
        ['window', 4, 4],
        ['door', 17, 5],
        ['window', 31, 4],
      ],
    },
    {
      from: [0, 20],
      to: [40, 20],
      openings: [
        ['window', 4, 4],
        ['window', 11, 4],
        ['door', 18, 5],
        ['window', 31, 4],
      ],
    },
    { from: [0, 0], to: [0, 20], openings: [['window', 8, 4]] },
    { from: [40, 0], to: [40, 20], openings: [['window', 8, 4]] },
    { from: [26, 0], to: [26, 20], openings: [['door', 8, 5]] },
  ],
  fixtures: [
    { name: 'dining table', rect: [6, 8, 7, 4] },
    { name: 'bed', rect: [33, 2, 5.25, 6] },
  ],
  roofs: [[0, 0, 40, 20]],
};
