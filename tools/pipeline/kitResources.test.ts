/**
 * The last resource step of the pipeline, on the committed map and on the
 * fixture map: it gives a nation the strategic resource of its unique unit,
 * once, and the committed resource layer is what it leaves behind.
 */

import { describe, expect, it } from 'vitest';
import { UNITS } from '../../src/core/data.ts';
import { KITS } from '../../src/core/kits.ts';
import { createFixtureMap } from '../../src/shared/fixtureMap.ts';
import { Feature, NO_RESOURCE, Terrain, isWaterTerrain } from '../../src/shared/mapData.ts';
import type { MapData } from '../../src/shared/mapData.ts';
import { missingKitResources, placeKitResources } from './kitResources.ts';
import { loadMap } from './loadMap.ts';
import { validateMap } from './validate.ts';

const { map } = loadMap();
const horses = map.resources.findIndex((entry) => entry.id === 'horses');

/** The hexes of the resource in the nation's zones. */
function deposits(of: MapData, nation: string, resource: number): number[] {
  const polity = of.polities.findIndex((entry) => entry.id === nation);
  return [...of.resource.keys()].filter((hex) => of.resource[hex] === resource && of.zones[of.zone[hex]!]?.polity === polity);
}

/** A copy of the committed map without the horses of the five nations the step gave them to. */
function withoutTheirHorses(): MapData {
  const resource = Int16Array.from(map.resource);
  for (const nation of ['yan', 'jin', 'xixia', 'liaodong', 'fuyu']) {
    for (const hex of deposits(map, nation, horses)) resource[hex] = NO_RESOURCE;
  }
  return { ...map, resource };
}

describe('the kit resource step', () => {
  it('finds nothing to place on the committed map', () => {
    expect(missingKitResources(map)).toEqual([]);
    const copy = { ...map, resource: Int16Array.from(map.resource) };
    expect(placeKitResources(copy)).toEqual([]);
    expect(copy.resource).toEqual(map.resource);
  });

  it('left the committed resource layer as it is: taken away, the five deposits come back on the same hexes', () => {
    const bare = withoutTheirHorses();
    expect(bare.resource).not.toEqual(map.resource);
    // The check of `pipeline:check` names every nation that is left without.
    const errors = validateMap(bare).errors;
    expect(errors).toEqual([
      'yan: no horses on its land for its youzhouCavalry',
      'jin: no horses on its land for its bingzhouCavalry',
      'xixia: no horses on its land for its ironHawk',
      'liaodong: no horses on its land for its guanningCavalry',
      'fuyu: no horses on its land for its armouredCavalry',
    ]);
    const placed = placeKitResources(bare);
    expect(placed.map((deposit) => `${deposit.nation} ${deposit.unit} ${deposit.resource}`)).toEqual([
      'yan youzhouCavalry horses',
      'jin bingzhouCavalry horses',
      'xixia ironHawk horses',
      'liaodong guanningCavalry horses',
      'fuyu armouredCavalry horses',
    ]);
    expect(bare.resource).toEqual(map.resource);
    expect(validateMap(bare).errors).toEqual([]);
  });

  it('puts a deposit in the capital zone, on open ground that carries nothing else', () => {
    const sites = new Set(map.zones.map((zone) => zone.siteHex));
    for (const { nation, hex } of placeKitResources(withoutTheirHorses())) {
      const polity = map.polities.find((entry) => entry.id === nation)!;
      expect(map.zone[hex], nation).toBe(polity.capitalZone);
      expect(sites.has(hex), nation).toBe(false);
      expect(isWaterTerrain(map.terrain[hex]!), nation).toBe(false);
      expect(map.terrain[hex], nation).not.toBe(Terrain.Mountain);
      expect([Terrain.Grassland, Terrain.Plains], nation).toContain(map.terrain[hex]);
      expect(map.feature[hex], nation).toBe(Feature.None);
      expect(map.hills[hex], nation).toBe(0);
    }
  });

  it('reads the need from the kits: every nation whose unique unit takes a resource has it, whichever resource', () => {
    const needing = map.polities.flatMap((polity) => {
      const unit = UNITS[KITS[polity.id]?.unit ?? ''];
      return polity.kind === 'nation' && unit !== undefined && unit.resource !== null ? [[polity.id, unit.resource] as const] : [];
    });
    // More than the five: the steppe and the plateau had their horses, 东国 its iron, 率宾 its coal.
    expect(needing.length).toBeGreaterThan(5);
    expect(new Set(needing.map((entry) => entry[1])).size).toBeGreaterThan(1);
    for (const [nation, resource] of needing) {
      const index = map.resources.findIndex((entry) => entry.id === resource);
      expect(deposits(map, nation, index).length, `${nation}: ${resource}`).toBeGreaterThan(0);
    }
  });

  it('leaves a map alone whose polities have no kits', () => {
    const fixture = createFixtureMap();
    expect(missingKitResources(fixture)).toEqual([]);
  });
});
