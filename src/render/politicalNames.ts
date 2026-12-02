/**
 * Where the name of each polity goes on the political map: inside the
 * largest connected piece of its territory, along the direction the piece
 * is stretched in, and as large as fits. Pure hex and plane geometry.
 */

import { hexNeighbor, hexToWorld, indexToOffset, worldToHex } from '../shared/hex.ts';
import type { HexLayout } from '../shared/hex.ts';

/** A straight strip of ground inside a territory that a name can be written on. */
export interface NameStrip {
  /** Middle of the strip. */
  readonly x: number;
  readonly z: number;
  /**
   * Direction of the writing in the ground plane, in radians: 0 runs east,
   * positive turns towards the south. Between -MAX_NAME_ANGLE and MAX_NAME_ANGLE.
   */
  readonly angle: number;
  /** Length of the strip along the writing, inside the territory. */
  readonly length: number;
  /** Room across the writing, inside the territory. */
  readonly height: number;
}

/** Where the name of a polity goes: the best strip of its territory, and where else it can go. */
export interface NamePlacement extends NameStrip {
  readonly polity: number;
  /** Hexes of the piece the name stands in. */
  readonly hexes: number;
  /** The rectangle around the middles of the hexes of that piece. */
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  /** Whether a point of the ground belongs to another polity. */
  foreign(x: number, z: number): boolean;
  /** Whether a point of the ground belongs to the polity itself, in whichever piece of its territory. */
  own(x: number, z: number): boolean;
  /**
   * Whether a rectangle on the ground keeps off the land of every other
   * polity: none of their hexes reaches into it, or comes nearer to it than
   * `margin`. Exact: the outlines of the hexes are compared, not their middles.
   *
   * @param x middle of the rectangle.
   * @param dx direction of its long side, a unit vector.
   * @param wide its size along that direction; `tall` across it.
   */
  clear(x: number, z: number, dx: number, dz: number, wide: number, tall: number, margin?: number): boolean;
  /** The gap between such a rectangle and the nearest hex of the polity itself: 0 where they touch or overlap, `Infinity` beyond `limit`. */
  gap(x: number, z: number, dx: number, dz: number, wide: number, tall: number, limit: number): number;
  /**
   * Middles of hexes all over the piece, the deepest first: every hex of a
   * small piece, a spread of them in a large one. For a name that found no
   * room on any strip.
   */
  anchors(): readonly { readonly x: number; readonly z: number }[];
  /**
   * Middles of the hexes on the edge of the piece that have sea or land
   * nobody owns next to them, the nearest to the best strip first: where a
   * name can be written beside the territory.
   */
  shore(): readonly { readonly x: number; readonly z: number }[];
  /**
   * Other strips inside the same piece of territory, for a view in which
   * the best one is taken by pieces or cities: spread over the piece, the
   * roomier ones first. Worked out when first asked for.
   */
  alternates(): readonly NameStrip[];
}

/** At most this many other strips per territory. */
const MAX_ALTERNATES = 28;
/** At most this many anchors all over a piece, and this many hexes of its shore. */
const MAX_ANCHORS = 72;
const MAX_SHORE = 40;

const SQRT3 = Math.sqrt(3);
/** The corners of a hex around its middle, in units of the hex size (as `hexCorners`). */
const HEX_CORNERS: readonly (readonly [number, number])[] = [0, 1, 2, 3, 4, 5].map((i) => {
  const angle = (Math.PI / 180) * (60 * i + 30);
  return [Math.cos(angle), -Math.sin(angle)] as const;
});

/**
 * How a hexagon lies to a rectangle around the origin with its sides along
 * the axes: the gap between them, or minus the depth by which they reach
 * into each other.
 *
 * @param corners the six corners of the hexagon in order, as x, y pairs, in the frame of the rectangle.
 * @param a half the width of the rectangle; `b` half its height.
 */
export function hexagonToRect(corners: ArrayLike<number>, a: number, b: number): number {
  // separating axes: the two of the rectangle and the three of the hexagon
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 6; i++) {
    const x = corners[i * 2] as number;
    const y = corners[i * 2 + 1] as number;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  let depth = Math.min(a - minX, maxX + a, b - minY, maxY + b);
  for (let i = 0; i < 3 && depth > 0; i++) {
    const px = corners[i * 2] as number;
    const py = corners[i * 2 + 1] as number;
    const qx = corners[i * 2 + 2] as number;
    const qy = corners[i * 2 + 3] as number;
    const length = Math.hypot(qx - px, qy - py);
    const nx = (qy - py) / length;
    const ny = (px - qx) / length;
    // the hexagon lies between two opposite sides, the rectangle around its middle
    const near = px * nx + py * ny;
    const far = (corners[i * 2 + 6] as number) * nx + (corners[i * 2 + 7] as number) * ny;
    const reach = Math.abs(nx) * a + Math.abs(ny) * b;
    depth = Math.min(depth, reach - Math.min(near, far), Math.max(near, far) + reach);
  }
  if (depth > 0) return -depth;
  // apart: the nearest of the corners of one to the sides of the other
  let gap = Infinity;
  for (let i = 0; i < 6; i++) {
    const x = corners[i * 2] as number;
    const y = corners[i * 2 + 1] as number;
    gap = Math.min(gap, Math.hypot(Math.max(Math.abs(x) - a, 0), Math.max(Math.abs(y) - b, 0)));
    const ex = (corners[((i + 1) % 6) * 2] as number) - x;
    const ey = (corners[((i + 1) % 6) * 2 + 1] as number) - y;
    const lengthSq = ex * ex + ey * ey;
    for (const [cx, cy] of [[a, b], [-a, b], [-a, -b], [a, -b]] as const) {
      const t = Math.min(1, Math.max(0, ((cx - x) * ex + (cy - y) * ey) / lengthSq));
      gap = Math.min(gap, Math.hypot(cx - (x + ex * t), cy - (y + ey * t)));
    }
  }
  return gap;
}

/** Names are never tilted more than this, so they stay easy to read. */
export const MAX_NAME_ANGLE = (50 * Math.PI) / 180;
/** A piece must be at least this much longer than wide for its name to be tilted. */
const MIN_ELONGATION = 1.5;

/**
 * One placement per polity that owns at least one hex, in polity order.
 *
 * @param owner per hex, as `MapData.owner`: a polity index, or negative.
 */
export function placePoliticalNames(
  width: number,
  height: number,
  owner: Int16Array,
  layout: HexLayout,
): NamePlacement[] {
  const count = width * height;
  const inside = (col: number, row: number): boolean => col >= 0 && col < width && row >= 0 && row < height;

  // connected pieces, the largest per polity
  const piece = new Int32Array(count).fill(-1);
  const largest = new Map<number, { id: number; hexes: number[] }>();
  let pieces = 0;
  for (let start = 0; start < count; start++) {
    const polity = owner[start] as number;
    if (polity < 0 || piece[start] !== -1) continue;
    const id = pieces++;
    const hexes = [start];
    piece[start] = id;
    for (let k = 0; k < hexes.length; k++) {
      const hex = indexToOffset(hexes[k] as number, width);
      for (let d = 0; d < 6; d++) {
        const n = hexNeighbor(hex, d);
        if (!inside(n.col, n.row)) continue;
        const index = n.row * width + n.col;
        if (piece[index] !== -1 || owner[index] !== polity) continue;
        piece[index] = id;
        hexes.push(index);
      }
    }
    const best = largest.get(polity);
    if (best === undefined || hexes.length > best.hexes.length) largest.set(polity, { id, hexes });
  }

  const memberAt = (id: number, x: number, z: number): boolean => {
    const hex = worldToHex({ x, z }, layout);
    return inside(hex.col, hex.row) && piece[hex.row * width + hex.col] === id;
  };
  /** How far one can go from a point in a direction without leaving the piece. */
  const reach = (id: number, x: number, z: number, dx: number, dz: number, limit: number, step: number): number => {
    let distance = 0;
    while (distance < limit && memberAt(id, x + dx * (distance + step), z + dz * (distance + step))) distance += step;
    return distance;
  };

  const corners = new Float64Array(12);
  /**
   * The least gap between a rectangle on the ground and the hexes that
   * `counts` picks by their owner; negative where one reaches into it, by
   * the depth. Stops at the first hex that comes nearer than `enough`;
   * `Infinity` where none comes within `limit`.
   */
  const nearest = (
    x: number,
    z: number,
    dx: number,
    dz: number,
    wide: number,
    tall: number,
    limit: number,
    enough: number,
    counts: (owner: number) => boolean,
  ): number => {
    const a = wide / 2;
    const b = tall / 2;
    const { size } = layout;
    const reachX = Math.abs(dx) * a + Math.abs(dz) * b + limit + size;
    const reachZ = Math.abs(dz) * a + Math.abs(dx) * b + limit + size;
    const fromRow = Math.max(0, Math.floor((z - reachZ - layout.originZ) / (1.5 * size)));
    const toRow = Math.min(height - 1, Math.ceil((z + reachZ - layout.originZ) / (1.5 * size)));
    const fromCol = Math.max(0, Math.floor((x - reachX - layout.originX) / (SQRT3 * size) - 0.5));
    const toCol = Math.min(width - 1, Math.ceil((x + reachX - layout.originX) / (SQRT3 * size)));
    let least = Infinity;
    for (let row = fromRow; row <= toRow; row++) {
      const hz = layout.originZ + 1.5 * size * row - z;
      for (let col = fromCol; col <= toCol; col++) {
        if (!counts(owner[row * width + col] as number)) continue;
        const hx = layout.originX + SQRT3 * size * (col + 0.5 * (row & 1)) - x;
        // the middle of the hex in the frame of the rectangle: a hex whose middle is far is not looked at closely
        const lx = hx * dx + hz * dz;
        const ly = hx * dz - hz * dx;
        const away = Math.hypot(Math.max(Math.abs(lx) - a, 0), Math.max(Math.abs(ly) - b, 0));
        if (away - size >= Math.min(least, limit)) continue;
        for (let i = 0; i < 6; i++) {
          const corner = HEX_CORNERS[i] as readonly [number, number];
          const cx = hx + corner[0] * size;
          const cz = hz + corner[1] * size;
          corners[i * 2] = cx * dx + cz * dz;
          corners[i * 2 + 1] = cx * dz - cz * dx;
        }
        const gap = hexagonToRect(corners, a, b);
        if (gap < least) least = gap;
        if (least < enough) return least;
      }
    }
    return least < limit ? least : Infinity;
  };

  const depth = new Int32Array(count);
  const placements: NamePlacement[] = [];
  for (const [polity, { id, hexes }] of [...largest].sort((a, b) => a[0] - b[0])) {
    // depth: hexes from the edge of the piece, 1 on the edge itself
    let frontier: number[] = [];
    for (const index of hexes) {
      const hex = indexToOffset(index, width);
      let edge = false;
      for (let d = 0; d < 6 && !edge; d++) {
        const n = hexNeighbor(hex, d);
        edge = !inside(n.col, n.row) || piece[n.row * width + n.col] !== id;
      }
      depth[index] = edge ? 1 : 0;
      if (edge) frontier.push(index);
    }
    while (frontier.length > 0) {
      const next: number[] = [];
      for (const index of frontier) {
        const hex = indexToOffset(index, width);
        for (let d = 0; d < 6; d++) {
          const n = hexNeighbor(hex, d);
          if (!inside(n.col, n.row)) continue;
          const other = n.row * width + n.col;
          if (piece[other] !== id || depth[other] !== 0) continue;
          depth[other] = (depth[index] as number) + 1;
          next.push(other);
        }
      }
      frontier = next;
    }

    // centroid and the direction of the largest spread
    let cx = 0;
    let cz = 0;
    const points = hexes.map((index) => hexToWorld(indexToOffset(index, width), layout));
    for (const p of points) {
      cx += p.x;
      cz += p.z;
    }
    cx /= points.length;
    cz /= points.length;
    let xx = 0;
    let zz = 0;
    let xz = 0;
    for (const p of points) {
      xx += (p.x - cx) ** 2;
      zz += (p.z - cz) ** 2;
      xz += (p.x - cx) * (p.z - cz);
    }
    const spread = Math.hypot(xx - zz, 2 * xz);
    const major = (xx + zz + spread) / 2;
    const minor = Math.max((xx + zz - spread) / 2, 1e-9);
    let angle = 0;
    if (Math.sqrt(major / minor) >= MIN_ELONGATION) {
      angle = 0.5 * Math.atan2(2 * xz, xx - zz);
      angle = Math.min(Math.max(angle, -MAX_NAME_ANGLE), MAX_NAME_ANGLE);
    }

    // the anchor: the deepest hex, the nearest to the centroid among equals
    let anchor = hexes[0] as number;
    let anchorDepth = -1;
    let anchorDistance = Infinity;
    hexes.forEach((index, k) => {
      const p = points[k] as { x: number; z: number };
      const d = depth[index] as number;
      const distance = (p.x - cx) ** 2 + (p.z - cz) ** 2;
      if (d > anchorDepth || (d === anchorDepth && distance < anchorDistance)) {
        anchor = index;
        anchorDepth = d;
        anchorDistance = distance;
      }
    });
    const limit = (width + height) * layout.size * 2;

    /** The strip through a point of the piece in a direction, re-centred on its middle. */
    const stripThrough = (at: { x: number; z: number }, along: number, step: number): NameStrip => {
      const sx = Math.cos(along);
      const sz = Math.sin(along);
      const forward = reach(id, at.x, at.z, sx, sz, limit, step);
      const backward = reach(id, at.x, at.z, -sx, -sz, limit, step);
      const length = Math.max(forward + backward, layout.size);
      const x = at.x + (sx * (forward - backward)) / 2;
      const z = at.z + (sz * (forward - backward)) / 2;
      // room across the writing, at the middle and towards both ends
      let room = Infinity;
      for (const share of [-0.3, 0, 0.3]) {
        const px = x + sx * share * length;
        const pz = z + sz * share * length;
        if (!memberAt(id, px, pz)) {
          room = 0;
          continue;
        }
        room = Math.min(room, reach(id, px, pz, -sz, sx, limit, step), reach(id, px, pz, sz, -sx, limit, step));
      }
      return { x, z, angle: along, length, height: Math.max(room * 2, layout.size) };
    };

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }

    const best = stripThrough(hexToWorld(indexToOffset(anchor, width), layout), angle, layout.size * 0.25);
    const depths = hexes.map((index) => depth[index] as number);
    let others: NameStrip[] | null = null;
    const alternates = (): readonly NameStrip[] => {
      if (others !== null) return others;
      // anchors spread over the piece: the deepest hexes first, each a good way from those taken before
      // (in a small piece every hex is one)
      const spacing = Math.max(1.01, 0.34 * Math.sqrt(hexes.length)) * layout.size;
      const order = hexes.map((_, k) => k).sort((a, b) => (depths[b] as number) - (depths[a] as number) || a - b);
      const anchors: { x: number; z: number }[] = [{ x: best.x, z: best.z }];
      const found: NameStrip[] = [];
      for (const k of order) {
        if (found.length >= MAX_ALTERNATES) break;
        const p = points[k] as { x: number; z: number };
        if (anchors.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < spacing)) continue;
        anchors.push(p);
        found.push(stripThrough(p, angle, layout.size * 0.5));
        // a tilted name takes more room on a crowded board: the level strip through the same place too
        if (angle !== 0 && found.length < MAX_ALTERNATES) found.push(stripThrough(p, 0, layout.size * 0.5));
      }
      if (angle !== 0) found.push(stripThrough({ x: best.x, z: best.z }, 0, layout.size * 0.5));
      // the roomier strips first; among equals the nearer to the best one
      const roomOf = (strip: NameStrip): number => Math.min(strip.height, strip.length / 3);
      others = found.sort(
        (a, b) => roomOf(b) - roomOf(a) || Math.hypot(a.x - best.x, a.z - best.z) - Math.hypot(b.x - best.x, b.z - best.z),
      );
      return others;
    };
    const foreign = (x: number, z: number): boolean => {
      const hex = worldToHex({ x, z }, layout);
      if (!inside(hex.col, hex.row)) return false;
      const other = owner[hex.row * width + hex.col] as number;
      return other >= 0 && other !== polity;
    };
    const own = (x: number, z: number): boolean => {
      const hex = worldToHex({ x, z }, layout);
      return inside(hex.col, hex.row) && owner[hex.row * width + hex.col] === polity;
    };
    // a foreign hex that only touches counts already: the rule is kept with room to spare for rounding
    const hair = layout.size * 1e-7;
    const notMine = (other: number): boolean => other >= 0 && other !== polity;
    const mine = (other: number): boolean => other === polity;
    const clear: NamePlacement['clear'] = (x, z, dx, dz, wide, tall, margin = 0) =>
      nearest(x, z, dx, dz, wide, tall, margin + hair, margin + hair, notMine) >= margin + hair;
    const gap: NamePlacement['gap'] = (x, z, dx, dz, wide, tall, limit) => Math.max(0, nearest(x, z, dx, dz, wide, tall, limit, 0, mine));

    let all: { x: number; z: number }[] | null = null;
    const anchors = (): readonly { x: number; z: number }[] => {
      if (all !== null) return all;
      const order = hexes.map((_, k) => k).sort((a, b) => (depths[b] as number) - (depths[a] as number) || a - b);
      // every hex of a small piece; of a large one hexes a good way from each other
      const spacing = hexes.length <= MAX_ANCHORS ? 0 : Math.sqrt((hexes.length * 2.6) / MAX_ANCHORS) * layout.size;
      all = [];
      for (const k of order) {
        if (all.length >= MAX_ANCHORS) break;
        const p = points[k] as { x: number; z: number };
        if (spacing > 0 && all.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < spacing)) continue;
        all.push(p);
      }
      return all;
    };
    let coast: { x: number; z: number }[] | null = null;
    const shore = (): readonly { x: number; z: number }[] => {
      if (coast !== null) return coast;
      const open: { x: number; z: number }[] = [];
      hexes.forEach((index, k) => {
        if (depths[k] !== 1) return;
        const hex = indexToOffset(index, width);
        for (let d = 0; d < 6; d++) {
          const n = hexNeighbor(hex, d);
          if (inside(n.col, n.row) && (owner[n.row * width + n.col] as number) >= 0) continue;
          open.push(points[k] as { x: number; z: number });
          return;
        }
      });
      // a spread of them along a long shore
      const step = Math.max(1, Math.ceil(open.length / MAX_SHORE));
      coast = open
        .filter((_, i) => i % step === 0)
        .sort((a, b) => Math.hypot(a.x - best.x, a.z - best.z) - Math.hypot(b.x - best.x, b.z - best.z));
      return coast;
    };
    placements.push({ ...best, polity, hexes: hexes.length, bounds: { minX, maxX, minZ, maxZ }, foreign, own, clear, gap, anchors, shore, alternates });
  }
  return placements;
}

/**
 * The size of a name written on a placement.
 *
 * @param aspect width of the written name divided by its height.
 * @returns the width and height on the ground.
 */
export function fitName(placement: NameStrip, aspect: number): { width: number; height: number } {
  const height = Math.min(placement.height * 0.7, (placement.length * 0.82) / aspect);
  return { width: height * aspect, height };
}
