/**
 * Smoke tests in headless Chromium: the render demo and the default page
 * must start without any console error and draw frames. The demo also
 * shows its gallery, with a garrison before a city's gate and the city's
 * label off both, switches every effect of the finish and the fog of war,
 * plays a move and a melee animation to their end, which draws the shadow
 * maps of the pieces again, and is the political map, under clouds, at the
 * far zoom, where the pieces are markers that have grown and merged into
 * stacks and the cities are markers too.
 *
 * A software renderer on a small machine can take seconds per frame, so
 * nothing here waits for a moment to be caught: the checks read promises,
 * counters that only grow and states that stay. Both tests use the fixture
 * map and a small canvas to keep the frames cheap.
 *
 * Set `SHANHE_CAPTURE_DIR` to a folder outside the repository to also save
 * screenshots of the demo at the near, the middle and the political zoom,
 * of the gallery with and without fog of war, and in the middle of both
 * animations.
 */

import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

test.use({ viewport: { width: 640, height: 360 } });

const MIN_FRAMES = 5;
const captureDir = process.env.SHANHE_CAPTURE_DIR;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    errors.push(`page: ${error.message}`);
  });
  return errors;
}

async function waitForFrames(page: Page, frames: number): Promise<void> {
  await page.waitForFunction(
    (wanted) => (window.__shanhe?.render.stats.frames ?? 0) >= wanted,
    frames,
    { timeout: 150_000 },
  );
}

/** Waits until `count` more frames are drawn: what was set before is on screen then. */
async function drawFrames(page: Page, count: number): Promise<void> {
  const frames = await page.evaluate(() => window.__shanhe?.render.stats.frames ?? 0);
  await waitForFrames(page, frames + count);
}

test('the render demo draws frames without console errors', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?demo=render&map=fixture');
  await waitForFrames(page, MIN_FRAMES);

  const report = await page.evaluate(() => {
    const shanhe = window.__shanhe;
    if (shanhe === undefined) throw new Error('window.__shanhe is not set');
    const canvas = document.querySelector('canvas');
    if (canvas === null) throw new Error('no canvas');
    const bounds = canvas.getBoundingClientRect();
    return {
      backend: shanhe.backend,
      stats: shanhe.render.stats,
      camera: shanhe.render.camera,
      hexes: shanhe.state.map.width * shanhe.state.map.height,
      centreHex: shanhe.render.pickHex(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2),
      outsideHex: shanhe.render.pickHex(bounds.left - 10, bounds.top - 10),
      readout: document.querySelector('#frame-time')?.textContent ?? null,
    };
  });
  console.log(
    `backend ${report.backend}, ${report.stats.frames} frames, ` +
      `${report.stats.frameMs.toFixed(1)} ms per frame (${report.stats.cpuMs.toFixed(1)} ms in the frame callback), ` +
      `${report.stats.drawCalls} draw calls, ${report.stats.triangles} triangles`,
  );

  expect(report.stats.frames).toBeGreaterThanOrEqual(MIN_FRAMES);
  expect(report.stats.drawCalls).toBeGreaterThan(0);
  expect(report.stats.triangles).toBeGreaterThan(0);
  expect(['webgpu', 'webgl']).toContain(report.backend);
  // the camera starts on the map, so the centre of the view is a hex
  expect(report.centreHex).not.toBeNull();
  expect(report.centreHex).toBeGreaterThanOrEqual(0);
  expect(report.centreHex).toBeLessThan(report.hexes);
  expect(report.outsideHex).toBeNull();
  expect(report.camera.distance).toBeGreaterThan(0);
  expect(report.readout).toMatch(/^\d+(\.\d)? ms$/);

  // the page opens on the ground drawn as terrain
  expect(report.stats.politicalMap).toBe(false);
  expect(report.stats.political).toBe(0);
  expect(report.stats.renderScale).toBeGreaterThan(0);
  expect(report.stats.renderScale).toBeLessThanOrEqual(1);

  const capture = async (name: string): Promise<void> => {
    if (captureDir !== undefined) await page.screenshot({ path: path.join(captureDir, `${name}.png`) });
  };

  // the finish: what runs follows the tier and the backend, and says so
  const finish = await page.evaluate(() => {
    const renderer = window.__shanhe?.render.renderer;
    if (renderer === undefined) throw new Error('window.__shanhe is not set');
    return { quality: renderer.quality, effects: renderer.getEffects(), stats: renderer.getStats() };
  });
  expect(finish.quality).toBe('auto');
  expect(finish.effects.toneMapping).toBe(true);
  expect(finish.effects.tiltShift).toBe(true);
  expect(finish.effects.antialiasing).toBe(true);
  // ambient occlusion and bloom switch themselves off on the WebGL fallback
  expect(finish.effects.ambientOcclusion).toBe(report.backend === 'webgpu');
  expect(finish.effects.bloom).toBe(report.backend === 'webgpu');
  // the shadow cascades have been drawn: per cascade a map of the ground and one of the pieces
  expect(finish.stats.pieceShadowDraws).toBeGreaterThanOrEqual(2);
  expect(finish.stats.shadowDraws).toBeGreaterThanOrEqual(finish.stats.pieceShadowDraws + 2);
  expect(finish.stats.shadowTriangles).toBeGreaterThanOrEqual(0);
  expect(finish.stats.shadowTriangles).toBeLessThanOrEqual(finish.stats.triangles);
  expect(finish.stats.trees).toBeGreaterThanOrEqual(0);

  // the gallery: a city of every family in every era, pieces, improvements, roads and routes
  const gallery = JSON.parse((await page.getAttribute('#demo-controls', 'data-gallery')) ?? 'null') as {
    cities: number;
    firstCity: number | null;
    garrisons: number;
    garrisonedCity: number | null;
    units: number;
    improvements: number;
    roads: number;
    routes: number;
  } | null;
  expect(gallery).not.toBeNull();
  expect(gallery?.cities).toBe(42);
  expect(gallery?.units).toBe(12);
  expect(gallery?.improvements).toBeGreaterThanOrEqual(12);
  expect(gallery?.roads).toBeGreaterThan(0);
  expect(gallery?.routes).toBeGreaterThanOrEqual(2);
  expect(gallery?.garrisons).toBe(21);
  expect(gallery?.garrisonedCity).not.toBeNull();

  // near a garrisoned city: every piece is drawn by itself at its size on the board, the garrison
  // stands south of the middle of the city's hex and smaller than a piece in the field, the city
  // is a model, and its label has a place beside or below the two
  await page.evaluate((hex) => {
    window.__shanhe?.render.renderer.focusHex(hex, { distance: 0, immediate: true });
  }, gallery?.garrisonedCity as number);
  await drawFrames(page, 2);
  const board = await page.evaluate((hex) => {
    const shanhe = window.__shanhe;
    if (shanhe === undefined) throw new Error('window.__shanhe is not set');
    const layout = shanhe.render.renderer.getBoardLayout();
    const map = shanhe.state.map;
    const { size, originX, originZ } = map.projection.hexLayout;
    const col = hex % map.width;
    const row = Math.floor(hex / map.width);
    const garrison = layout.markers.find((marker) => marker.hex === hex);
    return {
      size,
      scale: layout.pieceScale,
      markers: layout.markers.length,
      units: layout.markers.reduce((sum, marker) => sum + marker.count, 0),
      widest: Math.max(...layout.markers.map((marker) => marker.radius)),
      garrison:
        garrison === undefined
          ? null
          : {
              east: garrison.x - (originX + Math.sqrt(3) * size * (col + 0.5 * (row & 1))),
              south: garrison.z - (originZ + 1.5 * size * row),
              radius: garrison.radius,
              count: garrison.count,
            },
      label: layout.cityLabels.find((label) => label.hex === hex)?.side ?? null,
      stats: shanhe.render.renderer.getStats(),
    };
  }, gallery?.garrisonedCity as number);
  expect(board.scale).toBe(1);
  expect(board.stats.pieceScale).toBe(1);
  expect(board.markers).toBe(board.units);
  expect(board.stats.pieceMarkers).toBe(board.markers);
  expect(board.stats.pieceStacks).toBe(0);
  expect(board.stats.cityMarkers).toBe(0);
  expect(board.garrison).not.toBeNull();
  expect(board.garrison?.count).toBe(1);
  expect(Math.abs(board.garrison?.east ?? 1)).toBeLessThan(1e-6);
  expect(board.garrison?.south).toBeGreaterThan(0.3 * board.size);
  expect(board.garrison?.south).toBeLessThan(0.8 * board.size);
  expect(board.garrison?.radius).toBeLessThan(board.widest);
  expect(['below', 'right', 'left', 'above']).toContain(board.label);

  // every effect has a switch: it turns the effect off and on again, except where the backend keeps it off
  const effectsShown = async (): Promise<Record<string, boolean>> =>
    JSON.parse((await page.getAttribute('#demo-controls', 'data-effects')) ?? '{}') as Record<string, boolean>;
  expect(await effectsShown()).toEqual(finish.effects);
  for (const effect of ['ambientOcclusion', 'tiltShift', 'bloom', 'toneMapping', 'antialiasing'] as const) {
    const before = finish.effects[effect];
    await page.click(`#demo-fx-${effect}`);
    const carried = report.backend === 'webgpu' || (effect !== 'ambientOcclusion' && effect !== 'bloom');
    expect((await effectsShown())[effect]).toBe(carried ? !before : false);
    await page.click(`#demo-fx-${effect}`);
    expect((await effectsShown())[effect]).toBe(before);
  }
  // the low tier draws without any finish, and frames keep coming
  await page.click('#demo-quality-low');
  expect(Object.values(await effectsShown())).toEqual([false, false, false, false, false]);
  await drawFrames(page, 2);
  await page.click('#demo-quality-auto');
  expect(await effectsShown()).toEqual(finish.effects);
  await page.evaluate(() => window.__shanhe?.render.renderer.setEffects(null));
  await drawFrames(page, 2);

  // fog of war on and off: the scene is drawn either way
  await page.click('#demo-fog');
  expect(await page.getAttribute('#demo-controls', 'data-fog')).toBe('on');
  await drawFrames(page, 2);
  if (captureDir !== undefined && gallery?.firstCity != null) {
    await page.evaluate((hex) => {
      window.__shanhe?.render.renderer.focusHex(hex, { distance: 8, immediate: true });
    }, gallery.firstCity);
    await drawFrames(page, 3);
    await capture('gallery-fog');
  }
  await page.click('#demo-fog');
  expect(await page.getAttribute('#demo-controls', 'data-fog')).toBe('off');
  if (captureDir !== undefined) {
    await drawFrames(page, 2);
    await capture('gallery');
  }

  // an event is animated only if its hexes are in view: jump to the demo's actors
  const stage = JSON.parse((await page.getAttribute('#demo-controls', 'data-stage')) ?? 'null') as {
    attacker: number;
    defender: number;
    defenderHex: number;
    path: number[];
  } | null;
  expect(stage).not.toBeNull();
  if (stage === null) return;
  const destination = stage.path[stage.path.length - 1];
  await page.evaluate((hex) => {
    window.__shanhe?.render.renderer.focusHex(hex, { distance: 0, immediate: true });
  }, stage.path[0] as number);
  await drawFrames(page, 2);
  await capture('near');

  if (captureDir !== undefined) {
    // for the captures only: play slowly and catch both animations under way
    for (const [name, event] of [
      ['move', { type: 'move', unit: stage.attacker, path: stage.path }],
      ['melee', { type: 'melee', unit: stage.attacker, targetHex: stage.defenderHex }],
    ] as const) {
      await page.evaluate((visual) => {
        const renderer = window.__shanhe?.render.renderer;
        renderer?.setAnimationSpeed(0.1);
        void renderer?.play([visual]);
      }, event);
      await page.waitForTimeout(2500);
      await capture(name);
      await page.evaluate(() => {
        const renderer = window.__shanhe?.render.renderer;
        renderer?.skip();
        renderer?.setAnimationSpeed(1);
      });
    }
  }

  // a move and a melee attack, each played to its end: the promises resolve,
  // the counters grow and the piece stands where the move took it
  const played = await page.evaluate(async (actors) => {
    const renderer = window.__shanhe?.render.renderer;
    if (renderer === undefined) throw new Error('window.__shanhe is not set');
    const before = renderer.getAnimationCounts();
    const shadowsBefore = renderer.getStats();
    const startHex = renderer.getUnitHex(actors.attacker);
    await renderer.play([{ type: 'move', unit: actors.attacker, path: actors.path }]);
    const afterMove = renderer.getAnimationCounts();
    const movedTo = renderer.getUnitHex(actors.attacker);
    await renderer.play([{ type: 'melee', unit: actors.attacker, targetHex: actors.defenderHex }]);
    // an event for a unit that does not exist is ignored and still resolves
    await renderer.play([{ type: 'promote', unit: -1 }]);
    return {
      before,
      afterMove,
      after: renderer.getAnimationCounts(),
      startHex,
      movedTo,
      endHex: renderer.getUnitHex(actors.attacker),
      defenderHex: renderer.getUnitHex(actors.defender),
      missing: renderer.getUnitHex(-1),
      animating: renderer.getStats().animating,
      shadowsBefore,
    };
  }, stage);
  // pieces that moved cast their shadows elsewhere: once a frame is drawn, their shadow maps were drawn again
  await drawFrames(page, 2);
  const shadowsAfter = await page.evaluate(() => window.__shanhe?.render.stats);
  expect(shadowsAfter?.pieceShadowDraws).toBeGreaterThan(played.shadowsBefore.pieceShadowDraws);
  expect(shadowsAfter?.shadowDraws).toBeGreaterThan(played.shadowsBefore.shadowDraws);
  console.log(
    `shadow maps drawn over both animations: ${(shadowsAfter?.pieceShadowDraws ?? 0) - played.shadowsBefore.pieceShadowDraws} of the pieces, ` +
      `${(shadowsAfter?.shadowDraws ?? 0) - (shadowsAfter?.pieceShadowDraws ?? 0) - played.shadowsBefore.shadowDraws + played.shadowsBefore.pieceShadowDraws} of the ground, ` +
      `in ${(shadowsAfter?.frames ?? 0) - played.shadowsBefore.frames} frames`,
  );
  if (captureDir === undefined) expect(played.startHex).toBe(stage.path[0]);
  expect(played.afterMove.move.animated).toBe(played.before.move.animated + 1);
  expect(played.afterMove.move.finished).toBe(played.before.move.finished + 1);
  expect(played.afterMove.move.instant).toBe(played.before.move.instant);
  expect(played.movedTo).toBe(destination);
  expect(played.after.melee.animated).toBe(played.before.melee.animated + 1);
  expect(played.after.melee.finished).toBe(played.before.melee.finished + 1);
  expect(played.after.melee.instant).toBe(played.before.melee.instant);
  expect(played.after.promote.ignored).toBe(played.before.promote.ignored + 1);
  expect(played.after.promote.finished).toBe(played.before.promote.finished);
  // the attacker comes home from its strike; the defender has not moved
  expect(played.endHex).toBe(destination);
  expect(played.defenderHex).toBe(stage.defenderHex);
  expect(played.missing).toBeNull();
  expect(played.animating).toBe(false);
  console.log(
    `animations: move ${JSON.stringify(played.after.move)}, melee ${JSON.stringify(played.after.melee)}`,
  );

  if (captureDir !== undefined) {
    await page.evaluate(() => {
      const renderer = window.__shanhe?.render.renderer;
      if (renderer === undefined) return;
      renderer.setCamera({ distance: 0 }, true);
      const near = renderer.getCamera().distance;
      renderer.setCamera({ distance: Infinity }, true);
      renderer.setCamera({ distance: Math.sqrt(near * renderer.getCamera().distance) }, true);
    });
    await drawFrames(page, 2);
    await capture('middle');
  }

  // at the farthest zoom the view is the political map
  await page.evaluate(() => {
    window.__shanhe?.render.renderer.setCamera({ distance: Infinity }, true);
  });
  await drawFrames(page, 2);
  const far = await page.evaluate(() => window.__shanhe?.render.stats);
  expect(far?.political).toBe(1);
  expect(far?.politicalMap).toBe(true);
  // the names of the polities are shown
  expect(far?.labels).toBeGreaterThan(0);
  // from up here the clouds are in view and the forests are colour and relief only
  expect(far?.cloudLayer).toBeGreaterThan(0);
  expect(far?.trees).toBe(0);
  // the pieces have grown into markers, some of them stacks, and no unit is lost in them; the cities are markers
  const farBoard = await page.evaluate(() => {
    const layout = window.__shanhe?.render.renderer.getBoardLayout();
    if (layout === undefined) throw new Error('window.__shanhe is not set');
    return {
      scale: layout.pieceScale,
      markers: layout.markers.length,
      stacks: layout.markers.filter((marker) => marker.count > 1).length,
      units: layout.markers.reduce((sum, marker) => sum + marker.count, 0),
      cityLabels: layout.cityLabels.length,
    };
  });
  expect(far?.pieceScale).toBeGreaterThan(1);
  expect(farBoard.scale).toBe(far?.pieceScale);
  expect(farBoard.units).toBe(board.units);
  expect(farBoard.markers).toBeLessThan(farBoard.units);
  expect(farBoard.stacks).toBeGreaterThan(0);
  expect(far?.pieceMarkers).toBe(farBoard.markers);
  expect(far?.pieceStacks).toBe(farBoard.stacks);
  expect(far?.cityMarkers).toBe(1);
  // the names of the polities have taken the place of the cities' names
  expect(farBoard.cityLabels).toBe(0);
  console.log(`far board: pieces ×${farBoard.scale.toFixed(2)}, ${farBoard.units} units as ${farBoard.markers} markers, ${farBoard.stacks} of them stacks`);
  console.log(`political map: ${far?.labels} labels, ${far?.drawCalls} draw calls, ${far?.triangles} triangles`);
  await capture('political');

  // and nearer it is terrain again
  await page.evaluate(() => {
    window.__shanhe?.render.renderer.setCamera({ distance: 0 }, true);
  });
  await drawFrames(page, 2);
  const near = await page.evaluate(() => window.__shanhe?.render.stats);
  expect(near?.politicalMap).toBe(false);
  expect(near?.cloudLayer).toBe(0);
  expect(near?.pieceScale).toBe(1);
  expect(near?.pieceStacks).toBe(0);
  expect(near?.cityMarkers).toBe(0);

  expect(errors).toEqual([]);
});

test('the default page draws frames and follows the language switch', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?map=fixture');
  await waitForFrames(page, MIN_FRAMES);
  await page.click('#language');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  // the page keeps drawing after the switch
  await drawFrames(page, 2);
  // the loading indicator went with the first frame; the fixture has no heightmap file
  await expect(page.locator('#loading')).toHaveCount(0);
  await expect(page.locator('#map')).toHaveAttribute('data-relief', 'hexes');
  expect(errors).toEqual([]);
});

test('what the board can show is compiled while the page loads, and an unchanged scene builds nothing', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?map=fixture');
  await waitForFrames(page, MIN_FRAMES);

  const counters = (): Promise<{
    pipelines: number;
    renderObjects: number;
    geometries: number;
    cities: number;
    props: number;
    lines: number;
    meshes: number;
  }> =>
    page.evaluate(() => {
      const stats = window.__shanhe?.render.renderer.getStats();
      if (stats === undefined) throw new Error('window.__shanhe is not set');
      return { pipelines: stats.pipelines, renderObjects: stats.renderObjects, geometries: stats.geometries, ...stats.sceneBuilds };
    });
  const loaded = await counters();
  expect(loaded.pipelines).toBeGreaterThan(5);
  expect(loaded.renderObjects).toBeGreaterThan(0);
  expect(loaded.geometries).toBeGreaterThan(0);

  // a scene with one of everything, set by hand; `grown` makes the second city larger
  const setScene = (grown: boolean): Promise<void> =>
    page.evaluate((larger) => {
      const shanhe = window.__shanhe;
      if (shanhe === undefined) throw new Error('window.__shanhe is not set');
      const map = shanhe.state.map;
      const sites = map.zones.slice(0, 4).map((zone) => zone.siteHex);
      const first = sites[0] as number;
      shanhe.render.renderer.setScene({
        units: [{ id: 1, hex: first + 1, polity: 0, character: '兵', unique: false, era: 0, hp: 1 }],
        cities: sites.map((hex, i) => ({ hex, polity: i % 2, population: i === 1 && larger ? 14 : 5, name: `City ${i}`, walls: i === 0 })),
        ownerOverrides: new Map(),
        fog: null,
        improvements: new Map([[first + 2, 1]]),
        roads: new Map([
          [first, 1],
          [first + 1, 1],
        ]),
        routes: [{ path: [first, first + 1, first + 2], polity: 0, sea: false }],
      });
    }, grown);

  await setScene(false);
  const built = await counters();
  expect(built.cities - loaded.cities).toBe(4);
  expect(built.props - loaded.props).toBe(1);
  expect(built.lines - loaded.lines).toBeGreaterThanOrEqual(2);

  // the same scene again builds nothing
  await setScene(false);
  expect(await counters()).toEqual(built);
  // one city changed: one city is generated, and nothing else
  await setScene(true);
  const changed = await counters();
  expect(changed.cities - built.cities).toBe(1);
  expect(changed.props).toBe(built.props);
  expect(changed.lines).toBe(built.lines);

  // first use of the aids for an order, an animation with its dust, the near view and the far view
  const site = await page.evaluate(() => window.__shanhe?.state.map.zones[0]?.siteHex ?? 0);
  await page.evaluate((hex) => {
    const renderer = window.__shanhe?.render.renderer;
    if (renderer === undefined) throw new Error('window.__shanhe is not set');
    renderer.setHighlights([{ hex, color: 0xffcc00 }]);
    renderer.setSelectionAids({ reachable: [hex, hex + 1, hex + 2], path: { hexes: [hex + 1, hex + 2], turnEnds: [1] }, attackTarget: hex + 2 });
    renderer.focusHex(hex, { distance: 0, immediate: true });
  }, site);
  await drawFrames(page, 3);
  await page.evaluate((hex) => window.__shanhe?.render.renderer.play([{ type: 'move', unit: 1, path: [hex + 1, hex + 2] }]), site);
  await page.evaluate(() => window.__shanhe?.render.renderer.setCamera({ distance: Infinity }, true));
  await drawFrames(page, 3);
  const used = await counters();
  // nothing had to be compiled for any of it
  expect(used.pipelines).toBe(loaded.pipelines);

  // near and far again: what the renderer holds is what it held the first time
  const round = async (): Promise<{ renderObjects: number; geometries: number }> => {
    await page.evaluate(() => window.__shanhe?.render.renderer.setCamera({ distance: 0 }, true));
    await drawFrames(page, 3);
    await page.evaluate(() => window.__shanhe?.render.renderer.setCamera({ distance: Infinity }, true));
    await drawFrames(page, 3);
    const now = await counters();
    return { renderObjects: now.renderObjects, geometries: now.geometries };
  };
  const once = await round();
  const twice = await round();
  expect(twice.renderObjects).toBeLessThanOrEqual(once.renderObjects);
  expect(twice.geometries).toBeLessThanOrEqual(once.geometries);
  expect((await counters()).pipelines).toBe(loaded.pipelines);

  expect(errors).toEqual([]);
});

test('the real map loads behind an indicator, from the packed heightmap and the site alone', async ({ page }) => {
  const errors = collectErrors(page);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  // the reader's language is English; the indicator says so once the page's code runs
  await page.addInitScript(() => {
    try {
      window.localStorage.setItem('shanhe.language', 'en');
    } catch {
      // no storage: the page falls back to its default language
    }
  });
  // the heightmap is held back until the indicator has been looked at: nothing here waits for a moment
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/data/map.height.bin', async (route) => {
    await held;
    await route.continue();
  });

  // the indicator is in the page as it is served, before any script
  const served = await (await page.request.get('/')).text();
  expect(served).toContain('id="loading"');
  expect(served).toMatch(/载入中 · Loading/);

  // nothing is drawn: the map is loaded and unpacked all the same
  await page.goto('/?render=off', { waitUntil: 'commit' });
  const indicator = page.locator('#loading');
  await expect(indicator).toBeVisible();
  await expect(page.locator('#loading-text')).toHaveText('Loading the map');
  expect(await page.evaluate(() => window.__shanhe === undefined)).toBe(true);

  release();
  await page.waitForFunction(() => window.__shanhe !== undefined, null, { timeout: 150_000 });
  await expect(indicator).toHaveCount(0);
  // the relief comes from the heightmap file, not from the hex elevations
  await expect(page.locator('#map')).toHaveAttribute('data-relief', 'heightmap');
  const map = await page.evaluate(() => {
    const heightmap = window.__shanhe?.state.map.heightmap;
    return heightmap === undefined ? null : { encoding: heightmap.encoding, metresPerUnit: heightmap.metresPerUnit };
  });
  expect(map).toEqual({ encoding: 'predicted-deflate-raw', metresPerUnit: 0.5 });

  // every request went to the site itself
  const origin = new URL(page.url()).origin;
  expect(requests.length).toBeGreaterThan(10);
  expect(requests.filter((url) => new URL(url).origin !== origin && !url.startsWith('data:') && !url.startsWith('blob:'))).toEqual([]);
  expect(requests.some((url) => url.endsWith('/data/map.height.bin'))).toBe(true);
  expect(errors).toEqual([]);
});

/** The colour of a pixel of the page, read from a screenshot: on WebGPU the canvas itself cannot be read back. */
async function pixelAt(page: Page, x: number, y: number): Promise<number[]> {
  const shot = await page.screenshot({ clip: { x, y, width: 2, height: 2 } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('no 2d context');
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, shot.toString('base64'));
}

test('the table beside the map is the same dark wood in every quality tier, from the first frame on', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?map=fixture');
  await waitForFrames(page, MIN_FRAMES);
  // nothing of the interface over the picture
  await page.addStyleTag({ content: '#ui { visibility: hidden !important; }' });
  // from as far as the camera goes the map is narrower than the view: the table shows on both sides of it
  await page.evaluate(() => {
    const renderer = window.__shanhe?.render.renderer;
    renderer?.setCamera({ ...renderer.getCamera(), distance: 1e6 }, true);
  });
  await drawFrames(page, 3);
  const seen: [string, number[]][] = [['the first frames', await pixelAt(page, 6, 180)]];
  // every change of tier draws the table anew: it once took on the haze of whatever view it was first drawn in
  for (const quality of ['medium', 'low', 'auto', 'high', 'auto'] as const) {
    await page.evaluate((tier) => window.__shanhe?.render.renderer.setQuality(tier), quality);
    await drawFrames(page, 3);
    seen.push([quality, await pixelAt(page, 6, 180)]);
  }
  const first = seen[0]?.[1] ?? [];
  for (const [state, colour] of seen) {
    // dark, not the pale blue of the haze
    expect(Math.max(...colour), `${state}: ${colour.join(',')}`).toBeLessThan(90);
    // and the same, within what tone mapping makes of it
    colour.forEach((channel, i) => expect(Math.abs(channel - (first[i] ?? 0)), `${state}: ${colour.join(',')} against ${first.join(',')}`).toBeLessThanOrEqual(16));
  }
  expect(errors).toEqual([]);
});
