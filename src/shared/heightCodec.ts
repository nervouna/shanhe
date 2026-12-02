/**
 * The form the heightmap is shipped in ({@link HEIGHTMAP_ENCODING}).
 *
 * A heightmap is smooth: a sample is close to what its neighbours predict.
 * The samples are therefore stored as the differences from that
 * prediction, which are small numbers, with their low and their high
 * bytes in two separate runs; a general-purpose compressor (raw DEFLATE)
 * then shrinks that to about a third of the raw 16-bit samples. Nothing is
 * lost: decoding gives back every sample exactly.
 *
 * This module is the first stage and its inverse, pure arithmetic on typed
 * arrays. The DEFLATE stage belongs to whoever reads or writes the file:
 * `zlib` in the pipeline, `DecompressionStream` in the browser.
 *
 *     file  = deflateRaw(encodeHeightSamples(samples, width, height))
 *     samples = decodeHeightSamples(inflateRaw(file), width, height)
 */

/** Value of `MapHeightmap.encoding` for a file in this form. */
export const HEIGHTMAP_ENCODING = 'predicted-deflate-raw';

/**
 * What the neighbours that come before a sample predict for it: the plane
 * through the sample to the left, the one above and the one above left;
 * on the first row and in the first column the one neighbour there is; 0
 * for the first sample.
 */
function predict(samples: Uint16Array, width: number, index: number): number {
  const col = index % width;
  if (index < width) return col === 0 ? 0 : (samples[index - 1] as number);
  if (col === 0) return samples[index - width] as number;
  return (samples[index - 1] as number) + (samples[index - width] as number) - (samples[index - width - 1] as number);
}

/**
 * Turns samples into the bytes that are compressed: per sample the
 * difference from its prediction, folded so that small differences of
 * either sign are small numbers, all low bytes first, then all high bytes.
 *
 * @param samples `width * height` values, row by row.
 * @throws if `samples` does not have `width * height` entries.
 */
export function encodeHeightSamples(samples: Uint16Array, width: number, height: number): Uint8Array {
  const count = width * height;
  if (samples.length !== count) {
    throw new RangeError(`height codec: ${samples.length} samples, expected ${width} x ${height}`);
  }
  const bytes = new Uint8Array(count * 2);
  for (let index = 0; index < count; index++) {
    // the difference as a signed 16-bit number, then zigzag: 0, -1, 1, -2, ... become 0, 1, 2, 3, ...
    const difference = (((samples[index] as number) - predict(samples, width, index)) << 16) >> 16;
    const folded = ((difference << 1) ^ (difference >> 15)) & 0xffff;
    bytes[index] = folded & 0xff;
    bytes[count + index] = folded >> 8;
  }
  return bytes;
}

/**
 * The inverse of {@link encodeHeightSamples}.
 *
 * @throws if `bytes` does not have `2 * width * height` entries.
 */
export function decodeHeightSamples(bytes: Uint8Array, width: number, height: number): Uint16Array {
  const count = width * height;
  if (bytes.length !== count * 2) {
    throw new RangeError(`height codec: ${bytes.length} bytes, expected ${count * 2} for ${width} x ${height} samples`);
  }
  const samples = new Uint16Array(count);
  for (let index = 0; index < count; index++) {
    const folded = (bytes[index] as number) | ((bytes[count + index] as number) << 8);
    const difference = (folded >>> 1) ^ -(folded & 1);
    samples[index] = (predict(samples, width, index) + difference) & 0xffff;
  }
  return samples;
}
