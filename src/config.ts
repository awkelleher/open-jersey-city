import type { Mode } from './main';

// Project-level configuration for the viewer. The modelled area and its data
// sources are in config/area.json.
export const CONFIG: { repoUrl: string; modes: Mode[] } = {
  /**
   * Public repository URL. When set, "Suggest a correction" offers a
   * pre-filled "Open GitHub issue" link.
   */
  repoUrl: 'https://github.com/awkelleher/open-jersey-city',
  /** Modes offered. 'drive' stays out: its physics came with the fork but it is not checked against this area. */
  modes: ['atlas', 'walk', 'bike', 'jet', 'xray'],
};

/** Paving up to the houses, parked cars and trees shaped by species. `?block=off` in the address leaves them out. */
export const STREET_DETAIL = typeof location === 'undefined' || new URLSearchParams(location.search).get('block') !== 'off';
