/**
 * The kit-usability check: for every nation of a map, whether each part of
 * its kit (every clause of its trait, its unique unit, its unique building
 * or improvement, its leader's buff) has a place or a situation on the
 * nation's own starting land where it takes effect.
 *
 * Nothing here knows a nation by name. A part is judged from what it is
 * made of: a modifier that names a kind of ground needs such ground at
 * home, one that names a kind of route needs such a route from one of the
 * nation's own sites, one that names a kind of unit or building needs a
 * home city that can build it, with the strategic resource it takes on the
 * nation's own land. The rules' own functions answer (`checkItem`,
 * `canImprove`, `findRoutePath`, `hexMatches`, `cityMatches`,
 * `routeMatches`), on two states of the map: the game as it starts, and the
 * same game with every site of every nation settled and every tech known.
 */

import type { MapData } from '../shared/mapData.ts';
import { canImprove, checkItem, foundCity, improvableHexes } from './cities.ts';
import { hexesApart } from './combat.ts';
import { at, cloneState, createCtx } from './context.ts';
import type { Ctx } from './context.ts';
import {
  BUILDINGS,
  GENERIC_IMPROVEMENT_IDS,
  IMPROVEMENTS,
  ROUGH_FEATURES,
  TECH_IDS,
  TRADE,
  UNITS,
  baseBuilding,
  buildingFor,
  improvementFor,
  unitFor,
} from './data.ts';
import type { BuildingId, ImprovementId, UnitDef } from './data.ts';
import { createGame } from './game.ts';
import { KITS, KIT_NATIONS } from './kits.ts';
import type { Kit } from './kits.ts';
import { cityMatches, hexMatches, routeMatches, unitMatches } from './modifiers.ts';
import type { CityWhen, HexWhen, Modifier, Per, RouteWhen, UnitWhen } from './mods.ts';
import { learnTech, ownsResource } from './tech.ts';
import { checkRouteTarget, findRoutePath } from './trade.ts';
import type { City, RouteTarget, TradeRoute } from './types.ts';
import { ROAD_UPGRADES } from './uniques.ts';
import type { RoadUpgradeSpec } from './uniques.ts';

/** The parts of a kit that the check judges. */
export type KitPart = 'trait' | 'unit' | 'building' | 'leader';

export interface KitFinding {
  /** `MapPolity.id`. */
  readonly nation: string;
  readonly part: KitPart;
  /** What was judged: a modifier as JSON, or the id of the unit or building. */
  readonly what: string;
  /** Why it has nothing to act on at home. */
  readonly why: string;
}

interface Home {
  readonly polity: number;
  readonly nation: string;
  readonly kit: Kit;
  /** The nation's own zones on the map. */
  readonly zones: readonly number[];
  /** Its land hexes a unit can stand on. */
  readonly land: readonly number[];
  /** The water its cities work or that lies next to its land. */
  readonly waters: readonly number[];
  /** The game as it starts. */
  readonly start: Ctx;
  /** Every nation's and city-state's site settled, every tech known by everybody. */
  readonly full: Ctx;
}

/** A reason why not, or null when the part has something to act on. */
type Verdict = string | null;

/**
 * Two working contexts on `map`: `start`, the game as it begins, and `full`,
 * the same game with a city on every site of every nation and city-state
 * and every tech known by everybody.
 */
export function settledWorld(map: MapData): { start: Ctx; full: Ctx } {
  const game = createGame(map, { seed: 1 });
  const start = createCtx(cloneState(game));
  const full = createCtx(cloneState(game));
  map.zones.forEach((zone, z) => {
    if (at(map.polities, zone.polity).kind === 'wastelandRegion') return;
    if (full.state.cities[z] === null) foundCity(full, z, zone.polity);
  });
  full.state.polities.forEach((polity, index) => {
    if (polity.alive) for (const tech of TECH_IDS) learnTech(full, index, tech);
  });
  full.events.length = 0;
  return { start, full };
}

function cityOf(home: Home, zone: number): City {
  const city = home.full.state.cities[zone];
  if (city === null || city === undefined) throw new Error(`kit check: no city in zone ${zone}`);
  return city;
}

// ------------------------------------------------------------------- ground

function hasNeighbour(ctx: Ctx, hex: number, test: (next: number) => boolean): boolean {
  for (let d = 0; d < 6; d++) {
    const next = ctx.topo.neighbors[hex * 6 + d] as number;
    if (next >= 0 && test(next)) return true;
  }
  return false;
}

/** The improvements (the nation's own versions) of the kinds a condition names, or every kind for `any`. */
function improvementsNamed(home: Home, named: readonly string[] | 'any'): ImprovementId[] {
  const kinds = named === 'any' ? GENERIC_IMPROVEMENT_IDS : GENERIC_IMPROVEMENT_IDS.filter((id) => named.includes(id));
  return kinds.map((id) => improvementFor(home.nation, id));
}

/**
 * True if a hex the nation's cities work matches the condition. Where the
 * condition asks for an improvement, the hex must be one the nation could
 * put such an improvement on.
 */
function workedGround(home: Home, when: HexWhen): boolean {
  const { full } = home;
  const ground: HexWhen = { ...when, improvement: undefined };
  for (const zone of home.zones) {
    const city = cityOf(home, zone);
    for (const hex of improvableHexes(full, city)) {
      if (!hexMatches(full, ground, hex)) continue;
      // A mountain is worked only once it carries an improvement.
      const mountain = full.topo.workZone[hex] !== zone;
      const named = when.improvement;
      if (named === undefined || named === 'none') {
        if (!mountain) return true;
        continue;
      }
      if (improvementsNamed(home, named).some((id) => canImprove(full, home.polity, id, hex))) return true;
    }
  }
  return false;
}

/** True if a hex of the nation's land (for a ship: of its waters) matches the condition, improvements aside. */
function standingGround(home: Home, when: HexWhen | undefined, domain: 'land' | 'sea'): boolean {
  if (when === undefined) return domain === 'land' ? home.land.length > 0 : home.waters.length > 0;
  const ground: HexWhen = { ...when, improvement: undefined };
  return (domain === 'land' ? home.land : home.waters).some((hex) => hexMatches(home.full, ground, hex));
}

// -------------------------------------------------------------------- items

/** The units the nation may ever build, its unique unit where it replaces one. */
function unitsOf(home: Home): UnitDef[] {
  return Object.values(UNITS).filter(
    (def) => def.buildable && (def.nation === null || def.nation === home.nation) && unitFor(home.nation, def.id) === def.id,
  );
}

/**
 * True if a home city can build the unit, with every tech known. A strategic
 * resource it needs must lie on the nation's own land: nobody sells anything
 * in the settled world, and what can only be bought is not the nation's own.
 */
function buildsUnit(home: Home, def: UnitDef): boolean {
  const generic = def.replaces ?? def.id;
  return home.zones.some((zone) => {
    return checkItem(home.full, cityOf(home, zone), { kind: 'unit', unit: generic }) === null;
  });
}

/** The units of the nation that match the condition and that a home city can build. */
function unitsMatching(home: Home, when: UnitWhen | undefined): UnitDef[] {
  return unitsOf(home).filter((def) => unitMatches(when, def) && buildsUnit(home, def));
}

/** The home zones whose city can build the building (the nation's version of the kind), with every tech known. */
function citiesBuilding(home: Home, kind: string): number[] {
  if (!Object.hasOwn(BUILDINGS, kind)) return [];
  const id = buildingFor(home.nation, baseBuilding(kind as BuildingId));
  return home.zones.filter((zone) => checkItem(home.full, cityOf(home, zone), { kind: 'building', building: id }) === null);
}

// ------------------------------------------------------------------- cities

/** True if a home city can ever meet the condition. `among`: only these zones. */
function cityFits(home: Home, when: CityWhen | undefined, among: readonly number[] = home.zones): boolean {
  if (among.length === 0) return false;
  if (when === undefined) return true;
  // What needs a second city: one that is not the capital, and one to lose.
  if ((when.capital === false || when.afterCityLoss === true) && home.zones.length < 2) return false;
  const site: CityWhen = { coastal: when.coastal, hillSite: when.hillSite, mountainsNear: when.mountainsNear };
  return among.some((zone) => {
    const city = cityOf(home, zone);
    if (!cityMatches(home.full, site, city)) return false;
    if (when.waterway === undefined) return true;
    // A river at the site, or a place in the zone for a canal.
    const canal = improvementFor(home.nation, 'canal');
    const linked =
      cityMatches(home.full, { waterway: true }, city) ||
      improvableHexes(home.full, city).some((hex) => canImprove(home.full, home.polity, canal, hex));
    return linked === when.waterway;
  });
}

function perFits(home: Home, per: Per | undefined): Verdict {
  if (per === undefined || per === 'friends' || per === 'routes') return null;
  if (per === 'islands') {
    const { topo, map } = home.full;
    const island = home.zones.some((zone) => {
      const mass = topo.landmass[at(map.zones, zone).siteHex] as number;
      return mass >= 0 && mass !== topo.mainland;
    });
    return island ? null : 'no city site of its own on an island';
  }
  if (per === 'zoneMountains') {
    return home.zones.some((zone) => at(home.full.topo.zoneMountains, zone).length > 0) ? null : 'no mountain in its zones';
  }
  if ('building' in per) return citiesBuilding(home, per.building).length > 0 ? null : `no home city can build ${per.building}`;
  return null;
}

// ------------------------------------------------------------------- routes

/**
 * True if one of the nation's own cities (`among`) could open a trade route
 * that matches the condition, with every site settled and every tech known:
 * the rules find the path, the nearest destinations first.
 */
function routeExists(home: Home, when: RouteWhen | undefined, among: readonly number[] = home.zones, longerThan = -1): boolean {
  const { full } = home;
  const { map, state } = full;
  for (const from of among) {
    const site = at(map.zones, from).siteHex;
    const targets: { to: RouteTarget; apart: number }[] = [];
    state.cities.forEach((city, zone) => {
      if (city !== null && zone !== from) {
        targets.push({ to: { kind: 'city', zone }, apart: hexesApart(full, site, at(map.zones, zone).siteHex) });
      }
    });
    map.offMapPorts.forEach((port, index) => {
      targets.push({ to: { kind: 'port', port: index }, apart: hexesApart(full, site, port.hex) });
    });
    targets.sort((a, b) => a.apart - b.apart);
    for (const { to } of targets) {
      // The cheap conditions first: they need no path.
      if (when?.to === 'port' && to.kind !== 'port') continue;
      if ((when?.to === 'foreign' || when?.to === 'neighbour' || when?.toPolities !== undefined) && to.kind !== 'city') continue;
      if (when?.port !== undefined && (to.kind !== 'port' || map.offMapPorts[to.port]?.nameEn !== when.port)) continue;
      if (checkRouteTarget(full, home.polity, from, to) !== null) continue;
      const found = findRoutePath(full, home.polity, from, to);
      if (found === null) continue;
      if (longerThan >= 0 && (found.sea || found.path.length - 1 <= longerThan)) continue;
      const route: TradeRoute = {
        id: 0,
        owner: home.polity,
        from,
        toCity: to.kind === 'city' ? to.zone : -1,
        toPort: to.kind === 'port' ? to.port : -1,
        sea: found.sea,
        path: found.path,
        income: 0,
        pillagedUntil: 0,
      };
      if (routeMatches(full, when, route)) return true;
    }
  }
  return false;
}

/** True if another polity could run a trade route to one of the nation's cities: such a route passes them. */
function routePasses(home: Home, sea: boolean): boolean {
  const { full } = home;
  const { map, state } = full;
  for (const zone of home.zones) {
    const site = at(map.zones, zone).siteHex;
    const others = state.cities
      .flatMap((city, from) => (city !== null && city.owner !== home.polity ? [from] : []))
      .map((from) => ({ from, apart: hexesApart(full, site, at(map.zones, from).siteHex) }))
      .filter((entry) => entry.apart <= TRADE.seaRange + 2)
      .sort((a, b) => a.apart - b.apart);
    for (const { from } of others) {
      const found = findRoutePath(full, cityOf(home, from).owner, from, { kind: 'city', zone });
      if (found !== null && (!sea || found.sea)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- modifiers

/**
 * Whether the modifier has something to act on at home. `domain`: where the
 * unit stands that carries it as an ability. `among`: the cities that can
 * have the building that carries it.
 */
function judge(home: Home, modifier: Modifier, domain?: 'land' | 'sea', among: readonly number[] = home.zones): Verdict {
  const { full } = home;
  const units = (when: UnitWhen | undefined): UnitDef[] => (domain === undefined ? unitsMatching(home, when) : []);
  /** A unit condition: some unit of the nation matches and can be built at home. */
  const unitFits = (when: UnitWhen | undefined): Verdict =>
    domain !== undefined || when === undefined || units(when).length > 0 ? null : 'no home city can build a unit of that kind';
  /** The domains of the units a fight or vision condition is about. */
  const domainsOf = (when: UnitWhen | undefined): ('land' | 'sea')[] =>
    domain !== undefined ? [domain] : [...new Set(units(when).map((def) => def.domain))];

  switch (modifier.type) {
    case 'hexYield':
      return workedGround(home, modifier.hex) ? null : 'no hex its cities work is such ground';
    case 'cityYield': {
      if (!cityFits(home, modifier.city, among)) return 'no city site of its own meets the condition';
      return perFits(home, modifier.per);
    }
    case 'cityPercent': {
      const cities = modifier.building === undefined ? among : citiesBuilding(home, modifier.building).filter((zone) => among.includes(zone));
      if (cities.length === 0) return `no home city can build ${modifier.building ?? 'it'}`;
      return cityFits(home, modifier.city, cities) ? null : 'no city site of its own meets the condition';
    }
    case 'cityStrength':
    case 'morale':
      return cityFits(home, modifier.city, among) ? null : 'no city site of its own meets the condition';
    case 'routeYield':
    case 'routeGold':
      return routeExists(home, modifier.route, among) ? null : 'no such trade route can be opened from its own cities';
    case 'routeRange':
      return routeExists(home, { sea: false }, among, TRADE.landRange) ? null : 'nothing lies beyond the ordinary land range and within the longer one';
    case 'routeToll':
      return routePasses(home, modifier.sea === true) ? null : 'no other polity can run such a route past its cities';
    case 'exclusivePort':
      return routeExists(home, { port: modifier.port }, among) ? null : 'the port is out of reach of its own cities';
    case 'specialtyGold':
    case 'specialtySale':
      return ownsResource(full, home.polity, home.kit.specialty) ? null : 'its specialty is not on its land';
    case 'dealGold':
      return ownsResource(full, home.polity, modifier.resource) ? null : `no ${modifier.resource} on its land`;
    case 'reveal': {
      const index = full.map.resources.findIndex((resource) => resource.id === modifier.resource);
      const here = home.zones.some((zone) => at(full.topo.zoneResources, zone).includes(index));
      return here ? null : `no ${modifier.resource} on its land`;
    }
    case 'production': {
      if (modifier.item === 'unit') return unitFits(modifier.unit);
      if (modifier.item === 'building' && modifier.building !== undefined) {
        return citiesBuilding(home, modifier.building).some((zone) => among.includes(zone)) ? null : `no home city can build ${modifier.building}`;
      }
      return null;
    }
    case 'unitUpkeep':
    case 'startXp':
    case 'heal':
    case 'pillage':
      return unitFits(modifier.unit);
    case 'strength': {
      const when = modifier.when;
      if (when === undefined) return null;
      const domains = domainsOf(when.unit);
      if (domains.length === 0) return 'no home city can build a unit of that kind';
      if (when.territory === 'foreign') return null;
      if (when.acrossRiver === true && !home.land.some((hex) => full.map.riverEdges[hex] !== 0)) return 'no river on its land';
      return domains.some((where) => standingGround(home, when.hex, where)) ? null : 'no such ground on its own land or in its waters';
    }
    case 'vision': {
      const domains = domainsOf(modifier.unit);
      if (domains.length === 0) return 'no home city can build a unit of that kind';
      return domains.some((where) => standingGround(home, modifier.hex, where)) ? null : 'no such ground on its own land or in its waters';
    }
    case 'attrition':
      return standingGround(home, modifier.hex, 'land') ? null : 'no such ground on its land';
    case 'movement': {
      const fits = unitFits(modifier.unit);
      if (fits !== null) return fits;
      const { map } = full;
      if (modifier.fordRivers === true && !home.land.some((hex) => map.riverEdges[hex] !== 0)) return 'no river on its land';
      if (modifier.ignoreHills === true && modifier.ignoreRough !== true && !home.land.some((hex) => map.hills[hex] === 1)) return 'no hills on its land';
      if (
        modifier.ignoreRough === true &&
        !home.land.some((hex) => map.hills[hex] === 1 || ROUGH_FEATURES.includes(map.feature[hex] as number))
      ) {
        return 'no rough ground on its land';
      }
      return null;
    }
    case 'amphibious':
      return home.land.some((hex) => hasNeighbour(full, hex, (next) => full.topo.water[next] === 1 && full.topo.enterable[next] === 1))
        ? null
        : 'no shore on its land';
    case 'improvementSite': {
      // The ground the clause opens: where the nation may build and a polity without it, knowing nothing, may not.
      const { start } = home;
      const nobody = start.map.polities.findIndex((polity) => polity.kind !== 'nation');
      for (const zone of home.zones) {
        const hexes = [...at(start.topo.workHexes, zone), ...at(start.topo.zoneMountains, zone)];
        for (const hex of hexes) {
          if (modifier.terrains !== undefined && modifier.hills !== true && !modifier.terrains.includes(start.map.terrain[hex] as number)) continue;
          for (const kind of modifier.improvements) {
            if (!Object.hasOwn(IMPROVEMENTS, kind)) continue;
            const generic = kind as ImprovementId;
            const opened =
              canImprove(start, home.polity, improvementFor(home.nation, generic), hex) &&
              (nobody < 0 || !canImprove(start, nobody, generic, hex));
            if (opened) return null;
          }
        }
      }
      return 'no hex in its zones is ground the clause opens';
    }
    default:
      // What is left asks for a situation every nation can come into: a war, a deal, an agreement, a card, an era.
      return null;
  }
}

// --------------------------------------------------------------------- kits

function homeOf(map: MapData, world: { start: Ctx; full: Ctx }, polity: number, kit: Kit): Home {
  const { topo } = world.full;
  const zones = map.zones.flatMap((zone, z) => (zone.polity === polity ? [z] : []));
  const land: number[] = [];
  const waters = new Set<number>();
  for (const zone of zones) {
    for (const hex of at(topo.zoneHexes, zone)) {
      if (topo.enterable[hex] !== 1 || topo.water[hex] === 1) continue;
      land.push(hex);
      for (let d = 0; d < 6; d++) {
        const next = topo.neighbors[hex * 6 + d] as number;
        if (next >= 0 && topo.water[next] === 1 && topo.enterable[next] === 1) waters.add(next);
      }
    }
    for (const hex of at(topo.workHexes, zone)) if (topo.water[hex] === 1) waters.add(hex);
  }
  return { polity, nation: kit.nation, kit, zones, land, waters: [...waters].sort((a, b) => a - b), start: world.start, full: world.full };
}

function judgeUnit(home: Home): { what: string; why: string }[] {
  const def = UNITS[home.kit.unit];
  if (def === undefined) return [{ what: home.kit.unit, why: 'no such unit' }];
  if (!buildsUnit(home, def)) return [{ what: def.id, why: 'no city site of its own can build it' }];
  const out: { what: string; why: string }[] = [];
  for (const ability of def.abilities) {
    const why = judge(home, ability, def.domain);
    if (why !== null) out.push({ what: `${def.id}: ${JSON.stringify(ability)}`, why });
  }
  return out;
}

function judgeBuilding(home: Home): { what: string; why: string }[] {
  const { kit, full } = home;
  const out: { what: string; why: string }[] = [];
  if (kit.buildingKind === 'building') {
    const cities = citiesBuilding(home, kit.building);
    if (cities.length === 0) return [{ what: kit.building, why: 'no city site of its own can build it' }];
    for (const modifier of BUILDINGS[kit.building as BuildingId].modifiers) {
      const why = judge(home, modifier, undefined, cities);
      if (why !== null) out.push({ what: `${kit.building}: ${JSON.stringify(modifier)}`, why });
    }
  } else if (kit.buildingKind === 'improvement') {
    const id = kit.building as ImprovementId;
    const placed = home.zones.some((zone) =>
      improvableHexes(full, cityOf(home, zone)).some(
        (hex) => checkItem(full, cityOf(home, zone), { kind: 'improvement', improvement: id, hex }) === null,
      ),
    );
    if (!placed) out.push({ what: kit.building, why: 'no hex in its zones can carry it' });
  } else {
    const spec = (ROAD_UPGRADES as Record<string, RoadUpgradeSpec>)[kit.building];
    if (spec === undefined) return [{ what: kit.building, why: 'no such road upgrade' }];
    for (const modifier of spec.modifiers) {
      const why = judge(home, modifier);
      if (why !== null) out.push({ what: `${kit.building}: ${JSON.stringify(modifier)}`, why });
    }
  }
  return out;
}

/**
 * Every part of every kit that has nothing to act on at home, on `map`. An
 * empty list means every nation can use all of its kit from its own land.
 */
export function checkKits(map: MapData): KitFinding[] {
  const world = settledWorld(map);
  const findings: KitFinding[] = [];
  for (const nation of KIT_NATIONS) {
    const polity = map.polities.findIndex((entry) => entry.id === nation && entry.kind === 'nation');
    const kit = KITS[nation];
    if (polity < 0 || kit === undefined) continue;
    const home = homeOf(map, world, polity, kit);
    const add = (part: KitPart, what: string, why: string): void => {
      findings.push({ nation, part, what, why });
    };
    for (const modifier of kit.trait) {
      const why = judge(home, modifier);
      if (why !== null) add('trait', JSON.stringify(modifier), why);
    }
    for (const entry of judgeUnit(home)) add('unit', entry.what, entry.why);
    for (const entry of judgeBuilding(home)) add('building', entry.what, entry.why);
    for (const modifier of kit.leader) {
      const why = judge(home, modifier);
      if (why !== null) add('leader', JSON.stringify(modifier), why);
    }
  }
  return findings;
}

/** How many parts {@link checkKits} judges on `map`: for each nation its trait clauses, its unit, its building and its leader's buffs. */
export function countKitParts(map: MapData): number {
  let parts = 0;
  for (const nation of KIT_NATIONS) {
    const kit = KITS[nation];
    if (kit === undefined || !map.polities.some((entry) => entry.id === nation && entry.kind === 'nation')) continue;
    parts += kit.trait.length + kit.leader.length + 2;
  }
  return parts;
}
