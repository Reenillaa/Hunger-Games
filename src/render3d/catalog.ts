import type { PropKind, StructureKind } from '../core/index.ts';

/**
 * What every structure and prop looks like in 3D (DECISIONS I-84): Kenney kits (CC0, one
 * low-poly family) placed piece by piece. A port of tools/art/render_district_assets.py, so the
 * 3D town keeps the identity the sprites had.
 *
 * Units are cells: x along the grid's x, z along the grid's y, y up. Offsets are from the
 * footprint's centre. `h` scales a piece to a height, `span` to a footprint width.
 */
export interface Grade {
  /** Hue shift in turns (−0.5…0.5). */
  hue: number;
  sat: number;
  val: number;
}

export interface Piece {
  m: string;
  x?: number;
  y?: number;
  z?: number;
  h?: number;
  span?: number;
  /** Degrees around the vertical axis. */
  rot?: number;
  /** Flat-colour materials whose name contains a key take its colour (nature kit). */
  swaps?: Record<string, string>;
  grade?: Grade;
}

export type ModelKind = 'building' | 'tree' | 'rock' | 'prop';

export interface ModelDef {
  pieces: Piece[];
  kind: ModelKind;
}

export const MODEL_BASE = 'assets/models3d';

const N = 'nature';
const TOWN = 'town';
const SURV = 'survival';
const GRAVE = 'graveyard';
const TRAIN = 'train';
const SHOP = 'shop';
const SUB = 'suburban';
const IND = 'industrial';
const COM = 'commercial';
export const CHAR = 'characters';

/** Kit pieces look candy-bright: weathered, as in a mining town. */
export const MUTED: Grade = { hue: 0.02, sat: 0.9, val: 0.86 };
const NATURE: Grade = { hue: 0, sat: 1.05, val: 1 };
export const ROCK_SWAPS = { dirt: '#8C8880', grass: '#5E9440' };
const COAL = { dirt: '#2F2C2A', grass: '#3B3735' };

const one = (
  m: string,
  h: number,
  kind: ModelKind = 'prop',
  extra: Partial<Piece> = {},
): ModelDef => ({
  pieces: [{ m, h, grade: m.startsWith(N) ? NATURE : MUTED, ...extra }],
  kind,
});

const p = (m: string, x: number, z: number, y = 0, extra: Partial<Piece> = {}): Piece => ({
  m,
  x,
  z,
  y,
  grade: m.startsWith(N) ? NATURE : MUTED,
  ...extra,
});

/** Props (the template's scenery and what the town adds). */
export const PROPS: Partial<Record<PropKind | 'k_tunnel', ModelDef>> = {
  k_oak: one(`${N}/tree_oak`, 2.2, 'tree'),
  k_tree: one(`${N}/tree_default`, 2.0, 'tree'),
  k_tree_fat: one(`${N}/tree_fat`, 1.9, 'tree'),
  k_tree_detailed: one(`${N}/tree_detailed`, 2.1, 'tree'),
  k_tree_fall: one(`${N}/tree_oak_fall`, 2.1, 'tree'),
  k_pine_round: one(`${N}/tree_pineRoundA`, 2.3, 'tree'),
  k_pine_tall: one(`${N}/tree_pineTallA_detailed`, 2.7, 'tree'),
  k_pine_small: one(`${N}/tree_pineSmallA`, 1.4, 'tree'),
  k_palm: one(`${N}/tree_palmTall`, 2.6, 'tree'),
  k_bush: one(`${N}/plant_bush`, 0.55),
  k_bush_large: one(`${N}/plant_bushLarge`, 0.8),
  k_bush_detailed: one(`${N}/plant_bushDetailed`, 0.7),
  k_flowers_red: one(`${N}/flower_redA`, 0.45),
  k_flowers_yellow: one(`${N}/flower_yellowB`, 0.45),
  k_flowers_purple: one(`${N}/flower_purpleC`, 0.45),
  k_grass: one(`${N}/grass_large`, 0.35),
  k_mushrooms: one(`${N}/mushroom_redGroup`, 0.3),
  k_stump: one(`${N}/stump_roundDetailed`, 0.35),
  k_log_stack: one(`${N}/log_stackLarge`, 0.6),
  k_rock_large: one(`${N}/rock_largeA`, 0.6, 'rock', { swaps: ROCK_SWAPS }),
  k_rock_small: one(`${N}/rock_smallC`, 0.3, 'rock', { swaps: ROCK_SWAPS }),
  k_rock_tall: one(`${N}/rock_tallB`, 0.9, 'rock', { swaps: ROCK_SWAPS }),
  k_tunnel: one(`${N}/cliff_blockCave_rock`, 2.2, 'rock', {
    rot: 180,
    swaps: { dirt: '#736D65', grass: '#558A3B' },
  }),
  k_corn: one(`${N}/crops_cornStageD`, 0.9),
  k_wheat: one(`${N}/crops_wheatStageB`, 0.6),
  k_pumpkin: one(`${N}/crop_pumpkin`, 0.35),
  k_lily: one(`${N}/lily_large`, 0.08),
  k_campfire: one(`${N}/campfire_stones`, 0.4),
  k_tent: one(`${N}/tent_detailedOpen`, 1.1),
  k_canoe: one(`${N}/canoe`, 0.35),
  k_cart: one(`${TOWN}/cart`, 0.9),
  k_stall_red: one(`${TOWN}/stall-red`, 1.3),
  k_stall_green: one(`${TOWN}/stall-green`, 1.3),
  k_lantern: one(`${TOWN}/lantern`, 1.3),
  k_fountain: one(`${TOWN}/fountain-round`, 0.9),
  k_hedge: one(`${TOWN}/hedge`, 0.6),
  k_banner: one(`${TOWN}/banner-red`, 1.6),
  k_tree_crooked: one(`${TOWN}/tree-high-crooked`, 2.6, 'tree'),
  k_barrel: one(`${SURV}/barrel`, 0.45),
  k_crates: one(`${SURV}/box-large`, 0.45),
  k_bucket: one(`${SURV}/bucket`, 0.22),
  k_workbench: one(`${SURV}/workbench`, 0.6),
  k_wood_pile: one(`${SURV}/resource-wood`, 0.4),
  k_signpost: one(`${SURV}/signpost`, 1.0),
  k_bench: one(`${GRAVE}/bench`, 0.5),
  k_hay: one(`${GRAVE}/hay-bale`, 0.45),
  k_fire_basket: one(`${GRAVE}/fire-basket`, 0.8),
  k_lightpost: one(`${GRAVE}/lightpost-single`, 1.5),
  k_market_fruit: one(`${SHOP}/display-fruit`, 0.7),
  k_market_bread: one(`${SHOP}/display-bread`, 0.7),
  k_market_flowers: one(`${SHOP}/display-flowers`, 0.7),
  k_gravestone: one(`${GRAVE}/gravestone-cross`, 0.6),
  k_grave: {
    kind: 'prop',
    pieces: [
      p(`${GRAVE}/grave-border`, 0, 0, 0, { span: 0.75, rot: 90 }),
      p(`${GRAVE}/gravestone-round`, -0.33, 0, 0, { h: 0.45, rot: 90 }),
    ],
  },
  k_candles: one(`${GRAVE}/candle-multiple`, 0.3),
  // The older scenery kinds, in the same family.
  pine_a: one(`${N}/tree_pineTallB_detailed`, 2.5, 'tree'),
  pine_b: one(`${N}/tree_pineRoundC`, 2.1, 'tree'),
  pine_c: one(`${N}/tree_pineSmallB`, 1.5, 'tree'),
  dead_tree: one(`${N}/tree_thin_fall`, 1.8, 'tree'),
  rock_a: one(`${N}/rock_largeC`, 0.6, 'rock', { swaps: ROCK_SWAPS }),
  rock_b: one(`${N}/rock_tallC`, 0.8, 'rock', { swaps: ROCK_SWAPS }),
  rock_c: one(`${N}/rock_smallE`, 0.3, 'rock', { swaps: ROCK_SWAPS }),
  oak_a: one(`${N}/tree_oak`, 2.1, 'tree'),
  oak_b: one(`${N}/tree_fat`, 1.9, 'tree'),
  birch: one(`${N}/tree_thin`, 2.2, 'tree'),
  fruit_tree: one(`${N}/tree_small`, 1.5, 'tree'),
  boat: one(`${N}/canoe`, 0.35),
  hanging_tree: one(`${TOWN}/tree-high-crooked`, 2.8, 'tree'),
  lamp: one(`${TOWN}/lantern`, 1.4),
  poster_a: one(`${SURV}/signpost-single`, 0.9),
  poster_b: one(`${SURV}/signpost-single`, 0.9),
  coal_heap: {
    kind: 'prop',
    pieces: [
      p(`${N}/rock_smallA`, -0.12, -0.05, 0, { h: 0.3, swaps: COAL }),
      p(`${N}/rock_smallC`, 0.15, 0.1, 0, { h: 0.25, swaps: COAL }),
      p(`${N}/rock_smallB`, 0.05, -0.2, 0, { h: 0.2, swaps: COAL }),
    ],
  },
  supplies: {
    kind: 'prop',
    pieces: [
      p(`${SURV}/box-large`, -0.1, -0.1, 0, { span: 0.45 }),
      p(`${SURV}/barrel`, 0.22, 0.15, 0, { h: 0.45 }),
    ],
  },
};

/** Working buildings shared by every district (pieces from the kits). */
const SHARED: Partial<Record<StructureKind, ModelDef>> = {
  mine_headframe: {
    kind: 'building',
    pieces: [
      p(`${SURV}/structure`, 0.45, -0.35, 0, { span: 1.3 }),
      p(`${SURV}/structure`, 0.45, -0.35, 1.25, { span: 1.1 }),
      p(`${TOWN}/wheel`, 0.45, -0.35, 2.3, { h: 0.9, rot: 45 }),
      p(`${SURV}/structure-roof`, -0.75, -0.8, 0, { span: 1.2 }),
      p(`${IND}/chimney-medium`, -1.05, -1.05, 0, { h: 2.0 }),
      p(`${TRAIN}/track-single`, 0.2, 0.9, 0, { span: 1.0 }),
      p(`${TRAIN}/train-carriage-coal`, 0.2, 0.9, 0.08, { span: 0.9 }),
      p(`${N}/rock_smallA`, -0.85, 0.6, 0, { h: 0.25, swaps: COAL }),
      p(`${N}/rock_smallC`, -1.05, 0.2, 0, { h: 0.2, swaps: COAL }),
      p(`${N}/rock_smallB`, 1.05, 0.7, 0, { h: 0.22, swaps: COAL }),
    ],
  },
  garden: {
    kind: 'building',
    pieces: [
      ...[-0.5, 0.5].flatMap((x) =>
        [-0.5, 0.5].map((z) => p(`${N}/crops_dirtDoubleRow`, x, z, 0, { span: 0.95 })),
      ),
      ...(
        [
          [-0.5, -0.5, 'crops_leafsStageB', 0.4],
          [0.5, 0.5, 'crops_leafsStageB', 0.4],
          [0.5, -0.5, 'crops_cornStageB', 0.65],
          [-0.5, 0.5, 'crop_carrot', 0.3],
        ] as const
      ).flatMap(([x, z, crop, h]) =>
        [-0.22, 0.22].map((dx) => p(`${N}/${crop}`, x + dx, z, 0.05, { h })),
      ),
      ...(
        [
          [-0.5, 1.0, 0],
          [0.5, 1.0, 0],
          [1.0, 0.5, 90],
          [1.0, -0.5, 90],
        ] as const
      ).map(([x, z, rot]) => p(`${N}/fence_simple`, x, z, 0, { span: 1.0, rot })),
    ],
  },
  lumber_camp: {
    kind: 'building',
    pieces: [
      p(`${SURV}/structure-roof`, -0.4, -0.4, 0, { span: 1.3 }),
      p(`${N}/log_stackLarge`, 0.45, 0.35, 0, { span: 1.0 }),
      p(`${SURV}/workbench`, -0.55, 0.55, 0, { span: 0.6 }),
      p(`${N}/stump_roundDetailed`, 0.6, -0.6, 0, { h: 0.3 }),
      p(`${SURV}/resource-wood`, -0.4, -0.4, 0, { span: 0.6 }),
      p(`${SURV}/tool-axe`, 0.55, -0.55, 0.3, { span: 0.35 }),
    ],
  },
  quarry: {
    kind: 'building',
    pieces: [
      p(`${N}/rock_largeB`, -0.35, -0.4, 0, { h: 0.9, swaps: ROCK_SWAPS }),
      p(`${N}/rock_tallA`, 0.5, -0.55, 0, { h: 1.1, swaps: ROCK_SWAPS }),
      p(`${SURV}/resource-stone-large`, 0.4, 0.45, 0, { span: 0.6 }),
      p(`${SURV}/resource-stone`, -0.5, 0.5, 0, { span: 0.45 }),
      p(`${SURV}/tool-pickaxe`, -0.05, 0.2, 0, { span: 0.45 }),
    ],
  },
  // The Reaping stage: a timber platform with steps, red banners and lanterns.
  stage: {
    kind: 'building',
    pieces: [
      ...[-1, 0, 1].flatMap((x) =>
        [-0.5, 0.5].map((z) => p(`${TOWN}/planks`, x, z, 0.38, { span: 1.0 })),
      ),
      ...[-1.4, 1.4].flatMap((x) =>
        [-0.85, 0.85].map((z) => p(`${TOWN}/pillar-wood`, x, z, 0, { h: 0.4 })),
      ),
      p(`${TOWN}/stairs-wood`, 0, 1.25, 0, { span: 0.9, rot: 180, h: 0.42 }),
      p(`${TOWN}/banner-red`, -1.45, -0.9, 0.38, { h: 1.6, rot: 90 }),
      p(`${TOWN}/banner-red`, 1.45, -0.9, 0.38, { h: 1.6, rot: 90 }),
      p(`${TOWN}/lantern`, -1.3, 0.8, 0.38, { h: 0.8 }),
      p(`${TOWN}/lantern`, 1.3, 0.8, 0.38, { h: 0.8 }),
      p(`${GRAVE}/urn-round`, 0.75, -0.3, 0.38, { h: 0.45 }),
      p(`${GRAVE}/urn-round`, -0.75, -0.3, 0.38, { h: 0.45 }),
    ],
  },
  farm: {
    kind: 'building',
    pieces: [
      p(`${SURV}/structure-roof`, -0.9, -0.9, 0, { span: 1.4 }),
      p(`${GRAVE}/hay-bale`, -0.3, -1.1, 0, { h: 0.4 }),
      p(`${GRAVE}/hay-bale-bundled`, -1.15, -0.25, 0, { h: 0.4 }),
      ...[-0.6, 0.0, 0.6].flatMap((x) =>
        [0.2, 0.9].map((z) => p(`${N}/crops_wheatStageB`, x + 0.3, z, 0, { h: 0.55 })),
      ),
      ...[0.9].flatMap((x) =>
        [-0.9, -0.3].map((z) => p(`${N}/crops_cornStageD`, x, z, 0, { h: 0.85 })),
      ),
      ...([-1.0, 0.0, 1.0] as const).map((x) => p(`${N}/fence_simple`, x, 1.45, 0, { span: 1.0 })),
    ],
  },
  fishery: {
    kind: 'building',
    pieces: [
      ...[-1, 0, 1].map((x) => p(`${N}/path_wood`, x, 0.4, 0.02, { span: 1.0 })),
      ...[-1, 0, 1].map((x) => p(`${N}/path_wood`, x, -0.15, 0.02, { span: 1.0 })),
      p(`${SURV}/structure-roof`, -0.9, -0.4, 0, { span: 1.1 }),
      p(`${SURV}/campfire-fishing-stand`, 0.4, -0.2, 0.05, { h: 0.5 }),
      p(`${SURV}/fish-large`, 0.9, 0.5, 0.06, { span: 0.4 }),
      p(`${SURV}/barrel`, -0.2, 0.55, 0.05, { h: 0.4 }),
      p(`${N}/canoe`, 0.6, 0.8, 0, { h: 0.3, rot: 90 }),
    ],
  },
  windmill: {
    kind: 'building',
    pieces: [p(`${TOWN}/windmill`, 0, 0, 0, { h: 2.6 })],
  },
  smokehouse: {
    kind: 'building',
    pieces: [
      p(`${SURV}/structure-canvas`, -0.3, -0.3, 0, { span: 1.2 }),
      p(`${IND}/chimney-small`, 0.6, -0.6, 0, { h: 1.2 }),
      p(`${SURV}/barrel`, 0.55, 0.45, 0, { h: 0.4 }),
      p(`${SURV}/fish`, -0.4, 0.55, 0.02, { span: 0.3 }),
      p(`${SURV}/campfire-stand`, 0.0, 0.4, 0, { h: 0.4 }),
    ],
  },
  market: {
    kind: 'building',
    pieces: [
      p(`${TOWN}/stall-red`, -0.45, -0.4, 0, { h: 1.2 }),
      p(`${TOWN}/stall-green`, 0.5, 0.35, 0, { h: 1.2, rot: 90 }),
      p(`${SHOP}/display-fruit`, -0.45, 0.45, 0, { h: 0.55 }),
      p(`${SHOP}/display-bread`, 0.55, -0.5, 0, { h: 0.55 }),
    ],
  },
  well: {
    kind: 'building',
    pieces: [
      p(`${TOWN}/fountain-round`, 0, 0, 0, { span: 0.85 }),
      p(`${SURV}/bucket`, 0.32, 0.3, 0, { h: 0.18 }),
    ],
  },
};

/** Regional architecture (complete Kenney buildings), with each district's colour identity. */
interface Regional {
  shack: [string, string, string];
  terrace: [string, string, string];
  hall: string;
  warehouse: string;
  shop: string;
  /** Infirmary, school, tavern and bakery: the district's own civic buildings. */
  civic: [string, string, string, string];
  grade: Grade;
}

const R = (
  shack: [string, string, string],
  terrace: [string, string, string],
  hall: string,
  warehouse: string,
  shop: string,
  grade: [number, number, number],
  civic: [string, string, string, string] = [
    `${COM}/building-b`,
    `${COM}/building-f`,
    `${COM}/building-i`,
    `${COM}/building-n`,
  ],
): Regional => ({
  shack: shack.map((s) => `${SUB}/building-type-${s}`) as [string, string, string],
  terrace: terrace.map((s) => `${SUB}/building-type-${s}`) as [string, string, string],
  hall,
  warehouse,
  shop,
  civic,
  grade: { hue: grade[0], sat: grade[1], val: grade[2] },
});

const REGIONAL: Record<string, Regional> = {
  d12: R(
    ['h', 'i', 'a'],
    ['g', 'm', 'b'],
    `${COM}/building-e`,
    `${IND}/building-q`,
    `${COM}/building-c`,
    [0.08, 0.55, 0.8],
  ),
  d11: R(
    ['a', 'e', 'o'],
    ['g', 'n', 'b'],
    `${COM}/building-e`,
    `${IND}/building-h`,
    `${COM}/building-c`,
    [0, 1.05, 1],
  ),
  d4: R(
    ['c', 'p', 's'],
    ['u', 'd', 'b'],
    `${COM}/building-j`,
    `${IND}/building-s`,
    `${COM}/building-h`,
    [0, 1.1, 1],
  ),
  d7: R(
    ['l', 'r', 'k'],
    ['s', 't', 'n'],
    `${COM}/building-e`,
    `${IND}/building-p`,
    `${COM}/building-c`,
    [0, 0.9, 0.92],
  ),
  d2: R(
    ['r', 'l', 'k'],
    ['t', 'f', 'n'],
    `${COM}/building-k`,
    `${IND}/building-g`,
    `${COM}/building-a`,
    [0, 0.5, 1],
  ),
  d1: R(
    ['f', 't', 'n'],
    ['n', 'b', 'd'],
    `${COM}/building-l`,
    `${COM}/building-j`,
    `${COM}/building-g`,
    [0, 0.65, 1.1],
  ),
  d3: {
    ...R(
      ['c', 'a', 'b'],
      ['e', 'k', 'j'],
      `${COM}/building-m`,
      `${IND}/building-c`,
      `${COM}/building-h`,
      [0, 1, 1],
    ),
    shack: [`${COM}/building-c`, `${COM}/building-a`, `${COM}/building-b`],
    terrace: [`${COM}/building-e`, `${COM}/building-k`, `${COM}/building-j`],
  },
  d5: {
    ...R(
      ['a', 'a', 'a'],
      ['a', 'a', 'a'],
      `${IND}/building-f`,
      `${IND}/building-l`,
      `${IND}/building-o`,
      [0, 0.8, 0.9],
    ),
    shack: [`${IND}/building-i`, `${IND}/building-j`, `${IND}/building-h`],
    terrace: [`${IND}/building-p`, `${IND}/building-k`, `${IND}/building-t`],
  },
  d6: {
    ...R(
      ['k', 'c', 'e'],
      ['a', 'a', 'a'],
      `${IND}/building-e`,
      `${IND}/building-r`,
      `${COM}/building-c`,
      [0, 0.9, 0.95],
    ),
    terrace: [`${IND}/building-s`, `${IND}/building-p`, `${IND}/building-r`],
  },
  d8: {
    ...R(
      ['a', 'a', 'a'],
      ['a', 'a', 'a'],
      `${IND}/building-e`,
      `${IND}/building-a`,
      `${COM}/building-d`,
      [0, 1.1, 0.95],
    ),
    shack: [`${IND}/building-i`, `${IND}/building-j`, `${IND}/building-o`],
    terrace: [`${IND}/building-k`, `${IND}/building-t`, `${IND}/building-a`],
  },
  d9: R(
    ['e', 'o', 'u'],
    ['d', 'n', 'b'],
    `${COM}/building-e`,
    `${IND}/building-q`,
    `${COM}/building-c`,
    [0, 1.15, 1],
  ),
  d10: R(
    ['p', 'q', 'j'],
    ['m', 'd', 'b'],
    `${COM}/building-e`,
    `${IND}/building-h`,
    `${COM}/building-c`,
    [0, 1.2, 0.95],
  ),
};

const SPAN: Partial<Record<StructureKind, number>> = {
  house_shack: 1.8,
  house_terrace: 2.7,
  town_hall: 2.8,
  warehouse: 2.8,
  economato: 1.8,
  infirmary: 1.8,
  school: 2.7,
  tavern: 1.8,
  bakery: 1.8,
};

/** The model of a structure in a district, at its level. */
export function structureModel(kind: StructureKind, district: string, level = 1): ModelDef | null {
  const reg = REGIONAL[district] ?? REGIONAL.d12!;
  const lvl = Math.max(0, Math.min(2, level - 1));
  let m: string | null = null;
  if (kind === 'house_shack') m = reg.shack[lvl]!;
  else if (kind === 'house_terrace') m = reg.terrace[lvl]!;
  else if (kind === 'town_hall') m = reg.hall;
  else if (kind === 'warehouse') m = reg.warehouse;
  else if (kind === 'economato') m = reg.shop;
  else if (kind === 'infirmary') m = reg.civic[0];
  else if (kind === 'school') m = reg.civic[1];
  else if (kind === 'tavern') m = reg.civic[2];
  else if (kind === 'bakery') m = reg.civic[3];
  if (m) {
    const extra: Piece[] = [];
    // Upgraded homes show it: a planter and a fenced yard.
    if (level >= 2 && kind.startsWith('house'))
      extra.push(p(`${SUB}/planter`, kind === 'house_shack' ? 0.75 : 1.2, 0.85, 0, { span: 0.45 }));
    if (kind === 'bakery') extra.push(p(`${SHOP}/display-bread`, 0.7, 0.9, 0, { h: 0.45 }));
    if (kind === 'tavern') extra.push(p(`${SURV}/barrel`, -0.75, 0.9, 0, { h: 0.4 }));
    return {
      kind: 'building',
      pieces: [{ m, span: SPAN[kind] ?? 1.8, grade: reg.grade }, ...extra],
    };
  }
  return SHARED[kind] ?? null;
}

/** A construction site: stakes, planks and a crate, sized to the footprint. */
export function siteModel(w: number, d: number): ModelDef {
  const pieces: Piece[] = [];
  const hx = w / 2 - 0.15;
  const hz = d / 2 - 0.15;
  for (const [x, z] of [
    [-hx, -hz],
    [hx, -hz],
    [-hx, hz],
    [hx, hz],
  ] as const)
    pieces.push(p(`${TOWN}/pillar-wood`, x, z, 0, { h: 0.7 }));
  pieces.push(
    p(`${SURV}/resource-planks`, -0.2, 0.1, 0, { span: 0.7 }),
    p(`${SURV}/box-large`, 0.4, -0.3, 0, { span: 0.4 }),
    p(`${SURV}/tool-hammer`, 0.1, 0.4, 0.02, { span: 0.3 }),
  );
  return { kind: 'building', pieces };
}

/** People: who wears which Kenney character. */
export const PEOPLE = {
  miner: `${CHAR}/character-worker`,
  worker: `${CHAR}/character-male-b`,
  worker_b: `${CHAR}/character-male-c`,
  worker_c: `${CHAR}/character-male-f`,
  woman: `${CHAR}/character-female-a`,
  woman_b: `${CHAR}/character-female-c`,
  woman_c: `${CHAR}/character-female-b`,
  child: `${CHAR}/character-male-d`,
  child_f: `${CHAR}/character-female-e`,
  elder: `${CHAR}/character-male-g`,
  elder_f: `${CHAR}/character-female-f`,
  warden: `${CHAR}/character-soldier`,
  herald: `${CHAR}/character-female-d`,
  mayor: `${CHAR}/character-male-a`,
  contestant: `${CHAR}/character-male-e`,
  contestant_f: `${CHAR}/character-female-d`,
} as const;
export type PersonLook = keyof typeof PEOPLE;

/** The Capitol train and the rails. */
export const TRAIN_MODELS = {
  locomotive: `${TRAIN}/train-locomotive-passenger-a`,
  carriage: `${TRAIN}/train-electric-city-b`,
  track: `${TRAIN}/railroad-straight`,
};

/** Every model path the catalogue can ask for (the packer copies these into public/). */
export function allModelPaths(): string[] {
  const out = new Set<string>();
  const add = (d: ModelDef | null | undefined) => d?.pieces.forEach((pc) => out.add(pc.m));
  Object.values(PROPS).forEach(add);
  Object.values(SHARED).forEach(add);
  for (const reg of Object.values(REGIONAL))
    [...reg.shack, ...reg.terrace, reg.hall, reg.warehouse, reg.shop, ...reg.civic].forEach((m) =>
      out.add(m),
    );
  add(siteModel(2, 2));
  add(structureModel('house_shack', 'd12', 2));
  add(structureModel('bakery', 'd12'));
  add(structureModel('tavern', 'd12'));
  Object.values(PEOPLE).forEach((m) => out.add(m));
  Object.values(TRAIN_MODELS).forEach((m) => out.add(m));
  for (const m of EXTRA_MODELS) out.add(m);
  return [...out].sort();
}

/** Scenery the world builder scatters (forests, shores, mountains, the outskirts). */
export const SCATTER = {
  pines: [
    `${N}/tree_pineTallA_detailed`,
    `${N}/tree_pineRoundA`,
    `${N}/tree_pineTallB`,
    `${N}/tree_pineSmallA`,
    `${N}/tree_pineRoundC`,
  ],
  broadleaf: [
    `${N}/tree_oak`,
    `${N}/tree_default`,
    `${N}/tree_fat`,
    `${N}/tree_detailed`,
    `${N}/tree_tall`,
  ],
  autumn: [`${N}/tree_oak_fall`, `${N}/tree_default_fall`, `${N}/tree_fat_fall`],
  palms: [`${N}/tree_palmTall`, `${N}/tree_palmBend`, `${N}/tree_palmDetailedShort`],
  rocks: [
    `${N}/rock_largeA`,
    `${N}/rock_largeC`,
    `${N}/rock_tallB`,
    `${N}/rock_tallE`,
    `${N}/rock_largeE`,
  ],
  pebbles: [`${N}/rock_smallA`, `${N}/rock_smallC`, `${N}/rock_smallFlatA`, `${N}/rock_smallE`],
  grass: [`${N}/grass_large`, `${N}/grass`, `${N}/grass_leafs`],
  flowers: [
    `${N}/flower_redA`,
    `${N}/flower_yellowB`,
    `${N}/flower_purpleC`,
    `${N}/flower_yellowA`,
  ],
  bushes: [`${N}/plant_bush`, `${N}/plant_bushLarge`, `${N}/plant_bushDetailed`],
  wheat: [`${N}/crops_wheatStageB`, `${N}/crops_wheatStageA`, `${N}/crops_cornStageD`],
  reeds: [`${N}/plant_flatTall`, `${N}/grass_leafsLarge`],
  bridge: `${N}/bridge_wood`,
  rail: `${TRAIN}/track-single`,
  tunnel: `${N}/cliff_blockCave_rock`,
  fence: `${N}/fence_simple`,
  lamp: `${TOWN}/lantern`,
  boat: `${N}/canoe`,
  pier: `${N}/path_wood`,
};

const EXTRA_MODELS = [
  ...Object.values(SCATTER).flat(),
  `${GRAVE}/coffin`,
  `${TOWN}/lantern`,
  `${GRAVE}/urn-round`,
  `${GRAVE}/iron-fence`,
  `${GRAVE}/lightpost-single`,
  `${TOWN}/banner-red`,
  `${TRAIN}/train-locomotive-a`,
];
