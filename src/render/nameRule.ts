/**
 * The rule of where a polity's name may be written, checked from a layout
 * and the owners of the hexes alone: on its own territory, or beside it on
 * sea or land nobody owns and touching it, and never over a hex of another
 * polity. Tests use this; it shares no code with the solver that places
 * the names (`nameLayout.ts`), and looks at every hex near a name.
 */

import { hexCorners, hexToWorld, worldToHex } from '../shared/hex.ts';
import type { HexLayout } from '../shared/hex.ts';

interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** A name as written, as `BoardLayout.names` reports it. */
export interface WrittenName {
  readonly polity: number;
  /** The four corners of the name on the ground, in order around it. */
  readonly ground: readonly GroundPoint[];
  /** The height of the name on the ground. */
  readonly tall: number;
  readonly where: 'inside' | 'beside';
}

export interface NameRuleReport {
  /** One line per name that breaks the rule. */
  readonly violations: string[];
  readonly inside: number;
  readonly beside: number;
}

/** How deep two convex shapes reach into each other: at most 0 when they are apart. */
function overlapDepth(a: readonly GroundPoint[], b: readonly GroundPoint[]): number {
  let depth = Infinity;
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i] as GroundPoint;
      const q = polygon[(i + 1) % polygon.length] as GroundPoint;
      const length = Math.hypot(q.x - p.x, q.z - p.z);
      if (length < 1e-12) continue;
      const nx = (q.z - p.z) / length;
      const nz = (p.x - q.x) / length;
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (const point of a) {
        const along = point.x * nx + point.z * nz;
        minA = Math.min(minA, along);
        maxA = Math.max(maxA, along);
      }
      for (const point of b) {
        const along = point.x * nx + point.z * nz;
        minB = Math.min(minB, along);
        maxB = Math.max(maxB, along);
      }
      depth = Math.min(depth, maxA - minB, maxB - minA);
    }
  }
  return depth;
}

function pointToSegment(p: GroundPoint, a: GroundPoint, b: GroundPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq));
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

/** The gap between two convex shapes, 0 where they touch or overlap. */
function gapBetween(a: readonly GroundPoint[], b: readonly GroundPoint[]): number {
  if (overlapDepth(a, b) > 0) return 0;
  let gap = Infinity;
  for (const [points, polygon] of [[a, b], [b, a]] as const) {
    for (const p of points) {
      for (let i = 0; i < polygon.length; i++) {
        gap = Math.min(gap, pointToSegment(p, polygon[i] as GroundPoint, polygon[(i + 1) % polygon.length] as GroundPoint));
      }
    }
  }
  return gap;
}

/**
 * Checks every written name against the rule.
 *
 * @param owner per hex, as `MapData.owner`: a polity index, or negative for sea, unowned land and off the map.
 * @param label names a polity in the lines of the report.
 */
export function checkNameRule(
  names: readonly WrittenName[],
  owner: ArrayLike<number>,
  width: number,
  height: number,
  layout: HexLayout,
  label: (polity: number) => string = String,
): NameRuleReport {
  const violations: string[] = [];
  // a hair of a shared edge is no overlap
  const hair = layout.size * 1e-6;
  let inside = 0;
  let beside = 0;
  for (const name of names) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let midX = 0;
    let midZ = 0;
    for (const p of name.ground) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      midX += p.x / name.ground.length;
      midZ += p.z / name.ground.length;
    }
    // every hex that can touch the name or lie within half its height of it
    const reach = name.tall / 2 + layout.size * 2;
    const from = worldToHex({ x: minX - reach, z: minZ - reach }, layout);
    const to = worldToHex({ x: maxX + reach, z: maxZ + reach }, layout);
    const foreign = new Set<number>();
    let gap = Infinity;
    for (let row = Math.max(0, from.row - 1); row <= Math.min(height - 1, to.row + 1); row++) {
      for (let col = Math.max(0, from.col - 1); col <= Math.min(width - 1, to.col + 1); col++) {
        const other = owner[row * width + col] as number;
        if (other < 0) continue;
        const hexagon = hexCorners({ col, row }, layout);
        if (other === name.polity) gap = Math.min(gap, gapBetween(name.ground, hexagon));
        else if (overlapDepth(name.ground, hexagon) > hair) foreign.add(other);
      }
    }
    const who = label(name.polity);
    if (foreign.size > 0) violations.push(`${who} (${name.where}) lies over the land of ${[...foreign].map(label).join(', ')}`);
    if (name.where === 'beside') {
      beside++;
      if (!(gap <= name.tall / 2 + hair)) {
        violations.push(`${who} (beside) is ${(gap / name.tall).toFixed(2)} of its height away from its territory`);
      }
    } else {
      inside++;
      const middle = worldToHex({ x: midX, z: midZ }, layout);
      const under = middle.col >= 0 && middle.col < width && middle.row >= 0 && middle.row < height ? (owner[middle.row * width + middle.col] as number) : -1;
      if (under !== name.polity) violations.push(`${who} (inside) has its middle off its own territory`);
    }
  }
  return { violations, inside, beside };
}

/** The middle of a hex, for tests that build names by hand. */
export function hexMiddle(col: number, row: number, layout: HexLayout): GroundPoint {
  return hexToWorld({ col, row }, layout);
}
