// Solar position (NOAA General Solar Position algorithm, accuracy ~0.1°)
// for the modelled area. Used by the sunlight & shadow study and the time-of-day lighting.

export type Season = 'summer' | 'equinox' | 'winter';

export const SEASONS: Record<Season, { label: string; month: number; day: number }> = {
  summer: { label: 'Summer solstice (21 June)', month: 6, day: 21 },
  equinox: { label: 'Equinox (22 September)', month: 9, day: 22 },
  winter: { label: 'Winter solstice (21 December)', month: 12, day: 21 },
};

/** US Eastern daylight time: from the second Sunday of March to the first of November (8 March to 1 November in 2026). */
export function easternOffset(month: number, day: number, year = 2026) {
  const sunday = (m: number, n: number) => ((7 - new Date(Date.UTC(year, m - 1, 1)).getUTCDay()) % 7) + 1 + (n - 1) * 7;
  const dst = (month > 3 && month < 11) || (month === 3 && day >= sunday(3, 2)) || (month === 11 && day < sunday(11, 1));
  return dst ? { utcOffset: -4, tz: 'EDT' } : { utcOffset: -5, tz: 'EST' };
}

/** Returns azimuth (degrees clockwise from north) and elevation (degrees) for a calendar date (month 1-12). */
export function solarPositionOn(lat: number, lon: number, month: number, day: number, minutesLocal: number, year = 2026) {
  const { utcOffset, tz } = easternOffset(month, day, year);
  const date = new Date(Date.UTC(year, month - 1, day, 0, 0, 0));
  const start = Date.UTC(year, 0, 1);
  const doy = Math.floor((date.getTime() - start) / 86400000) + 1;
  const hourUTC = minutesLocal / 60 - utcOffset;
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hourUTC - 12) / 24);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const timeOffset = eqtime + 4 * lon; // minutes
  const tst = hourUTC * 60 + timeOffset;
  const ha = ((tst / 4 - 180) * Math.PI) / 180;
  const latR = (lat * Math.PI) / 180;
  const cosZen = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(ha);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const elevation = 90 - (zen * 180) / Math.PI;
  let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(latR) - Math.tan(decl) * Math.cos(latR));
  az = ((az * 180) / Math.PI + 180) % 360; // clockwise from north
  return { azimuth: az, elevation, tz };
}

/** v0.1 API: position on one of the three study dates. */
export function solarPosition(lat: number, lon: number, season: Season, minutesLocal: number, year = 2026) {
  const s = SEASONS[season];
  return solarPositionOn(lat, lon, s.month, s.day, minutesLocal, year);
}

export function formatTime(min: number) {
  const h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
  const ampm = h >= 12 ? 'pm' : 'am';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** East, up, south components shared by the sky, environment and shadows. */
export function solarDirection(azimuth:number, elevation:number): [number,number,number] {
  const az=azimuth*Math.PI/180, el=Math.max(elevation,-2)*Math.PI/180;
  return [Math.sin(az)*Math.cos(el), Math.sin(el), -Math.cos(az)*Math.cos(el)];
}
