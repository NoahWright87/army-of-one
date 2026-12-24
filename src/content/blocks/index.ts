/**
 * (PHASE13-b) Official blocks ([D88]): committed JSON, made in the block editor (Download JSON)
 * and added here. The `starter-*` blocks are PLACEHOLDERS written to exercise the generator;
 * the owner's blocks replace them.
 *
 * Houses, streets, the warehouse and the depot chunks come from `npm run gen:buildings` ([D248], [D249]).
 *
 * To add one: drop `<id>.json` in this folder and import it below.
 */
import { parseBlockObject, validateBlock, type BlockDef } from '../../gen/block';
import houseA from './house-a.json';
import houseB from './house-b.json';
import houseC from './house-c.json';
import houseCottage from './house-cottage.json';
import houseCottageHedged from './house-cottage-hedged.json';
import streetYard from './street-yard.json';
import streetPark from './street-park.json';
import streetTurn from './street-turn.json';
import streetTee from './street-tee.json';
import streetSide from './street-side.json';
import streetEnd from './street-end.json';
import streetEndHedged from './street-end-hedged.json';
import warehouse from './warehouse.json';
import depotRacks from './depot-racks.json';
import depotShop from './depot-shop.json';
import depotOffices from './depot-offices.json';
import depotEnd from './depot-end.json';
import depotCorner from './depot-corner.json';
import depotHub from './depot-hub.json';
import baseDepotRacks from './base-depot-racks.json';
import baseDepotShop from './base-depot-shop.json';
import baseDepotOffices from './base-depot-offices.json';
import baseDepotEnd from './base-depot-end.json';
import baseDepotCorner from './base-depot-corner.json';
import baseDepotHub from './base-depot-hub.json';
import starterBaseCorner from './starter-base-corner.json';
import starterBaseGate from './starter-base-gate.json';
import starterBaseHq from './starter-base-hq.json';
import starterBaseInner from './starter-base-inner.json';
import starterBaseRoad from './starter-base-road.json';
import starterBaseWall from './starter-base-wall.json';
import starterBaseYard from './starter-base-yard.json';
import starterCrossroads from './starter-crossroads.json';
import starterField from './starter-field.json';
import starterLakeCorner from './starter-lake-corner.json';
import starterLakeEdge from './starter-lake-edge.json';
import starterLakeInner from './starter-lake-inner.json';
import starterLake from './starter-lake.json';
import starterLanding from './starter-landing.json';
import starterRidgeBend from './starter-ridge-bend.json';
import starterRidgeEnd from './starter-ridge-end.json';
import starterRidgePass from './starter-ridge-pass.json';
import starterRidge from './starter-ridge.json';
import starterRiverBend from './starter-river-bend.json';
import starterRiverBridge from './starter-river-bridge.json';
import starterRiverMouth from './starter-river-mouth.json';
import starterRiver from './starter-river.json';
import starterRoadBend from './starter-road-bend.json';
import starterRoadTee from './starter-road-tee.json';
import starterRoad from './starter-road.json';

const RAW: readonly unknown[] = [
  starterBaseCorner,
  starterBaseGate,
  starterBaseHq,
  starterBaseInner,
  starterBaseRoad,
  starterBaseWall,
  starterBaseYard,
  starterCrossroads,
  starterField,
  starterLakeCorner,
  starterLakeEdge,
  starterLakeInner,
  starterLake,
  starterLanding,
  starterRidgeBend,
  starterRidgeEnd,
  starterRidgePass,
  starterRidge,
  starterRiverBend,
  starterRiverBridge,
  starterRiverMouth,
  starterRiver,
  starterRoadBend,
  starterRoadTee,
  starterRoad,
  houseA,
  houseB,
  houseC,
  houseCottage,
  houseCottageHedged,
  streetYard,
  streetPark,
  streetTurn,
  streetTee,
  streetSide,
  streetEnd,
  streetEndHedged,
  warehouse,
  depotRacks,
  depotShop,
  depotOffices,
  depotEnd,
  depotCorner,
  depotHub,
  baseDepotRacks,
  baseDepotShop,
  baseDepotOffices,
  baseDepotEnd,
  baseDepotCorner,
  baseDepotHub,
];

/** Every official block, checked. A broken one throws at load (tests catch it first). */
export const OFFICIAL_BLOCKS: readonly BlockDef[] = RAW.map((raw) => {
  const res = parseBlockObject(raw);
  if (!res.ok) throw new Error(`official block: ${res.key}`);
  const problems = validateBlock(res.block);
  if (problems.length) {
    throw new Error(`official block ${res.block.id}: ${problems.map((p) => p.key).join(', ')}`);
  }
  return res.block;
});
