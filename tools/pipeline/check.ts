/**
 * `npm run pipeline:check`: loads the committed map from `public/data/` and
 * checks it against the rules in `validate.ts`. Needs no downloaded data.
 */

import { loadMap } from './loadMap.ts';
import { RULES, formatReport, validateHeightmap, validateMap } from './validate.ts';

// loading the map unpacks the heightmap file: a file in another form, or with other samples than described, fails here
const { map, heightmap, heightmapBytes, totalBytes } = loadMap();
const report = validateMap(map);
const errors = [...report.errors, ...validateHeightmap(map, heightmap, heightmapBytes, totalBytes)];

console.log(formatReport(report));
console.log(
  `grid ${map.width} x ${map.height}, heightmap ${map.heightmap.width} x ${map.heightmap.height} ` +
    `(at most ${RULES.maxHeightmapWidth} wide) in ${(heightmapBytes / 1e6).toFixed(2)} MB, ` +
    `public/data ${(totalBytes / 1e6).toFixed(2)} MB (at most ${(RULES.maxDataBytes / 1e6).toFixed(1)} MB)`,
);
const smallest = [...report.rows].sort((a, b) => a.hexes - b.hexes).slice(0, 5);
console.log(`smallest: ${smallest.map((r) => `${r.nameZh} ${r.nameEn} ${r.hexes}`).join(', ')}`);

if (errors.length > 0) {
  for (const error of errors) console.error(`error: ${error}`);
  console.error(`pipeline:check failed with ${errors.length} error(s)`);
  process.exit(1);
}
console.log('pipeline:check passed');
