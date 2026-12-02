/**
 * The heightmap file: how an elevation becomes a stored sample, and how the
 * samples are packed into the file and read back (the form is described in
 * `src/shared/heightCodec.ts`).
 *
 * Elevations are stored coarser than the source resolves them, because
 * nothing finer shows on the board and every bit of precision that is kept
 * costs download: land and shallow water in steps of two metres, the sea
 * floor below a hundred metres, which is seen through deep water only, in
 * steps of thirty-two.
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { decodeHeightSamples, encodeHeightSamples } from '../../src/shared/heightCodec.ts';
import {
  HEIGHTMAP_BASE_METRES,
  HEIGHTMAP_DEEP_METRES,
  HEIGHTMAP_DEEP_STEP_METRES,
  HEIGHTMAP_METRES_PER_UNIT,
  HEIGHTMAP_SOURCE_STEP_METRES,
} from './config.ts';

/** The stored value of sea level. */
const SEA_LEVEL_VALUE = -HEIGHTMAP_BASE_METRES / HEIGHTMAP_METRES_PER_UNIT;
const DEEP_UNITS = HEIGHTMAP_DEEP_STEP_METRES / HEIGHTMAP_METRES_PER_UNIT;

for (const [name, value] of [
  ['sea level', SEA_LEVEL_VALUE],
  ['the deep step', DEEP_UNITS],
  ['the deep limit', HEIGHTMAP_DEEP_METRES / HEIGHTMAP_DEEP_STEP_METRES],
] as const) {
  if (!Number.isInteger(value)) throw new Error(`heightmap config: ${name} is not a whole number of steps`);
}

/**
 * The stored sample for an elevation that is given on the source grid:
 * `steps` times {@link HEIGHTMAP_SOURCE_STEP_METRES} above the base.
 *
 * Sea level is stored exactly, and rounding never moves a sample across it.
 */
export function heightSampleFromSourceSteps(steps: number): number {
  const metres = HEIGHTMAP_BASE_METRES + steps * HEIGHTMAP_SOURCE_STEP_METRES;
  const value =
    metres >= HEIGHTMAP_DEEP_METRES
      ? SEA_LEVEL_VALUE + Math.round(metres / HEIGHTMAP_METRES_PER_UNIT)
      : SEA_LEVEL_VALUE + Math.round(metres / HEIGHTMAP_DEEP_STEP_METRES) * DEEP_UNITS;
  return Math.max(0, Math.min(65535, value));
}

/**
 * The stored sample for an elevation in metres. The elevation is first put
 * on the source grid of half metres, which is as fine as the elevation
 * model is interpolated, and then stored in the file's steps.
 */
export function heightSample(metres: number): number {
  const steps = Math.round((metres - HEIGHTMAP_BASE_METRES) / HEIGHTMAP_SOURCE_STEP_METRES);
  return heightSampleFromSourceSteps(Math.max(0, steps));
}

/** The elevation in metres a stored sample stands for. */
export function sampleMetres(value: number): number {
  return HEIGHTMAP_BASE_METRES + value * HEIGHTMAP_METRES_PER_UNIT;
}

/** How far a stored sample may be from the elevation it was made from, in metres. */
export function heightTolerance(metres: number): number {
  const step = metres >= HEIGHTMAP_DEEP_METRES - HEIGHTMAP_SOURCE_STEP_METRES / 2 ? HEIGHTMAP_METRES_PER_UNIT : HEIGHTMAP_DEEP_STEP_METRES;
  return step / 2 + HEIGHTMAP_SOURCE_STEP_METRES / 2;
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
