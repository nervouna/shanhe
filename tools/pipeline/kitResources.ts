/**
 * The last resource step of the pipeline: a nation whose unique unit needs a
 * strategic resource has at least one deposit of it on its own land.
 *
 * The regions of `features.ts` are real ones, and they leave some nations
 * without the resource their own unit is built from (horses for the cavalry
 * of the northern nations, for one). Doc 02 promises that every part of a
 * kit can be used from the nation's starting land, so the map gives such a
 * nation one deposit more. Nothing here names a nation: the need is read
 * from the kits and the unit table of the rules.
 *
 * The step reads only what the finished map holds, so it gives the same
 * answer in the pipeline and on the committed files, and it places nothing
 * where the deposit is already there.
 */

import { UNITS } from '../../src/core/data.ts';
import { KITS } from '../../src/core/kits.ts';
import { hexDistance, indexToOffset } from '../../src/shared/hex.ts';
import { Feature, NO_RESOURCE, NO_ZONE, Terrain, isWaterTerrain } from '../../src/shared/mapData.ts';
import type { MapData } from '../../src/shared/mapData.ts';

/** What the step reads of a map, and the layer it writes. */
export type KitResourceMap = Pick<
  MapData,
  'width' | 'terrain' | 'hills' | 'feature' | 'zone' | 'resource' | 'polities' | 'zones' | 'resources'
>;

/** A deposit a nation lacks for its unique unit, and the hex that gets it. */
export interface KitDeposit {
  /** `MapPolity.id`. */
  readonly nation: string;
  /** The unique unit that needs the resource. */
  readonly unit: string;
  /** `MapResource.id`. */
  readonly resource: string;
  /** The hex for the deposit, or -1 if the nation has no free hex. */
  readonly hex: number;
}

/**
 * How well a hex suits a deposit; less is better. Horses graze on open, flat
 * grass; what is mined lies in the hills.
 */
function groundRank(map: KitResourceMap, resource: string, hex: number): number {
  const open = map.feature[hex] === Feature.None;
  const hilly = map.hills[hex] === 1;
  if (resource !== 'horses') return hilly ? 0 : 1;
  const terrain = map.terrain[hex] as number;
  const pasture = terrain === Terrain.Grassland ? 0 : terrain === Terrain.Plains ? 1 : 2;
  return pasture * 4 + (open ? 0 : 2) + (hilly ? 1 : 0);
}

/**
 * The deposits the kits ask for and `map` lacks, in the order of its
 * polities. The hex is chosen from the nation's own zones: its capital zone
 * before the others (the land it holds longest), then the ground that suits
 * the resource best, then the hex nearest to the zone's city site, then the
 * lowest index. City sites, mountains, volcanoes, water and hexes that carry
 * a resource are left alone.
 */
export function missingKitResources(map: KitResourceMap): KitDeposit[] {
  const sites = new Set(map.zones.map((zone) => zone.siteHex));
  const out: KitDeposit[] = [];
  map.polities.forEach((polity, p) => {
    if (polity.kind !== 'nation') return;
    const kit = KITS[polity.id];
    const unit = kit === undefined ? undefined : UNITS[kit.unit];
    const wanted = unit?.resource ?? null;
    if (unit === undefined || wanted === null) return;
    const index = map.resources.findIndex((entry) => entry.id === wanted);
    if (index < 0) return;

    let best = -1;
    let bestKey: readonly number[] = [];
    for (let hex = 0; hex < map.zone.length; hex++) {
      const z = map.zone[hex] as number;
      if (z === NO_ZONE) continue;
      const zone = map.zones[z];
      if (zone === undefined || zone.polity !== p) continue;
      // The nation has it: nothing to place.
      if (map.resource[hex] === index) return;
      const terrain = map.terrain[hex] as number;
      if (
        map.resource[hex] !== NO_RESOURCE ||
        sites.has(hex) ||
        terrain === Terrain.Mountain ||
        isWaterTerrain(terrain) ||
        map.feature[hex] === Feature.Volcano
      ) {
        continue;
      }
      const key = [
        z === polity.capitalZone ? 0 : 1,
        groundRank(map, wanted, hex),
        hexDistance(indexToOffset(hex, map.width), indexToOffset(zone.siteHex, map.width)),
        hex,
      ];
      // The keys end in the hex index, so two never tie.
      const differs = key.findIndex((value, k) => value !== bestKey[k]);
      if (best < 0 || (key[differs] as number) < (bestKey[differs] as number)) {
        best = hex;
        bestKey = key;
      }
    }
    out.push({ nation: polity.id, unit: unit.id, resource: wanted, hex: best });
  });
  return out;
}

/**
 * Puts the deposits of {@link missingKitResources} on the map's resource
 * layer and returns them. A nation without a free hex throws.
 */
export function placeKitResources(map: KitResourceMap): KitDeposit[] {
  const deposits = missingKitResources(map);
  for (const deposit of deposits) {
    if (deposit.hex < 0) throw new Error(`no hex in ${deposit.nation} for the ${deposit.resource} of its ${deposit.unit}`);
    map.resource[deposit.hex] = map.resources.findIndex((entry) => entry.id === deposit.resource);
  }
  return deposits;
}
