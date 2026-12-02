/**
 * Where the name of a polity is written in a view, so that it never covers
 * a piece, a stack's count or a city, and never lies on the land of another
 * polity: on the best strip of its territory while that is free, else on
 * another strip of the territory, smaller if it has to be, else beside a
 * territory too small to hold it, on sea or land nobody owns and touching
 * it, and not at all where no such place is free. Pure geometry on screen
 * and on the ground, no Three.js.
 */

import type { ProjectPoint, ScreenRect } from './labelLayout.ts';
import { fitName } from './politicalNames.ts';
import type { NamePlacement, NameStrip } from './politicalNames.ts';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** A name as it lies on screen: the four corners of its rectangle on the ground, and the rectangle around them. */
export interface NameQuad {
  readonly corners: readonly ScreenPoint[];
  readonly rect: ScreenRect;
}

/** The rectangle around some points. */
export function rectAround(points: readonly ScreenPoint[]): ScreenRect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** The corners of a rectangle, in order around it. */
export function cornersOf(rect: ScreenRect): ScreenPoint[] {
  return [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];
}

/**
 * Whether two convex polygons come nearer to each other than `padding`
 * (they overlap, for a padding of 0). Separating axes: exact for a padding
 * of 0, and on the safe side (a little too early at corners) otherwise.
 */
export function convexOverlap(a: readonly ScreenPoint[], b: readonly ScreenPoint[], padding = 0): boolean {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i] as ScreenPoint;
      const q = polygon[(i + 1) % polygon.length] as ScreenPoint;
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 1e-9) continue;
      // the normal of the edge
      const nx = (q.y - p.y) / length;
      const ny = (p.x - q.x) / length;
      let minA = Infinity;
      let maxA = -Infinity;
      for (const point of a) {
        const along = point.x * nx + point.y * ny;
        minA = Math.min(minA, along);
        maxA = Math.max(maxA, along);
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (const point of b) {
        const along = point.x * nx + point.y * ny;
        minB = Math.min(minB, along);
        maxB = Math.max(maxB, along);
      }
      if (minA >= maxB + padding || minB >= maxA + padding) return false;
    }
  }
  return true;
}

/** Whether a name comes nearer than `padding` to a rectangle on screen. */
export function quadOverlapsRect(quad: NameQuad, rect: ScreenRect, padding = 0): boolean {
  if (
    quad.rect.minX >= rect.maxX + padding ||
    quad.rect.maxX <= rect.minX - padding ||
    quad.rect.minY >= rect.maxY + padding ||
    quad.rect.maxY <= rect.minY - padding
  ) {
    return false;
  }
  return convexOverlap(quad.corners, cornersOf(rect), padding);
}

/** Rectangles on screen in a grid of cells, so that a name is compared with the few near it only. */
export interface RectIndex {
  add(rect: ScreenRect): void;
  /** Whether `test` holds for any rectangle that comes within `padding` of the area. */
  some(area: ScreenRect, padding: number, test: (rect: ScreenRect) => boolean): boolean;
  readonly size: number;
}

export function createRectIndex(cell = 64): RectIndex {
  const cells = new Map<number, ScreenRect[]>();
  const keyOf = (i: number, j: number): number => (i + 4096) * 16384 + (j + 4096);
  let size = 0;
  return {
    add(rect) {
      size++;
      for (let j = Math.floor(rect.minY / cell); j <= Math.floor(rect.maxY / cell); j++) {
        for (let i = Math.floor(rect.minX / cell); i <= Math.floor(rect.maxX / cell); i++) {
          const key = keyOf(i, j);
          const list = cells.get(key);
          if (list === undefined) cells.set(key, [rect]);
          else list.push(rect);
        }
      }
    },
    some(area, padding, test) {
      for (let j = Math.floor((area.minY - padding) / cell); j <= Math.floor((area.maxY + padding) / cell); j++) {
        for (let i = Math.floor((area.minX - padding) / cell); i <= Math.floor((area.maxX + padding) / cell); i++) {
          const list = cells.get(keyOf(i, j));
          if (list === undefined) continue;
          for (const rect of list) if (test(rect)) return true;
        }
      }
      return false;
    },
    get size() {
      return size;
    },
  };
}

/** Where a name was put: on its own territory (its middle on one of its hexes), or beside it. */
export type NameWhere = 'inside' | 'beside';

/** A name as it is written in a view. */
export interface NameSite {
  /** Its middle on the ground. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The direction of the writing in the ground plane, a unit vector, from left to right on screen. */
  readonly dx: number;
  readonly dz: number;
  /** Its size on the ground. */
  readonly wide: number;
  readonly tall: number;
  readonly quad: NameQuad;
  readonly where: NameWhere;
}

/** The four corners of a written name on the ground, in the order of its corners on screen. */
export function groundCorners(site: NameSite): { x: number; z: number }[] {
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => ({
    x: site.x + (site.dx * a * site.wide) / 2 + (site.dz * b * site.tall) / 2,
    z: site.z + (site.dz * a * site.wide) / 2 - (site.dx * b * site.tall) / 2,
  }));
}

export interface NameView {
  readonly project: ProjectPoint;
  /** World units per CSS pixel at distance 1 from the camera. */
  readonly perPixel: number;
  /** The direction on the ground that runs to the right on screen, a unit vector. */
  readonly rightX: number;
  readonly rightZ: number;
  readonly hexSize: number;
  /** Height of the ground at a point. */
  groundY(x: number, z: number): number;
  /** Whether a name written there would cover something it must keep off. */
  blocked(quad: NameQuad): boolean;
  /** Whether a point of the screen lies on something a name must keep off: a quick first look at the middle of a place. */
  occupied?(x: number, y: number): boolean;
  /**
   * Where each polity's name was written in the last view, by polity. With it a
   * name whose best place is taken stays where it was while that is still
   * free and the zoom is the same, and is not looked for anew in every frame
   * of a pan; without it every view is laid out from scratch.
   */
  readonly memory?: Map<number, RememberedName>;
  /**
   * The camera is on its way: a name that found no place in the last view,
   * at the same zoom, is not looked for again in this one (the search for a
   * place that is not there is the long one). `skipped` is called for each;
   * whoever lays the names out does it once more when the camera rests.
   */
  readonly hurry?: boolean;
  skipped?(): void;
}

/** A name's place in an earlier view. */
export interface RememberedName {
  readonly x: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  /** Its height on the ground, the scale of the view it was found in, and the shape of the name. */
  readonly tall: number;
  readonly pixel: number;
  readonly aspect: number;
  /** `none`: it found no place. */
  readonly where: NameWhere | 'none';
}

/** The height of the ground under the middle of a strip, looked up once. */
const stripHeights = new WeakMap<NameStrip, number>();

/** Heights of a name on screen, in CSS pixels. */
export interface NameSizes {
  /** A name is at least this high where it is free to be. */
  readonly min: number;
  readonly max: number;
  /** A name that has to shrink to find a place is never smaller than this. */
  readonly floor: number;
}

/** A name that finds no place shrinks by this factor, again and again, down to the floor. */
const SHRINK = 0.82;
/** A territory of at most this many hexes may have its name beside it. */
export const BESIDE_MAX_HEXES = 40;
/** A name beside its territory is at most this share of its own height away from it. */
export const BESIDE_REACH = 0.5;
/**
 * How far such a name keeps from the land of every other polity, as a share
 * of its height: as far as it may be from its own, so that it is nearer to
 * its own land than to anyone else's; where no such place is free, a
 * clear gap at least.
 */
export const BESIDE_CLEAR = [0.5, 0.2] as const;
/** The gap a name beside its territory is given to the hex it stands by, as a share of its height. */
const BESIDE_GAP = 0.12;
/** Where a name goes beside a hex of the shore, in the order tried: below, right, left, above, then the corners. */
const BESIDE_PLACES = [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** The tilts tried, against level on screen, for a name that found no room on any strip: level first. */
/**
 * Where around a hex such a name is tried, in hex sizes from its middle: the
 * middle, then towards the middles of its sides to the east, south-east and
 * south-west (the other three are those of its neighbours), a little short
 * of them so that the middle of the name stays on the hex itself. The
 * outline of a territory is jagged: half a hex often decides whether a name fits.
 */
const ANCHOR_OFFSETS = [[0, 0], [0.78, 0], [0.39, 0.675], [-0.39, 0.675]] as const;
const TILTS = [0, (25 * Math.PI) / 180, (-25 * Math.PI) / 180, (50 * Math.PI) / 180, (-50 * Math.PI) / 180] as const;

/**
 * Finds the place of a polity's name in a view.
 *
 * Wherever a name is written, no part of its rectangle lies over a hex of
 * another polity ({@link NamePlacement.clear}, on the outlines of the
 * hexes). The places tried, in order:
 *
 * 1. on its own territory, the middle of the name on one of its hexes: the
 *    best strip at its full size; the other strips at that size; then, a
 *    step smaller each time, the best strip and the others again, down to
 *    the floor (at the least sizes a name may reach over the edge of its
 *    territory, onto sea or land nobody owns); then, at the least sizes,
 *    around hexes all over the territory, level on screen and tilted;
 * 2. beside a territory too small to hold its name (or of few hexes): level,
 *    by a hex of its shore, on sea or land nobody owns, at most half its
 *    height from the territory, and as far from every other polity where
 *    that can be had, else with a clear gap to it ({@link BESIDE_CLEAR}).
 *
 * `null` where none of them is free, or the territory is behind the camera:
 * the name is not written in this view.
 *
 * @param aspect width of the written name divided by its height.
 */
export function placeName(placement: NamePlacement, aspect: number, view: NameView, sizes: NameSizes): NameSite | null {
  const { project, perPixel, rightX, rightZ } = view;
  const homeY = view.groundY(placement.x, placement.z);
  const centre = project(placement.x, homeY, placement.z);
  if (centre === null) return null;
  const pixel = perPixel * centre.depth;

  const written = (
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    wide: number,
    tall: number,
    where: NameWhere,
    keepOff: number = BESIDE_CLEAR[1],
  ): NameSite | null => {
    // the middle first: most places that are taken are taken there
    if (view.occupied !== undefined) {
      const middle = project(x, y, z);
      if (middle === null || view.occupied(middle.x, middle.y)) return null;
    }
    // on its own land, or off it
    if (placement.own(x, z) !== (where === 'inside')) return null;
    const corners: ScreenPoint[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const corner = project(x + (dx * a * wide) / 2 + (dz * b * tall) / 2, y, z + (dz * a * wide) / 2 - (dx * b * tall) / 2);
      if (corner === null) return null;
      corners.push({ x: corner.x, y: corner.y });
    }
    const quad = { corners, rect: rectAround(corners) };
    if (view.blocked(quad)) return null;
    // never over the land of another polity; beside its own, touching it and nearer to it than to any other
    if (where === 'inside') {
      if (!placement.clear(x, z, dx, dz, wide, tall)) return null;
    } else {
      const reach = tall * BESIDE_REACH;
      if (!placement.clear(x, z, dx, dz, wide, tall, tall * keepOff)) return null;
      if (!(placement.gap(x, z, dx, dz, wide, tall, reach) < reach * 0.98)) return null;
    }
    view.memory?.set(placement.polity, { x, z, dx, dz, tall, pixel, aspect, where });
    return { x, y, z, dx, dz, wide, tall, quad, where };
  };
  const siteAt = (x: number, y: number, z: number, angle: number | null, wide: number, tall: number, where: NameWhere): NameSite | null => {
    // written so that it reads from left to right on screen; `null` is level on screen
    let dx = angle === null ? rightX : Math.cos(angle);
    let dz = angle === null ? rightZ : Math.sin(angle);
    if (dx * rightX + dz * rightZ < 0) {
      dx = -dx;
      dz = -dz;
    }
    return written(x, y, z, dx, dz, wide, tall, where);
  };
  const onStrip = (strip: NameStrip, tall: number): NameSite | null => {
    let y = stripHeights.get(strip);
    if (y === undefined) {
      y = view.groundY(strip.x, strip.z);
      stripHeights.set(strip, y);
    }
    return siteAt(strip.x, y, strip.z, strip.angle, tall * aspect, tall, 'inside');
  };

  // as large as the territory allows, within what is readable
  const room = fitName(placement, aspect).height;
  const ideal = Math.min(Math.max(room, sizes.min * pixel), sizes.max * pixel);
  const floor = Math.min(sizes.floor * pixel, ideal);
  let strips: readonly NameStrip[] | null = null;
  const before = view.memory?.get(placement.polity);
  const sameZoom = before !== undefined && before.aspect === aspect && Math.abs(before.pixel / pixel - 1) < 0.02;
  const nowhere: RememberedName = { x: placement.x, z: placement.z, dx: 1, dz: 0, tall: 0, pixel, aspect, where: 'none' };
  view.memory?.set(placement.polity, nowhere);
  for (let tall = ideal; ; tall = Math.max(tall * SHRINK, floor)) {
    const home = onStrip(placement, tall);
    if (home !== null) return home;
    if (tall === ideal && sameZoom && before.where === 'none' && view.hurry === true) {
      view.skipped?.();
      return null;
    }
    if (tall === ideal && sameZoom && before.where !== 'none') {
      // the best place is taken: where it was in the last view, if the zoom is the same and the place still free
      const kept = written(before.x, view.groundY(before.x, before.z), before.z, before.dx, before.dz, before.tall * aspect, before.tall, before.where);
      if (kept !== null) return kept;
    }
    strips ??= placement.alternates();
    // at the least sizes a name may reach over the edge of a small territory, as it does on the best strip
    const spill = tall <= sizes.min * pixel * 1.001;
    for (const strip of strips) {
      if (!spill && fitName(strip, aspect).height < tall * 0.999) continue;
      const site = onStrip(strip, tall);
      if (site !== null) return site;
    }
    if (tall <= floor) break;
  }

  // what follows is the long search: while the camera is on its way, a name that had no place is not looked for
  if (before !== undefined && before.where === 'none' && view.hurry === true) {
    view.skipped?.();
    return null;
  }
  const heights = [Math.min(ideal, sizes.min * pixel)];
  if (floor < (heights[0] as number)) heights.push(floor);

  // around hexes all over the territory, on their middles and on the middles of their sides, level and tilted
  const level = Math.atan2(rightZ, rightX);
  const anchors = placement.anchors();
  for (const tall of heights) {
    for (const tilt of TILTS) {
      for (const [offX, offZ] of ANCHOR_OFFSETS) {
        for (const anchor of anchors) {
          const x = anchor.x + offX * view.hexSize;
          const z = anchor.z + offZ * view.hexSize;
          const site = siteAt(x, view.groundY(x, z), z, level + tilt, tall * aspect, tall, 'inside');
          if (site !== null) return site;
        }
      }
    }
  }

  // beside a territory that is too small for its name
  if (placement.hexes > BESIDE_MAX_HEXES && room >= sizes.min * pixel) return null;
  // the direction on the ground that runs down the screen
  const downX = -rightZ;
  const downZ = rightX;
  const shore = placement.shore();
  for (const keepOff of BESIDE_CLEAR) {
    for (const tall of heights) {
      const wide = tall * aspect;
      const sideways = view.hexSize * 0.87 + tall * BESIDE_GAP + wide / 2;
      const lengthways = view.hexSize + tall * BESIDE_GAP + tall / 2;
      for (const hex of shore) {
        for (const [h, v] of BESIDE_PLACES) {
          const x = hex.x + rightX * h * sideways + downX * v * lengthways;
          const z = hex.z + rightZ * h * sideways + downZ * v * lengthways;
          const y = view.groundY(x, z);
          const site = written(x, y, z, rightX, rightZ, wide, tall, 'beside', keepOff);
          if (site !== null) return site;
        }
      }
    }
  }
  return null;
}

/** A name to be written: where its territory lets it be, and its shape. */
export interface NameRequest {
  readonly placement: NamePlacement;
  /** Width of the written name divided by its height. */
  readonly aspect: number;
}

/**
 * The order in which names choose their places: the player's nation first,
 * so that it is the last to go without a name, then the larger territories.
 *
 * @param first the polity of the player, or one that names nothing.
 */
export function orderNames<T extends { readonly placement: NamePlacement }>(names: readonly T[], first = -1): T[] {
  return names
    .slice()
    .sort(
      (a, b) =>
        Number(b.placement.polity === first) - Number(a.placement.polity === first) ||
        b.placement.hexes - a.placement.hexes ||
        a.placement.polity - b.placement.polity,
    );
}

/** The view the names are laid out for. */
export interface NamesView extends Omit<NameView, 'blocked' | 'occupied' | 'skipped'> {
  /** Size of the view in CSS pixels. */
  readonly width: number;
  readonly height: number;
}

/** Free room a name keeps to pieces and cities, and to another name, in CSS pixels. */
export const NAME_CLEARANCE = 2;
export const NAME_GAP = 4;

/**
 * Writes the names of the polities for a view: each finds its place with
 * {@link placeName}, in the order given (the larger territories first), off
 * every obstacle and off the names placed before it.
 *
 * @param obstacles what no name may cover, on screen: every piece or stack as drawn, every city, the turn markers of a path.
 * @returns per request the place of its name, or `null` (out of view, or no free place); and the polities in view that went without.
 */
export function layOutNames(
  requests: readonly NameRequest[],
  obstacles: readonly ScreenRect[],
  view: NamesView,
  sizes: NameSizes,
): { readonly sites: (NameSite | null)[]; readonly hidden: number[]; readonly skipped: number } {
  const taken = createRectIndex();
  for (const rect of obstacles) taken.add(rect);
  const placed: NameQuad[] = [];
  let skipped = 0;
  const nameView: NameView = {
    ...view,
    skipped() {
      skipped++;
    },
    occupied(x, y) {
      return taken.some({ minX: x, minY: y, maxX: x, maxY: y }, 0, (rect) => x > rect.minX && x < rect.maxX && y > rect.minY && y < rect.maxY);
    },
    blocked(quad) {
      if (taken.some(quad.rect, NAME_CLEARANCE, (rect) => quadOverlapsRect(quad, rect, NAME_CLEARANCE))) return true;
      for (const other of placed) {
        if (
          quad.rect.minX < other.rect.maxX + NAME_GAP &&
          quad.rect.maxX > other.rect.minX - NAME_GAP &&
          quad.rect.minY < other.rect.maxY + NAME_GAP &&
          quad.rect.maxY > other.rect.minY - NAME_GAP &&
          convexOverlap(quad.corners, other.corners, NAME_GAP)
        ) {
          return true;
        }
      }
      return false;
    },
  };
  const inView = (rect: ScreenRect, margin: number): boolean =>
    rect.maxX > -margin && rect.minX < view.width + margin && rect.maxY > -margin && rect.minY < view.height + margin;
  const sites: (NameSite | null)[] = [];
  const hidden: number[] = [];
  for (const { placement, aspect } of requests) {
    // a territory out of view needs no name
    const { bounds } = placement;
    const y = view.groundY(placement.x, placement.z);
    const corners: ScreenPoint[] = [];
    for (const [x, z] of [[bounds.minX, bounds.minZ], [bounds.maxX, bounds.minZ], [bounds.maxX, bounds.maxZ], [bounds.minX, bounds.maxZ]] as const) {
      const corner = view.project(x, y, z);
      if (corner !== null) corners.push(corner);
    }
    if (corners.length < 4 || !inView(rectAround(corners), 80)) {
      sites.push(null);
      continue;
    }
    const site = placeName(placement, aspect, nameView, sizes);
    if (site === null) {
      hidden.push(placement.polity);
      sites.push(null);
      continue;
    }
    if (!inView(site.quad.rect, 0)) {
      sites.push(null);
      continue;
    }
    placed.push(site.quad);
    sites.push(site);
  }
  return { sites, hidden, skipped };
}
