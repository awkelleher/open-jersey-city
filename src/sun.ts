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

/** Where the moon stands and how much of it is lit, from the largest terms of its orbit: good to about half a degree. */
export function moonPositionOn(lat: number, lon: number, month: number, day: number, minutesLocal: number, year = 2026) {
  const R = Math.PI / 180, sin = (a: number) => Math.sin(a * R), cos = (a: number) => Math.cos(a * R);
  const d = (Date.UTC(year, month - 1, day) - Date.UTC(2000, 0, 1, 12)) / 864e5 + (minutesLocal / 60 - easternOffset(month, day, year).utcOffset) / 24;
  const M = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d, D = 297.85 + 12.190749 * d, S = 357.529 + .98560028 * d;
  const l = 218.316 + 13.176396 * d + 6.289 * sin(M) + 1.274 * sin(2 * D - M) + .658 * sin(2 * D) + .214 * sin(2 * M) - .186 * sin(S) - .114 * sin(2 * F);
  const b = 5.128 * sin(F) + .281 * sin(M + F) + .278 * sin(M - F) + .173 * sin(2 * D - F), e = 23.439;
  const ra = Math.atan2(sin(l) * cos(e) - Math.tan(b * R) * sin(e), cos(l)) / R, dec = Math.asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l)) / R;
  const h = 280.461 + 360.9856474 * d + lon - ra, up = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(h)) / R;
  const azimuth = ((Math.atan2(sin(h), cos(h) * sin(lat) - Math.tan(dec * R) * cos(lat)) / R + 180) % 360 + 360) % 360;
  const sunLon = 280.459 + .98564736 * d + 1.915 * sin(S) + .02 * sin(2 * S);
  return { azimuth, elevation: up - .95 * cos(up), lit: (1 - cos(b) * cos(l - sunLon)) / 2 };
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
