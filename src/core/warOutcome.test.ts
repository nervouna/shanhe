import { describe, expect, it } from 'vitest';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { applyAction, createGame, hashState, spectate } from './game.ts';
import type { GameEvent, GameState } from './game.ts';
import { warOutcome } from './query.ts';
import { edit, withAgreement } from './testUtil.ts';

const map = createFixtureMap();
const JIA = 0;
const YI = 1;
const BING = 2;
const DING = 3;
const base = edit(createGame(map, { seed: 3, player: 'jia' }), (draft) => {
  draft.turn = 40;
});

/** What a real declaration of war ends and whom it brings in, read from its events. */
function declared(state: GameState, by: number, on: number): { ended: string[]; joined: string[]; events: GameEvent[] } {
  const result = applyAction(state, { type: 'declareWar', polity: by, target: on });
  if (!result.ok) throw new Error(`declareWar refused: ${result.reason}`);
  const ended: string[] = [];
  const joined: string[] = [];
  for (const event of result.events) {
    if (event.type === 'agreementEnded') ended.push(`${event.agreement}:${event.a}:${event.b}`);
    if (event.type === 'dealEnded') ended.push(`deal:${event.seller}:${event.buyer}:${event.resource}`);
    if (event.type === 'routeEnded') ended.push(`route:${event.route}`);
    if (event.type === 'warJoined') joined.push(`${event.polity}:${event.against}:${event.with}`);
  }
  return { ended, joined, events: result.events };
}

function named(state: GameState, by: number, on: number): { ended: string[]; joined: string[] } {
  const outcome = warOutcome(state, by, on);
  if (outcome === null) throw new Error('warOutcome refused');
  return {
    ended: [
      ...outcome.agreements.map((entry) => `${entry.kind}:${entry.a}:${entry.b}`),
      ...outcome.deals.map((deal) => `deal:${deal.seller}:${deal.buyer}:${deal.resource}`),
      ...outcome.routes.map((route) => `route:${route.id}`),
    ],
    joined: outcome.joins.map((join) => `${join.polity}:${join.against}:${join.with}`),
  };
}

describe('warOutcome', () => {
  it('names nothing where a war would end nothing', () => {
    expect(warOutcome(base, JIA, YI)).toEqual({ agreements: [], deals: [], routes: [], joins: [] });
  });

  it('names the agreements, the deals and the trade routes the rules end, and nothing else', () => {
    const resource = map.resources[0]!.id;
    let state = withAgreement(withAgreement(base, 'tradePact', JIA, YI), 'openBorders', JIA, YI);
    // an agreement with somebody else stands
    state = withAgreement(state, 'tradePact', JIA, BING);
    state = edit(state, (draft) => {
      draft.deals.push({ id: draft.nextId++, seller: YI, buyer: JIA, resource, goldPerTurn: 3, since: draft.turn, until: draft.turn + 20 });
      draft.deals.push({ id: draft.nextId++, seller: BING, buyer: JIA, resource, goldPerTurn: 3, since: draft.turn, until: draft.turn + 20 });
      draft.routes.push({
        id: draft.nextId++,
        owner: JIA,
        from: map.polities[JIA]!.capitalZone,
        toCity: map.polities[YI]!.capitalZone,
        toPort: -1,
        sea: false,
        path: [],
        income: 2,
        pillagedUntil: 0,
      });
    });
    const outcome = warOutcome(state, JIA, YI);
    expect(outcome?.agreements).toEqual([
      { kind: 'tradePact', a: JIA, b: YI },
      { kind: 'openBorders', a: JIA, b: YI },
    ]);
    expect(outcome?.deals).toEqual([{ seller: YI, buyer: JIA, resource }]);
    expect(outcome?.routes.map((route) => [route.owner, route.toCity])).toEqual([[JIA, map.polities[YI]!.capitalZone]]);
    // exactly what the declaration itself then ends
    const real = declared(state, JIA, YI);
    expect(named(state, JIA, YI)).toEqual({ ended: real.ended, joined: real.joined });
    expect(real.ended).toHaveLength(4);
  });

  it('names who joins: the vassals of both sides and the allies of the attacked', () => {
    let state = withAgreement(base, 'vassalage', YI, BING);
    state = withAgreement(state, 'alliance', YI, DING);
    // the player trades with the vassal it would also be at war with
    state = withAgreement(state, 'tradePact', JIA, BING);
    const outcome = warOutcome(state, JIA, YI);
    expect(outcome?.joins.map((join) => join.polity).sort()).toEqual([BING, DING]);
    expect(outcome?.agreements).toEqual([{ kind: 'tradePact', a: JIA, b: BING }]);
    const real = declared(state, JIA, YI);
    expect(named(state, JIA, YI)).toEqual({ ended: real.ended, joined: real.joined });
  });

  it('is null where the rules refuse the declaration, and changes nothing', () => {
    const allied = withAgreement(base, 'alliance', JIA, YI);
    expect(warOutcome(allied, JIA, YI)).toBeNull();
    expect(warOutcome(base, JIA, JIA)).toBeNull();
    const before = hashState(base);
    warOutcome(withAgreement(base, 'tradePact', JIA, YI), JIA, YI);
    warOutcome(base, JIA, YI);
    expect(hashState(base)).toBe(before);
  });
});

describe('spectate', () => {
  it('gives the same game with nobody playing', () => {
    const watched = spectate(base);
    expect(watched.player).toBe(-1);
    expect(watched.turn).toBe(base.turn);
    expect(watched.polities).toBe(base.polities);
    expect(spectate(watched)).toBe(watched);
  });
});
