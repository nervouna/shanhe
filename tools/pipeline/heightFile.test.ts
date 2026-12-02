import { describe, expect, it } from 'vitest';
import {
  HEIGHTMAP_BASE_METRES,
  HEIGHTMAP_DEEP_METRES,
  HEIGHTMAP_DEEP_STEP_METRES,
  HEIGHTMAP_METRES_PER_UNIT,
  HEIGHTMAP_SHORE_METRES,
  HEIGHTMAP_STEP_METRES,
} from './config.ts';
import { heightSample, heightStep, heightTolerance, packHeightmap, sampleMetres, unpackHeightmap } from './heightFile.ts';

describe('heightSample', () => {
  it('stores every elevation within half the step that holds there', () => {
    for (let metres = -10990; metres <= 8900; metres += 0.37) {
      const stored = sampleMetres(heightSample(metres));
      expect(Math.abs(stored - metres), `${metres} m stored as ${stored} m`).toBeLessThanOrEqual(heightTolerance(metres));
    }
    expect(heightTolerance(500)).toBe(HEIGHTMAP_STEP_METRES / 2 + HEIGHTMAP_METRES_PER_UNIT / 2);
    expect(heightTolerance(-4000)).toBe(HEIGHTMAP_DEEP_STEP_METRES / 2 + HEIGHTMAP_METRES_PER_UNIT / 2);
    expect(heightTolerance(3)).toBe(HEIGHTMAP_METRES_PER_UNIT);
  });

  it('keeps every half metre near sea level, where the shore is drawn', () => {
    for (let metres = -HEIGHTMAP_SHORE_METRES; metres <= HEIGHTMAP_SHORE_METRES; metres += HEIGHTMAP_METRES_PER_UNIT) {
      expect(sampleMetres(heightSample(metres))).toBe(metres);
    }
    expect(sampleMetres(heightSample(0))).toBe(0);
    // so ground just under water stays under water, and a low beach stays dry
    expect(sampleMetres(heightSample(-0.5))).toBe(-0.5);
    expect(sampleMetres(heightSample(0.5))).toBe(0.5);
    expect(heightStep(HEIGHTMAP_SHORE_METRES)).toBe(HEIGHTMAP_METRES_PER_UNIT);
    expect(heightStep(HEIGHTMAP_SHORE_METRES + 0.5)).toBe(HEIGHTMAP_STEP_METRES);
  });

  it('stores what it stores again unchanged', () => {
    for (let metres = -10990; metres <= 8900; metres += 3.7) {
      const value = heightSample(metres);
      expect(heightSample(sampleMetres(value))).toBe(value);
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

  it('puts land on its steps and the deep sea floor on its coarse steps, counted from sea level', () => {
    for (let metres = 20; metres < 8000; metres += 7.3) {
      expect(sampleMetres(heightSample(metres)) % HEIGHTMAP_STEP_METRES).toBe(0);
    }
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
