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
  BESIDE_CLEAR,
  BESIDE_REACH,
  convexOverlap,
  cornersOf,
  createRectIndex,
  groundCorners,
  layOutNames,
  orderNames,
  placeName,
  quadOverlapsRect,
  rectAround,
} from './nameLayout.ts';
import type { NameQuad, NameSite, NameView, NamesView } from './nameLayout.ts';
import { checkNameRule } from './nameRule.ts';
import type { WrittenName } from './nameRule.ts';
import { GARRISON_OFFSET, layOutMarkers, pieceFit, pieceHeightScale, steppedScale } from './pieceLayout.ts';
import type { Standing } from './pieceLayout.ts';
import { PIECE_HEIGHT, PIECE_RADIUS } from './pieceShape.ts';
import { placePoliticalNames } from './politicalNames.ts';
import type { NamePlacement } from './politicalNames.ts';
import { loadRealMap } from './realMapForTests.ts';

const SIZES = { min: 20, max: 54, floor: 15 };
/** Set to print the names written per view of the real map. */
const TALLY = false;

/** A name as `getBoardLayout()` reports it, for the check of the rule. */
function written(site: NameSite, polity: number): WrittenName {
  return { polity, ground: groundCorners(site), tall: site.tall, where: site.where };
}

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
    expect(site?.where).toBe('inside');
    expect(site!.x).toBeCloseTo(broad.x, 9);
    expect(site!.z).toBeCloseTo(broad.z, 9);
    // as large as allowed
    expect(site!.tall * SCALE).toBeCloseTo(SIZES.max, 6);
  });

  it('moves to another strip of the territory when a piece stands on the best one, and stays inside', () => {
    const piece = { minX: broad.x * SCALE - 14, maxX: broad.x * SCALE + 14, minY: broad.z * SCALE - 14, maxY: broad.z * SCALE + 14 };
    const site = placeName(broad, 3, flatView(SCALE, overlapping(piece)), SIZES);
    expect(site).not.toBeNull();
    expect(site!.where).toBe('inside');
    expect(quadOverlapsRect(site!.quad, piece)).toBe(false);
    // on its own ground: the middle and both ends
    for (const along of [-0.45, 0, 0.45]) {
      expect(broad.foreign(site!.x + site!.dx * along * site!.wide, site!.z + site!.dz * along * site!.wide)).toBe(false);
    }
    expect(site!.tall * SCALE).toBeGreaterThanOrEqual(SIZES.floor - 1e-6);
  });

  // two polities side by side, each a column of hexes four wide and tall enough for a name, and a third all around them
  const crowded = placements(30, 24, (col, row) => {
    if (row < 6 || row >= 18 || col < 8 || col >= 16) return 2;
    return col < 12 ? 0 : 1;
  }) as [NamePlacement, NamePlacement, NamePlacement];

  it('is never written over the land of another polity: a name too long for its territory turns, shrinks or goes', () => {
    const [west] = crowded;
    const owner = new Int16Array(30 * 24);
    for (let row = 0; row < 24; row++) for (let col = 0; col < 30; col++) owner[row * 30 + col] = row < 6 || row >= 18 || col < 8 || col >= 16 ? 2 : col < 12 ? 0 : 1;
    for (const scale of [3, 5, 8, 12]) {
      for (const aspect of [1.2, 2.4, 4, 7]) {
        const site = placeName(west, aspect, flatView(scale, () => false), SIZES);
        if (site === null) continue;
        expect(site.where).toBe('inside');
        expect(checkNameRule([written(site, 0)], owner, 30, 24, LAYOUT).violations, `scale ${scale}, aspect ${aspect}`).toEqual([]);
      }
    }
    // four hexes are 7 units wide: at 3 pixels a unit a name of 15 by 60 pixels fits neither level nor tilted, and nothing around is free
    expect(placeName(west, 4, flatView(3, () => false), SIZES)).toBeNull();
    // while a short one is written, at a smaller size than it would like
    const short = placeName(west, 1.2, flatView(4, () => false), SIZES);
    expect(short).not.toBeNull();
    expect(short!.tall * 4).toBeLessThanOrEqual(SIZES.min + 1e-6);
  });

  it('tries hexes all over the territory, level and tilted, before it gives up', () => {
    const [west] = crowded;
    // every strip of the territory is taken at its middle; a place by a hex off the strips is not
    const strips = [west, ...west.alternates()];
    const taken = (quad: NameQuad): boolean =>
      strips.some((strip) => Math.hypot((quad.rect.minX + quad.rect.maxX) / 2 - strip.x * 8, (quad.rect.minY + quad.rect.maxY) / 2 - strip.z * 8) < 1e-6);
    const site = placeName(west, 1.2, flatView(8, taken), SIZES);
    expect(site).not.toBeNull();
    expect(site!.where).toBe('inside');
    expect(west.own(site!.x, site!.z)).toBe(true);
    expect(west.clear(site!.x, site!.z, site!.dx, site!.dz, site!.wide, site!.tall)).toBe(true);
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
    // not on the neighbour's land, and not nearer to it than half its height
    expect(tiny.clear(site!.x, site!.z, site!.dx, site!.dz, site!.wide, site!.tall, site!.tall * BESIDE_CLEAR[1])).toBe(true);
    // and touching its territory: at most half its height away
    expect(tiny.gap(site!.x, site!.z, site!.dx, site!.dz, site!.wide, site!.tall, site!.tall)).toBeLessThanOrEqual(site!.tall * BESIDE_REACH);
  });

  it('is not written beside a territory that other polities enclose', () => {
    // a city-state in the middle of a neighbour's land, its city and garrison all over it
    const [, enclosed] = placements(20, 14, (col, row) => (col >= 9 && col < 11 && row >= 6 && row < 8 ? 1 : 0)) as [NamePlacement, NamePlacement];
    const b = enclosed.bounds;
    const covered = { minX: (b.minX - 1.2) * SCALE, maxX: (b.maxX + 1.2) * SCALE, minY: (b.minZ - 1.2) * SCALE, maxY: (b.maxZ + 1.2) * SCALE };
    expect(placeName(enclosed, 2.4, flatView(SCALE, overlapping(covered)), SIZES)).toBeNull();
    // and with nothing standing on it, its name stays within its own four hexes or is not written
    for (const scale of [4, 8, 16, 30]) {
      const site = placeName(enclosed, 2.4, flatView(scale, () => false), SIZES);
      if (site === null) continue;
      expect(site.where).toBe('inside');
      expect(enclosed.clear(site.x, site.z, site.dx, site.dz, site.wide, site.tall)).toBe(true);
    }
    expect(placeName(enclosed, 2.4, flatView(30, () => false), SIZES)).not.toBeNull();
    expect(placeName(enclosed, 2.4, flatView(4, () => false), SIZES)).toBeNull();
  });

  it('does not write beside a large territory', () => {
    // everything on the territory is taken, the ground around it is free
    const b = broad.bounds;
    const covered = { minX: (b.minX - 1.2) * SCALE, maxX: (b.maxX + 1.2) * SCALE, minY: (b.minZ - 1.2) * SCALE, maxY: (b.maxZ + 1.2) * SCALE };
    expect(broad.hexes).toBeGreaterThan(BESIDE_MAX_HEXES);
    expect(placeName(broad, 3, flatView(SCALE, overlapping(covered)), SIZES)).toBeNull();
  });
});

describe('orderNames', () => {
  it('lets the player choose first, then the larger territories', () => {
    const names = [
      { placement: { polity: 0, hexes: 10 } },
      { placement: { polity: 1, hexes: 30 } },
      { placement: { polity: 2, hexes: 3 } },
      { placement: { polity: 3, hexes: 30 } },
    ] as unknown as { placement: NamePlacement }[];
    expect(orderNames(names, 2).map((name) => name.placement.polity)).toEqual([2, 1, 3, 0]);
    expect(orderNames(names).map((name) => name.placement.polity)).toEqual([1, 3, 0, 2]);
  });

  it('keeps the name of the player where another would have taken its place', () => {
    // two polities share a strait of open sea: whoever comes first gets the only free place
    const [small, large] = placements(20, 12, (col, row) => {
      if (row >= 4 && row < 8 && col >= 4 && col < 7) return 0;
      if (row >= 4 && row < 8 && col >= 7 && col < 16) return 1;
      return -1;
    }) as [NamePlacement, NamePlacement];
    // one window on screen is free, on the border between the two
    const border = (small.bounds.maxX + large.bounds.minX) / 2;
    const free = { minX: (border - 6) * 8, maxX: (border + 6) * 8, minY: 0, maxY: 12 * 1.5 * 8 };
    const view: NamesView = { ...flatView(8, () => false), width: 400, height: 200 };
    const requests = [{ placement: small, aspect: 1.2 }, { placement: large, aspect: 1.2 }];
    const outside: ScreenRect[] = [
      { minX: -1000, maxX: free.minX, minY: -1000, maxY: 1000 },
      { minX: free.maxX, maxX: 2000, minY: -1000, maxY: 1000 },
    ];
    for (const first of [0, 1]) {
      const order = orderNames(requests, first);
      const laid = layOutNames(order, outside, view, SIZES);
      // the first is written whatever the other does
      expect(order[0]?.placement.polity).toBe(first);
      expect(laid.sites[0], `player ${first}`).not.toBeNull();
    }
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

  function lay(view: View, first = -1): { sites: NameSite[]; names: WrittenName[]; hidden: number } {
    const requests = orderNames(
      placed.map((placement) => ({ placement, aspect: aspectOf(map.polities[placement.polity]?.nameZh ?? '國') })),
      first,
    );
    const result = layOutNames(requests, [...view.pieces, ...view.cities], view.names, SIZES);
    const sites: NameSite[] = [];
    const names: WrittenName[] = [];
    result.sites.forEach((site, i) => {
      if (site === null) return;
      sites.push(site);
      names.push(written(site, (requests[i] as (typeof requests)[number]).placement.polity));
    });
    return { sites, names, hidden: result.hidden.length };
  }

  const WINDOWS = [[1280, 800], [1440, 900], [1584, 1241]] as const;
  const DISTANCES = [150, 200, 300, 420];

  it('never cover a piece, a stack or a city marker, and never lie on the land of another polity, at any distance, window, place and turn of the view', () => {
    const rect = mapWorldRect(map);
    const layout = map.projection.hexLayout;
    const targets: [number, number][] = [[21.53, 11.65], [8.54, 1.15], [20, 10]];
    for (const u of [0.3, 0.5, 0.7]) for (const v of [0.3, 0.5, 0.7]) targets.push([rect.minX + (rect.maxX - rect.minX) * u, rect.minZ + (rect.maxZ - rect.minZ) * v]);
    let total = 0;
    let beside = 0;
    const tally: string[] = [];
    for (const pieces of [standing, crowd]) {
      for (const [width, height] of WINDOWS) {
        for (const distance of DISTANCES) {
          for (const yaw of [0, 0.7]) {
            for (const [x, z] of targets) {
              const view = viewOf(pieces, x, z, distance, yaw, width, height);
              const { sites, names, hidden } = lay(view);
              const where = `distance ${distance}, ${width}x${height}, yaw ${yaw}, target ${x}, ${z}`;
              total += sites.length;
              for (const site of sites) {
                for (const obstacle of [...view.pieces, ...view.cities]) {
                  if (quadOverlapsRect(site.quad, obstacle)) throw new Error(`a name covers a marker at ${where}`);
                }
                // never under the floor (measured where the territory's best strip is: a little less farther from the camera)
                expect(site.tall / (view.names.perPixel * (view.project(site.x, site.y, site.z)?.depth ?? 1))).toBeGreaterThanOrEqual(SIZES.floor * 0.93);
              }
              for (let i = 0; i < sites.length; i++) {
                for (let j = i + 1; j < sites.length; j++) {
                  expect(convexOverlap((sites[i] as NameSite).quad.corners, (sites[j] as NameSite).quad.corners)).toBe(false);
                }
              }
              // on its own land, or beside it on sea or land nobody owns and touching it: checked on the outlines of the hexes
              const rule = checkNameRule(names, map.owner, map.width, map.height, layout, (polity) => map.polities[polity]?.nameZh ?? String(polity));
              expect(rule.violations, where).toEqual([]);
              beside += rule.beside;
              if (yaw === 0 && x === 20) tally.push(`${pieces === crowd ? 'crowd' : 'start'} ${width} d${distance}: in ${rule.inside} beside ${rule.beside} hidden ${hidden}`);
            }
          }
        }
      }
    }
    if (TALLY) console.log(tally.join('\n'));
    expect(total).toBeGreaterThan(3000);
    // names beside their territory are the exception
    expect(beside).toBeGreaterThan(0);
  }, 240_000);

  it('still name most polities in view at the start of a game', () => {
    for (const [width, height] of WINDOWS) {
      for (const distance of [150, 200, 300]) {
        const { sites, hidden } = lay(viewOf(standing, 21.53, 11.65, distance, 0, width, height));
        // From far away a hex is a few pixels wide and a name at its least size some 33 by 15: a name that
        // may not reach onto a neighbour's land has no room in a small territory with a city and its
        // garrison on it. Fewer names are written the farther the view and the smaller the window.
        const least = distance <= 200 ? 30 : 20;
        expect(sites.length, `names at ${distance}, ${width}x${height}, with ${hidden} hidden`).toBeGreaterThanOrEqual(least);
      }
    }
  });

  it('write the name of the player before all others: coming first never costs a name its place', () => {
    const view = viewOf(standing, 20, 10, 300, 0, 1280, 800);
    const without = new Set(lay(view).names.map((name) => name.polity));
    expect(without.size).toBeGreaterThan(10);
    for (const placement of placed) {
      if (!without.has(placement.polity)) continue;
      const own = lay(view, placement.polity).names.some((name) => name.polity === placement.polity);
      expect(own, map.polities[placement.polity]?.nameZh).toBe(true);
    }
  });
});
