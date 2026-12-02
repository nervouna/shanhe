import { describe, expect, it } from 'vitest';
import { NO_POLITY, createGame, endTurn } from '../core/game.ts';
import type { GameState } from '../core/game.ts';
import { checkAction, settleSites } from '../core/query.ts';
import { edit, put } from '../core/testUtil.ts';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { createSettlerCheck, settlerHasSiteFrom, settlerSites, settlerSitesFrom } from './settle.ts';

const map = createFixtureMap();
const JIA = 0;
const YI = 1;
/** Jia's capital has no way to the fixture's one free site; Yi's has. */
const landlocked = map.polities[JIA]!.capitalZone;
const capital = map.polities[YI]!.capitalZone;
const site = map.zones[capital]!.siteHex;
const base = createGame(map, { seed: 2, player: 'jia' });
/** The same game with every piece of wasteland taken: no site is left to settle. */
const full = (state: GameState, owner = JIA): GameState =>
  edit(state, (draft) => {
    draft.zoneOwner.forEach((zoneOwner, zone) => {
      if (zoneOwner === NO_POLITY && map.zones[zone]!.siteHex >= 0) draft.zoneOwner[zone] = owner;
    });
  });

describe('settlerSitesFrom', () => {
  it('finds for a settler that is not built yet what a settler standing in the city finds', () => {
    const fromCity = settlerSitesFrom(base, YI, site);
    expect(fromCity.length).toBeGreaterThan(0);
    expect(fromCity[0]!.turns).toBeGreaterThan(0);
    // a settler put on the city's hex itself, fresh, sees the same sites at the same distance
    let id = 0;
    const standing = edit(base, (draft) => {
      for (const unit of draft.units.filter((entry) => entry.hex === site)) draft.units.splice(draft.units.indexOf(unit), 1);
      id = put(draft, 'settler', YI, site, { moves: 2 }).id;
    });
    expect(settlerSitesFrom(standing, YI, site)).toEqual(settlerSites(standing, id));
    expect(settlerSitesFrom(standing, YI, site)).toEqual(fromCity);
    // nothing was added to the state it was asked about
    expect(base.units.some((unit) => unit.type === 'settler')).toBe(false);
  });

  it('finds nothing once no free site is left', () => {
    const taken = full(base);
    expect(settleSites(taken)).toEqual([]);
    expect(settlerSitesFrom(taken, YI, site)).toEqual([]);
  });

  it('finds nothing from a city with no way to a site that is free', () => {
    expect(settleSites(base).length).toBeGreaterThan(0);
    expect(settlerSitesFrom(base, JIA, map.zones[landlocked]!.siteHex)).toEqual([]);
  });
});

describe('settlerHasSiteFrom', () => {
  it('says in one search what the list of sites says: for every city site of the map, with land to settle and without', () => {
    for (const state of [base, full(base)]) {
      for (const [polity, entry] of map.polities.entries()) {
        if (entry.kind !== 'nation') continue;
        for (const zone of map.zones) {
          expect(settlerHasSiteFrom(state, polity, zone.siteHex), `${entry.id} from ${zone.id}`).toBe(
            settlerSitesFrom(state, polity, zone.siteHex).length > 0,
          );
        }
      }
    }
    // standing on the free site itself counts
    expect(settlerHasSiteFrom(base, YI, settleSites(base)[0]!)).toBe(true);
  });
});

describe('createSettlerCheck', () => {
  it('says whether a settler built in the city would have somewhere to go', () => {
    const check = createSettlerCheck();
    expect(check(base, capital)).toBe(true);
    expect(check(base, landlocked)).toBe(false);
    expect(check(full(base), capital)).toBe(false);
    // the rules know no such reason: the refusal is the interface's own
    const reason: string | null = checkAction(base, { type: 'queueBuild', polity: JIA, city: landlocked, item: { kind: 'unit', unit: 'settler' } });
    expect(reason).not.toBe('noSettleSite');
    // no city, no settler
    const empty = map.zones.findIndex((_, zone) => base.cities[zone] === null);
    expect(check(base, empty)).toBe(false);
    expect(check(base, -1)).toBe(false);
  });

  it('answers again for another state, and keeps its answer for the same one', () => {
    const check = createSettlerCheck();
    const taken = full(base);
    expect(check(taken, capital)).toBe(false);
    expect(check(base, capital)).toBe(true);
    expect(check(taken, capital)).toBe(false);
    expect(check(taken, capital)).toBe(false);
  });
});

describe('the AI and settlers with nowhere to go', () => {
  /** The turns in which a settler was built, and the turn in which the last free site was settled (0 if never). */
  const settlersIn = (start: GameState, turns: number): { built: number[]; settledOn: number } => {
    let state = start;
    const built: number[] = [];
    let settledOn = settleSites(state).length === 0 ? state.turn : 0;
    for (let turn = 0; turn < turns && state.result === null; turn++) {
      const step = endTurn(state);
      for (const event of step.events) if (event.type === 'unitCreated' && event.unitType === 'settler') built.push(state.turn);
      state = step.state;
      if (settledOn === 0 && settleSites(state).length === 0) settledOn = state.turn;
    }
    return { built, settledOn };
  };

  it('builds settlers while there is land to settle, and none once there is not', () => {
    for (const seed of [2, 5]) {
      const watched = createGame(map, { seed });
      const open = settlersIn(watched, 80);
      expect(open.built.length).toBeGreaterThan(0);
      // the fixture has one free site: once it is settled, a settler that was still being built is given up
      expect(open.settledOn).toBeGreaterThan(0);
      expect(open.built.filter((turn) => turn > open.settledOn)).toEqual([]);
      expect(settlersIn(full(watched), 80).built).toEqual([]);
    }
  });
});
