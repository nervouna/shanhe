import { describe, expect, it } from 'vitest';
import { topologyOf } from '../core/topology.ts';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { hexIndex, hexToWorld, indexToOffset } from '../shared/hex.ts';
import { STEP_KEYS, stepTarget } from './unitKeys.ts';

const map = createFixtureMap();
const topo = topologyOf(map);
const layout = map.projection.hexLayout;
/** A hex well inside the map, on an even and on an odd row: the offsets of the neighbours differ. */
const inner = [hexIndex(10, 8, map.width), hexIndex(10, 9, map.width)];

const world = (hex: number) => hexToWorld(indexToOffset(hex, map.width), layout);

describe('stepTarget', () => {
  it('has six keys, each for another neighbour', () => {
    expect(STEP_KEYS.map((key) => key.code)).toEqual(['KeyY', 'KeyU', 'KeyG', 'KeyJ', 'KeyB', 'KeyN']);
    for (const hex of inner) {
      const targets = STEP_KEYS.map((key) => stepTarget(map, hex, key.code, 0));
      const neighbours = [0, 1, 2, 3, 4, 5].map((d) => topo.neighbors[hex * 6 + d]);
      expect([...targets].sort()).toEqual([...neighbours].sort());
    }
  });

  it('follows the layout of the keys with north up: G and J west and east, Y and U north, B and N south', () => {
    for (const hex of inner) {
      const here = world(hex);
      const to = (code: string) => {
        const target = stepTarget(map, hex, code, 0);
        if (target === null) throw new Error(`${code} leads nowhere`);
        const there = world(target);
        return { dx: there.x - here.x, dz: there.z - here.z };
      };
      expect(to('KeyJ').dx).toBeGreaterThan(0);
      expect(to('KeyJ').dz).toBeCloseTo(0);
      expect(to('KeyG').dx).toBeLessThan(0);
      expect(to('KeyG').dz).toBeCloseTo(0);
      // rows grow southwards: north is a smaller z
      expect(to('KeyY').dz).toBeLessThan(0);
      expect(to('KeyY').dx).toBeLessThan(0);
      expect(to('KeyU').dz).toBeLessThan(0);
      expect(to('KeyU').dx).toBeGreaterThan(0);
      expect(to('KeyB').dz).toBeGreaterThan(0);
      expect(to('KeyB').dx).toBeLessThan(0);
      expect(to('KeyN').dz).toBeGreaterThan(0);
      expect(to('KeyN').dx).toBeGreaterThan(0);
    }
  });

  it('follows the screen when the camera is turned: half a turn swaps every key with its opposite', () => {
    const hex = inner[0]!;
    const opposite: Record<string, string> = { KeyY: 'KeyN', KeyU: 'KeyB', KeyG: 'KeyJ', KeyJ: 'KeyG', KeyB: 'KeyU', KeyN: 'KeyY' };
    for (const key of STEP_KEYS) {
      expect(stepTarget(map, hex, key.code, Math.PI)).toBe(stepTarget(map, hex, opposite[key.code]!, 0));
      // a sixth of a turn moves every key on by one neighbour, and a whole turn changes nothing
      expect(stepTarget(map, hex, key.code, 2 * Math.PI)).toBe(stepTarget(map, hex, key.code, 0));
    }
    const turned = STEP_KEYS.map((key) => stepTarget(map, hex, key.code, Math.PI / 3));
    expect(new Set(turned).size).toBe(6);
    expect(turned).not.toEqual(STEP_KEYS.map((key) => stepTarget(map, hex, key.code, 0)));
  });

  it('leads nowhere off the map and for any other key', () => {
    const corner = hexIndex(0, 0, map.width);
    expect(stepTarget(map, corner, 'KeyG', 0)).toBeNull();
    expect(stepTarget(map, corner, 'KeyY', 0)).toBeNull();
    expect(stepTarget(map, corner, 'KeyJ', 0)).toBe(hexIndex(1, 0, map.width));
    expect(stepTarget(map, inner[0]!, 'KeyQ', 0)).toBeNull();
    expect(stepTarget(map, inner[0]!, 'Enter', 0)).toBeNull();
  });
});
