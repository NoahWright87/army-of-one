/**
 * Floor plans traced from real buildings, in feet (`src/gen/floorplan.ts`). To add one: trace its
 * walls, openings and furniture into `<id>.json` and list it here. Don't commit the drawings:
 * they belong to whoever drew them.
 */
import type { FloorPlan } from '../../gen/floorplan';
import houseA from './house-a.json';
import houseB from './house-b.json';
import houseC from './house-c.json';
import warehouse from './warehouse.json';

export const HOUSE_A = houseA as unknown as FloorPlan;
export const HOUSE_B = houseB as unknown as FloorPlan;
export const HOUSE_C = houseC as unknown as FloorPlan;
export const WAREHOUSE = warehouse as unknown as FloorPlan;
