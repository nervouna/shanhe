/**
 * Where the name of a polity is written in a view, so that it never covers
 * a piece, a stack's count or a city: on the best strip of its territory
 * while that is free, else on another strip of the territory, smaller if it
 * has to be, else beside a territory too small to hold it, and not at all
 * where no place is free. Pure geometry on screen, no Three.js.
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

/** Where a name was put: on its territory's best strip, on another strip of the territory, or beside the territory. */
export type NameWhere = 'home' | 'inside' | 'beside';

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
/** Free ground between a territory and a name beside it, in CSS pixels: close by, and a little farther out. */
const BESIDE_GAPS = [3, 14] as const;
/** Where a name goes beside its territory, in the order tried: below, right, left, above, then the corners. */
const BESIDE_PLACES = [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

/**
 * Finds the place of a polity's name in a view.
 *
 * The order of the places tried: the best strip at its full size; the
 * other strips of the territory at that size; then, a step smaller each
 * time, the best strip and the others again, down to the floor (at the
 * least sizes the name may reach over the border of a small territory);
 * then, for a territory too small to hold its name (or of few hexes), level
 * places below, right of, left of and above the territory and at its
 * corners, on the sea or on land nobody owns before a neighbour's land.
 * `null` where all of them are blocked, or the territory is behind the
 * camera.
 *
 * @param aspect width of the written name divided by its height.
 */
export function placeName(placement: NamePlacement, aspect: number, view: NameView, sizes: NameSizes): NameSite | null {
  const { project, perPixel, rightX, rightZ } = view;
  const homeY = view.groundY(placement.x, placement.z);
  const centre = project(placement.x, homeY, placement.z);
  if (centre === null) return null;
  const pixel = perPixel * centre.depth;

  const written = (x: number, y: number, z: number, dx: number, dz: number, wide: number, tall: number, where: NameWhere): NameSite | null => {
    // the middle first: most places that are taken are taken there
    if (view.occupied !== undefined) {
      const middle = project(x, y, z);
      if (middle === null || view.occupied(middle.x, middle.y)) return null;
    }
    const corners: ScreenPoint[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const corner = project(x + (dx * a * wide) / 2 + (dz * b * tall) / 2, y, z + (dz * a * wide) / 2 - (dx * b * tall) / 2);
      if (corner === null) return null;
      corners.push({ x: corner.x, y: corner.y });
    }
    const quad = { corners, rect: rectAround(corners) };
    if (view.blocked(quad)) return null;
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
  const onStrip = (strip: NameStrip, tall: number, where: NameWhere): NameSite | null => {
    let y = stripHeights.get(strip);
    if (y === undefined) {
      y = view.groundY(strip.x, strip.z);
      stripHeights.set(strip, y);
    }
    return siteAt(strip.x, y, strip.z, strip.angle, tall * aspect, tall, where);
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
    const home = onStrip(placement, tall, 'home');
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
    // at the least sizes a name may reach over the border of a small territory, as it does on the best strip
    const spill = tall <= sizes.min * pixel * 1.001;
    for (const strip of strips) {
      if (!spill && fitName(strip, aspect).height < tall * 0.999) continue;
      const site = onStrip(strip, tall, 'inside');
      if (site !== null) return site;
    }
    if (tall <= floor) break;
  }

  // beside a territory that is too small for its name
  if (placement.hexes > BESIDE_MAX_HEXES && room >= sizes.min * pixel) return null;
  const { bounds } = placement;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  // half the territory along the screen's horizontal and vertical, hexes included
  const hx = (bounds.maxX - bounds.minX) / 2;
  const hz = (bounds.maxZ - bounds.minZ) / 2;
  const across = Math.abs(rightX) * hx + Math.abs(rightZ) * hz + view.hexSize * 0.9;
  const down = Math.abs(rightZ) * hx + Math.abs(rightX) * hz + view.hexSize * 0.9;
  // the direction on the ground that runs down the screen
  const downX = -rightZ;
  const downZ = rightX;
  const heights = [Math.min(ideal, sizes.min * pixel)];
  if (floor < (heights[0] as number)) heights.push(floor);
  // on the sea or on land nobody owns first; on a neighbour's land only if there is no such place
  for (const onForeign of [false, true]) {
    for (const tall of heights) {
      const wide = tall * aspect;
      for (const gap of BESIDE_GAPS) {
        const sideways = across + gap * pixel + wide / 2;
        const lengthways = down + gap * pixel + tall / 2;
        for (const [h, v] of BESIDE_PLACES) {
          const x = cx + rightX * h * sideways + downX * v * lengthways;
          const z = cz + rightZ * h * sideways + downZ * v * lengthways;
          let foreign = false;
          for (const [i, j] of [[0, 0], [-0.45, 0], [0.45, 0], [0, -0.45], [0, 0.45]] as const) {
            if (placement.foreign(x + rightX * i * wide + downX * j * tall, z + rightZ * i * wide + downZ * j * tall)) foreign = true;
          }
          if (foreign !== onForeign) continue;
          const site = siteAt(x, view.groundY(x, z), z, null, wide, tall, 'beside');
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
