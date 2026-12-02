/**
 * The political map on the real map, read from the renderer's own layout
 * (`getBoardLayout`): no name of a polity lies on a piece, on the count of
 * a stack or on a city marker, and no marker lies on the character of
 * another, at the distances from where the names come up to the farthest
 * zoom, in two window sizes, at the start of a game and late in it.
 *
 * Every check waits for frames drawn after the camera was set, never for
 * time. The page draws at its lowest tier here: the layout does not depend
 * on the tier, and software rendering of a large window is slow.
 */

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const WINDOWS = [
  { width: 1280, height: 800 },
  { width: 1584, height: 1241 },
] as const;
const DISTANCES = [150, 200, 300, 420] as const;

/** A camera target: a hex to look at, or a point of the ground. */
type Target = { readonly hex: number } | { readonly x: number; readonly z: number };

interface ViewReport {
  readonly politicalMap: boolean;
  readonly names: number;
  readonly hiddenNames: number;
  readonly markers: number;
  readonly cities: number;
  readonly hiddenMarkers: number;
  /** Names that come within a pixel of covering a piece, a stack or a city marker, or each other. */
  readonly covered: string[];
  /** Pairs of markers of which one reaches the character of the other. */
  readonly crowded: string[];
}

async function open(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.__shanhe !== undefined, undefined, { timeout: 150_000 });
  await page.evaluate(() => window.__shanhe?.render.renderer.setQuality('low'));
}

/** Sets the camera, waits until the board has been laid out and drawn for it, and reads the layout. */
async function look(page: Page, target: Target, distance: number): Promise<ViewReport> {
  const frames = await page.evaluate(
    ([to, far]) => {
      const shanhe = window.__shanhe;
      if (shanhe === undefined) throw new Error('window.__shanhe is not set');
      const { renderer } = shanhe.render;
      if ('hex' in to) renderer.focusHex(to.hex, { distance: far, immediate: true });
      else renderer.setCamera({ x: to.x, z: to.z, distance: far, yaw: 0 }, true);
      return shanhe.render.stats.frames;
    },
    [target, distance] as const,
  );
  await page.waitForFunction(
    ([drawn, far]) => {
      const render = window.__shanhe?.render;
      return render !== undefined && render.stats.frames >= drawn + 2 && Math.abs(render.camera.distance - far) < 2;
    },
    [frames, distance] as const,
    { timeout: 120_000 },
  );
  return page.evaluate(() => {
    const shanhe = window.__shanhe;
    if (shanhe === undefined) throw new Error('window.__shanhe is not set');
    const layout = shanhe.render.renderer.getBoardLayout();
    const polities = shanhe.state.map.polities;
    type Point = { readonly x: number; readonly y: number };
    type Rect = { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
    const cornersOf = (rect: Rect): Point[] => [
      { x: rect.minX, y: rect.minY },
      { x: rect.maxX, y: rect.minY },
      { x: rect.maxX, y: rect.maxY },
      { x: rect.minX, y: rect.maxY },
    ];
    /** Whether two convex shapes overlap: no edge of either separates them. */
    const overlap = (a: readonly Point[], b: readonly Point[]): boolean => {
      for (const polygon of [a, b]) {
        for (let i = 0; i < polygon.length; i++) {
          const p = polygon[i] as Point;
          const q = polygon[(i + 1) % polygon.length] as Point;
          const nx = q.y - p.y;
          const ny = p.x - q.x;
          const along = (points: readonly Point[]): [number, number] => {
            let min = Infinity;
            let max = -Infinity;
            for (const point of points) {
              const value = point.x * nx + point.y * ny;
              min = Math.min(min, value);
              max = Math.max(max, value);
            }
            return [min, max];
          };
          const [minA, maxA] = along(a);
          const [minB, maxB] = along(b);
          if (minA >= maxB || minB >= maxA) return false;
        }
      }
      return true;
    };
    const nameOf = (polity: number): string => polities[polity]?.nameZh ?? String(polity);
    const covered: string[] = [];
    layout.names.forEach((name, i) => {
      for (const marker of layout.markers) {
        if (marker.screen !== null && overlap(name.corners, cornersOf(marker.screen))) covered.push(`${nameOf(name.polity)} on the piece of unit ${marker.unit}`);
      }
      for (const city of layout.cities) {
        if (overlap(name.corners, cornersOf(city.screen))) covered.push(`${nameOf(name.polity)} on the city of hex ${city.hex}`);
      }
      for (let j = i + 1; j < layout.names.length; j++) {
        const other = layout.names[j];
        if (other !== undefined && overlap(name.corners, other.corners)) covered.push(`${nameOf(name.polity)} on ${nameOf(other.polity)}`);
      }
    });
    // a marker reaches the character of another when their middles are nearer than 1.65 radii (`COVER_WITHIN`)
    const crowded: string[] = [];
    const radius = Math.max(0, ...layout.markers.map((marker) => marker.radius));
    layout.markers.forEach((a, i) => {
      for (let j = i + 1; j < layout.markers.length; j++) {
        const b = layout.markers[j];
        if (b !== undefined && Math.hypot(a.x - b.x, a.z - b.z) < 1.65 * radius - 1e-6) crowded.push(`units ${a.unit} and ${b.unit}`);
      }
    });
    return {
      politicalMap: shanhe.render.stats.politicalMap,
      names: layout.names.length,
      hiddenNames: layout.hiddenNames.length,
      markers: layout.markers.length,
      cities: layout.cities.length,
      hiddenMarkers: layout.hiddenMarkers,
      covered,
      crowded,
    };
  });
}

/** Checks every distance in both windows, and returns the names written per view. */
async function checkViews(page: Page, state: string, targets: readonly Target[]): Promise<number[]> {
  const written: number[] = [];
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    await page.waitForFunction((wanted) => document.querySelector('#map')?.clientWidth === wanted, size.width);
    for (const distance of DISTANCES) {
      for (const target of targets) {
        const report = await look(page, target, distance);
        const where = `${state}, ${size.width}x${size.height}, distance ${distance}, target ${JSON.stringify(target)}`;
        expect(report.politicalMap, where).toBe(true);
        expect(report.covered, where).toEqual([]);
        expect(report.crowded, where).toEqual([]);
        expect(report.cities, where).toBeGreaterThan(0);
        written.push(report.names);
        console.log(`${where}: ${report.names} names, ${report.hiddenNames} without a place, ${report.markers} markers, ${report.hiddenMarkers} pieces not drawn`);
      }
    }
  }
  return written;
}

test('no name of a polity covers a piece, a stack or a city marker, and no marker the character of another', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);

  // an observer's game: every piece on the board is drawn
  await page.evaluate(() => window.__shanhe?.startGame({ observe: true, seed: 12 }));
  // the observer's clock is stopped, so that the game stays where it is: on a slow machine it has played a turn or two by then
  await page.click('#main-action');
  expect(await page.evaluate(() => window.__shanhe?.ui.observer?.paused)).toBe(true);
  const opening = (await page.evaluate(() => window.__shanhe?.state.turn)) ?? 0;
  expect(opening).toBeGreaterThanOrEqual(1);
  expect(opening).toBeLessThan(10);
  const observerTargets: Target[] = [{ hex: 10337 }, { hex: 14000 }];
  const first = await checkViews(page, `observer seed 12, turn ${opening}`, observerTargets);
  // the names are written, not hidden wholesale: most polities in view have theirs while there is room
  expect(Math.max(...first)).toBeGreaterThanOrEqual(30);
  expect(Math.min(...first)).toBeGreaterThan(0);

  const report = await page.evaluate((turns) => window.__shanhe?.runTurns(turns), 101 - opening);
  expect(report?.turns).toBe(101 - opening);
  expect(await page.evaluate(() => window.__shanhe?.state.turn)).toBe(101);
  const late = await checkViews(page, 'observer seed 12, turn 101', observerTargets);
  expect(Math.max(...late)).toBeGreaterThanOrEqual(15);

  // a player's game: the reproduction of the review, the player's own garrison under the name of its nation
  await page.evaluate(() => window.__shanhe?.startGame({ nation: 'qin', seed: 5 }));
  expect((await page.evaluate(() => window.__shanhe?.runTurns(8)))?.turns).toBe(8);
  expect(await page.evaluate(() => window.__shanhe?.state.turn)).toBe(9);
  const qin = await checkViews(page, 'Qin seed 5, turn 9', [{ x: 8.54, z: 1.15 }]);
  expect(Math.max(...qin)).toBeGreaterThanOrEqual(30);
  // Qin's own name is written in the view of the review, clear of its garrison
  await page.setViewportSize(WINDOWS[0]);
  await look(page, { x: 8.54, z: 1.15 }, 200);
  const own = await page.evaluate(() => {
    const shanhe = window.__shanhe;
    if (shanhe === undefined) throw new Error('window.__shanhe is not set');
    const layout = shanhe.render.renderer.getBoardLayout();
    return { named: layout.names.some((name) => name.polity === shanhe.state.player), markers: layout.markers.length };
  });
  expect(own.markers).toBeGreaterThan(0);
  expect(own.named).toBe(true);
  expect(errors).toEqual([]);
});
