/**
 * Rules that only the committed map in `public/data/` can prove: the prices
 * of the deal list for every nation's specialty, the ports the map gives
 * each nation, and the off-map ports its cities reach.
 */

import { describe, expect, it } from 'vitest';
import { cloneState, createCtx } from '../src/core/context.ts';
import { DEAL } from '../src/core/data.ts';
import { acceptsDeal, dealPriceFrom } from '../src/core/diplomacy.ts';
import { createGame } from '../src/core/game.ts';
import { KITS, KIT_NATIONS } from '../src/core/kits.ts';
import { dealOptions } from '../src/core/query.ts';
import { edit } from '../src/core/testUtil.ts';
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
