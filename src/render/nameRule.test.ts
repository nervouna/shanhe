import { describe, expect, it } from 'vitest';
import { hexToWorld } from '../shared/hex.ts';
import type { HexLayout } from '../shared/hex.ts';
import { checkNameRule } from './nameRule.ts';
import type { WrittenName } from './nameRule.ts';

const layout: HexLayout = { size: 1, originX: 0, originZ: 0 };
const WIDTH = 30;
const HEIGHT = 24;
const SQRT3 = Math.sqrt(3);

// polity 0 on columns 4 to 9 of rows 4 to 8, polity 3 east of it on columns 10 to 13 of every row, nobody elsewhere
const owner = new Int16Array(WIDTH * HEIGHT);
for (let row = 0; row < HEIGHT; row++) {
  for (let col = 0; col < WIDTH; col++) {
    owner[row * WIDTH + col] = col >= 4 && col < 10 && row >= 4 && row < 9 ? 0 : col >= 10 && col < 14 ? 3 : -1;
  }
}

/** A name of polity 0 as a rectangle on the ground, turned by `angle`. */
function name(x: number, z: number, wide: number, tall: number, where: 'inside' | 'beside', angle = 0): WrittenName {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const ground = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => ({
    x: x + (dx * a * wide) / 2 + (dz * b * tall) / 2,
    z: z + (dz * a * wide) / 2 - (dx * b * tall) / 2,
  }));
  return { polity: 0, ground, tall, where };
}

const check = (written: WrittenName): string[] => checkNameRule([written], owner, WIDTH, HEIGHT, layout, (polity) => `P${polity}`).violations;
const middle = hexToWorld({ col: 6, row: 6 }, layout);
// the flat east side of the hex of column 9 in row 6, which is the border with polity 3
const border = hexToWorld({ col: 9, row: 6 }, layout).x + SQRT3 / 2;
// and the flat west side of the hex of column 4 in that row, with open ground beyond
const shore = hexToWorld({ col: 4, row: 6 }, layout).x - SQRT3 / 2;

describe('checkNameRule', () => {
  it('passes a name on its own territory, level or tilted, and counts it', () => {
    const report = checkNameRule([name(middle.x, middle.z, 4, 1.2, 'inside'), name(middle.x, middle.z, 4, 1.2, 'inside', 0.6)], owner, WIDTH, HEIGHT, layout);
    expect(report.violations).toEqual([]);
    expect(report.inside).toBe(2);
    expect(report.beside).toBe(0);
  });

  it('finds a name that reaches over a hex of another polity, by however little', () => {
    // its east end is a tenth of a hex beyond the border
    const reaching = name(border - 2 + 0.1, middle.z, 4, 1, 'inside');
    expect(check(reaching)).toEqual(['P0 (inside) lies over the land of P3']);
    // up to the border it is fine: the outline is shared
    expect(check(name(border - 2, middle.z, 4, 1, 'inside'))).toEqual([]);
    // a corner of a tilted name is enough
    expect(check(name(border - 1.2, middle.z, 4, 1, 'inside', 0.5))).toEqual(['P0 (inside) lies over the land of P3']);
  });

  it('looks at the outlines of the hexes, not their middles', () => {
    // a small name in the western edge of the neighbour's hex of column 10, well short of the middle of that hex:
    // no middle of a foreign hex is under it, and still it lies on foreign land
    const tip = name(border + 0.2, middle.z, 0.5, 0.4, 'beside');
    expect(check(tip).some((line) => line.includes('lies over the land of P3'))).toBe(true);
  });

  it('wants the middle of a name that is said to be inside on a hex of its polity', () => {
    // half on its own land, its middle on open ground west of it
    expect(check(name(shore - 0.5, middle.z, 3, 1, 'inside'))).toEqual(['P0 (inside) has its middle off its own territory']);
    expect(check(name(shore - 0.5, middle.z, 3, 1, 'beside'))).toEqual([]);
  });

  it('wants a name beside its territory within half its height of it', () => {
    const tall = 1;
    const beside = (gap: number): WrittenName => name(shore - gap - 1.5, middle.z, 3, tall, 'beside');
    expect(check(beside(0.2))).toEqual([]);
    expect(check(beside(0.5))).toEqual([]);
    expect(check(beside(0.6))).toEqual(['P0 (beside) is 0.60 of its height away from its territory']);
    // far from every hex of its polity
    expect(check(name(shore - 12, middle.z, 3, tall, 'beside'))[0]).toMatch(/away from its territory/);
    const report = checkNameRule([beside(0.2)], owner, WIDTH, HEIGHT, layout);
    expect(report.beside).toBe(1);
    expect(report.inside).toBe(0);
  });

  it('finds a name beside its territory that lies on a neighbour', () => {
    // east of the border, touching its own land but written on polity 3
    expect(check(name(border + 1.6, middle.z, 3, 1, 'beside'))).toEqual(['P0 (beside) lies over the land of P3']);
  });
});
