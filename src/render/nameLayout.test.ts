import { beforeAll, describe, expect, it } from 'vitest';
import { hexToWorld, indexToOffset } from '../shared/hex.ts';
import type { HexLayout } from '../shared/hex.ts';
import { isWaterTerrain } from '../shared/mapData.ts';
import type { MapData } from '../shared/mapData.ts';
import { CAMERA_FOV, cameraLimits, cameraPose, politicalShare, screenPoint, zoomFraction } from './cameraRig.ts';
import { CAPITAL_MARKER_FACTOR, cityMarkerHalf } from './cityLayout.ts';
import { mapWorldRect } from './heightField.ts';
import { pieceRect, rectsOverlap, squareRect } from './labelLayout.ts';
import type { ProjectPoint, ScreenRect } from './labelLayout.ts';
import {
  BESIDE_MAX_HEXES,
  convexOverlap,
  cornersOf,
  createRectIndex,
  layOutNames,
  placeName,
  quadOverlapsRect,
  rectAround,
} from './nameLayout.ts';
import type { NameQuad, NameSite, NameView, NamesView } from './nameLayout.ts';
import { GARRISON_OFFSET, layOutMarkers, pieceFit, pieceHeightScale, steppedScale } from './pieceLayout.ts';
import type { Standing } from './pieceLayout.ts';
import { PIECE_HEIGHT, PIECE_RADIUS } from './pieceShape.ts';
import { placePoliticalNames } from './politicalNames.ts';
import type { NamePlacement } from './politicalNames.ts';
import { loadRealMap } from './realMapForTests.ts';

const SIZES = { min: 20, max: 54, floor: 15 };

describe('convexOverlap', () => {
  const square = cornersOf({ minX: 0, minY: 0, maxX: 10, maxY: 10 });
  const diamond = (cx: number, cy: number, r: number) => [
    { x: cx, y: cy - r },
    { x: cx + r, y: cy },
    { x: cx, y: cy + r },
    { x: cx - r, y: cy },
  ];

  it('tells overlapping from separate shapes, also where only their rectangles overlap', () => {
    expect(convexOverlap(square, cornersOf({ minX: 5, minY: 5, maxX: 15, maxY: 15 }))).toBe(true);
    expect(convexOverlap(square, cornersOf({ minX: 10.5, minY: 0, maxX: 15, maxY: 10 }))).toBe(false);
    // the diamond's rectangle reaches into the square, the diamond does not
    const beside = diamond(14, 14, 6);
    expect(rectsOverlap(rectAround(beside), rectAround(square))).toBe(true);
    expect(convexOverlap(square, beside)).toBe(false);
    expect(convexOverlap(square, diamond(12, 12, 6))).toBe(true);
  });

  it('keeps a padding between them', () => {
    const near = cornersOf({ minX: 12, minY: 0, maxX: 20, maxY: 10 });
    expect(convexOverlap(square, near)).toBe(false);
    expect(convexOverlap(square, near, 3)).toBe(true);
    expect(convexOverlap(square, near, 1.9)).toBe(false);
  });

  it('agrees with the rectangle test for a name that is not tilted', () => {
    const quad: NameQuad = { corners: square, rect: rectAround(square) };
    for (const rect of [
      { minX: 9, minY: 9, maxX: 20, maxY: 20 },
      { minX: 11, minY: 11, maxX: 20, maxY: 20 },
      { minX: -5, minY: 3, maxX: -1, maxY: 4 },
      { minX: 2, minY: 2, maxX: 3, maxY: 3 },
    ]) {
      expect(quadOverlapsRect(quad, rect)).toBe(rectsOverlap(quad.rect, rect));
    }
  });
});

describe('createRectIndex', () => {
  it('finds exactly the rectangles near an area', () => {
    const index = createRectIndex(32);
    const rects: ScreenRect[] = [];
    for (let i = 0; i < 200; i++) {
      const x = ((i * 7919) % 1000) - 100;
      const y = ((i * 104729) % 700) - 100;
      const rect = { minX: x, minY: y, maxX: x + 5 + (i % 40), maxY: y + 5 + (i % 23) };
      rects.push(rect);
      index.add(rect);
    }
    expect(index.size).toBe(200);
    for (const area of [{ minX: 100, minY: 100, maxX: 180, maxY: 130 }, { minX: -90, minY: 400, maxX: 20, maxY: 420 }]) {
      const expected = rects.filter((rect) => rectsOverlap(rect, area));
      const found = new Set<ScreenRect>();
      index.some(area, 0, (rect) => {
        if (rectsOverlap(rect, area)) found.add(rect);
        return false;
      });
      expect(found.size).toBe(expected.length);
    }
  });
});

/** A view straight down on the ground: one world unit is `scale` pixels, north is up. */
function flatView(scale: number, blocked: (quad: NameQuad) => boolean): NameView {
  return {
    project: (x, _y, z) => ({ x: x * scale, y: z * scale, depth: 1 }),
    perPixel: 1 / scale,
    rightX: 1,
    rightZ: 0,
    hexSize: 1,
    groundY: () => 0,
    blocked,
  };
}

const LAYOUT: HexLayout = { size: 1, originX: 0, originZ: 0 };

/** The placements on a small map where `paint` gives the owner of each hex. */
function placements(width: number, height: number, paint: (col: number, row: number) => number): NamePlacement[] {
  const owner = new Int16Array(width * height);
  for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) owner[row * width + col] = paint(col, row);
  return placePoliticalNames(width, height, owner, LAYOUT);
}

describe('placeName', () => {
  // a broad territory, and a city-state of three hexes on its east side with open ground east of it
  const [broad, tiny] = placements(40, 24, (col, row) => {
    if (col >= 4 && col < 26 && row >= 4 && row < 18) return 0;
    if (col >= 26 && col < 28 && row >= 10 && row < 12) return 1;
    return -1;
  }) as [NamePlacement, NamePlacement];
  const SCALE = 8;
  const overlapping = (rect: ScreenRect) => (quad: NameQuad) => quadOverlapsRect(quad, rect, 0);

  it('writes on the best strip of the territory while that is free', () => {
    const site = placeName(broad, 3, flatView(SCALE, () => false), SIZES);
    expect(site?.where).toBe('home');
    expect(site!.x).toBeCloseTo(broad.x, 9);
    expect(site!.z).toBeCloseTo(broad.z, 9);
    // as large as allowed
    expect(site!.tall * SCALE).toBeCloseTo(SIZES.max, 6);
  });

  it('moves to another strip of the territory when a piece stands on the best one, and stays inside', () => {
    const piece = { minX: broad.x * SCALE - 14, maxX: broad.x * SCALE + 14, minY: broad.z * SCALE - 14, maxY: broad.z * SCALE + 14 };
    const site = placeName(broad, 3, flatView(SCALE, overlapping(piece)), SIZES);
    expect(site).not.toBeNull();
    expect(site!.where).not.toBe('beside');
    expect(quadOverlapsRect(site!.quad, piece)).toBe(false);
    // on its own ground: the middle and both ends
    for (const along of [-0.45, 0, 0.45]) {
      expect(broad.foreign(site!.x + site!.dx * along * site!.wide, site!.z + site!.dz * along * site!.wide)).toBe(false);
    }
    expect(site!.tall * SCALE).toBeGreaterThanOrEqual(SIZES.floor - 1e-6);
  });

  it('shrinks no further than the floor, and is not written where nothing is free', () => {
    const everything = placeName(broad, 3, flatView(SCALE, () => true), SIZES);
    expect(everything).toBeNull();
    // only names of at most 16 pixels find room: the name shrinks to the floor and no further
    const tried: number[] = [];
    const site = placeName(
      broad,
      3,
      flatView(SCALE, (quad) => {
        const tall = quad.rect.maxY - quad.rect.minY;
        tried.push(tall);
        return tall > 16;
      }),
      SIZES,
    );
    expect(site).not.toBeNull();
    expect(site!.tall * SCALE).toBeCloseTo(SIZES.floor, 6);
    expect(Math.min(...tried)).toBeGreaterThanOrEqual(SIZES.floor - 1e-6);
  });

  it('writes the name of a territory that its city fills beside it, on ground nobody owns', () => {
    expect(tiny.hexes).toBeLessThanOrEqual(BESIDE_MAX_HEXES);
    // the marker of its city and the garrison cover the whole city-state
    const b = tiny.bounds;
    const covered = { minX: (b.minX - 1.2) * SCALE, maxX: (b.maxX + 1.2) * SCALE, minY: (b.minZ - 1.2) * SCALE, maxY: (b.maxZ + 1.2) * SCALE };
    const site = placeName(tiny, 2.4, flatView(SCALE, overlapping(covered)), SIZES);
    expect(site?.where).toBe('beside');
    expect(quadOverlapsRect(site!.quad, covered)).toBe(false);
    // not on the neighbour's land, while there is other ground
    for (const along of [-0.45, 0, 0.45]) expect(tiny.foreign(site!.x + along * site!.wide, site!.z)).toBe(false);
    // and next to its territory
    expect(Math.hypot(site!.x - (b.minX + b.maxX) / 2, site!.z - (b.minZ + b.maxZ) / 2)).toBeLessThan(8);
  });

  it('does not write beside a large territory', () => {
    // everything on the territory is taken, the ground around it is free
    const b = broad.bounds;
    const covered = { minX: (b.minX - 1.2) * SCALE, maxX: (b.maxX + 1.2) * SCALE, minY: (b.minZ - 1.2) * SCALE, maxY: (b.maxZ + 1.2) * SCALE };
    expect(broad.hexes).toBeGreaterThan(BESIDE_MAX_HEXES);
    expect(placeName(broad, 3, flatView(SCALE, overlapping(covered)), SIZES)).toBeNull();
  });
});

/** The board of the real map at the start of a game, as the renderer lays it out for a view. */
interface View {
  readonly project: ProjectPoint;
  readonly names: NamesView;
  readonly pieces: ScreenRect[];
  readonly cities: ScreenRect[];
}

describe('the names of the polities on the real map', () => {
  let map: MapData;
  let placed: NamePlacement[];
  let standing: Standing[];
  let crowd: Standing[];

  beforeAll(async () => {
    ({ map } = await loadRealMap());
    const layout = map.projection.hexLayout;
    placed = placePoliticalNames(map.width, map.height, map.owner, layout);
    // a garrison before every city
    standing = map.zones.map((zone, i) => {
      const p = hexToWorld(indexToOffset(zone.siteHex, map.width), layout);
      return { id: i, polity: zone.polity, x: p.x, z: p.z + GARRISON_OFFSET * layout.size, strength: 1 };
    });
    // and a late game: armies on every eleventh hex of land, of the owner of the ground or of a neighbour
    crowd = standing.slice();
    for (let hex = 0; hex < map.width * map.height; hex += 11) {
      if (isWaterTerrain(map.terrain[hex] as number)) continue;
      const owner = map.owner[hex] as number;
      if (owner < 0) continue;
      const p = hexToWorld(indexToOffset(hex, map.width), layout);
      crowd.push({ id: 1000 + hex, polity: hex % 3 === 0 ? (owner + 1) % map.polities.length : owner, x: p.x, z: p.z, strength: hex % 7 });
    }
  });

  function viewOf(pieces: readonly Standing[], x: number, z: number, distance: number, yaw: number, width: number, height: number): View {
    const layout = map.projection.hexLayout;
    const rect = mapWorldRect(map);
    const limits = cameraLimits(rect, layout.size);
    const pose = cameraPose({ x, z, distance, yaw }, limits, 0);
    const project: ProjectPoint = (px, py, pz) => screenPoint(pose, CAMERA_FOV, width, height, [px, py, pz]);
    const political = politicalShare(zoomFraction(distance, limits));
    const zoom = Math.max(1, steppedScale(pieceFit(distance, height, layout.size, political)));
    const radius = PIECE_RADIUS * layout.size * zoom;
    const tall = PIECE_HEIGHT * layout.size * pieceHeightScale(zoom);
    // a grown garrison keeps clear of its city's marker, as in `pieces.ts`
    const stands = pieces.map((piece) => (piece.id < 1000 ? { ...piece, z: piece.z + GARRISON_OFFSET * layout.size * (zoom - 1) } : piece));
    const pieceRects: ScreenRect[] = [];
    for (const marker of layOutMarkers(stands, radius).markers) {
      const whole = pieceRect(project, height / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360)), { x: marker.x, y: tall, z: marker.z, radius, height: tall });
      if (whole !== null) pieceRects.push(whole);
    }
    const half = cityMarkerHalf(distance, height, layout.size, political);
    const cities: ScreenRect[] = [];
    for (const zone of map.zones) {
      const p = hexToWorld(indexToOffset(zone.siteHex, map.width), layout);
      const own = half * (zone.capital ? CAPITAL_MARKER_FACTOR : 1);
      const square = squareRect(project, p.x, 0, p.z - own, own);
      if (square !== null) cities.push(square);
    }
    const forward = [pose.target[0] - pose.position[0], pose.target[2] - pose.position[2]] as const;
    const flat = Math.hypot(forward[0], forward[1]);
    return {
      project,
      names: {
        project,
        perPixel: (2 * Math.tan((CAMERA_FOV * Math.PI) / 360)) / height,
        // to the right of the direction the camera looks in
        rightX: -forward[1] / flat,
        rightZ: forward[0] / flat,
        hexSize: layout.size,
        groundY: () => 0,
        width,
        height,
      },
      pieces: pieceRects,
      cities,
    };
  }

  const aspectOf = (name: string): number => {
    const letters = [...name].length;
    return (letters * 57.6 + (letters - 1) * 57.6 * 0.42 + 20) / 72;
  };

  function lay(view: View): { sites: NameSite[]; hidden: number } {
    const requests = placed
      .slice()
      .sort((a, b) => b.hexes - a.hexes || a.polity - b.polity)
      .map((placement) => ({ placement, aspect: aspectOf(map.polities[placement.polity]?.nameZh ?? '國') }));
    const result = layOutNames(requests, [...view.pieces, ...view.cities], view.names, SIZES);
    return { sites: result.sites.filter((site): site is NameSite => site !== null), hidden: result.hidden.length };
  }

  const WINDOWS = [[1280, 800], [1584, 1241]] as const;
  const DISTANCES = [150, 200, 300, 420];

  it('never cover a piece, a stack or a city marker, at any distance, window, place and turn of the view', () => {
    const rect = mapWorldRect(map);
    const targets: [number, number][] = [[21.53, 11.65], [8.54, 1.15]];
    for (const u of [0.3, 0.5, 0.7]) for (const v of [0.3, 0.5, 0.7]) targets.push([rect.minX + (rect.maxX - rect.minX) * u, rect.minZ + (rect.maxZ - rect.minZ) * v]);
    let written = 0;
    for (const pieces of [standing, crowd]) {
      for (const [width, height] of WINDOWS) {
        for (const distance of DISTANCES) {
          for (const yaw of [0, 0.7]) {
            for (const [x, z] of targets) {
              const view = viewOf(pieces, x, z, distance, yaw, width, height);
              const { sites } = lay(view);
              written += sites.length;
              for (const site of sites) {
                for (const obstacle of [...view.pieces, ...view.cities]) {
                  if (quadOverlapsRect(site.quad, obstacle)) {
                    throw new Error(`a name covers a marker at distance ${distance}, ${width}x${height}, yaw ${yaw}, target ${x}, ${z}`);
                  }
                }
                // never under the floor (measured where the territory's best strip is: a little less farther from the camera)
                expect(site.tall / (view.names.perPixel * (view.project(site.x, site.y, site.z)?.depth ?? 1))).toBeGreaterThanOrEqual(SIZES.floor * 0.93);
              }
              for (let i = 0; i < sites.length; i++) {
                for (let j = i + 1; j < sites.length; j++) {
                  expect(convexOverlap((sites[i] as NameSite).quad.corners, (sites[j] as NameSite).quad.corners)).toBe(false);
                }
              }
            }
          }
        }
      }
    }
    expect(written).toBeGreaterThan(2000);
  }, 120_000);

  it('still name most polities in view at the start of a game', () => {
    for (const [width, height] of WINDOWS) {
      for (const distance of [150, 200, 300]) {
        const { sites, hidden } = lay(viewOf(standing, 21.53, 11.65, distance, 0, width, height));
        expect(sites.length, `names at ${distance}, ${width}x${height}`).toBeGreaterThanOrEqual(30);
        // from far away the whole map is a few hundred pixels wide: there is not room for sixty names
        expect(sites.length / (sites.length + hidden), `share named at ${distance}, ${width}x${height}`).toBeGreaterThan(distance > 200 ? 0.5 : 0.75);
      }
    }
  });
});
