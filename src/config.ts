import type { Mode } from './main';

// Project-level configuration for the viewer. The modelled area and its data
// sources are in config/area.json.
export const CONFIG: { repoUrl: string; modes: Mode[]; departures: string; stations: { id: string; name: string }[] } = {
  /**
   * Public repository URL. When set, "Suggest a correction" offers a
   * pre-filled "Open GitHub issue" link.
   */
  repoUrl: 'https://github.com/awkelleher/open-jersey-city',
  /** Address of the helper for live PATH times (helper/README.md). Empty: no sign, and no outside requests. */
  departures: 'https://open-jersey-city-signs.fridge-dashboard.workers.dev/exchange-place',
  /**
   * National Weather Service stations for "Right now", nearest first; the next is asked when one has no fresh reading.
   * They are asked only after a visitor turns it on. Empty: the time and date only.
   */
  stations: [{ id: 'KJRB', name: 'the Wall Street heliport' }, { id: 'KNYC', name: 'Central Park' }, { id: 'KEWR', name: 'Newark Airport' }],
  /** Modes offered. 'drive' stays out: its physics came with the fork but it is not checked against this area. */
  modes: ['atlas', 'walk', 'bike', 'jet', 'xray'],
};

/** Paving up to the houses, parked cars and trees shaped by species. `?block=off` in the address leaves them out. */
export const STREET_DETAIL = typeof location === 'undefined' || new URLSearchParams(location.search).get('block') !== 'off';
