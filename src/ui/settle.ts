/** Where a settler can go to found a city: what the interface marks while one is selected. No DOM here. */

import { SETTLER, unitDef } from '../core/data.ts';
import type { GameState, Unit } from '../core/game.ts';
import { hexDistance, settleSites, unitWithId } from '../core/query.ts';
import { findPathOf, reachesAny } from './path.ts';

export interface SettlerSite {
  /** The site hex: where the settler has to stand to settle. */
  readonly hex: number;
  /** Turns the settler needs to get there; 0 if it stands on it. */
  readonly turns: number;
}

/** Sites farther than this many hexes from the settler are not looked at. */
export const SETTLE_RANGE = 24;
/** At most this many sites are marked: the nearest. */
export const SETTLE_SITES = 8;

/**
 * The free city sites in reach of a settler: the empty sites of unsettled
 * wasteland within {@link SETTLE_RANGE} hexes that it has a way to, the
 * quickest to get to first, at most {@link SETTLE_SITES} of them. Empty for
 * a unit that is no settler.
 *
 * @param state the state as the player knows it: the way is planned on what they see.
 */
export function settlerSites(state: GameState, unitId: number): SettlerSite[] {
  const unit = unitWithId(state, unitId);
  return unit === null || unit.type !== SETTLER ? [] : sitesOf(state, unit);
}

/**
 * The sites of {@link settlerSites} for a settler that is not built yet:
 * one of `polity` setting out, fresh, from the city site `hex`.
 */
export function settlerSitesFrom(state: GameState, polity: number, hex: number): SettlerSite[] {
  return sitesOf(state, fresh(polity, hex));
}

/**
 * True if {@link settlerSitesFrom} would find a site: the same sites are
 * looked at, in one search instead of one for each.
 */
export function settlerHasSiteFrom(state: GameState, polity: number, hex: number): boolean {
  const unit = fresh(polity, hex);
  return reachesAny(state, unit, new Set(candidates(state, unit).map((site) => site.hex)));
}

/** A settler of `polity` that is only thought of, standing fresh on `hex`. */
function fresh(polity: number, hex: number): Unit {
  return {
    id: -1,
    type: SETTLER,
    owner: polity,
    hex,
    hp: 100,
    moves: unitDef(SETTLER).moves,
    xp: 0,
    level: 0,
    status: 'ready',
    acted: false,
  };
}

/** The free sites a settler is asked about: those within range, the nearest first, a few more than are marked. */
function candidates(state: GameState, unit: Readonly<Unit>): { hex: number; distance: number }[] {
  return (
    settleSites(state)
      .map((hex) => ({ hex, distance: hexDistance(state, unit.hex, hex) }))
      .filter((site) => site.distance <= SETTLE_RANGE)
      .sort((a, b) => a.distance - b.distance || a.hex - b.hex)
      // a way round water or mountains is longer than the distance: look at a few more than are kept
      .slice(0, SETTLE_SITES * 2)
  );
}

function sitesOf(state: GameState, unit: Readonly<Unit>): SettlerSite[] {
  const near = candidates(state, unit);
  const sites: SettlerSite[] = [];
  for (const { hex } of near) {
    if (hex === unit.hex) {
      sites.push({ hex, turns: 0 });
      continue;
    }
    const path = findPathOf(state, unit, hex);
    if (path !== null) sites.push({ hex, turns: path.total });
  }
  return sites.sort((a, b) => a.turns - b.turns || a.hex - b.hex).slice(0, SETTLE_SITES);
}

/**
 * Tells whether a settler built in a city would have a site to go to: the
 * city panel refuses the settler where it would not. The answer is kept per
 * state, since the panel is drawn far more often than the state changes.
 *
 * @returns a function of the state as the player knows it and the city's zone.
 */
export function createSettlerCheck(): (state: GameState, zone: number) => boolean {
  let answered: GameState | null = null;
  const answers = new Map<number, boolean>();
  return (state, zone) => {
    if (answered !== state) {
      answered = state;
      answers.clear();
    }
    let answer = answers.get(zone);
    if (answer === undefined) {
      const city = state.cities[zone];
      const site = state.map.zones[zone]?.siteHex ?? -1;
      answer = city !== null && city !== undefined && site >= 0 && settlerHasSiteFrom(state, city.owner, site);
      answers.set(zone, answer);
    }
    return answer;
  };
}
