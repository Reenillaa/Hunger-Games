import type { ResourceId } from '../district/template.ts';
import type { GameState } from '../state/gameState.ts';
import type { CalendarDate, Season } from '../time/calendar.ts';
import { DAYS_PER_SEASON, dateFromTick } from '../time/calendar.ts';

/**
 * The weather (DECISIONS I-82): one kind of day for the whole district, a pure function of the
 * playthrough's seed and the day, so it needs no saved state, never drifts between devices and
 * old saves get it for free. Each season has its own odds, and a day tends to repeat the one
 * before it (rain comes in spells). It nudges work, building, heating and morale.
 */
export type WeatherId = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog' | 'snow' | 'blizzard';

export interface WeatherDef {
  /** Multiplier on construction progress. */
  build: number;
  /** Multipliers on production per resource (missing = 1). */
  produce: Partial<Record<ResourceId, number>>;
  /** Multiplier on winter heating fuel. */
  heating: number;
  /** Morale change per day. */
  morale: number;
}

export const WEATHER: Record<WeatherId, WeatherDef> = {
  clear: { build: 1, produce: {}, heating: 1, morale: 0.3 },
  cloudy: { build: 1, produce: {}, heating: 1, morale: 0 },
  // Rain waters the plots, but mud slows the builders and the woodcutters.
  rain: { build: 0.85, produce: { food: 1.15, wood: 0.9 }, heating: 1, morale: 0 },
  // Storms: the mine runs short-handed (pumps, falls), work outdoors stops, nobody sleeps well.
  storm: {
    build: 0.5,
    produce: { food: 0.85, wood: 0.7, stone: 0.75, coal: 0.9 },
    heating: 1.1,
    morale: -0.5,
  },
  fog: { build: 0.9, produce: { wood: 0.9 }, heating: 1, morale: 0 },
  snow: { build: 0.7, produce: { food: 0.9, wood: 0.9 }, heating: 1.3, morale: 0.1 },
  blizzard: {
    build: 0.4,
    produce: { food: 0.8, wood: 0.7, stone: 0.7, coal: 0.85 },
    heating: 1.6,
    morale: -0.8,
  },
};

const ODDS: Record<Season, [WeatherId, number][]> = {
  spring: [
    ['clear', 0.34],
    ['cloudy', 0.28],
    ['rain', 0.26],
    ['storm', 0.06],
    ['fog', 0.06],
  ],
  summer: [
    ['clear', 0.55],
    ['cloudy', 0.2],
    ['rain', 0.1],
    ['storm', 0.12],
    ['fog', 0.03],
  ],
  autumn: [
    ['clear', 0.24],
    ['cloudy', 0.3],
    ['rain', 0.26],
    ['storm', 0.08],
    ['fog', 0.12],
  ],
  winter: [
    ['clear', 0.22],
    ['cloudy', 0.24],
    ['snow', 0.36],
    ['fog', 0.1],
    ['blizzard', 0.08],
  ],
};

/** How likely a day keeps yesterday's weather. */
const PERSISTENCE = 0.45;

/** Deterministic value in [0, 1) for a seed, a day and a salt (FNV-1a + an integer mixer). */
function unit(seed: string, day: number, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ day, 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function draw(seed: string, day: number, season: Season): WeatherId {
  const r = unit(seed, day, 1);
  let acc = 0;
  for (const [id, p] of ODDS[season]) {
    acc += p;
    if (r < acc) return id;
  }
  return ODDS[season][0]![0];
}

/** The weather of an absolute day (0-based from the start of the game). */
export function weatherOn(seed: string, absoluteDay: number, season: Season): WeatherId {
  // Spells: walk from the start of the season, each day repeating the last one or redrawing.
  const start = absoluteDay - (absoluteDay % DAYS_PER_SEASON);
  let w = draw(seed, start, season);
  for (let d = start + 1; d <= absoluteDay; d++)
    if (unit(seed, d, 2) >= PERSISTENCE) w = draw(seed, d, season);
  return w;
}

export function weatherFor(state: Readonly<GameState>, date: CalendarDate): WeatherId {
  return weatherOn(state.meta.seed, date.absoluteDay, date.season);
}

/** The weather right now. */
export function currentWeather(state: Readonly<GameState>): WeatherId {
  return weatherFor(state, dateFromTick(state.clock.tick));
}
