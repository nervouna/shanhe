/**
 * Ports: which cities may build the harbour and ships, where a ship of a
 * port that does not lie by the sea takes the water, and how its sea trade
 * runs. On the fixture map with three changes: a river from the site of
 * zone 4 down to the river that reaches the eastern sea, a channel of coast
 * that ends two hexes from the site of zone 3, and a lake two hexes from the
 * site of zone 2.
 */

import { describe, expect, it } from 'vitest';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { hexDistance, indexToOffset } from '../shared/hex.ts';
import { NO_ZONE, OWNER_SEA, Terrain } from '../shared/mapData.ts';
import type { MapData } from '../shared/mapData.ts';
import { checkItem, deliverItem, spawnHex } from './cities.ts';
import { cloneState, createCtx, setWarFlag } from './context.ts';
import type { Ctx } from './context.ts';
import { PORT, TRADE, unitDef } from './data.ts';
import { createGame } from './game.ts';
import { cityMatches } from './modifiers.ts';
import { portOf } from './query.ts';
import { learn, withCity } from './testUtil.ts';
import { topologyOf } from './topology.ts';
import { findRoutePath, portApproach } from './trade.ts';
import type { City, GameState } from './types.ts';

const fixture = createFixtureMap();
const W = fixture.width;
const hexAt = (col: number, row: number): number => row * W + col;

const INLAND = 0; // (6,3)
const LAKESIDE = 2; // (8,7)
const SEASIDE = 3; // (17,4)
const UPRIVER = 4; // (20,8)
const COASTAL = 8; // (23,13), next to the sea

function portsMap(): MapData {
  const terrain = Uint8Array.from(fixture.terrain);
  const owner = Int16Array.from(fixture.owner);
  const zone = Int16Array.from(fixture.zone);
  const riverEdges = Uint8Array.from(fixture.riverEdges);
  const flood = (hex: number, as: number): void => {
    terrain[hex] = as;
    owner[hex] = OWNER_SEA;
    zone[hex] = NO_ZONE;
  };
  // A river on the edge between the site of zone 4 and the river hex south-east of it.
  riverEdges[hexAt(20, 8)] = (riverEdges[hexAt(20, 8)] as number) | (1 << 5);
  riverEdges[hexAt(20, 9)] = (riverEdges[hexAt(20, 9)] as number) | (1 << 2);
  // A channel of coast from the eastern sea to two hexes east of the site of zone 3.
  for (let col = 19; col <= 23; col++) flood(hexAt(col, 4), Terrain.Coast);
  // A lake two hexes east of the site of zone 2, with no river.
  flood(hexAt(10, 7), Terrain.Lake);
  return { ...fixture, terrain, owner, zone, riverEdges };
}

const map = portsMap();
const topo = topologyOf(map);

/** A game in which every zone listed has a city of its map owner, and everybody knows every tech. */
function world(zones: readonly number[]): { state: GameState; ctx: Ctx } {
  let state = createGame(map, { seed: 3 });
  for (const zone of zones) {
    if (state.cities[zone] === null) state = withCity(state, zone, map.zones[zone]!.polity);
  }
  state = learn(state, 'all');
  return { state, ctx: createCtx(cloneState(state)) };
}

function cityIn(ctx: Ctx, zone: number): City {
  return ctx.state.cities[zone]!;
}

describe('ports', () => {
  it('are the cities by the sea, within two hexes of it, or on a waterway that leads to it', () => {
    expect(topo.portBy[COASTAL]).toBe('coast');
    expect(topo.portBy[SEASIDE]).toBe('sea');
    expect(topo.portBy[UPRIVER]).toBe('river');
    expect(topo.portBy[LAKESIDE]).toBe('lake');
    expect(topo.portBy[INLAND]).toBeNull();
    expect([COASTAL, SEASIDE, UPRIVER, LAKESIDE, INLAND].map((zone) => topo.port[zone])).toEqual([true, true, true, false, false]);
    expect([COASTAL, SEASIDE, UPRIVER, LAKESIDE, INLAND].map((zone) => topo.harbour[zone])).toEqual([true, true, true, true, false]);
    // Only the site next to the sea is coastal in the old sense: a ship can lie off it.
    expect(topo.coastal[COASTAL]).toBe(true);
    expect(topo.coastal[SEASIDE]).toBe(false);
    expect(topo.coastal[UPRIVER]).toBe(false);
  });

  it('have a roadstead: the city by the sea, else the nearest coast hex or the mouth of the river', () => {
    expect(topo.roadstead[COASTAL]).toBe(map.zones[COASTAL]!.siteHex);
    expect(topo.roadstead[SEASIDE]).toBe(hexAt(19, 4));
    const mouth = topo.roadstead[UPRIVER]!;
    expect(map.terrain[mouth]).toBe(Terrain.Coast);
    // The river runs east along rows 9 and 10 to the sea in column 24.
    expect(indexToOffset(mouth, W).col).toBe(24);
    expect(topo.roadstead[LAKESIDE]).toBe(-1);
    expect(topo.roadstead[INLAND]).toBe(-1);
  });

  it('follow a waterway no farther than the reach of a river', () => {
    // The fixture's lake at (13,9) is the head of the river, eleven hexes up from the sea: a site beside it is in reach.
    const far = topologyOf({ ...map, zones: map.zones.map((zone, z) => (z === 6 ? { ...zone, siteHex: hexAt(12, 9) } : zone)) });
    expect(far.portBy[6]).toBe('river');
    expect(hexDistance(indexToOffset(hexAt(12, 9), W), indexToOffset(far.roadstead[6]!, W))).toBeLessThanOrEqual(PORT.riverReach);
    // Three hexes from the lake it is no longer the city's water.
    expect(topo.portBy[6]).toBeNull();
  });

  it('build the harbour and ships; a lakeside city builds the harbour only; an inland city neither', () => {
    const { ctx } = world([SEASIDE, UPRIVER, LAKESIDE, INLAND, COASTAL]);
    const harbour = { kind: 'building', building: 'harbour' } as const;
    const ship = { kind: 'unit', unit: 'galley' } as const;
    for (const zone of [COASTAL, SEASIDE, UPRIVER]) {
      expect(checkItem(ctx, cityIn(ctx, zone), harbour), `harbour in ${zone}`).toBeNull();
      expect(checkItem(ctx, cityIn(ctx, zone), ship), `ship in ${zone}`).toBeNull();
    }
    expect(checkItem(ctx, cityIn(ctx, LAKESIDE), harbour)).toBeNull();
    expect(checkItem(ctx, cityIn(ctx, LAKESIDE), ship)).toBe('needsCoast');
    expect(checkItem(ctx, cityIn(ctx, INLAND), harbour)).toBe('needsCoast');
    expect(checkItem(ctx, cityIn(ctx, INLAND), ship)).toBe('needsCoast');
  });

  it('count as coastal cities for the rules that ask for one', () => {
    const { ctx } = world([SEASIDE, UPRIVER, LAKESIDE, INLAND]);
    expect(cityMatches(ctx, { coastal: true }, cityIn(ctx, SEASIDE))).toBe(true);
    expect(cityMatches(ctx, { coastal: true }, cityIn(ctx, UPRIVER))).toBe(true);
    expect(cityMatches(ctx, { coastal: true }, cityIn(ctx, LAKESIDE))).toBe(false);
    expect(cityMatches(ctx, { coastal: true }, cityIn(ctx, INLAND))).toBe(false);
  });

  it('launch their ships on the roadstead, and the next ones on the water round it', () => {
    const { ctx } = world([UPRIVER, SEASIDE]);
    const galley = unitDef('galley');
    for (const zone of [UPRIVER, SEASIDE]) {
      const city = cityIn(ctx, zone);
      const roadstead = topo.roadstead[zone]!;
      expect(spawnHex(ctx, city, galley)).toBe(roadstead);
      expect(deliverItem(ctx, city, { kind: 'unit', unit: 'galley' })).toBe(true);
      const first = ctx.state.units.at(-1)!;
      expect(first.hex).toBe(roadstead);
      expect(deliverItem(ctx, city, { kind: 'unit', unit: 'galley' })).toBe(true);
      const second = ctx.state.units.at(-1)!;
      expect(second.hex).not.toBe(roadstead);
      expect(ctx.topo.water[second.hex]).toBe(1);
      expect(hexDistance(indexToOffset(second.hex, W), indexToOffset(roadstead, W))).toBe(1);
    }
    // No ship ever stands on land.
    for (const unit of ctx.state.units) {
      if (unitDef(unit.type).domain === 'sea') expect(ctx.topo.water[unit.hex]).toBe(1);
    }
  });

  it('send their sea trade from the roadstead and receive it there', () => {
    const { ctx } = world([UPRIVER, COASTAL]);
    const owner = map.zones[UPRIVER]!.polity;
    const cityState = map.zones[COASTAL]!.polity;
    // By land where a land path leads: the two are a few hexes apart.
    expect(findRoutePath(ctx, owner, UPRIVER, { kind: 'city', zone: COASTAL })?.sea).toBe(false);
    // With the other's land closed by a war, the way is the sea: down the river and along the coast.
    setWarFlag(ctx, owner, cityState, true);
    const out = findRoutePath(ctx, owner, UPRIVER, { kind: 'city', zone: COASTAL });
    expect(out?.sea).toBe(true);
    expect(out!.path[0]).toBe(topo.roadstead[UPRIVER]);
    for (const hex of out!.path) expect(ctx.topo.water[hex]).toBe(1);
    const back = findRoutePath(ctx, cityState, COASTAL, { kind: 'city', zone: UPRIVER });
    expect(back?.sea).toBe(true);
    expect(back!.path.at(-1)).toBe(topo.roadstead[UPRIVER]);
    // An inland city has no water to send anything from.
    const inland = world([INLAND, COASTAL]).ctx;
    setWarFlag(inland, map.zones[INLAND]!.polity, cityState, true);
    expect(findRoutePath(inland, map.zones[INLAND]!.polity, INLAND, { kind: 'city', zone: COASTAL })).toBeNull();
  });

  it('tell the interface what kind of port a city is and where its ships appear', () => {
    const { state } = world([UPRIVER, LAKESIDE, INLAND]);
    expect(portOf(state, UPRIVER)).toEqual({ by: 'river', harbour: true, ships: true, roadstead: topo.roadstead[UPRIVER] });
    expect(portOf(state, LAKESIDE)).toEqual({ by: 'lake', harbour: true, ships: false, roadstead: -1 });
    expect(portOf(state, INLAND)).toEqual({ by: null, harbour: false, ships: false, roadstead: -1 });
    expect(portOf(state, 9999)).toEqual({ by: null, harbour: false, ships: false, roadstead: -1 });
  });
});

describe('land ports', () => {
  it('are approached on the nearest land hex a caravan can stand on, within two hexes', () => {
    const { ctx } = world([]);
    const port = map.offMapPorts[0]!;
    // The fixture's port has play-area land next to it.
    const near = portApproach(ctx, port.hex);
    expect(near.size).toBeGreaterThan(0);
    for (const hex of near) expect(hexDistance(indexToOffset(hex, W), indexToOffset(port.hex, W))).toBe(1);
    // Walled off by mountains, it is approached from the second ring.
    const terrain = Uint8Array.from(map.terrain);
    for (const hex of near) terrain[hex] = Terrain.Mountain;
    const walled: MapData = { ...map, terrain };
    const behind = createCtx(cloneState(createGame(walled, { seed: 3 })));
    const far = portApproach(behind, port.hex);
    expect(far.size).toBeGreaterThan(0);
    for (const hex of far) expect(hexDistance(indexToOffset(hex, W), indexToOffset(port.hex, W))).toBe(TRADE.portApproach);
  });
});
