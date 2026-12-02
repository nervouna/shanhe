/**
 * The polish of issue #56 in headless Chromium, on the fixture map: the end
 * of an annexed player's game, the autosave after the player's own actions,
 * the question before a war, a settler with nowhere to go, the player as a
 * vassal, and the keyboard. Nothing here waits for a frame or a timer: the
 * tests poll the state and the counters of `window.__shanhe`.
 */

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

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

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => window.__shanhe !== undefined, undefined, { timeout: 150_000 });
}

/** A save as far as these tests edit it. */
interface SaveData {
  turn: number;
  nextId: number;
  nextUnitId: number;
  zoneOwner: number[];
  cities: (Record<string, unknown> | null)[];
  units: Record<string, unknown>[];
  polities: { capital: number; era: number; slots: (string | null)[]; slotFreedOn: number[] }[];
  relations: Record<string, { a: number; b: number; atWar: boolean; since: number; offerA: number; offerB: number }>;
  agreements: Record<string, unknown>[];
  deals: Record<string, unknown>[];
  offers: Record<string, unknown>[];
}

/** Exports the game from the menu, lets `change` edit the save, and imports the result through the menu's file input. */
async function reimport(page: Page, change: (save: SaveData) => void): Promise<void> {
  await page.click('#menu-button');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#menu-export')]);
  const save = JSON.parse(await readFile(await download.path(), 'utf8')) as SaveData;
  change(save);
  await page.setInputFiles('#import-file', { name: 'edited.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(save)) });
  await page.waitForFunction((turn) => window.__shanhe?.state.turn === turn && window.__shanhe.ui.panel === null, save.turn);
}

type Handle = NonNullable<Window['__shanhe']>;
const ui = (page: Page): Promise<Handle['ui']> =>
  page.evaluate(() => {
    const handle = window.__shanhe;
    if (handle === undefined) throw new Error('window.__shanhe is not set');
    return handle.ui;
  });

/** The fixture's polities by index, and what the tests need of its map. */
const JIA = 0;
const YI = 1;
const DING = 3;
const WUCHENG = 4;
/** Jia's first capital (zone 0, on hex 90) and its second zone (zone 1), whose site has plain ground on these hexes around it. */
const JIA_SEAT = 0;
const JIA_SECOND = 1;
const AROUND_SECOND = [68, 38, 94];
const JIA_SEAT_HEX = 90;

const startAsJia = async (page: Page): Promise<void> => {
  await open(page, '/?map=fixture&render=off');
  await page.evaluate(() => window.__shanhe?.startGame({ nation: 'jia', seed: 1, map: 'fixture' }));
};

/**
 * Jia at war with Yi, without an army, its last city about to fall to three
 * of Yi's warriors. The city stands in Jia's second zone and its first
 * capital is the city-state's: on the fixture a nation that takes a second
 * first capital has won by conquest, and the game would be over for all.
 */
function doomed(save: SaveData): void {
  save.turn = 20;
  const seat = save.cities[JIA_SEAT];
  if (seat === null || seat === undefined) throw new Error('no capital in the save');
  save.cities[JIA_SECOND] = { ...seat, zone: JIA_SECOND, hp: 1 };
  seat.owner = WUCHENG;
  save.zoneOwner[JIA_SEAT] = WUCHENG;
  const jia = save.polities[JIA];
  if (jia === undefined) throw new Error('no Jia in the save');
  jia.capital = JIA_SECOND;
  save.relations[`${JIA}:${YI}`] = { a: JIA, b: YI, atWar: true, since: 5, offerA: 0, offerB: 0 };
  save.units = save.units.filter((unit) => unit.owner !== JIA);
  for (const hex of AROUND_SECOND) {
    save.units.push({ id: save.nextUnitId, type: 'warrior', owner: YI, hex, hp: 100, moves: 2, xp: 0, level: 0, status: 'ready', acted: false });
    save.nextUnitId += 1;
  }
}

test('an annexed player gets the end screen at once, Continue leads back to it, and "Keep watching" turns the game into an observer\'s', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  await reimport(page, doomed);
  expect((await ui(page)).screen).toBe('game');
  expect((await ui(page)).fallen).toBeNull();

  // Yi takes the city in its turn: the event that annexes Jia brings the end screen, with who and when
  expect(await page.evaluate(() => window.__shanhe?.endTurn())).toBe(true);
  const fallen = { by: YI, turn: 20 };
  const look = () =>
    page.evaluate(() => {
      const handle = window.__shanhe;
      if (handle === undefined) throw new Error('window.__shanhe is not set');
      const { state } = handle;
      return {
        screen: handle.ui.screen,
        fallen: handle.ui.fallen,
        alive: state.polities[0]?.alive,
        result: state.result,
        player: state.player,
        main: handle.ui.mainButton.kind,
        notes: document.querySelector<HTMLElement>('#notifications')?.hidden,
      };
    });
  expect(await look()).toEqual({ screen: 'end', fallen, alive: false, result: null, player: JIA, main: 'none', notes: true });
  await expect(page.locator('#end')).toBeVisible();
  await expect(page.locator('#end')).toHaveAttribute('data-fallen', '1');
  await expect(page.locator('#end-title')).toHaveText('失败');
  await expect(page.locator('#end-result')).toHaveText('甲国被乙国吞并 · 第 20 回合');
  await expect(page.locator('#end-result')).toHaveAttribute('data-kind', 'annexed');
  await expect(page.locator('#new-game')).toBeVisible();
  await expect(page.locator('#keep-watching')).toHaveText('继续观战');
  // the others play on, but not at the player's word: there is no turn of theirs to end
  expect(await page.evaluate(() => window.__shanhe?.endTurn())).toBe(false);
  expect((await page.evaluate(() => window.__shanhe?.runTurns(3)))?.turns).toBe(0);
  await page.keyboard.press('Enter');
  expect((await look()).screen).toBe('end');

  // the autosave of an eliminated player does not resume into a dead HUD: Continue leads to the same choice
  await open(page, '/?map=fixture&render=off');
  await page.click('#continue');
  expect(await look()).toEqual({ screen: 'end', fallen, alive: false, result: null, player: JIA, main: 'none', notes: true });
  await expect(page.locator('#end-result')).toHaveText('甲国被乙国吞并 · 第 20 回合');
  await expect(page.locator('#topbar')).toBeVisible();
  // "New game" leaves it, and the game is still there to come back to
  await page.click('#new-game');
  expect((await ui(page)).screen).toBe('start');
  await page.click('#continue');
  expect((await look()).fallen).toEqual(fallen);

  // "Keep watching": observer mode for the rest of that game
  const turn = await page.evaluate(() => window.__shanhe?.state.turn ?? 0);
  await page.click('#keep-watching');
  const watching = await page.evaluate(() => {
    const handle = window.__shanhe;
    if (handle === undefined) throw new Error('window.__shanhe is not set');
    return { screen: handle.ui.screen, observer: handle.ui.observer !== null, fallen: handle.ui.fallen, player: handle.state.player, turn: handle.state.turn, fog: handle.ui.fog.on };
  });
  expect(watching).toEqual({ screen: 'game', observer: true, fallen: null, player: -1, turn, fog: false });
  await expect(page.locator('#end')).toBeHidden();
  await expect(page.locator('#observer-badge')).toBeVisible();
  await expect(page.locator('#speed')).toBeVisible();
  expect((await page.evaluate(() => window.__shanhe?.runTurns(2)))?.turns).toBe(2);
  expect(await page.evaluate(() => window.__shanhe?.state.turn)).toBe(turn + 2);
  // and what Continue brings back from here on is that observer's game
  await open(page, '/?map=fixture&render=off');
  await page.click('#continue');
  const resumed = await ui(page);
  expect(resumed.screen).toBe('game');
  expect(resumed.observer).not.toBeNull();
  expect(resumed.fallen).toBeNull();
  // the normal end screen follows when the game ends
  const report = await page.evaluate(() => window.__shanhe?.runTurns(400));
  expect(report?.result).not.toBeNull();
  await expect(page.locator('#end')).toBeVisible();
  await expect(page.locator('#end')).toHaveAttribute('data-fallen', '0');
  await expect(page.locator('#end-title')).toHaveText('终局');
  await expect(page.locator('#keep-watching')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the game is stored after the player\'s own actions: a reload in the middle of a turn keeps the orders of that turn', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  const saves = async (): Promise<number> => (await ui(page)).autosave.count;
  /** Waits until the game has been stored again and nothing waits to be: a counter, not a timer. */
  const stored = async (after: number): Promise<void> => {
    await page.waitForFunction((count) => {
      const autosave = window.__shanhe?.ui.autosave;
      return autosave !== undefined && autosave.count > count && !autosave.pending;
    }, after);
  };
  const orders = () =>
    page.evaluate(() => {
      const state = window.__shanhe?.state;
      const self = state?.polities[state.player];
      const city = state?.cities[self?.capital ?? -1];
      if (state === undefined || self === undefined || city === undefined || city === null) throw new Error('no game');
      return {
        turn: state.turn,
        research: self.research,
        queue: city.queue,
        focus: city.focus,
        repeat: city.repeat,
        units: state.units.filter((unit) => unit.owner === state.player).map((unit) => ({ id: unit.id, hex: unit.hex, status: unit.status, moves: unit.moves })),
      };
    });
  const before = await orders();
  expect(before).toMatchObject({ turn: 1, research: null, queue: [] });
  const started = await saves();
  expect(started).toBeGreaterThan(0);

  // research, the build queue, the city's focus and its repeat switch, all in the first turn
  await page.click('#slot-research');
  await page.locator('#tech-tree .tech[data-status="open"]').first().click();
  for (let guard = 0; guard < 6 && (await ui(page)).panel !== 'city'; guard++) await page.keyboard.press('Enter');
  expect((await ui(page)).panel).toBe('city');
  await page.click('#build-units [data-build="unit:warrior"]');
  const focus = before.focus === 'production' ? 'gold' : 'production';
  await page.click(`#city-focus [data-focus="${focus}"]`);
  await page.click('#city-repeat');
  // the run of clicks is stored shortly after the last of them
  await stored(started);
  const cost = (await ui(page)).autosave.lastMs;
  console.log(`autosave after the player's actions on the fixture map: ${cost.toFixed(2)} ms`);
  expect(cost).toBeLessThan(50);
  const ordered = await orders();
  expect(ordered.research).not.toBeNull();
  expect(ordered.queue).toEqual([{ kind: 'unit', unit: 'warrior' }]);
  expect(ordered.focus).toBe(focus);
  expect(ordered.repeat).toBe(!before.repeat);
  expect(ordered.turn).toBe(1);

  // the reload: Continue brings the turn back with everything that was ordered in it
  await open(page, '/?map=fixture&render=off');
  await page.click('#continue');
  expect(await orders()).toEqual(ordered);

  // a unit's status is kept the same way, and so is what is done just before the page goes
  await page.evaluate((hex) => window.__shanhe?.render.renderer.focusHex(hex, { immediate: true }), JIA_SEAT_HEX);
  const point = await page.evaluate((hex) => {
    const handle = window.__shanhe;
    if (handle === undefined) throw new Error('window.__shanhe is not set');
    for (let y = 60; y < window.innerHeight - 8; y += 4) {
      for (let x = 8; x < window.innerWidth - 8; x += 4) {
        if (handle.render.pickHex(x, y) === hex && document.elementFromPoint(x, y)?.id === 'map') return { x, y };
      }
    }
    return null;
  }, JIA_SEAT_HEX);
  if (point === null) throw new Error('the capital is not on screen');
  await page.mouse.click(point.x, point.y);
  expect((await ui(page)).selectedUnit).not.toBeNull();
  const sleep = page.locator('#selection [data-action="sleep"]');
  await expect(sleep).toBeEnabled();
  expect(ordered.units.some((unit) => unit.status === 'asleep')).toBe(false);
  await sleep.click();
  // no waiting this time: leaving the page stores what waits
  await open(page, '/?map=fixture&render=off');
  await page.click('#continue');
  const kept = await orders();
  expect(kept.units.filter((unit) => unit.status === 'asleep')).toHaveLength(1);
  expect(kept.queue).toEqual(ordered.queue);
  expect(errors).toEqual([]);
});

test('declaring war asks first and names what the war ends; Escape cancels, Enter declares', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  // a trade pact and open borders with Yi, and horses bought from it
  await reimport(page, (save) => {
    save.turn = 30;
    save.agreements.push({ kind: 'tradePact', a: JIA, b: YI, since: 10, until: 0 }, { kind: 'openBorders', a: JIA, b: YI, since: 10, until: 0 });
    save.deals.push({ id: save.nextId, seller: YI, buyer: JIA, resource: 'horses', goldPerTurn: 3, since: 10, until: 60 });
    save.nextId += 1;
  });
  const standing = () =>
    page.evaluate(() => {
      const state = window.__shanhe?.state;
      if (state === undefined) throw new Error('no game');
      return {
        atWar: state.relations['0:1']?.atWar === true,
        agreements: state.agreements.filter((entry) => entry.a === 0 && entry.b === 1).map((entry) => entry.kind),
        deals: state.deals.length,
        turn: state.turn,
      };
    });
  const peace = { atWar: false, agreements: ['tradePact', 'openBorders'], deals: 1, turn: 30 };
  expect(await standing()).toEqual(peace);

  await page.click(`#majors .major[data-polity="${YI}"]`);
  const declare = page.locator('#polity-controls [data-control="declareWar"]');
  await expect(declare).toBeEnabled();
  await declare.click();
  // nothing has happened yet: the question stands, with a line for each thing the rules would end
  expect(await standing()).toEqual(peace);
  const asked = (await ui(page)).confirm;
  expect(asked).toMatchObject({ kind: 'war', target: YI, agreements: 2, deals: 1, routes: 0, joins: 0 });
  expect(asked?.lines).toEqual(['甲国与乙国的通商条约终止', '甲国与乙国的开放边界终止', '乙国向甲国出售马的交易终止']);
  await expect(page.locator('#confirm')).toBeVisible();
  await expect(page.locator('#confirm-title')).toHaveText('向乙国宣战？');
  await expect(page.locator('#confirm-lines li')).toHaveText(asked?.lines ?? []);
  // the game behind the question takes neither a click nor the focus
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#game > *')].filter((node) => !node.inert).map((node) => node.id))).toEqual(['confirm']);

  // Escape: no war, and nothing has ended
  await page.keyboard.press('Escape');
  expect((await ui(page)).confirm).toBeNull();
  await expect(page.locator('#confirm')).toBeHidden();
  expect(await standing()).toEqual(peace);
  expect((await ui(page)).polity).toBe(YI);
  // so does its button
  await declare.click();
  await page.click('#confirm-cancel');
  expect((await ui(page)).confirm).toBeNull();
  expect(await standing()).toEqual(peace);

  // by the keyboard: the question opens with the focus on the button that declares the war, Tab stays
  // inside it, and Enter on "Cancel" cancels
  const focused = (): Promise<string> => page.evaluate(() => document.activeElement?.id ?? '');
  await page.keyboard.press('Tab');
  await declare.focus();
  await page.keyboard.press('Enter');
  expect((await ui(page)).confirm?.target).toBe(YI);
  expect(await focused()).toBe('confirm-yes');
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('confirm-cancel');
  await page.keyboard.press('Tab');
  expect(await focused()).toBe('confirm-yes');
  await page.keyboard.press('Shift+Tab');
  expect(await focused()).toBe('confirm-cancel');
  await page.keyboard.press('Enter');
  expect((await ui(page)).confirm).toBeNull();
  expect(await standing()).toEqual(peace);
  // the focus is back on the control that asked
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.control ?? '')).toBe('declareWar');

  // Enter, with the mouse: the war is declared, not the main action button pressed, and what was named has ended
  await declare.click();
  await page.keyboard.press('Enter');
  expect((await ui(page)).confirm).toBeNull();
  expect(await standing()).toEqual({ atWar: true, agreements: [], deals: 0, turn: 30 });
  expect((await ui(page)).overlay).toBeNull();
  await expect(page.locator('#polity-controls [data-control="declareWar"]')).toHaveCount(0);

  // Enter, with the keyboard alone: once on the control to ask, once more to declare
  await page.click(`#majors .major[data-polity="${DING}"]`);
  expect((await ui(page)).polity).toBe(DING);
  await page.keyboard.press('Tab');
  await declare.focus();
  await page.keyboard.press('Enter');
  expect((await ui(page)).confirm).toMatchObject({ target: DING, agreements: 0, deals: 0, routes: 0, lines: [] });
  await expect(page.locator('#confirm-lines')).toHaveCount(0);
  expect(await focused()).toBe('confirm-yes');
  expect(await page.evaluate((key) => window.__shanhe?.state.relations[key]?.atWar === true, `0:${DING}`)).toBe(false);
  await page.keyboard.press('Enter');
  expect((await ui(page)).confirm).toBeNull();
  expect(await page.evaluate((key) => window.__shanhe?.state.relations[key]?.atWar === true, `0:${DING}`)).toBe(true);
  expect(errors).toEqual([]);
});

test('a settler with no city site in reach is not offered: its build and buy buttons are disabled and say why', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  // the classical era, in which settlers are built; Jia's land has no way to the fixture's one free site
  await reimport(page, (save) => {
    const jia = save.polities[JIA];
    if (jia === undefined) throw new Error('no Jia in the save');
    jia.era = 1;
    jia.slots = [null, null, null];
    jia.slotFreedOn = [0, 0, 0];
  });
  for (let guard = 0; guard < 6 && (await ui(page)).panel !== 'city'; guard++) await page.keyboard.press('Enter');
  expect((await ui(page)).panel).toBe('city');
  const build = page.locator('#build-units [data-build="unit:settler"]');
  const buy = page.locator('#build-units [data-buy="unit:settler"]');
  await expect(build).toBeDisabled();
  await expect(build).toHaveAttribute('data-refused', 'noSettleSite');
  await expect(build.locator('.reason')).toHaveText('附近没有移民能到达的空城址');
  await expect(buy).toBeDisabled();
  await expect(buy).toHaveAttribute('data-refused', 'noSettleSite');
  await expect(buy.locator('.reason')).toHaveText('附近没有移民能到达的空城址');
  // the free site is there: it is the way to it that is missing
  const free = await page.evaluate(() => {
    const state = window.__shanhe?.state;
    return state?.zoneOwner.filter((owner, zone) => owner === -1 && state.cities[zone] === null && (state.map.zones[zone]?.siteHex ?? -1) >= 0).length;
  });
  expect(free).toBe(1);
  // the other units are offered as ever
  await expect(page.locator('#build-units [data-build="unit:warrior"]')).toBeEnabled();
  await page.click('#build-units [data-build="unit:warrior"]');
  expect(await page.evaluate(() => window.__shanhe?.state.cities[0]?.queue)).toEqual([{ kind: 'unit', unit: 'warrior' }]);
  expect(errors).toEqual([]);
});

test('a player who becomes a vassal is told that a vassal cannot win and how the tie ends, and the victory overlay says so while it lasts', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  await reimport(page, (save) => {
    save.turn = 30;
    save.offers.push({ id: save.nextId, type: 'agreement', from: YI, to: JIA, turn: save.turn, agreement: 'vassalage' });
    save.nextId += 1;
  });
  await expect(page.locator('#stat-vassal')).toHaveCount(0);
  await page.click('#notifications .note[data-offer-kind="offer"] [data-offer="accept"]');
  expect(await page.evaluate(() => window.__shanhe?.state.polities[0]?.overlord)).toBe(YI);
  // the notification: that a vassal cannot win, and the ways out with the rules' numbers
  const told = '你是乙国的藩属：藩属不能获胜。';
  const note = page.locator('#notifications .note', { hasText: told });
  await expect(note).toHaveCount(1);
  const text = (await note.locator('.note-text').textContent()) ?? '';
  expect(text).toContain('放你自立、失去都城、被吞并或自己称藩');
  expect(text).toMatch(/满 \d+ 回合后/);
  expect(text).toMatch(/好感不高于 −\d+/);
  expect(text).toMatch(/不足你的 [\d.]+ 倍/);
  // the top bar says whose vassal the player is
  await expect(page.locator('#stat-vassal')).toHaveText('乙国的藩属');
  // and the victory overlay says the same for as long as it lasts
  await page.click('#victory-button');
  expect((await ui(page)).overlay).toBe('victory');
  const barred = page.locator('#victory-barred');
  await expect(barred).toBeVisible();
  expect(text).toBe(((await barred.locator('div').allTextContents()) ?? []).join(' '));
  await page.click('#overlay-close');
  // in English as well
  await page.click('#menu-button');
  await page.click('#menu-language');
  await page.click('#menu-close');
  await expect(page.locator('#stat-vassal')).toHaveText(/^Vassal of \S/);
  await expect(page.locator('#notifications .note', { hasText: 'a vassal cannot win' })).toHaveCount(1);
  await page.click('#menu-button');
  await page.click('#menu-language');
  await page.click('#menu-close');

  // once the overlord lets the player go, neither is left
  await reimport(page, (save) => {
    save.agreements = save.agreements.filter((entry) => entry.kind !== 'vassalage');
    (save.polities[JIA] as unknown as { overlord: number }).overlord = -1;
  });
  await expect(page.locator('#stat-vassal')).toHaveCount(0);
  await page.click('#victory-button');
  await expect(page.locator('#victory-barred')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('keyboard: Continue comes before the nations, six keys move the selected piece, and the focus is on the main button after a turn', async ({ page }) => {
  const errors = collectErrors(page);
  await startAsJia(page);
  // a game to continue: the start screen then has the button, first in the order of the page after the language switch
  await open(page, '/?map=fixture&render=off');
  await expect(page.locator('#continue')).toBeVisible();
  const order = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#start button')].map((node) => node.id || (node.dataset.nation ?? node.className)));
  expect(order.indexOf('continue')).toBeGreaterThanOrEqual(0);
  expect(order.indexOf('continue')).toBeLessThan(order.indexOf('jia'));
  const focused = (): Promise<string> => page.evaluate(() => document.activeElement?.id ?? '');
  const reached: string[] = [];
  for (let press = 0; press < 3 && reached.at(-1) !== 'continue'; press++) {
    await page.keyboard.press('Tab');
    reached.push(await focused());
  }
  expect(reached).toEqual(['language', 'continue']);
  // on screen it is still the foot of the list
  const below = await page.evaluate(() => {
    const foot = document.querySelector('#continue')?.getBoundingClientRect();
    const list = document.querySelector('#nations')?.getBoundingClientRect();
    return foot !== undefined && list !== undefined && foot.top >= list.bottom;
  });
  expect(below).toBe(true);
  await page.keyboard.press('Enter');
  expect((await ui(page)).screen).toBe('game');

  // select the warrior in the capital by a click on its hex
  await page.evaluate((hex) => window.__shanhe?.render.renderer.focusHex(hex, { immediate: true }), JIA_SEAT_HEX);
  const point = await page.evaluate((hex) => {
    const handle = window.__shanhe;
    if (handle === undefined) throw new Error('window.__shanhe is not set');
    for (let y = 60; y < window.innerHeight - 8; y += 4) {
      for (let x = 8; x < window.innerWidth - 8; x += 4) {
        if (handle.render.pickHex(x, y) === hex && document.elementFromPoint(x, y)?.id === 'map') return { x, y };
      }
    }
    return null;
  }, JIA_SEAT_HEX);
  if (point === null) throw new Error('the capital is not on screen');
  await page.mouse.click(point.x, point.y);
  const unit = (await ui(page)).selectedUnit;
  expect(unit).not.toBeNull();
  const hexOf = (): Promise<number | undefined> =>
    page.evaluate((id) => window.__shanhe?.state.units.find((entry) => entry.id === id)?.hex, unit);
  expect(await hexOf()).toBe(JIA_SEAT_HEX);
  // the six keys are shown with the piece, laid out like the hexes around it
  await expect(page.locator('#unit-keys kbd')).toHaveText(['Y', 'U', 'G', 'J', 'B', 'N']);
  expect(await page.evaluate(() => window.__shanhe?.render.camera.yaw)).toBe(0);
  // with north up, J is the hex to the east: the same order a right click on that hex gives
  await page.keyboard.press('j');
  expect(await hexOf()).toBe(JIA_SEAT_HEX + 1);

  // answer what the main button asks for, as a player would, until it offers the next turn
  for (let guard = 0; guard < 20; guard++) {
    const kind = (await ui(page)).mainButton.kind;
    if (kind === 'nextTurn') break;
    await page.keyboard.press('Enter');
    if (kind === 'city') {
      await page.click('#build-units [data-build="unit:warrior"]');
      await page.click('#city-close');
    } else if (kind === 'research') await page.locator('#tech-tree .tech[data-status="open"]').first().click();
    else if (kind === 'unit') await page.click('#selection [data-action="skip"]');
    else throw new Error(`the main button asks for ${kind}`);
  }
  expect((await ui(page)).mainButton.kind).toBe('nextTurn');
  // a turn ended from the keyboard: Tab to the main action button, Enter. While the others move the button
  // is disabled and loses the focus; when they have moved, the focus is on it again, not on the body
  await page.keyboard.press('Tab');
  await page.locator('#main-action').focus();
  expect(await focused()).toBe('main-action');
  const turn = await page.evaluate(() => window.__shanhe?.state.turn ?? 0);
  await page.keyboard.press('Enter');
  await page.waitForFunction((before) => {
    const handle = window.__shanhe;
    return handle !== undefined && handle.state.turn === before + 1 && !handle.ui.busy && document.activeElement?.id === 'main-action';
  }, turn);
  expect(await focused()).toBe('main-action');
  // a player who uses the mouse gets the same: with the focus on nothing, it goes to the main button
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  expect(await focused()).toBe('');
  expect(await page.evaluate(() => window.__shanhe?.endTurn())).toBe(true);
  await page.waitForFunction(() => window.__shanhe?.ui.busy === false && document.activeElement?.id === 'main-action');
  // G takes the piece back west in the new turn
  await page.evaluate((hex) => window.__shanhe?.render.renderer.focusHex(hex, { immediate: true }), JIA_SEAT_HEX + 1);
  const there = await page.evaluate((hex) => {
    const handle = window.__shanhe;
    if (handle === undefined) throw new Error('window.__shanhe is not set');
    for (let y = 60; y < window.innerHeight - 8; y += 4) {
      for (let x = 8; x < window.innerWidth - 8; x += 4) {
        if (handle.render.pickHex(x, y) === hex && document.elementFromPoint(x, y)?.id === 'map') return { x, y };
      }
    }
    return null;
  }, JIA_SEAT_HEX + 1);
  if (there === null) throw new Error('the piece is not on screen');
  await page.mouse.click(there.x, there.y);
  expect((await ui(page)).selectedUnit).toBe(unit);
  await page.keyboard.press('g');
  expect(await hexOf()).toBe(JIA_SEAT_HEX);
  // while an overlay is open the keys are its own: the piece stays
  await page.keyboard.press('t');
  expect((await ui(page)).overlay).toBe('tech');
  await page.keyboard.press('j');
  expect(await hexOf()).toBe(JIA_SEAT_HEX);
  await page.keyboard.press('Escape');
  expect((await ui(page)).overlay).toBeNull();
  expect(errors).toEqual([]);
});
