import { useEffect, useState } from 'react';
import type { WeatherId } from '../../core/index.ts';
import type { LocaleKey } from '../../content/i18n.ts';
import { t } from '../../content/i18n.ts';
import type { GameSession } from '../../game/session.ts';
import { WeatherIcon } from '../icons/Icons.tsx';
import css from './notices.module.css';

/** Days worth a word: the ones that change the district's work. */
const NOTEWORTHY: ReadonlySet<WeatherId> = new Set(['rain', 'storm', 'snow', 'blizzard', 'fog']);

/**
 * The forecast: a little chalkboard slides in at dawn when the weather turns, saying what it
 * does to the work. It goes away by itself or with a tap.
 */
export function WeatherNotice({ session }: { session: GameSession }) {
  const [shown, setShown] = useState<{ key: number; weather: WeatherId } | null>(null);
  useEffect(
    () =>
      session.events.on('weather/changed', (e) => {
        if (NOTEWORTHY.has(e.weather)) setShown({ key: e.date.absoluteDay, weather: e.weather });
      }),
    [session],
  );
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(timer);
  }, [shown]);
  if (!shown) return null;
  return (
    <button
      key={shown.key}
      type="button"
      className={`${css.chalkboard} ${css[`sky_${shown.weather}`] ?? ''}`}
      data-testid="weather-notice"
      onClick={() => setShown(null)}
    >
      <span className={css.chalkIcon}>
        <WeatherIcon weather={shown.weather} />
      </span>
      <strong>{t(`weather.${shown.weather}` as LocaleKey)}</strong>
      <span>{t(`weather.${shown.weather}.fx` as LocaleKey)}</span>
    </button>
  );
}
