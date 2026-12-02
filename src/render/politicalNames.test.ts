import { describe, expect, it } from 'vitest';
import { worldToHex } from '../shared/hex.ts';
import type { HexLayout } from '../shared/hex.ts';
import { MAX_NAME_ANGLE, fitName, hexagonToRect, placePoliticalNames } from './politicalNames.ts';
import type { NamePlacement } from './politicalNames.ts';

const layout: HexLayout = { size: 1, originX: 0, originZ: 0 };
const WIDTH = 30;
const HEIGHT = 24;

/** A map where `paint(col, row)` gives the owner of each hex, -1 for none. */
function owners(paint: (col: number, row: number) => number): Int16Array {
  const owner = new Int16Array(WIDTH * HEIGHT);
  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) owner[row * WIDTH + col] = paint(col, row);
  }
  return owner;
}

function ownerAt(owner: Int16Array, x: number, z: number): number {
  const hex = worldToHex({ x, z }, layout);
  if (hex.col < 0 || hex.col >= WIDTH || hex.row < 0 || hex.row >= HEIGHT) return -1;
  return owner[hex.row * WIDTH + hex.col] as number;
}

/** Checks that the written name lies on the polity's own ground. */
function expectInside(owner: Int16Array, placement: NamePlacement, aspect: number): void {
  const { width, height } = fitName(placement, aspect);
  const dx = Math.cos(placement.angle);
  const dz = Math.sin(placement.angle);
  for (const along of [-0.5, -0.25, 0, 0.25, 0.5]) {
    for (const across of [-0.5, 0, 0.5]) {
      const x = placement.x + dx * along * width - dz * across * height;
      const z = placement.z + dz * along * width + dx * across * height;
      expect(ownerAt(owner, x, z), `point ${along}, ${across}`).toBe(placement.polity);
    }
  }
}

describe('placePoliticalNames', () => {
  it('writes along a wide territory, level and centred', () => {
    const owner = owners((col, row) => (col >= 4 && col < 24 && row >= 8 && row < 13 ? 0 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(placement.polity).toBe(0);
    expect(placement.hexes).toBe(20 * 5);
    expect(Math.abs(placement.angle)).toBeLessThan(0.1);
    // 20 hexes of width sqrt(3): the strip takes most of it
    expect(placement.length).toBeGreaterThan(20 * Math.sqrt(3) * 0.8);
    expect(placement.length).toBeLessThanOrEqual(20 * Math.sqrt(3) + 0.01);
    expect(placement.x).toBeCloseTo(((4 + 23) / 2) * Math.sqrt(3), -1);
    expectInside(owner, placement, 3);
    expectInside(owner, placement, 8);
    const fitted = fitName(placement, 3);
    expect(fitted.width / fitted.height).toBeCloseTo(3);
    expect(fitted.height).toBeGreaterThan(2);
  });

  it('tilts the name along a diagonal territory', () => {
    // a band running from the north-west to the south-east
    const owner = owners((col, row) => (Math.abs(col * Math.sqrt(3) - row * 1.5 * 1.2 - 4) < 5 ? 3 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(placement.polity).toBe(3);
    expect(placement.angle).toBeGreaterThan(0.3);
    expect(placement.angle).toBeLessThanOrEqual(MAX_NAME_ANGLE);
    expectInside(owner, placement, 4);
  });

  it('never tilts past the limit, even for a territory that runs north to south', () => {
    const owner = owners((col, row) => (col >= 10 && col < 14 && row >= 2 && row < 22 ? 1 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(Math.abs(placement.angle)).toBeLessThanOrEqual(MAX_NAME_ANGLE + 1e-9);
    expectInside(owner, placement, 2);
  });

  it('keeps the name inside an L-shaped territory, whose centroid is outside it', () => {
    const owner = owners((col, row) => {
      const upright = col >= 3 && col < 7 && row >= 2 && row < 20;
      const foot = col >= 3 && col < 26 && row >= 16 && row < 20;
      return upright || foot ? 2 : -1;
    });
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(ownerAt(owner, placement.x, placement.z)).toBe(2);
    expectInside(owner, placement, 3);
  });

  it('uses the largest piece of a territory in several pieces', () => {
    const owner = owners((col, row) => {
      if (col >= 1 && col < 4 && row >= 1 && row < 4) return 5; // an exclave of 9
      if (col >= 12 && col < 24 && row >= 10 && row < 18) return 5; // the mainland
      return -1;
    });
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(placement.hexes).toBe(12 * 8);
    expect(placement.x).toBeGreaterThan(12 * Math.sqrt(3));
    expectInside(owner, placement, 3);
  });

  it('gives one placement per polity that owns land, in polity order, and none for the others', () => {
    const owner = owners((col) => (col < 10 ? 4 : col < 20 ? 1 : -2));
    const placements = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placements.map((p) => p.polity)).toEqual([1, 4]);
    for (const placement of placements) expectInside(owner, placement, 2);
    expect(placePoliticalNames(WIDTH, HEIGHT, owners(() => -1), layout)).toEqual([]);
  });

  it('copes with a territory of one hex', () => {
    const owner = owners((col, row) => (col === 5 && row === 5 ? 0 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(placement.hexes).toBe(1);
    expect(ownerAt(owner, placement.x, placement.z)).toBe(0);
    expect(placement.length).toBeGreaterThan(0);
    expect(placement.height).toBeGreaterThan(0);
  });
});

describe('the other strips of a territory', () => {
  it('lie inside the territory, apart from each other, the roomier first', () => {
    const owner = owners((col, row) => (col >= 3 && col < 27 && row >= 4 && row < 20 ? 2 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    const strips = placement.alternates();
    expect(strips.length).toBeGreaterThan(4);
    // worked out once
    expect(placement.alternates()).toBe(strips);
    for (const strip of strips) {
      expect(ownerAt(owner, strip.x, strip.z)).toBe(2);
      for (const along of [-0.4, 0.4]) {
        expect(ownerAt(owner, strip.x + Math.cos(strip.angle) * along * strip.length, strip.z + Math.sin(strip.angle) * along * strip.length)).toBe(2);
      }
    }
    const room = (strip: { height: number; length: number }): number => Math.min(strip.height, strip.length / 3);
    for (let i = 1; i < strips.length; i++) expect(room(strips[i]!)).toBeLessThanOrEqual(room(strips[i - 1]!) + 1e-9);
    // spread over the territory, not all around the best one
    const far = strips.filter((strip) => Math.hypot(strip.x - placement.x, strip.z - placement.z) > 6);
    expect(far.length).toBeGreaterThan(2);
  });

  it('are every hex of a small territory, and a level strip beside every tilted one', () => {
    // a diagonal band, three hexes wide
    const owner = owners((col, row) => (Math.abs(col - row) <= 1 && row >= 3 && row < 12 ? 0 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement).toBeDefined();
    if (placement === undefined) return;
    expect(Math.abs(placement.angle)).toBeGreaterThan(0.3);
    const strips = placement.alternates();
    expect(strips.some((strip) => strip.angle === 0)).toBe(true);
    expect(strips.some((strip) => strip.angle === placement.angle)).toBe(true);
    for (const strip of strips) expect(ownerAt(owner, strip.x, strip.z)).toBe(0);
  });

  it('knows its bounds, and the ground of other polities', () => {
    const owner = owners((col, row) => (col >= 4 && col < 10 && row >= 4 && row < 9 ? 0 : col >= 10 && col < 14 ? 3 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout);
    expect(placement?.polity).toBe(0);
    if (placement === undefined) return;
    const { bounds } = placement;
    expect(bounds.minX).toBeCloseTo(4 * Math.sqrt(3), 6);
    expect(bounds.maxX).toBeCloseTo(9.5 * Math.sqrt(3), 6);
    expect(bounds.minZ).toBeCloseTo(4 * 1.5, 6);
    expect(bounds.maxZ).toBeCloseTo(8 * 1.5, 6);
    expect(placement.foreign(placement.x, placement.z)).toBe(false);
    // east of it lies polity 3, west of it nobody, and beyond the map nothing
    expect(placement.foreign(11.5 * Math.sqrt(3), 6 * 1.5)).toBe(true);
    expect(placement.foreign(1 * Math.sqrt(3), 6 * 1.5)).toBe(false);
    expect(placement.foreign(-50, -50)).toBe(false);
  });

  describe('on the ground', () => {
    // polity 0 on columns 4 to 9 of rows 4 to 8, polity 3 east of it, nobody west of it
    const owner = owners((col, row) => (col >= 4 && col < 10 && row >= 4 && row < 9 ? 0 : col >= 10 && col < 14 ? 3 : -1));
    const [placement] = placePoliticalNames(WIDTH, HEIGHT, owner, layout) as [NamePlacement];
    const SQRT3 = Math.sqrt(3);
    const z = 6 * 1.5;
    // in row 6: the flat east side of the hex of column 9, where polity 3 begins, and the flat west side of the hex of column 4
    const border = 9 * SQRT3 + SQRT3 / 2;
    const shore = 4 * SQRT3 - SQRT3 / 2;

    it('tells its own hexes from the rest', () => {
      expect(placement.own(6 * SQRT3, z)).toBe(true);
      expect(placement.own(11 * SQRT3, z)).toBe(false);
      expect(placement.own(1 * SQRT3, z)).toBe(false);
      expect(placement.own(-50, -50)).toBe(false);
    });

    it('knows whether a rectangle keeps off the land of others, by the outlines of their hexes', () => {
      expect(placement.clear(6 * SQRT3, z, 1, 0, 4, 1)).toBe(true);
      // a tenth of a hex over the border, level and turned round
      expect(placement.clear(border - 2 + 0.1, z, 1, 0, 4, 1)).toBe(false);
      expect(placement.clear(border - 2 + 0.1, z, -1, 0, 4, 1)).toBe(false);
      expect(placement.clear(border - 2 - 0.1, z, 1, 0, 4, 1)).toBe(true);
      // rows 5 and 7 are shifted half a hex east: a name three rows high has more room there, but row 6 still ends at the border
      expect(placement.clear(border - 0.5 + 0.1, z, 1, 0, 1, 3)).toBe(false);
      // a tilted one reaches over with a corner
      expect(placement.clear(border - 1.2, z, Math.cos(0.5), Math.sin(0.5), 4, 1)).toBe(false);
      expect(placement.clear(border - 2.2, z, Math.cos(0.5), Math.sin(0.5), 4, 1)).toBe(true);
      // open ground is nobody's
      expect(placement.clear(shore - 3, z, 1, 0, 4, 1)).toBe(true);
    });

    it('keeps a margin to the land of others where one is asked for', () => {
      // 0.36 short of the border
      const x = border - 0.36 - 0.5;
      expect(placement.clear(x, z, 1, 0, 1, 1)).toBe(true);
      expect(placement.clear(x, z, 1, 0, 1, 1, 0.3)).toBe(true);
      expect(placement.clear(x, z, 1, 0, 1, 1, 0.4)).toBe(false);
    });

    it('measures the gap from a rectangle to its own territory', () => {
      const beside = (gap: number): number => placement.gap(shore - gap - 1, z, 1, 0, 2, 1, 1);
      expect(beside(0.2)).toBeCloseTo(0.2, 9);
      expect(beside(0.7)).toBeCloseTo(0.7, 9);
      // touching or overlapping is no gap, and beyond the limit nothing is found
      expect(beside(0)).toBeCloseTo(0, 9);
      expect(beside(-0.5)).toBe(0);
      expect(beside(1.5)).toBe(Infinity);
      // off a corner of the territory the gap is measured to the corner of the hex
      const corner = { x: 4 * SQRT3, z: 4 * 1.5 - 1 };
      expect(placement.gap(corner.x, corner.z - 0.3 - 0.5, 1, 0, 0.2, 1, 2)).toBeCloseTo(0.3, 9);
    });

    it('offers hexes all over the piece, and the hexes of its shore', () => {
      const anchors = placement.anchors();
      expect(anchors).toHaveLength(30);
      for (const anchor of anchors) expect(placement.own(anchor.x, anchor.z)).toBe(true);
      expect(placement.anchors()).toBe(anchors);
      const shoreHexes = placement.shore();
      // the west side and the two ends, not the side along polity 3: the hexes of column 9 in rows 5 to 7 have no open ground by them
      expect(shoreHexes.length).toBe(15);
      for (const hex of shoreHexes) {
        expect(placement.own(hex.x, hex.z)).toBe(true);
        const { col, row } = worldToHex(hex, layout);
        expect(col === 9 && row > 4 && row < 8).toBe(false);
      }
    });
  });
});

describe('hexagonToRect', () => {
  /** The corners of a hex of size 1 around a point, as x, y pairs. */
  const hexagon = (x: number, y: number): number[] =>
    [0, 1, 2, 3, 4, 5].flatMap((i) => {
      const angle = (Math.PI / 180) * (60 * i + 30);
      return [x + Math.cos(angle), y - Math.sin(angle)];
    });

  it('gives the gap between a hexagon and a rectangle that are apart', () => {
    // side to side: the flat side of the hexagon faces the rectangle
    expect(hexagonToRect(hexagon(5, 0), 1, 1)).toBeCloseTo(5 - Math.sqrt(3) / 2 - 1, 9);
    // point to side
    expect(hexagonToRect(hexagon(0, 3), 1, 1)).toBeCloseTo(1, 9);
    // a corner of the rectangle to a slanted side of the hexagon
    const diagonal = hexagonToRect(hexagon(2.5, 2.5), 1, 1);
    expect(diagonal).toBeGreaterThan(0);
    expect(diagonal).toBeLessThan(Math.hypot(1.5, 1.5) - Math.sqrt(3) / 2);
  });

  it('gives minus the depth where they reach into each other', () => {
    expect(hexagonToRect(hexagon(0, 0), 0.1, 0.1)).toBeLessThan(0);
    expect(hexagonToRect(hexagon(1 + Math.sqrt(3) / 2 - 0.25, 0), 1, 1)).toBeCloseTo(-0.25, 9);
    // their rectangles overlap, they do not: the corner of the rectangle lies beyond a slanted side
    expect(hexagonToRect(hexagon(1 + 0.8, 1 + 0.9), 1, 1)).toBeGreaterThan(0);
  });
});
