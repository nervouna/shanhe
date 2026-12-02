import { describe, expect, it } from 'vitest';
import {
  HEIGHTMAP_BASE_METRES,
  HEIGHTMAP_DEEP_METRES,
  HEIGHTMAP_DEEP_STEP_METRES,
  HEIGHTMAP_METRES_PER_UNIT,
} from './config.ts';
import { heightSample, heightTolerance, packHeightmap, sampleMetres, unpackHeightmap } from './heightFile.ts';

describe('heightSample', () => {
  it('stores land and shallow water within a metre and the deep sea floor within its coarse step', () => {
    for (let metres = -10990; metres <= 8900; metres += 0.37) {
      const stored = sampleMetres(heightSample(metres));
      expect(Math.abs(stored - metres), `${metres} m stored as ${stored} m`).toBeLessThanOrEqual(heightTolerance(metres));
    }
    expect(heightTolerance(500)).toBeLessThanOrEqual(HEIGHTMAP_METRES_PER_UNIT / 2 + 0.25);
    expect(heightTolerance(-4000)).toBeLessThanOrEqual(HEIGHTMAP_DEEP_STEP_METRES / 2 + 0.25);
  });

  it('stores sea level exactly and never moves a sample across it', () => {
    expect(sampleMetres(heightSample(0))).toBe(0);
    for (let metres = -40; metres <= 40; metres += 0.25) {
      const stored = sampleMetres(heightSample(metres));
      if (metres > 0) expect(stored).toBeGreaterThanOrEqual(0);
      if (metres < 0) expect(stored).toBeLessThanOrEqual(0);
    }
  });

  it('never turns a slope around', () => {
    let previous = -Infinity;
    for (let metres = -10990; metres <= 8900; metres += 0.25) {
      const value = heightSample(metres);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  it('puts the deep sea floor on its steps, counted from sea level', () => {
    for (let metres = -10990; metres < HEIGHTMAP_DEEP_METRES - HEIGHTMAP_DEEP_STEP_METRES; metres += 7.3) {
      expect(Math.abs(sampleMetres(heightSample(metres)) % HEIGHTMAP_DEEP_STEP_METRES)).toBe(0);
    }
  });

  it('keeps within the 16 bits of a sample', () => {
    expect(heightSample(-50000)).toBe(0);
    expect(heightSample(1e9)).toBe(65535);
    expect(sampleMetres(0)).toBe(HEIGHTMAP_BASE_METRES);
  });
});

describe('packHeightmap and unpackHeightmap', () => {
  const width = 120;
  const height = 80;
  const samples = new Uint16Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      samples[j * width + i] = heightSample(2500 * Math.sin(i / 11) * Math.cos(j / 13) + 300 * Math.sin(i * 0.9) - 800);
    }
  }

  it('reads back exactly what was packed, through DEFLATE', () => {
    const file = packHeightmap(samples, width, height);
    expect(unpackHeightmap(file, width, height)).toEqual(samples);
  });

  it('packs to well under the raw 16-bit samples', () => {
    expect(packHeightmap(samples, width, height).byteLength).toBeLessThan(samples.byteLength * 0.6);
  });

  it('refuses a file in another form or of another size', () => {
    const raw = new Uint8Array(samples.buffer.slice(0));
    expect(() => unpackHeightmap(raw, width, height)).toThrow(/heightmap file: not in the packed form|height codec/);
    const file = packHeightmap(samples, width, height);
    expect(() => unpackHeightmap(file, width + 1, height)).toThrow(/height codec: .* bytes, expected/);
    expect(() => unpackHeightmap(file.subarray(0, file.length - 9), width, height)).toThrow();
  });
});
