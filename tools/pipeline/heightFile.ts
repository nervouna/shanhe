/**
 * The heightmap file: how an elevation becomes a stored sample, and how the
 * samples are packed into the file and read back (the form is described in
 * `src/shared/heightCodec.ts`).
 *
 * Elevations are stored coarser than the source resolves them, because
 * nothing finer shows on the board and every bit of precision that is kept
 * costs download: in steps of two metres, and the sea floor below a hundred
 * metres, which is seen through deep water only, in steps of thirty-two.
 * Only within a few metres of sea level every half metre is kept: there
 * the shore is drawn where the ground crosses the water.
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { decodeHeightSamples, encodeHeightSamples } from '../../src/shared/heightCodec.ts';
import {
  HEIGHTMAP_BASE_METRES,
  HEIGHTMAP_DEEP_METRES,
  HEIGHTMAP_DEEP_STEP_METRES,
  HEIGHTMAP_METRES_PER_UNIT,
  HEIGHTMAP_SHORE_METRES,
  HEIGHTMAP_STEP_METRES,
} from './config.ts';

/** The stored value of sea level. */
const SEA_LEVEL_VALUE = -HEIGHTMAP_BASE_METRES / HEIGHTMAP_METRES_PER_UNIT;

for (const [name, value] of [
  ['sea level', SEA_LEVEL_VALUE],
  ['the step', HEIGHTMAP_STEP_METRES / HEIGHTMAP_METRES_PER_UNIT],
  ['the deep step', HEIGHTMAP_DEEP_STEP_METRES / HEIGHTMAP_STEP_METRES],
  ['the shore band', HEIGHTMAP_SHORE_METRES / HEIGHTMAP_STEP_METRES],
  ['the deep limit', HEIGHTMAP_DEEP_METRES / HEIGHTMAP_DEEP_STEP_METRES],
] as const) {
  if (!Number.isInteger(value)) throw new Error(`heightmap config: ${name} is not a whole number of steps`);
}

/** The step elevations around `metres` are stored in. */
export function heightStep(metres: number): number {
  if (Math.abs(metres) <= HEIGHTMAP_SHORE_METRES) return HEIGHTMAP_METRES_PER_UNIT;
  return metres >= HEIGHTMAP_DEEP_METRES ? HEIGHTMAP_STEP_METRES : HEIGHTMAP_DEEP_STEP_METRES;
}

/**
 * The stored sample for an elevation in metres: the elevation on the grid
 * of the file's unit, rounded to the step that holds where it lies. Steps
 * are counted from sea level, so sea level is stored exactly, and within
 * the shore band nothing is rounded at all.
 */
export function heightSample(metres: number): number {
  const onGrid = Math.round(metres / HEIGHTMAP_METRES_PER_UNIT) * HEIGHTMAP_METRES_PER_UNIT;
  const step = heightStep(onGrid);
  const stored = Math.round(onGrid / step) * step;
  return Math.max(0, Math.min(65535, SEA_LEVEL_VALUE + Math.round(stored / HEIGHTMAP_METRES_PER_UNIT)));
}

/** The elevation in metres a stored sample stands for. */
export function sampleMetres(value: number): number {
  return HEIGHTMAP_BASE_METRES + value * HEIGHTMAP_METRES_PER_UNIT;
}

/** How far a stored sample may be from the elevation it was made from, in metres. */
export function heightTolerance(metres: number): number {
  const onGrid = Math.round(metres / HEIGHTMAP_METRES_PER_UNIT) * HEIGHTMAP_METRES_PER_UNIT;
  return heightStep(onGrid) / 2 + HEIGHTMAP_METRES_PER_UNIT / 2;
}

/** The content of the heightmap file for `width * height` samples. */
export function packHeightmap(samples: Uint16Array, width: number, height: number): Uint8Array {
  return new Uint8Array(deflateRawSync(encodeHeightSamples(samples, width, height), { level: 9, memLevel: 9 }));
}

/**
 * The samples of a heightmap file.
 *
 * @throws if the file is not raw DEFLATE data or does not hold `width * height` samples.
 */
export function unpackHeightmap(file: Uint8Array, width: number, height: number): Uint16Array {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(inflateRawSync(file));
  } catch (error) {
    throw new Error(`heightmap file: not in the packed form (${error instanceof Error ? error.message : String(error)})`, { cause: error });
  }
  return decodeHeightSamples(bytes, width, height);
}
