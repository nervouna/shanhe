/**
 * Rules that only the committed map in `public/data/` can prove: the prices
 * of the deal list for every nation's specialty, the ports the map gives
 * each nation, and the off-map ports its cities reach.
 */

import { describe, expect, it } from 'vitest';
import { checkItem, deliverItem } from '../src/core/cities.ts';
import { cityStrength } from '../src/core/combat.ts';
import { cloneState, createCtx } from '../src/core/context.ts';
import { DEAL, TRADE, unitDef } from '../src/core/data.ts';
import { acceptsDeal, dealPriceFrom } from '../src/core/diplomacy.ts';
import { createGame } from '../src/core/game.ts';
import { settledWorld } from '../src/core/kitCheck.ts';
import { KITS, KIT_NATIONS } from '../src/core/kits.ts';
import { dealOptions, routeOptions } from '../src/core/query.ts';
import { edit } from '../src/core/testUtil.ts';
import { checkRoute, findRoutePath, landRange, portDistance, portLandRange, routeIncome } from '../src/core/trade.ts';
import type { RouteTarget, TradeRoute } from '../src/core/types.ts';
import { Terrain } from '../src/shared/mapData.ts';
import { loadMap } from './pipeline/loadMap.ts';

const { map } = loadMap();
const polityOf = (id: string): number => map.polities.findIndex((polity) => polity.id === id);

describe('the deal list on the real map', () => {
  // Everybody has gold to pay with and an income to pay from.
  const state = edit(createGame(map, { seed: 1 }), (draft) => {
    for (const polity of draft.polities) {
      polity.gold = 500;
      polity.yields.gold = 50;
    }
  });
  const ctx = createCtx(cloneState(state));

  it("lists every nation's specialty at the price the rules ask and pay", () => {
    let doubled = 0;
    for (const nation of KIT_NATIONS) {
      const seller = polityOf(nation);
      const buyer = polityOf(nation === 'yan' ? 'qin' : 'yan');
      const specialty = KITS[nation]!.specialty;
      const option = dealOptions(state, buyer, seller).find((entry) => entry.seller === seller && entry.resource === specialty);
      expect(option, nation).toBeDefined();
      const listed = option!.goldPerTurn;
      expect(listed, nation).toBe(dealPriceFrom(ctx, seller, specialty));
      // The seller takes the listed price and nothing below it; the buyer pays it and nothing above it.
      expect(acceptsDeal(ctx, seller, buyer, seller, specialty, listed), nation).toBe(true);
      expect(acceptsDeal(ctx, seller, buyer, seller, specialty, listed - 1), nation).toBe(false);
      expect(acceptsDeal(ctx, buyer, seller, seller, specialty, listed), nation).toBe(true);
      expect(acceptsDeal(ctx, buyer, seller, seller, specialty, listed + 1), nation).toBe(false);
      if (listed !== DEAL.specialtyPrice) doubled++;
    }
    // 美洛居's clove is the one that sells for double.
    expect(doubled).toBe(1);
    const maluku = polityOf('maluku');
    const clove = dealOptions(state, polityOf('yan'), maluku).find((entry) => entry.resource === 'clove');
    expect(clove?.goldPerTurn).toBe(2 * DEAL.specialtyPrice);
  });
});

/** Every site of every nation and city-state settled, every tech known. */
const { full } = settledWorld(map);
const zonesOf = (id: string): number[] => map.zones.flatMap((zone, z) => (zone.polity === polityOf(id) ? [z] : []));
const cityNamed = (name: string): number => map.zones.findIndex((zone) => zone.cityNameEn === name);
const portIndex = (name: string): number => map.offMapPorts.findIndex((port) => port.nameEn === name);

function routeTo(owner: number, from: number, to: RouteTarget): TradeRoute | null {
  const found = findRoutePath(full, owner, from, to);
  if (found === null) return null;
  return {
    id: 0,
    owner,
    from,
    toCity: to.kind === 'city' ? to.zone : -1,
    toPort: to.kind === 'port' ? to.port : -1,
    sea: found.sea,
    path: found.path,
    income: 0,
    pillagedUntil: 0,
  };
}

describe('ports on the real map', () => {
  const { topo } = full;

  it('are what the geography gives the nations that had none', () => {
    const by = (name: string): string | null => topo.portBy[cityNamed(name)] ?? null;
    // 楚 and 豫章: capitals on the Yangtze and on the Gan and Lake Poyang.
    expect(by('Wuhan')).toBe('river');
    expect(by('Nanchang')).toBe('river');
    // 吴 on the lower Yangtze; 淮南 over Lake Hongze.
    expect(by('Nanjing')).toBe('river');
    expect(by('Bengbu')).toBe('river');
    // 越, 骆越, 扶余 and 真腊: the sea within two hexes.
    for (const name of ['Hangzhou', 'Wenzhou', 'Nanning', 'Yanji', 'Phnom Penh']) expect(by(name), name).toBe('sea');
    // 潇湘 on Lake Dongting, 真腊's second city on the Tonle Sap: a harbour, no ships.
    expect(by('Changsha')).toBe('lake');
    expect(by('Siem Reap')).toBe('lake');
    // The reach of a river ends: 襄阳 is 15 hexes up the Han and the Yangtze, 重庆 21 up the Yangtze.
    expect(by('Xiangyang')).toBeNull();
    expect(by('Chongqing')).toBeNull();
    // Each of the nine has a city that may build the harbour.
    for (const nation of ['chu', 'yuzhang', 'wu', 'yue', 'luoyue', 'huainan', 'xiaoxiang', 'fuyu', 'chenla']) {
      expect(zonesOf(nation).some((zone) => topo.harbour[zone] === true), nation).toBe(true);
    }
  });

  it('have a roadstead on the coast of the play area', () => {
    map.zones.forEach((zone, z) => {
      const roadstead = topo.roadstead[z]!;
      if (topo.port[z] !== true) {
        expect(roadstead, zone.id).toBe(-1);
        return;
      }
      if (topo.coastal[z] === true) {
        expect(roadstead, zone.id).toBe(zone.siteHex);
        return;
      }
      expect(map.terrain[roadstead], zone.id).toBe(Terrain.Coast);
      expect(topo.enterable[roadstead], zone.id).toBe(1);
    });
    // The fleets of the middle Yangtze take the water at its mouth.
    expect(topo.roadstead[cityNamed('Wuhan')]).toBe(topo.roadstead[cityNamed('Nanjing')]);
    expect(topo.roadstead[cityNamed('Nanchang')]).toBe(topo.roadstead[cityNamed('Nanjing')]);
  });

  it('let 楚 build its tower ship and 豫章 its Poyang fleet at home, launched on the sea', () => {
    const ctx = createCtx(cloneState(full.state));
    for (const [nation, name, unit] of [['chu', 'Wuhan', 'towerShip'], ['yuzhang', 'Nanchang', 'poyangFleet']] as const) {
      const city = ctx.state.cities[cityNamed(name)]!;
      expect(city.owner).toBe(polityOf(nation));
      const generic = unitDef(unit).replaces!;
      expect(checkItem(ctx, city, { kind: 'unit', unit: generic }), nation).toBeNull();
      expect(checkItem(ctx, city, { kind: 'building', building: 'harbour' }), nation).toBeNull();
      expect(deliverItem(ctx, city, { kind: 'unit', unit: generic })).toBe(true);
      const ship = ctx.state.units.at(-1)!;
      expect(ship.type).toBe(unit);
      expect(ship.owner).toBe(city.owner);
      expect(map.terrain[ship.hex]).toBe(Terrain.Coast);
    }
  });

  it("give 越's leader a coastal city to strengthen", () => {
    const zone = zonesOf('yue')[0]!;
    const city = full.state.cities[zone]!;
    expect(city.owner).toBe(polityOf('yue'));
    // The same city in the hands of a nation without the buff.
    const plain = createCtx(cloneState(full.state));
    plain.state.cities[zone]!.owner = polityOf('yan');
    plain.state.zoneOwner[zone] = polityOf('yan');
    expect(cityStrength(full, city)).toBeGreaterThan(cityStrength(plain, plain.state.cities[zone]!));
  });
});

describe('off-map ports on the real map', () => {
  it("open the Pacific exit to both of 吕宋's cities, beyond the range of a sea route between cities", () => {
    const luzon = polityOf('luzon');
    const port = portIndex('Great Eastern Ocean');
    let longest = 0;
    for (const zone of zonesOf('luzon')) {
      expect(checkRoute(full, luzon, zone, { kind: 'port', port }), map.zones[zone]!.id).toBeNull();
      const route = routeTo(luzon, zone, { kind: 'port', port })!;
      expect(route.sea).toBe(true);
      longest = Math.max(longest, route.path.length - 1);
      // Its trait: +3 gold on that route.
      expect(routeIncome(full, route)).toBe(routeIncome(full, { ...route, owner: polityOf('sulu') }) + 3);
    }
    expect(longest).toBeGreaterThan(TRADE.seaRange);
    // Nobody else may use it.
    expect(checkRoute(full, polityOf('sulu'), zonesOf('sulu')[0]!, { kind: 'port', port })).toBe('portClosed');
  });

  it("open the Western Ocean exit to 岭南's cities, where its trait and its Thirteen Hongs work", () => {
    const lingnan = polityOf('lingnan');
    const port = portIndex('Western Ocean');
    for (const zone of zonesOf('lingnan')) {
      expect(checkRoute(full, lingnan, zone, { kind: 'port', port }), map.zones[zone]!.id).toBeNull();
      const route = routeTo(lingnan, zone, { kind: 'port', port })!;
      expect(route.sea).toBe(true);
      expect(route.path.length - 1).toBeGreaterThan(TRADE.seaRange);
      // Double income from a route to an off-map port; the length counts for no more than 8 gold.
      const plain = routeIncome(full, { ...route, owner: polityOf('min') });
      const pop = full.state.cities[zone]!.pop;
      expect(plain).toBe(TRADE.baseGold + TRADE.maxLengthGold + Math.floor(pop / TRADE.popPerGold) + TRADE.portGold);
      expect(routeIncome(full, route)).toBe(2 * plain);
      // The Thirteen Hongs add 2 gold to a port route from their city.
      const ctx = createCtx(cloneState(full.state));
      ctx.state.cities[zone]!.buildings.push('thirteenHongs');
      expect(routeIncome(ctx, route)).toBe(2 * plain + 2);
      // The interface lists the exit among the city's destinations.
      const listed = routeOptions(full.state, zone).find((option) => option.to.kind === 'port' && option.to.port === port);
      expect(listed?.reason).toBeNull();
      expect(listed?.income).toBe(2 * plain);
    }
  });

  it('put every land port within reach of a city site of some nation, and every sea exit within reach of many', () => {
    map.offMapPorts.forEach((port, index) => {
      const reaching = new Set<string>();
      full.state.cities.forEach((city, zone) => {
        if (city === null || map.polities[city.owner]!.kind !== 'nation' || map.zones[zone]!.polity !== city.owner) return;
        const route = routeTo(city.owner, zone, { kind: 'port', port: index });
        if (route === null) return;
        expect(route.sea, port.nameEn).toBe(port.kind === 'sea');
        if (port.kind === 'land') expect(route.path.length - 1).toBeLessThanOrEqual(portLandRange(full, city.owner));
        reaching.add(map.polities[city.owner]!.id);
      });
      expect(reaching.size, port.nameEn).toBeGreaterThan(port.kind === 'land' ? 0 : 10);
    });
    // The way the map allows is the route's path when no war closes the land: the AI rates a port by it.
    full.state.cities.forEach((city, zone) => {
      if (city === null) return;
      map.offMapPorts.forEach((port, index) => {
        const least = portDistance(full, zone, index);
        const route = routeTo(city.owner, zone, { kind: 'port', port: index });
        if (route === null) {
          expect(least < 0 || (port.kind === 'land' && least > portLandRange(full, city.owner)), `${map.zones[zone]!.id} ${port.nameEn}`).toBe(true);
        } else {
          expect(route.path.length - 1, `${map.zones[zone]!.id} ${port.nameEn}`).toBe(least);
        }
      });
    });
    // The range to a land port is its own number, larger than the range between cities.
    expect(portLandRange(full, polityOf('yan'))).toBe(TRADE.portLandRange);
    expect(TRADE.portLandRange).toBeGreaterThan(landRange(full, polityOf('yan')));
    // 陇右's trait stretches both.
    expect(portLandRange(full, polityOf('longyou'))).toBe(60);
    expect(landRange(full, polityOf('longyou'))).toBe(36);
  });
});
