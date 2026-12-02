import { describe, expect, it } from 'vitest';
import { createFixtureMap } from './fixtureMap.ts';
import { HEIGHTMAP_ENCODING, decodeHeightSamples, encodeHeightSamples } from './heightCodec.ts';
import { parseMapData, serializeMapData } from './mapData.ts';

/** A deterministic generator, so that a failure can be repeated. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function roundTrip(samples: Uint16Array, width: number, height: number): Uint16Array {
  return decodeHeightSamples(encodeHeightSamples(samples, width, height), width, height);
}

describe('the height codec', () => {
  it('gives back every sample of a rolling terrain exactly', () => {
    const width = 97;
    const height = 61;
    const samples = new Uint16Array(width * height);
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        samples[j * width + i] = Math.round(22000 + 3000 * Math.sin(i / 9) * Math.cos(j / 7) + 400 * Math.sin(i * j * 0.01));
      }
    }
    expect(roundTrip(samples, width, height)).toEqual(samples);
  });

  it('gives back noise, the extremes and jumps across the whole range exactly', () => {
    const next = random(41);
    const width = 53;
    const height = 37;
    const samples = new Uint16Array(width * height);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.floor(next() * 65536);
    samples[0] = 65535;
    samples[1] = 0;
    samples[2] = 65535;
    samples[width] = 0;
    samples[samples.length - 1] = 65535;
    expect(roundTrip(samples, width, height)).toEqual(samples);
    expect(roundTrip(new Uint16Array(width * height).fill(65535), width, height)).toEqual(new Uint16Array(width * height).fill(65535));
  });

  it('handles a single row, a single column and a single sample', () => {
    const row = Uint16Array.from([5, 9, 65535, 0, 12]);
    expect(roundTrip(row, 5, 1)).toEqual(row);
    expect(roundTrip(row, 1, 5)).toEqual(row);
    expect(roundTrip(Uint16Array.from([777]), 1, 1)).toEqual(Uint16Array.from([777]));
    expect(roundTrip(new Uint16Array(0), 0, 0)).toEqual(new Uint16Array(0));
  });

  it('turns smooth terrain into small numbers: low bytes first, then high bytes that are nearly all zero', () => {
    const width = 64;
    const height = 64;
    const samples = new Uint16Array(width * height);
    // a tilted plane: every sample is exactly what its neighbours predict
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) samples[j * width + i] = 20000 + 3 * i + 5 * j;
    const bytes = encodeHeightSamples(samples, width, height);
    expect(bytes).toHaveLength(width * height * 2);
    const count = width * height;
    // all but the first row and the first column are predicted exactly
    let zeros = 0;
    for (let k = 0; k < count; k++) if (bytes[k] === 0 && bytes[count + k] === 0) zeros++;
    expect(zeros).toBe((width - 1) * (height - 1));
    // the high bytes: only the very first sample has one
    expect(bytes.subarray(count).filter((b) => b !== 0)).toHaveLength(1);
  });

  it('refuses samples or bytes that do not fit the size given', () => {
    expect(() => encodeHeightSamples(new Uint16Array(10), 3, 3)).toThrow(/10 samples, expected 3 x 3/);
    expect(() => decodeHeightSamples(new Uint8Array(17), 3, 3)).toThrow(/17 bytes, expected 18/);
    // the raw 16-bit file of the old format has the right number of bytes and decodes to something else: the
    // map header, not the size, is what tells the forms apart
    expect(decodeHeightSamples(new Uint8Array(18), 3, 3)).toEqual(new Uint16Array(9));
  });
});

describe('parseMapData and the heightmap encoding', () => {
  const { json, buffers } = serializeMapData(createFixtureMap(), 'fixture');

  it('reads a map whose heightmap is in the packed form', () => {
    expect(parseMapData(json, buffers).heightmap.encoding).toBe(HEIGHTMAP_ENCODING);
  });

  it('says clearly when it is given an old map file, with a raw heightmap', () => {
    const header = JSON.parse(json) as { heightmap: Record<string, unknown> };
    delete header.heightmap.encoding;
    expect(() => parseMapData(JSON.stringify(header), buffers)).toThrow(/old map file.*raw 16-bit samples.*npm run pipeline/);
  });

  it('refuses a heightmap in a form it does not know', () => {
    const header = JSON.parse(json) as { heightmap: Record<string, unknown> };
    header.heightmap.encoding = 'something-else';
    expect(() => parseMapData(JSON.stringify(header), buffers)).toThrow(/packed as "something-else", expected "predicted-deflate-raw"/);
  });
});
