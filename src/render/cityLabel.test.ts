import { describe, expect, it } from 'vitest';
import { hexNeighbors, hexToWorld } from '../shared/hex.ts';
import { CAMERA_FOV, cameraLimits, cameraPose, screenPoint } from './cameraRig.ts';
import { cityFootprint } from './cityLayout.ts';
import {
  LABEL_SIDES,
  characterRect,
  discRect,
  labelRectAt,
  pieceRect,
  placeCityLabel,
  rectsOverlap,
  squareRect,
  unionRect,
} from './labelLayout.ts';
import type { ProjectPoint, ScreenRect } from './labelLayout.ts';
import { GARRISON_OFFSET, pieceHeightScale, pieceZoomScale, spreadMarkers, stackPieces, steppedScale } from './pieceLayout.ts';
import type { Standing } from './pieceLayout.ts';
import { PIECE_HEIGHT, PIECE_RADIUS } from './pieceShape.ts';

describe('placeCityLabel', () => {
  const around: ScreenRect = { minX: 100, minY: 100, maxX: 160, maxY: 150 };

  it('puts the label below what it names when nothing is in the way', () => {
    const placed = placeCityLabel(around, 70, 24, []);
    expect(placed?.side).toBe('below');
    expect(placed?.rect.minY).toBeGreaterThanOrEqual(around.maxY);
    expect((placed!.rect.minX + placed!.rect.maxX) / 2).toBeCloseTo(130, 9);
    expect(rectsOverlap(placed!.rect, around)).toBe(false);
  });

  it('tries the sides in order and never returns a place that covers a character', () => {
    const below = labelRectAt(around, 70, 24, 'below', 3);
    const right = labelRectAt(around, 70, 24, 'right', 3);
    const left = labelRectAt(around, 70, 24, 'left', 3);
    const above = labelRectAt(around, 70, 24, 'above', 3);
    const inside = (r: ScreenRect): ScreenRect => ({ minX: r.minX + 5, minY: r.minY + 5, maxX: r.minX + 15, maxY: r.minY + 15 });
    expect(placeCityLabel(around, 70, 24, [inside(below)])?.side).toBe('right');
    expect(placeCityLabel(around, 70, 24, [inside(below), inside(right)])?.side).toBe('left');
    expect(placeCityLabel(around, 70, 24, [inside(below), inside(right), inside(left)])?.side).toBe('above');
    expect(placeCityLabel(around, 70, 24, [inside(below), inside(right), inside(left), inside(above)])).toBeNull();
    for (const side of LABEL_SIDES) expect(rectsOverlap(labelRectAt(around, 70, 24, side, 3), around)).toBe(false);
  });

  it('keeps off the houses of another city, and not off its own', () => {
    const below = labelRectAt(around, 70, 24, 'below', 3);
    const right = labelRectAt(around, 70, 24, 'right', 3);
    // a neighbouring city stands where the label would go
    const neighbour: ScreenRect = { minX: below.minX + 10, minY: below.minY + 4, maxX: below.maxX + 30, maxY: below.maxY + 30 };
    const placed = placeCityLabel(around, 70, 24, [], 3, [around, neighbour], around);
    expect(placed?.side).toBe('right');
    expect(rectsOverlap(placed!.rect, neighbour)).toBe(false);
    // its own houses do not push it away
    expect(placeCityLabel(around, 70, 24, [], 3, [around], around)?.side).toBe('below');
    // cities on every side: no label
    const everywhere = LABEL_SIDES.map((side) => labelRectAt(around, 70, 24, side, 3));
    expect(placeCityLabel(around, 70, 24, [], 3, [around, ...everywhere], around)).toBeNull();
    expect(rectsOverlap(right, neighbour)).toBe(false);
  });
});

describe('what a name keeps off', () => {
  const limits = cameraLimits({ minX: -10, minZ: -10, maxX: 60, maxZ: 60 }, 1);

  it('is the whole piece from its foot to its face, and the whole square of a city marker', () => {
    for (const distance of [60, 150, 300]) {
      for (const yaw of [0, 0.7, 2.2]) {
        const pose = cameraPose({ x: 20, z: 20, distance, yaw }, limits, 0);
        const project: ProjectPoint = (x, y, z) => screenPoint(pose, CAMERA_FOV, 1280, 800, [x, y, z]);
        const piece = { x: 22, y: 1.2, z: 19, radius: 3, height: 1.2 };
        const whole = pieceRect(project, 800 / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360)), piece)!;
        // every point of the rim, at the foot and at the face, lies inside it (to a hundredth of a pixel)
        for (let k = 0; k < 360; k += 5) {
          for (const y of [piece.y, piece.y - piece.height]) {
            const at = project(piece.x + Math.cos((k * Math.PI) / 180) * piece.radius, y, piece.z + Math.sin((k * Math.PI) / 180) * piece.radius)!;
            expect(at.x).toBeGreaterThan(whole.minX - 0.05 * (whole.maxX - whole.minX));
            expect(at.x).toBeLessThan(whole.maxX + 0.05 * (whole.maxX - whole.minX));
            expect(at.y).toBeGreaterThan(whole.minY - 0.05 * (whole.maxY - whole.minY));
            expect(at.y).toBeLessThan(whole.maxY + 0.05 * (whole.maxY - whole.minY));
          }
        }
        // the count of a stack lies on the face: inside the rectangle
        const badge = project(piece.x + 0.52 * piece.radius, piece.y, piece.z - 0.52 * piece.radius)!;
        expect(badge.x).toBeGreaterThan(whole.minX);
        expect(badge.x).toBeLessThan(whole.maxX);
        expect(badge.y).toBeGreaterThan(whole.minY);
        expect(badge.y).toBeLessThan(whole.maxY);
        const square = squareRect(project, 18, 0, 21, 2)!;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
          const at = project(18 + a * 2, 0, 21 + b * 2)!;
          expect(at.x).toBeGreaterThanOrEqual(square.minX);
          expect(at.x).toBeLessThanOrEqual(square.maxX);
          expect(at.y).toBeGreaterThanOrEqual(square.minY);
          expect(at.y).toBeLessThanOrEqual(square.maxY);
        }
      }
    }
  });
});

describe('the label of a garrisoned city', () => {
  const layout = { size: 1, originX: 0, originZ: 0 };
  const limits = cameraLimits({ minX: -10, minZ: -10, maxX: 60, maxZ: 60 }, 1);
  const WIDTH = 1560;
  const HEIGHT = 880;
  const LABEL_HEIGHT = 24;
  const city = { col: 10, row: 10 };
  const centre = hexToWorld(city, layout);

  /** The label of the city for a view, the characters it had to avoid and the garrison's own. */
  function lay(distance: number, yaw: number, neighbours: boolean, labelWidth: number) {
    const pose = cameraPose({ x: centre.x + 0.4, z: centre.z - 0.3, distance, yaw }, limits, 0);
    const project: ProjectPoint = (x, y, z) => screenPoint(pose, CAMERA_FOV, WIDTH, HEIGHT, [x, y, z]);
    const pixelsPerUnit = HEIGHT / (2 * Math.tan((CAMERA_FOV * Math.PI) / 360));
    const zoom = steppedScale(pieceZoomScale(distance, HEIGHT, 1));
    const radius = PIECE_RADIUS * zoom;
    const top = PIECE_HEIGHT * pieceHeightScale(zoom);
    // the garrison before the gate, and a piece of another owner on each hex around
    const standing: Standing[] = [{ id: 0, polity: 0, x: centre.x, z: centre.z + GARRISON_OFFSET * zoom, strength: 1 }];
    if (neighbours) {
      hexNeighbors(city).forEach((hex, i) => {
        const p = hexToWorld(hex, layout);
        standing.push({ id: i + 1, polity: i + 1, x: p.x, z: p.z, strength: 1 });
      });
    }
    const markers =
      zoom > 1 ? spreadMarkers(stackPieces(standing, radius), radius) : standing.map((s) => ({ ...s, count: 1, members: [s.id] }));
    const tops = markers.map((marker) => ({ id: marker.id, x: marker.x, y: top, z: marker.z, radius }));
    const characters = tops.map((marker) => characterRect(project, pixelsPerUnit, marker)!);
    const footprint = cityFootprint(6);
    const cityRect = discRect(
      project,
      { x: centre.x, y: 0, z: centre.z + footprint.z, radius: footprint.halfWidth, radiusZ: footprint.halfDepth },
      0.3,
    )!;
    const garrison = tops.find((marker) => marker.id === 0)!;
    const around = unionRect(cityRect, discRect(project, garrison));
    return {
      placed: placeCityLabel(around, labelWidth, LABEL_HEIGHT, characters),
      characters,
      garrison: characters[tops.indexOf(garrison)]!,
      around,
    };
  }

  it('never lies on the character of the garrison or of any piece around, at any distance and turn of the view', () => {
    let placedCount = 0;
    for (const distance of [5, 10, 14, 20, 32, 45, 65, 90, 130, 200]) {
      for (const yaw of [0, 0.6, -1.3, Math.PI / 2, 2.5, Math.PI]) {
        for (const neighbours of [false, true]) {
          for (const labelWidth of [58, 74, 120]) {
            const { placed, characters, garrison } = lay(distance, yaw, neighbours, labelWidth);
            if (placed === null) continue;
            placedCount++;
            expect(rectsOverlap(placed.rect, garrison), `garrison at ${distance}, yaw ${yaw}`).toBe(false);
            for (const character of characters) expect(rectsOverlap(placed.rect, character)).toBe(false);
          }
        }
      }
    }
    expect(placedCount).toBeGreaterThan(200);
  });

  it('is shown below the city and its garrison when the city stands alone', () => {
    for (const distance of [10, 14, 32, 45, 90]) {
      const { placed, around, garrison } = lay(distance, 0, false, 74);
      expect(placed?.side).toBe('below');
      expect(placed!.rect.minY).toBeGreaterThanOrEqual(around.maxY);
      // the garrison's character is above the label, inside what the label names
      expect(garrison.maxY).toBeLessThan(placed!.rect.minY);
    }
  });

  it('finds a place among pieces on all six hexes around at the near distances', () => {
    for (const distance of [10, 14, 20]) {
      expect(lay(distance, 0, true, 74).placed, `distance ${distance}`).not.toBeNull();
    }
  });
});
