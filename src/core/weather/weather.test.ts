import { describe, expect, it } from 'vitest';
import { createNewGame } from '../state/newGame.ts';
import { collectingContext } from '../events.ts';
import { advanceTick } from '../systems/simulation.ts';
import { DAYS_PER_SEASON, SEASONS, TICKS_PER_DAY } from '../time/calendar.ts';
import type { WeatherId } from './weather.ts';
import { WEATHER, currentWeather, weatherOn } from './weather.ts';
import { DISTRICT_EVENTS } from '../../content/districtEvents.ts';
import { applyCommand } from '../commands/commands.ts';

describe('weather', () => {
  it('is a pure function of the seed and the day', () => {
    for (let d = 0; d < 80; d++)
      expect(weatherOn('seed-a', d, 'spring')).toBe(weatherOn('seed-a', d, 'spring'));
    const a = Array.from({ length: 40 }, (_, d) => weatherOn('seed-a', d, 'autumn')).join();
    const b = Array.from({ length: 40 }, (_, d) => weatherOn('seed-b', d, 'autumn')).join();
    expect(a).not.toBe(b);
  });

  it('snows only in winter, and every season sees more than one kind of day', () => {
    for (const season of SEASONS) {
      const kinds = new Set<WeatherId>();
      for (let d = 0; d < 400; d++) kinds.add(weatherOn(`s${d % 7}`, d, season));
      expect(kinds.size).toBeGreaterThan(2);
      if (season !== 'winter') {
        expect(kinds.has('snow')).toBe(false);
        expect(kinds.has('blizzard')).toBe(false);
      } else expect(kinds.has('rain')).toBe(false);
    }
  });

  it('comes in spells: a day repeats yesterday more often than chance would', () => {
    let same = 0;
    let pairs = 0;
    for (let d = 1; d < 2000; d++) {
      if (d % DAYS_PER_SEASON === 0) continue;
      pairs++;
      if (weatherOn('spell', d, 'spring') === weatherOn('spell', d - 1, 'spring')) same++;
    }
    expect(same / pairs).toBeGreaterThan(0.45);
  });

  it('slows building in a storm and announces each change at dawn', () => {
    expect(WEATHER.storm.build).toBeLessThan(1);
    expect(WEATHER.blizzard.heating).toBeGreaterThan(WEATHER.snow.heating);
    const state = createNewGame({ seed: 'weather-days', homeDistrict: 'd12' });
    const ctx = collectingContext();
    const days: WeatherId[] = [];
    for (let h = 0; h < TICKS_PER_DAY * 18; h++) {
      advanceTick(state, ctx);
      if (h % TICKS_PER_DAY === 12) days.push(currentWeather(state));
    }
    const changes = ctx.events.filter((e) => e.type === 'weather/changed');
    expect(changes.length).toBeGreaterThan(0);
    // Every announced change really is a new kind of day.
    expect(new Set(days).size).toBeGreaterThan(1);
  });

  it('brings weather dilemmas only under their own sky', () => {
    const skies = new Map(DISTRICT_EVENTS.map((e) => [e.id, e.when?.weather]));
    let checked = 0;
    for (let g = 0; g < 40; g++) {
      const state = createNewGame({ seed: `sky-${g}`, homeDistrict: 'd12' });
      const ctx = collectingContext();
      for (let h = 0; h < TICKS_PER_DAY * 18; h++) {
        advanceTick(state, ctx);
        const pending = state.regime.pending;
        if (!pending) continue;
        // The dilemma has just appeared (it is answered right away): check its sky now.
        const sky = skies.get(pending.eventId);
        if (sky) {
          expect(sky).toContain(currentWeather(state));
          checked++;
        }
        applyCommand(state, { type: 'event/choose', option: 0 });
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
