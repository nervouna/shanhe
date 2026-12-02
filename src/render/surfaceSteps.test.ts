import { describe, expect, it } from 'vitest';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { createSurface, createSurfaceInSteps } from './heightField.ts';
import { loadRealMap } from './realMapForTests.ts';

/** The first index at which two arrays differ, or -1: a loop, since the arrays of the real map are large. */
function firstDifference(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return i;
  return -1;
}

describe('createSurfaceInSteps', () => {
  it('gives the surface of createSurface, with a pause after every few rows of the heightmap', { timeout: 60_000 }, async () => {
    const real = await loadRealMap();
    let pauses = 0;
    const stepped = await createSurfaceInSteps(real.map, real.heightmap, () => {
      pauses++;
      return Promise.resolve();
    });
    const whole = createSurface(real.map, real.heightmap);
    // the relief of the real map is far too much for one task: it is cut into many
    expect(pauses).toBeGreaterThan(8);
    expect(stepped.field.cols).toBe(whole.field.cols);
    expect(stepped.field.rows).toBe(whole.field.rows);
    expect(stepped.field.minY).toBe(whole.field.minY);
    expect(stepped.field.maxY).toBe(whole.field.maxY);
    expect(firstDifference(stepped.field.heights, whole.field.heights)).toBe(-1);
    expect(firstDifference(stepped.waterLevel, whole.waterLevel)).toBe(-1);
    expect(stepped.lakes?.levels).toEqual(whole.lakes?.levels);
  });

  it('needs no pause for a map without a heightmap file', async () => {
    const map = createFixtureMap();
    let pauses = 0;
    const stepped = await createSurfaceInSteps(map, undefined, () => {
      pauses++;
      return Promise.resolve();
    });
    expect(pauses).toBe(0);
    expect(firstDifference(stepped.field.heights, createSurface(map).field.heights)).toBe(-1);
  });

  it('rejects a heightmap of the wrong size', async () => {
    const real = await loadRealMap();
    await expect(createSurfaceInSteps(real.map, new Uint16Array(7), () => Promise.resolve())).rejects.toThrow(/heightmap/);
  });
});
