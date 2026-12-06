/**
 * The land each district sits on (DECISIONS I-85): relief, colours and vegetation of the 3D
 * world. The template says where the town, the woods, the rock and the water are; the landform
 * says how that ground rises, what grows on it and what lies beyond the edge of the map, so no
 * two districts look like the same board with other houses on it.
 */
export interface Landform {
  /** Gentle swell of the town floor (cells of height). */
  floor: number;
  /** Height of the mountains (template 'R'), and how rugged their tops are. */
  mountain: number;
  rugged: number;
  /** Height of the wooded hills (template 'f'). */
  hills: number;
  /** Hills and ranges around the map, framing the horizon (0 = open plain or sea). */
  outskirts: number;
  /** Share of the outskirts covered by woods (0–1). */
  woods: number;
  /** Mountain tops above this height get snow (Infinity = never). */
  snowLine: number;
  /** Sea districts: depth of the open water beyond the shore. */
  sea: boolean;
  /** Trees of the woods, from the scatter sets (catalog SCATTER). */
  trees: ('pines' | 'broadleaf' | 'autumn' | 'palms')[];
  /** Fields of grain in the outskirts. */
  fields: number;
  palette: {
    grass: string;
    grassDry: string;
    dirt: string;
    path: string;
    plaza: string;
    rock: string;
    rockDark: string;
    sand: string;
    water: string;
    crops: string;
    /** The tint of the sky and the fog at midday. */
    sky: string;
  };
}

const BASE: Landform = {
  floor: 0.22,
  mountain: 5,
  rugged: 1.6,
  hills: 1.6,
  outskirts: 4,
  woods: 0.5,
  snowLine: Infinity,
  sea: false,
  trees: ['broadleaf', 'pines'],
  fields: 0,
  palette: {
    grass: '#6E9A48',
    grassDry: '#94A456',
    dirt: '#8E7653',
    path: '#B09A74',
    plaza: '#A39B8C',
    rock: '#8A857C',
    rockDark: '#5C5852',
    sand: '#D8C79A',
    water: '#3E7C8C',
    crops: '#8E7A3E',
    sky: '#BFD3DF',
  },
};

const land = (
  over: Partial<Omit<Landform, 'palette'>>,
  palette: Partial<Landform['palette']> = {},
): Landform => ({
  ...BASE,
  ...over,
  palette: { ...BASE.palette, ...palette },
});

export const LANDFORMS: Record<string, Landform> = {
  // Coal: a narrow valley under black cliffs, pine woods, a grey sky of soot.
  d12: land(
    {
      floor: 0.18,
      mountain: 6.5,
      rugged: 2.2,
      hills: 1.8,
      outskirts: 7,
      woods: 0.75,
      snowLine: 9,
      trees: ['pines'],
    },
    {
      grass: '#5F8248',
      grassDry: '#7D8A4E',
      dirt: '#6B5A48',
      path: '#8C7D68',
      plaza: '#8E8A82',
      rock: '#6E6A66',
      rockDark: '#3B3936',
      water: '#3C5E66',
      sky: '#AEB8BE',
    },
  ),
  // Agriculture: wide warm farmland, orchards, low hills far away.
  d11: land(
    {
      floor: 0.3,
      mountain: 3,
      hills: 1.2,
      outskirts: 2.2,
      woods: 0.25,
      fields: 0.6,
      trees: ['broadleaf'],
    },
    { grass: '#86A548', grassDry: '#B5AD5A', dirt: '#9B7A4E', crops: '#A08A3E', sky: '#CFDDE2' },
  ),
  // Fishing: a bright coast, sand, the open sea to the west and cliffs to the north.
  d4: land(
    {
      floor: 0.25,
      mountain: 4,
      rugged: 1.2,
      hills: 1.2,
      outskirts: 3,
      woods: 0.35,
      sea: true,
      trees: ['palms', 'broadleaf'],
    },
    {
      grass: '#79A853',
      grassDry: '#A9B567',
      sand: '#E6D6A4',
      water: '#2F8FA6',
      path: '#C9B58A',
      sky: '#C9E2EC',
    },
  ),
  // Lumber: deep rolling woods, autumn colours, mountains behind.
  d7: land(
    {
      floor: 0.35,
      mountain: 5.5,
      hills: 2.6,
      outskirts: 6,
      woods: 0.9,
      trees: ['pines', 'autumn', 'broadleaf'],
    },
    { grass: '#5E8A40', grassDry: '#8E8A45', dirt: '#7B5C3E', water: '#3D6E74', sky: '#C2D0D4' },
  ),
  // Masonry: a town hemmed in by tall grey mountains with snow on top.
  d2: land(
    {
      floor: 0.2,
      mountain: 8,
      rugged: 2.6,
      hills: 1.4,
      outskirts: 9,
      woods: 0.35,
      snowLine: 7.5,
      trees: ['pines'],
    },
    { grass: '#6C9250', rock: '#9A968E', rockDark: '#66625C', plaza: '#B3AEA4', sky: '#C6D3DC' },
  ),
  // Luxury: manicured green lawns, white stone, gentle hills and a far snowy range.
  d1: land(
    {
      floor: 0.15,
      mountain: 4.5,
      rugged: 1,
      hills: 1.2,
      outskirts: 6,
      woods: 0.3,
      snowLine: 6,
      trees: ['broadleaf'],
    },
    {
      grass: '#6FB04E',
      grassDry: '#8CBF5E',
      path: '#D8D0BE',
      plaza: '#DCD6CA',
      rock: '#C9C3B6',
      rockDark: '#8E887C',
      sky: '#D2E6F0',
    },
  ),
  // Technology: a flat town by a river, workshops, a hazy horizon.
  d3: land(
    { floor: 0.1, mountain: 3, hills: 0.8, outskirts: 1.5, woods: 0.2, trees: ['broadleaf'] },
    { grass: '#6F8F58', dirt: '#7E7466', path: '#9C968C', plaza: '#9E9A94', sky: '#C4CCD2' },
  ),
  // Power: hills around a reservoir, pylons of rock.
  d5: land(
    { floor: 0.25, mountain: 5, hills: 2, outskirts: 5, woods: 0.4, trees: ['pines', 'broadleaf'] },
    { grass: '#678F4C', water: '#356E86', sky: '#BCCAD4' },
  ),
  // Transportation: open plains criss-crossed by rails.
  d6: land(
    {
      floor: 0.12,
      mountain: 3,
      hills: 1,
      outskirts: 1.8,
      woods: 0.25,
      fields: 0.2,
      trees: ['broadleaf'],
    },
    { grass: '#7A9A52', grassDry: '#A3A25E', sky: '#CAD6DC' },
  ),
  // Textiles: grey mills on low ground, a smoky sky.
  d8: land(
    { floor: 0.1, mountain: 2.5, hills: 0.8, outskirts: 1.6, woods: 0.2, trees: ['broadleaf'] },
    { grass: '#6E8656', dirt: '#77695A', plaza: '#8F8B86', sky: '#B5BBC0' },
  ),
  // Grain: golden plains to the horizon, almost no trees.
  d9: land(
    {
      floor: 0.2,
      mountain: 2.5,
      hills: 0.9,
      outskirts: 1.2,
      woods: 0.1,
      fields: 0.85,
      trees: ['broadleaf'],
    },
    { grass: '#9AAE52', grassDry: '#C9B866', crops: '#C2A24A', dirt: '#9E8458', sky: '#D6E2E6' },
  ),
  // Livestock: rolling green pastures and hedges.
  d10: land(
    {
      floor: 0.45,
      mountain: 3,
      hills: 2.2,
      outskirts: 3.5,
      woods: 0.3,
      fields: 0.15,
      trees: ['broadleaf', 'autumn'],
    },
    { grass: '#74AA4A', grassDry: '#98B65A', sky: '#CCE0E8' },
  ),
};

export function landformOf(districtId: string): Landform {
  return LANDFORMS[districtId] ?? BASE;
}
