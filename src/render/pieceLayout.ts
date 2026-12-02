/**
 * How the pieces are laid out for a zoom, without Three.js: how large a
 * piece is drawn so that it never falls below a readable size on screen,
 * which pieces merge into a stack once they would overlap, how the markers
 * of different owners make room for each other, and where the garrison of
 * a city stands.
 */

import { CAMERA_FOV } from './cameraRig.ts';
import { PIECE_RADIUS } from './pieceShape.ts';

/** Height of the view at distance 1. */
const VIEW_HEIGHT = 2 * Math.tan((CAMERA_FOV * Math.PI) / 360);

/**
 * A piece is never drawn smaller than this across, in CSS pixels, at the
 * point the camera looks at: its character is then about 15 pixels high.
 */
export const MIN_PIECE_PIXELS = 34;
/**
 * On the political map, where a piece is a marker among the names of the
 * polities, the least size is this: the lower bound at any zoom.
 */
export const MIN_MARKER_PIXELS = 24;

/** World units per CSS pixel at the point the camera looks at. */
export function worldPerPixel(distance: number, viewportHeight: number): number {
  return (distance * VIEW_HEIGHT) / Math.max(1, viewportHeight);
}

/** The least size of a piece across, in CSS pixels, for a share of the political map (0 terrain, 1 political map). */
export function leastPiecePixels(political = 0): number {
  const t = Math.min(Math.max(political, 0), 1);
  return MIN_PIECE_PIXELS + (MIN_MARKER_PIXELS - MIN_PIECE_PIXELS) * t;
}

/**
 * The least size on screen divided by the size a piece has on the board:
 * below 1 a piece is large enough as it stands, above 1 it has to be drawn
 * that much larger.
 *
 * @param distance of the camera from the point it looks at.
 * @param viewportHeight height of the canvas in CSS pixels.
 * @param political how far the view has turned into the political map, 0 to 1.
 */
export function pieceFit(distance: number, viewportHeight: number, hexSize: number, political = 0): number {
  const natural = (2 * PIECE_RADIUS * hexSize) / worldPerPixel(distance, viewportHeight);
  return leastPiecePixels(political) / natural;
}

/**
 * The factor by which pieces are drawn larger than their size on the board:
 * 1 while that size is readable, growing in proportion to the distance
 * beyond it, so that the size on screen stays at the least size.
 */
export function pieceZoomScale(distance: number, viewportHeight: number, hexSize: number, political = 0): number {
  return Math.max(1, pieceFit(distance, viewportHeight, hexSize, political));
}

/**
 * The piece before a city's gate is drawn at this share of the size of a
 * piece in the field, so that the city behind it stays in view.
 */
export const GARRISON_SCALE = 0.78;

/** The factor a garrison is drawn with: smaller than a piece in the field while that is readable. */
export function garrisonZoomScale(fit: number): number {
  return Math.max(GARRISON_SCALE, fit);
}

/**
 * The diameter of a piece on screen, in CSS pixels, at the point the camera looks at.
 *
 * @param garrison whether it is the piece before a city's gate.
 */
export function pieceScreenDiameter(distance: number, viewportHeight: number, hexSize: number, political = 0, garrison = false): number {
  const fit = pieceFit(distance, viewportHeight, hexSize, political);
  const scale = garrison ? garrisonZoomScale(fit) : Math.max(1, fit);
  return (2 * PIECE_RADIUS * hexSize * scale) / worldPerPixel(distance, viewportHeight);
}

/** Ratio between two steps of the fit as it is applied. */
const SCALE_STEP = 1.03;

/**
 * A fit ({@link pieceFit}) in steps of three percent, so that the layout
 * is computed again a few dozen times over the whole zoom range and not in
 * every frame of a zoom. Never below the fit asked for, so the least size
 * holds; and not below the garrison's scale, under which nothing changes.
 */
export function steppedScale(fit: number): number {
  if (!(fit > GARRISON_SCALE)) return GARRISON_SCALE;
  return SCALE_STEP ** Math.ceil(Math.log(fit) / Math.log(SCALE_STEP) - 1e-9);
}

/**
 * How far a piece has turned from a piece on the board (0) into a marker
 * (1): as a marker its ring is broader and the hit-point ticks are gone.
 */
export function markerShare(scale: number): number {
  const t = Math.min(Math.max((scale - 1.05) / 0.6, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * A piece grows less in height than across: seen from far above, height
 * only makes it stick through hills.
 */
export function pieceHeightScale(scale: number): number {
  return Math.sqrt(Math.max(1, scale));
}

/**
 * Where the piece on a city's hex stands: this far south of the middle of
 * the hex, as a fraction of the hex size. The city is built in the northern
 * part of its hex, its gate looks south, and the garrison stands before it.
 * The spot is inside the hex, so the piece still belongs to it.
 */
export const GARRISON_OFFSET = 0.56;

/** Which of several pieces gives a stack its character. */
export function pieceStrength(unit: { readonly era: number; readonly unique: boolean; readonly hp: number; readonly strength?: number }): number {
  // without a strength from the caller: the later era, then the unique unit, then the healthier one
  return unit.strength ?? unit.era * 100 + (unit.unique ? 50 : 0) + unit.hp * 10;
}

/** A piece as the layout sees it. */
export interface Standing {
  readonly id: number;
  readonly polity: number;
  /** Where it stands on the board. */
  readonly x: number;
  readonly z: number;
  readonly strength: number;
}

/** What is drawn for one or several pieces. */
export interface StackMarker {
  /** The piece that is drawn: the strongest of the stack. */
  readonly id: number;
  readonly polity: number;
  /** Where it is drawn. */
  readonly x: number;
  readonly z: number;
  /** Pieces in the stack, the drawn one included: 1 for a piece that stands alone. */
  readonly count: number;
  /** The ids of all of them, the drawn one first. */
  readonly members: readonly number[];
}

/**
 * Two pieces of one owner merge once their discs overlap by more than a
 * tenth of their diameter.
 */
const MERGE_AT = 0.9;

/**
 * Merges pieces of one owner that would overlap into stacks. The strongest
 * piece that is not yet in a stack takes in every piece of its owner whose
 * disc would overlap its own, and so on down the list: no two markers of
 * one owner overlap by more than a tenth afterwards, and nothing merges
 * while pieces are small enough to stand side by side.
 *
 * @param radius of a piece as drawn, in world units.
 */
export function stackPieces(pieces: readonly Standing[], radius: number): StackMarker[] {
  const reach = 2 * radius * MERGE_AT;
  const order = pieces.slice().sort((a, b) => b.strength - a.strength || a.id - b.id);
  // a grid of cells as wide as the reach: a piece's partners are in its cell or the eight around it
  const cellOf = (v: number): number => Math.floor(v / reach);
  const cells = new Map<string, Standing[]>();
  for (const piece of order) {
    const key = `${cellOf(piece.x)}:${cellOf(piece.z)}`;
    const list = cells.get(key);
    if (list === undefined) cells.set(key, [piece]);
    else list.push(piece);
  }
  const taken = new Set<number>();
  const markers: StackMarker[] = [];
  for (const seed of order) {
    if (taken.has(seed.id)) continue;
    taken.add(seed.id);
    const members = [seed.id];
    const cx = cellOf(seed.x);
    const cz = cellOf(seed.z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const other of cells.get(`${cx + dx}:${cz + dz}`) ?? []) {
          if (taken.has(other.id) || other.polity !== seed.polity) continue;
          if (Math.hypot(other.x - seed.x, other.z - seed.z) >= reach) continue;
          taken.add(other.id);
          members.push(other.id);
        }
      }
    }
    markers.push({ id: seed.id, polity: seed.polity, x: seed.x, z: seed.z, count: members.length, members });
  }
  return markers;
}

/** Markers of different owners keep their middles this far apart, in radii: neither covers the other's character. */
const SPREAD_APART = 1.7;
/** A marker is drawn at most this far from where its piece stands, in radii. */
const SPREAD_LIMIT = 0.95;
const SPREAD_ROUNDS = 8;

/**
 * Moves markers apart that would cover each other's characters: what is
 * left after {@link stackPieces} are markers of different owners side by
 * side, on a front for example. Each stays within a radius of its place.
 *
 * @returns the markers, in the same order, where they are drawn.
 */
export function spreadMarkers(markers: readonly StackMarker[], radius: number): StackMarker[] {
  const apart = SPREAD_APART * radius;
  const limit = SPREAD_LIMIT * radius;
  const x = markers.map((marker) => marker.x);
  const z = markers.map((marker) => marker.z);
  const cellOf = (v: number): number => Math.floor(v / (apart + 2 * limit));
  // partners are found once, from where the pieces stand: nothing moves farther than the limit
  const cells = new Map<string, number[]>();
  markers.forEach((marker, i) => {
    const key = `${cellOf(marker.x)}:${cellOf(marker.z)}`;
    const list = cells.get(key);
    if (list === undefined) cells.set(key, [i]);
    else list.push(i);
  });
  const pairs: [number, number][] = [];
  markers.forEach((marker, i) => {
    const cx = cellOf(marker.x);
    const cz = cellOf(marker.z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of cells.get(`${cx + dx}:${cz + dz}`) ?? []) {
          if (j <= i) continue;
          const other = markers[j] as StackMarker;
          if (Math.hypot(other.x - marker.x, other.z - marker.z) < apart + 2 * limit) pairs.push([i, j]);
        }
      }
    }
  });
  if (pairs.length === 0) return markers.slice();
  for (let round = 0; round < SPREAD_ROUNDS; round++) {
    let moved = false;
    for (const [i, j] of pairs) {
      let dx = (x[j] as number) - (x[i] as number);
      let dz = (z[j] as number) - (z[i] as number);
      let distance = Math.hypot(dx, dz);
      if (distance >= apart) continue;
      if (distance < 1e-6) {
        // on one spot: apart along a direction that depends on the pair only
        const angle = (((markers[i] as StackMarker).id * 31 + (markers[j] as StackMarker).id * 17) % 360) * (Math.PI / 180);
        dx = Math.cos(angle);
        dz = Math.sin(angle);
        distance = 1;
      }
      const push = (apart - distance) / 2 / distance;
      x[i] = (x[i] as number) - dx * push;
      z[i] = (z[i] as number) - dz * push;
      x[j] = (x[j] as number) + dx * push;
      z[j] = (z[j] as number) + dz * push;
      moved = true;
    }
    // back within reach of its own place
    markers.forEach((marker, i) => {
      const dx = (x[i] as number) - marker.x;
      const dz = (z[i] as number) - marker.z;
      const off = Math.hypot(dx, dz);
      if (off > limit) {
        x[i] = marker.x + (dx / off) * limit;
        z[i] = marker.z + (dz / off) * limit;
      }
    });
    if (!moved) break;
  }
  return markers.map((marker, i) => ({ ...marker, x: x[i] as number, z: z[i] as number }));
}

/**
 * Two markers whose middles are nearer than this, in radii, cover each
 * other's characters: the character lies in a square of 0.45 of the radius
 * around the middle, whose corner the disc of the other marker then reaches.
 */
export const COVER_WITHIN = 1.65;
/** A marker that finds no room where it stands looks for a free place this far around, in radii. */
const SETTLE_REACH = 2.4;
const SETTLE_STEP = 0.4;
const SETTLE_AROUND = 12;
/** A marker without a free place joins a stack of its owner that stands this near, in radii. */
const JOIN_WITHIN = 3.4;

/** What is drawn of the pieces at a zoom, and what is not. */
export interface MarkerLayout {
  readonly markers: StackMarker[];
  /** Pieces that are not drawn at this zoom: no room was left for their marker. */
  readonly hidden: number[];
}

/** Whether no marker's disc reaches the character of another: every drawn character can be read. */
export function charactersClear(markers: readonly { readonly x: number; readonly z: number }[], radius: number): boolean {
  const within = COVER_WITHIN * radius - 1e-9;
  const cellOf = (v: number): number => Math.floor(v / (COVER_WITHIN * radius));
  const cells = new Map<string, { readonly x: number; readonly z: number }[]>();
  for (const marker of markers) {
    const cx = cellOf(marker.x);
    const cz = cellOf(marker.z);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const other of cells.get(`${cx + dx}:${cz + dz}`) ?? []) {
          if (Math.hypot(other.x - marker.x, other.z - marker.z) < within) return false;
        }
      }
    }
    const key = `${cx}:${cz}`;
    const list = cells.get(key);
    if (list === undefined) cells.set(key, [marker]);
    else list.push(marker);
  }
  return true;
}

/**
 * Makes sure that no marker covers the character of another, where
 * {@link spreadMarkers} could not: in a knot of several owners, or on a
 * crowded board at the farthest zoom, where a marker is several hexes wide.
 *
 * The markers that are still too near to another are placed again one by
 * one, the larger stacks and the stronger pieces first: where it is, else
 * where its piece stands, else at the nearest free place around that, up to
 * {@link SETTLE_REACH} radii away. A marker that finds none joins the
 * nearest stack of its owner; and if there is none either, it is not drawn
 * at this zoom. Afterwards {@link charactersClear} holds.
 *
 * @param spread the markers where {@link spreadMarkers} put them.
 * @param homes the same markers, in the same order, where their pieces stand.
 * @param strength of a marker's drawn piece, by its id.
 */
export function settleMarkers(
  spread: readonly StackMarker[],
  homes: readonly StackMarker[],
  radius: number,
  strength: (id: number) => number = () => 0,
): MarkerLayout {
  const cover = COVER_WITHIN * radius;
  const apart = SPREAD_APART * radius;
  const cellOf = (v: number): number => Math.floor(v / apart);
  const cells = new Map<string, number[]>();
  const x = spread.map((marker) => marker.x);
  const z = spread.map((marker) => marker.z);
  const insert = (i: number): void => {
    const key = `${cellOf(x[i] as number)}:${cellOf(z[i] as number)}`;
    const list = cells.get(key);
    if (list === undefined) cells.set(key, [i]);
    else list.push(i);
  };
  /** The nearest marker of the grid within `reach` of a point that `accept` lets through, or -1. */
  const nearest = (px: number, pz: number, reach: number, accept: (i: number) => boolean): number => {
    const span = Math.ceil(reach / apart);
    const cx = cellOf(px);
    const cz = cellOf(pz);
    let best = -1;
    let bestDistance = reach;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        for (const i of cells.get(`${cx + dx}:${cz + dz}`) ?? []) {
          const distance = Math.hypot((x[i] as number) - px, (z[i] as number) - pz);
          if (distance < bestDistance && accept(i)) {
            best = i;
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  };

  // the markers that are too near to another
  spread.forEach((_, i) => insert(i));
  const loose: number[] = [];
  spread.forEach((_, i) => {
    if (nearest(x[i] as number, z[i] as number, cover - 1e-9, (j) => j !== i) !== -1) loose.push(i);
  });
  if (loose.length === 0) return { markers: spread.slice(), hidden: [] };

  cells.clear();
  const isLoose = new Set(loose);
  spread.forEach((_, i) => {
    if (!isLoose.has(i)) insert(i);
  });
  const counts = spread.map((marker) => marker.count);
  const members = spread.map((marker) => marker.members.slice());
  const gone = new Set<number>();
  const hidden: number[] = [];
  loose.sort((a, b) => {
    const ma = spread[a] as StackMarker;
    const mb = spread[b] as StackMarker;
    return mb.count - ma.count || strength(mb.id) - strength(ma.id) || ma.id - mb.id;
  });
  const free = (px: number, pz: number): boolean => nearest(px, pz, apart - 1e-9, () => true) === -1;
  for (const i of loose) {
    const marker = spread[i] as StackMarker;
    const home = homes[i] as StackMarker;
    let place: { x: number; z: number } | null = null;
    if (free(marker.x, marker.z)) place = { x: marker.x, z: marker.z };
    else if (free(home.x, home.z)) place = { x: home.x, z: home.z };
    else {
      // around where its piece stands, nearest first, beginning on the side it was pushed to
      const pushed = Math.hypot(marker.x - home.x, marker.z - home.z);
      const first = pushed > 1e-6 ? Math.atan2(marker.z - home.z, marker.x - home.x) : ((marker.id * 137.5) % 360) * (Math.PI / 180);
      for (let ring = 1; ring * SETTLE_STEP <= SETTLE_REACH + 1e-9 && place === null; ring++) {
        const away = ring * SETTLE_STEP * radius;
        for (let k = 0; k < SETTLE_AROUND; k++) {
          // to both sides of the first direction in turn
          const turn = ((k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * Math.PI * 2) / SETTLE_AROUND;
          const px = home.x + Math.cos(first + turn) * away;
          const pz = home.z + Math.sin(first + turn) * away;
          if (free(px, pz)) {
            place = { x: px, z: pz };
            break;
          }
        }
      }
    }
    if (place !== null) {
      x[i] = place.x;
      z[i] = place.z;
      insert(i);
      continue;
    }
    gone.add(i);
    const stack = nearest(home.x, home.z, JOIN_WITHIN * radius, (j) => (spread[j] as StackMarker).polity === marker.polity);
    if (stack === -1) {
      hidden.push(...(members[i] as number[]));
    } else {
      counts[stack] = (counts[stack] as number) + (counts[i] as number);
      (members[stack] as number[]).push(...(members[i] as number[]));
    }
  }
  const markers: StackMarker[] = [];
  spread.forEach((marker, i) => {
    if (gone.has(i)) return;
    markers.push({ ...marker, x: x[i] as number, z: z[i] as number, count: counts[i] as number, members: members[i] as number[] });
  });
  return { markers, hidden };
}

/**
 * What is drawn for the pieces at a zoom: stacks per owner
 * ({@link stackPieces}), room between the markers of different owners
 * ({@link spreadMarkers}), and a free place for every marker that is drawn
 * ({@link settleMarkers}).
 *
 * @param radius of a piece as drawn, in world units.
 */
export function layOutMarkers(pieces: readonly Standing[], radius: number): MarkerLayout {
  const stacks = stackPieces(pieces, radius);
  const strengths = new Map<number, number>();
  for (const piece of pieces) strengths.set(piece.id, piece.strength);
  return settleMarkers(spreadMarkers(stacks, radius), stacks, radius, (id) => strengths.get(id) ?? 0);
}

/** The text of the count on a stack: at most two digits. */
export function stackCountText(count: number): string {
  return String(Math.min(Math.max(Math.round(count), 1), 99));
}
