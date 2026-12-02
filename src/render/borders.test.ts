import { Color } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { hexToWorld, worldToHex } from '../shared/hex.ts';
import { Terrain } from '../shared/mapData.ts';
import { createSurface, sampleHeight } from './heightField.ts';
import { buildBorders, landlessHexes } from './overlays.ts';
import { loadRealMap } from './realMapForTests.ts';
import { createFlatMap } from './testMaps.ts';

describe('the borders of the real map', () => {
  it('follow the shore: no stretch lies on open sea towards water nobody owns', async () => {
    const { map, heightmap } = await loadRealMap();
    const surface = createSurface(map, heightmap);
    const layout = map.projection.hexLayout;
    const geometry = buildBorders(surface, map.owner, map.polities.map((polity) => new Color().setHex(polity.color)));
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex();
    if (index === null) throw new Error('the borders have no index');
    let quads = 0;
    let atSea = 0;
    for (let t = 0; t < index.count; t += 6) {
      // a stretch of border is two triangles on four vertices
      let x = 0;
      let z = 0;
      const corners = new Set<number>();
      for (let k = 0; k < 6; k++) corners.add(index.getX(t + k));
      for (const v of corners) {
        x += position.getX(v) / corners.size;
        z += position.getZ(v) / corners.size;
      }
      quads++;
      // well under water where it lies, and half-way to the middle of its hex
      const hex = worldToHex({ x, z }, layout);
      const centre = hexToWorld(hex, layout);
      const wet = (px: number, pz: number): boolean => sampleHeight(surface.field, px, pz) < -0.05 * layout.size;
      if (!wet(x, z) || !wet((x + centre.x) / 2, (z + centre.z) / 2)) continue;
      // between two polities a border at sea stays
      let foreign = false;
      for (const [dx, dz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) {
        const other = worldToHex({ x: x + dx * layout.size, z: z + dz * layout.size }, layout);
        if (other.col < 0 || other.col >= map.width || other.row < 0 || other.row >= map.height) continue;
        const owner = map.owner[other.row * map.width + other.col] as number;
        if (owner >= 0 && owner !== map.owner[hex.row * map.width + hex.col]) foreign = true;
      }
      if (!foreign) atSea++;
    }
    // the land borders are all there
    expect(quads).toBeGreaterThan(15_000);
    expect(atSea, `${atSea} of ${quads} stretches at sea`).toBeLessThan(quads * 0.002);
    geometry.dispose();
  });
});

describe('landlessHexes', () => {
  const WIDTH = 12;
  const HEIGHT = 10;
  const at = (col: number, row: number): number => row * WIDTH + col;

  it('marks the patches of one owner that are water only, and nothing else', () => {
    const map = createFlatMap({ width: WIDTH, height: HEIGHT, metres: 10 });
    const owner = new Int16Array(WIDTH * HEIGHT).fill(-1);
    // polity 0: land with waters before its coast, in one piece
    for (let row = 1; row < 4; row++) for (let col = 1; col < 5; col++) owner[at(col, row)] = 0;
    for (let row = 1; row < 4; row++) map.terrain[at(4, row)] = Terrain.Coast;
    // and a hex of open sea far from it
    owner[at(9, 2)] = 0;
    map.terrain[at(9, 2)] = Terrain.Ocean;
    // polity 1: two hexes of sea side by side, and an island of one hex
    owner[at(7, 7)] = 1;
    owner[at(8, 7)] = 1;
    map.terrain[at(7, 7)] = Terrain.Ocean;
    map.terrain[at(8, 7)] = Terrain.Coast;
    owner[at(2, 7)] = 1;
    // a lake nobody owns is nobody's patch
    map.terrain[at(10, 8)] = Terrain.Lake;

    const landless = landlessHexes(map, owner);
    const marked = [...landless.keys()].filter((hex) => landless[hex] === 1).sort((a, b) => a - b);
    expect(marked).toEqual([at(9, 2), at(7, 7), at(8, 7)].sort((a, b) => a - b));
    // the waters of polity 0 that touch its land are part of its territory
    expect(landless[at(4, 2)]).toBe(0);
    expect(landless[at(2, 7)]).toBe(0);
  });

  it('marks nothing on a map without owned water', () => {
    const map = createFlatMap({ width: WIDTH, height: HEIGHT, metres: 10 });
    const owner = new Int16Array(WIDTH * HEIGHT).fill(-1);
    owner[at(3, 3)] = 2;
    expect(landlessHexes(map, owner).some((value) => value === 1)).toBe(false);
  });
});
