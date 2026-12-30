import type { Mode } from './main';

// Project-level configuration for the viewer. The modelled area and its data
// sources are in config/area.json.
export const CONFIG: { repoUrl: string; modes: Mode[]; testBlock: { name: string; from: [number, number]; to: [number, number]; side: number; ends: number } } = {
  /**
   * Public repository URL. When set, "Suggest a correction" offers a
   * pre-filled "Open GitHub issue" link.
   */
  repoUrl: 'https://github.com/awkelleher/open-jersey-city',
  /**
   * The stretch of street that tries out the new look (src/block.ts): the middle of the street from end to
   * end in local metres, how far it reaches to each side and past the ends.
   */
  testBlock: { name: 'Sussex Street from Washington to Greene', from: [-28.7, -47.9], to: [112.8, -68.3], side: 14, ends: 4 },
  /** Modes offered. 'drive' stays out: its physics came with the fork but it is not checked against this area. */
  modes: ['atlas', 'walk', 'bike', 'jet', 'xray'],
};
