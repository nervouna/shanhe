/**
 * The kit-usability check on the lab map, where the land can be taken away
 * from under a kit: the check has to fail when a part has nothing to act on,
 * and pass when the land gives it something.
 */

import { describe, expect, it } from 'vitest';
import { OWNER_SEA, NO_ZONE, Terrain } from '../shared/mapData.ts';
import { checkKits, countKitParts } from './kitCheck.ts';
import { KITS } from './kits.ts';
import { FOE_LAND, LAND, LAND2, WATER, labMap, resourceIndex } from './kitLab.ts';

const parts = (nation: string, tweak?: Parameters<typeof labMap>[1]): string[] =>
  checkKits(labMap(nation, tweak)).map((entry) => `${entry.part}: ${entry.what}`);

describe('the kit-usability check', () => {
  it('judges every clause of the trait, the unit, the building and every buff of the leader', () => {
    const kit = KITS.beihai!;
    expect(countKitParts(labMap('beihai'))).toBe(kit.trait.length + kit.leader.length + 2);
    // A map without the nation judges nothing.
    expect(countKitParts(labMap(null))).toBe(0);
    expect(checkKits(labMap(null))).toEqual([]);
  });

  it('fails a trait that names ground the nation does not have, and passes it once the ground is there', () => {
    // 北海: lake hexes yield more; its ice road stands on tundra or snow. The lab's land is flat plains.
    const bare = parts('beihai');
    expect(bare.some((entry) => entry.startsWith('trait:') && entry.includes('hexYield'))).toBe(true);
    expect(bare).toContain('building: iceRoad');
    const given = parts('beihai', (m) => {
      m.terrain[WATER] = Terrain.Lake;
      m.terrain[LAND] = Terrain.Tundra;
      m.terrain[LAND2] = Terrain.Snow;
    });
    expect(given.filter((entry) => entry.startsWith('trait:'))).toEqual([]);
    expect(given).not.toContain('building: iceRoad');
  });

  it('fails a trait whose route cannot be opened from home, and passes it once the port is in reach', () => {
    // 吕宋: the Pacific exit is its own. The lab has that exit at the end of the channel its capital lies on.
    expect(parts('luzon').filter((entry) => entry.includes('Great Eastern Ocean'))).toEqual([]);
    const gone = parts('luzon', (m) => {
      m.offMapPorts.splice(0, m.offMapPorts.length, ...m.offMapPorts.filter((port) => port.nameEn !== 'Great Eastern Ocean'));
    });
    expect(gone.filter((entry) => entry.includes('exclusivePort'))).toHaveLength(1);
    expect(gone.filter((entry) => entry.includes('routeGold'))).toHaveLength(1);
  });

  it('fails a unique ship where no home city is a port', () => {
    // 楚 on the lab map: its capital lies on the channel, so the tower ship can be built.
    expect(parts('chu')).not.toContain('unit: towerShip');
    // The same nation with the channel by its capital filled in.
    const dry = parts('chu', (m) => {
      for (let hex = 0; hex < m.terrain.length; hex++) {
        if (m.terrain[hex] === Terrain.Coast && m.owner[hex] === OWNER_SEA && m.zone[hex] === NO_ZONE) m.terrain[hex] = Terrain.Mountain;
      }
    });
    expect(dry).toContain('unit: towerShip');
  });

  it('fails a buff on coastal cities where no home city is a port', () => {
    // 越's leader strengthens coastal cities.
    expect(parts('yue').filter((entry) => entry.startsWith('leader:'))).toEqual([]);
    const dry = parts('yue', (m) => {
      for (let hex = 0; hex < m.terrain.length; hex++) {
        if (m.terrain[hex] === Terrain.Coast) m.terrain[hex] = Terrain.Mountain;
      }
    });
    expect(dry.filter((entry) => entry.startsWith('leader:'))).toHaveLength(1);
  });

  it('fails a unique unit whose strategic resource is not on the nation\'s own land: buying it is no answer', () => {
    // 西夏: the Iron Hawk is built from horses, and its leader's buff is for cavalry. The lab's land has no resources.
    const bare = parts('xixia');
    expect(bare).toContain('unit: ironHawk');
    expect(bare.filter((entry) => entry.startsWith('leader:') && entry.includes('startXp'))).toHaveLength(1);
    // Horses on the neighbour's land could be bought, and are not its own.
    const abroad = parts('xixia', (m) => {
      m.resource[FOE_LAND] = resourceIndex(m, 'horses');
    });
    expect(abroad).toContain('unit: ironHawk');
    expect(abroad.filter((entry) => entry.startsWith('leader:'))).toHaveLength(1);
    const given = parts('xixia', (m) => {
      m.resource[LAND] = resourceIndex(m, 'horses');
    });
    expect(given).not.toContain('unit: ironHawk');
    expect(given.filter((entry) => entry.startsWith('leader:'))).toEqual([]);
    // A unique unit that takes no resource is not held up: 吴's hook swordsman needs no iron.
    expect(parts('wu')).not.toContain('unit: wuHookSwordsman');
  });
});
