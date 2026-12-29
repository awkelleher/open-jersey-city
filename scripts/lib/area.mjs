// The one place that says which area is modelled and where its data comes from.
// To model another neighbourhood, edit config/area.json and re-run the pipeline.
import fs from 'node:fs';

export const AREA = JSON.parse(fs.readFileSync(new URL('../../config/area.json', import.meta.url), 'utf8'));
