/** Draw order (higher = on top). The live soldier always draws above every other unit. */
export const DEPTH = {
  ground: 0,
  groundScar: 0.85,
  water: 1,
  groundTrack: 1.4,
  walls: 2,
  spawnMarkers: 3,
  decals: 10,
  boats: 10.5, // gunboats, under their crews, the dead too
  corpses: 11,
  bridges: 12,
  gates: 14,
  levers: 15,
  mines: 16,
  objectives: 18,
  vehicles: 20,
  turrets: 22,
  overlays: 25, // ranges, telegraphs, lever links
  arrivals: 26, // boats and trucks bringing reinforcements in (above the ground and rings, under soldiers)
  static: 30,
  echoes: 31,
  interrupted: 32,
  liveMarker: 39,
  live: 40,
  shield: 41,
  icons: 45,
  labels: 46,
  effects: 50,
  tracers: 55,
  hpBars: 60,
  fog: 62, // the fog of war: over everything on the field, under words and the reticle
  forecast: 62.5, // where echoes go next
  ripples: 63, // sounds in the fog
  signs: 64, // signposts' read ring and open frames
  speech: 66, // words over soldiers' heads
  prompts: 70,
  roofs: 71, // buildings' roofs, cut open where we see in
  reticle: 80,
} as const;
