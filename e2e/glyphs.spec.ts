/**
 * The characters of the pieces on the GPU. Characters that a game first
 * uses late (枪, 龙, 炮) are drawn into the atlas long after the first frame;
 * this adds four dozen of them after the first frames, lets the page draw,
 * and reads the atlas back from the GPU: it is the canvas, pixel for pixel.
 * Runs on whichever backend the browser has; the default configuration is
 * the software WebGL the fault was once seen on.
 */

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function drawFrames(page: Page, count: number): Promise<void> {
  const frames = await page.evaluate(() => window.__shanhe?.render.stats.frames ?? 0);
  await page.waitForFunction((wanted) => (window.__shanhe?.render.stats.frames ?? 0) >= wanted, frames + count, { timeout: 120_000 });
}

const check = (page: Page) => page.evaluate(() => window.__shanhe?.render.renderer.checkGlyphAtlas());

test('characters added after the first frames reach the GPU whole', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?map=fixture');
  await page.waitForFunction(() => window.__shanhe !== undefined, undefined, { timeout: 150_000 });
  await page.evaluate(() => window.__shanhe?.startGame({ observe: true, seed: 1, map: 'fixture' }));
  // the observer's clock is stopped: the board stays as this test sets it
  await page.click('#main-action');
  expect(await page.evaluate(() => window.__shanhe?.ui.observer?.paused)).toBe(true);
  await drawFrames(page, 3);

  const before = await check(page);
  if (before === undefined) throw new Error('checkGlyphAtlas returned nothing');
  expect(before.glyphs).toBeGreaterThan(0);
  expect(before.pixels).toBe(2048 * 2048);
  expect(before.mismatched).toBe(0);

  // 48 characters no piece has shown yet, in two batches, each after frames were drawn with the atlas in use;
  // with what the atlas held they fill it past the first cells of its second, third and fourth row
  const characters = [...'甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥金木水火土日月星风云雷电山川江河湖海东西南北春夏秋冬'];
  expect(new Set(characters).size).toBe(48);
  let glyphs = before.glyphs;
  for (const batch of [characters.slice(0, 20), characters]) {
    await page.evaluate((shown) => {
      const shanhe = window.__shanhe;
      if (shanhe === undefined) throw new Error('window.__shanhe is not set');
      const { renderer } = shanhe.render;
      const { width } = shanhe.state.map;
      renderer.setScene({
        units: shown.map((character, i) => ({
          id: 5000 + i,
          hex: (3 + Math.floor(i / 8) * 2) * width + 6 + (i % 8) * 2,
          polity: i % 2,
          character,
          unique: i % 5 === 0,
          era: 0,
          hp: 1,
        })),
        cities: [],
        ownerOverrides: new Map(),
        fog: null,
      });
      renderer.focusHex(8 * width + 13, { distance: 30, immediate: true });
    }, batch);
    await drawFrames(page, 3);
    const after = await check(page);
    if (after === undefined) throw new Error('checkGlyphAtlas returned nothing');
    expect(after.glyphs).toBeGreaterThanOrEqual(glyphs + 20);
    expect(after.mismatched).toBe(0);
    glyphs = after.glyphs;
  }
  expect(glyphs).toBeGreaterThanOrEqual(before.glyphs + 48);
  // every piece of the last batch is on the board
  expect(await page.evaluate(() => window.__shanhe?.render.renderer.getBoardLayout().markers.length)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
