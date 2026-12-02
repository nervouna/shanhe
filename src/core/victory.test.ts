/**
 * Who is declared the winner: dead heats are settled on what the nations
 * have achieved, never on their place in the list of polities, and a vassal
 * wins nothing while it is one.
 */

import { describe, expect, it } from 'vitest';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { checkItem } from './cities.ts';
import { cloneState, createCtx } from './context.ts';
import { PROJECT, conquestTarget } from './data.ts';
import { createGame, endTurn } from './game.ts';
import { victoryBarred, victoryContenders, victoryStandings } from './query.ts';
import { pursuesScience } from './tech.ts';
import { edit, learn, put, withAgreement } from './testUtil.ts';
import { breakTie, mayWin, victoryResult } from './turn.ts';
import { NO_POLITY } from './types.ts';
import type { GameResult, GameState, MutableGameState } from './types.ts';

const map = createFixtureMap();
const JIA = 0;
const YI = 1;
const BING = 2;
const DING = 3;
const STAGES = PROJECT.stages.length;

/** The four nations of the fixture are the majors; nobody plays. */
const base = createGame(map, { seed: 11 });

/** The result the rules would declare for the state as it stands. */
function resultOf(state: GameState): GameResult | null {
  return victoryResult(createCtx(cloneState(state)));
}

function finishProject(draft: MutableGameState, ...polities: number[]): void {
  for (const polity of polities) draft.polities[polity]!.projectStage = STAGES;
}

describe('dead heats', () => {
  it('give the Science victory to the nation with more science, whatever its place in the list', () => {
    const level = edit(base, (draft) => finishProject(draft, JIA, YI, BING));
    const yiAhead = edit(level, (draft) => {
      draft.polities[JIA]!.science = 900;
      draft.polities[YI]!.science = 1200;
      draft.polities[BING]!.science = 1100;
    });
    expect(resultOf(yiAhead)).toEqual({ kind: 'science', winner: YI, turn: 1 });
    const bingAhead = edit(yiAhead, (draft) => {
      draft.polities[BING]!.science = 1300;
    });
    expect(resultOf(bingAhead)).toEqual({ kind: 'science', winner: BING, turn: 1 });
    // The same through a whole turn: the stages stand and the turn's own science is added to each.
    const played = endTurn(edit(yiAhead, (draft) => {
      draft.polities[YI]!.science = 100_000;
    })).state;
    expect(played.result).toMatchObject({ kind: 'science', winner: YI });
  });

  it('settle level science on culture, then on income', () => {
    const level = edit(base, (draft) => {
      finishProject(draft, JIA, YI, BING);
      for (const polity of [JIA, YI, BING]) {
        draft.polities[polity]!.science = 1000;
        draft.polities[polity]!.culture = 300;
        draft.polities[polity]!.grossIncome = 500;
      }
    });
    const cultured = edit(level, (draft) => {
      draft.polities[BING]!.culture = 301;
    });
    expect(resultOf(cultured)?.winner).toBe(BING);
    const rich = edit(level, (draft) => {
      draft.polities[YI]!.grossIncome = 501;
    });
    expect(resultOf(rich)?.winner).toBe(YI);
    // Culture comes before income.
    const both = edit(cultured, (draft) => {
      draft.polities[YI]!.grossIncome = 9999;
    });
    expect(resultOf(both)?.winner).toBe(BING);
  });

  it('leave a perfect tie to the dice of the game, not to the list of polities', () => {
    const winners = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const level = edit(createGame(map, { seed }), (draft) => {
        finishProject(draft, JIA, YI, BING);
        for (const polity of [JIA, YI, BING]) {
          draft.polities[polity]!.science = 1000;
          draft.polities[polity]!.culture = 300;
          draft.polities[polity]!.grossIncome = 500;
        }
      });
      const first = resultOf(level);
      // The same state gives the same winner.
      expect(resultOf(level)).toEqual(first);
      expect([JIA, YI, BING]).toContain(first!.winner);
      winners.add(first!.winner);
    }
    expect([...winners].sort()).toEqual([JIA, YI, BING]);
  });

  it('give the Economic victory on level income to more science, then more culture', () => {
    const last = edit(createGame(map, { seed: 11, turns: 1 }), (draft) => {
      for (const polity of [JIA, YI, BING, DING]) {
        draft.polities[polity]!.grossIncome = 700;
        draft.polities[polity]!.science = 50;
        draft.polities[polity]!.culture = 20;
      }
    });
    const learned = edit(last, (draft) => {
      draft.polities[DING]!.science = 51;
    });
    expect(resultOf(learned)).toEqual({ kind: 'economic', winner: DING, turn: 1 });
    const cultured = edit(last, (draft) => {
      draft.polities[BING]!.culture = 21;
    });
    expect(resultOf(cultured)).toEqual({ kind: 'economic', winner: BING, turn: 1 });
    // More income wins outright.
    const rich = edit(learned, (draft) => {
      draft.polities[YI]!.grossIncome = 701;
    });
    expect(resultOf(rich)).toEqual({ kind: 'economic', winner: YI, turn: 1 });
  });

  it('give a Conquest reached by two in the same turn to more capitals, then to the stronger army', () => {
    // Four majors: two capitals are needed. Jia holds its own and Ding's, Yi its own and Bing's.
    expect(conquestTarget(base.majors.length)).toBe(2);
    const split = edit(base, (draft) => {
      const give = (from: number, to: number): void => {
        const zone = map.polities[from]!.capitalZone;
        draft.cities[zone]!.owner = to;
        draft.zoneOwner[zone] = to;
      };
      give(DING, JIA);
      give(BING, YI);
      for (const unit of draft.units) if (unit.owner === DING || unit.owner === BING) unit.owner = NO_POLITY;
    });
    const site = (polity: number): number => map.zones[map.polities[polity]!.capitalZone]!.siteHex;
    const yiArmed = edit(split, (draft) => {
      put(draft, 'warrior', YI, site(BING) + 1);
      put(draft, 'warrior', YI, site(BING) + 2);
    });
    expect(resultOf(yiArmed)).toEqual({ kind: 'conquest', winner: YI, turn: 1 });
    const jiaArmed = edit(split, (draft) => {
      put(draft, 'warrior', JIA, site(DING) + 1);
      put(draft, 'warrior', JIA, site(DING) + 2);
    });
    expect(resultOf(jiaArmed)).toEqual({ kind: 'conquest', winner: JIA, turn: 1 });
    // Conquest is looked at before the project.
    const both = edit(yiArmed, (draft) => finishProject(draft, JIA));
    expect(resultOf(both)?.kind).toBe('conquest');
  });

  it('take the measures in order, each only among those still level', () => {
    const ctx = createCtx(cloneState(base));
    const values: Record<number, number[]> = { [JIA]: [5, 1, 9], [YI]: [5, 2, 0], [BING]: [4, 9, 9], [DING]: [5, 2, 1] };
    const measure = (index: number) => (polity: number): number => values[polity]![index]!;
    expect(breakTie(ctx, [JIA, YI, BING, DING], [measure(0), measure(1), measure(2)])).toBe(DING);
    expect(breakTie(ctx, [JIA, YI, BING], [measure(0), measure(1), measure(2)])).toBe(YI);
    expect(breakTie(ctx, [BING], [])).toBe(BING);
  });
});

describe('a vassal', () => {
  /**
   * Jia, Bing and Ding are the majors. Jia has finished the project; in
   * `held` it is the vassal of Yi, which is no major, so that the capital
   * of its vassal does not hand Yi a Conquest on this small map.
   */
  const three = createGame(map, { seed: 11, majors: ['jia', 'bing', 'ding'] });
  const done = edit(three, (draft) => finishProject(draft, JIA));
  const held = withAgreement(done, 'vassalage', YI, JIA);

  it('is not declared the winner of the Science victory, and its overlord is not credited', () => {
    expect(resultOf(done)).toEqual({ kind: 'science', winner: JIA, turn: 1 });
    expect(resultOf(held)).toBeNull();
    const next = endTurn(held).state;
    expect(next.result).toBeNull();
    expect(next.turn).toBe(2);
    // The stages stand.
    expect(next.polities[JIA]!.projectStage).toBe(STAGES);
    expect(next.polities[YI]!.projectStage).toBe(0);
  });

  it('wins with the project it has finished in the turn in which it is free again', () => {
    const freed = edit(endTurn(held).state, (draft) => {
      draft.polities[JIA]!.overlord = NO_POLITY;
      draft.agreements = draft.agreements.filter((agreement) => agreement.kind !== 'vassalage');
    });
    expect(endTurn(freed).state.result).toMatchObject({ kind: 'science', winner: JIA, turn: 2 });
  });

  it('loses a dead heat to nobody: a free nation that finishes in the same turn wins alone', () => {
    const two = edit(held, (draft) => {
      finishProject(draft, BING);
      draft.polities[JIA]!.science = 99_999;
    });
    expect(resultOf(two)).toEqual({ kind: 'science', winner: BING, turn: 1 });
  });

  it('may go on building the project', () => {
    const state = learn(withAgreement(three, 'vassalage', YI, JIA), JIA, ['rocketry']);
    const ctx = createCtx(cloneState(state));
    const capital = ctx.state.cities[map.polities[JIA]!.capitalZone]!;
    expect(checkItem(ctx, capital, { kind: 'project', project: PROJECT.id })).toBeNull();
    // The AI of a vassal that has started the project goes on with it.
    const started = createCtx(cloneState(edit(state, (draft) => {
      draft.polities[JIA]!.projectStage = 1;
    })));
    expect(pursuesScience(started, JIA)).toBe(true);
  });

  it('is passed over for the Economic victory: the richest free nation wins', () => {
    const last = edit(createGame(map, { seed: 11, turns: 1, majors: ['jia', 'bing', 'ding'] }), (draft) => {
      draft.polities[JIA]!.grossIncome = 9000;
      draft.polities[YI]!.grossIncome = 100_000;
      draft.polities[BING]!.grossIncome = 800;
      draft.polities[DING]!.grossIncome = 700;
    });
    expect(resultOf(last)).toEqual({ kind: 'economic', winner: JIA, turn: 1 });
    const vassal = withAgreement(last, 'vassalage', YI, JIA);
    expect(resultOf(vassal)).toEqual({ kind: 'economic', winner: BING, turn: 1 });
    expect(endTurn(vassal).state.result).toMatchObject({ kind: 'economic', winner: BING });
  });

  it('is passed over for the Conquest victory, while its capitals count for its overlord', () => {
    const two = createGame(map, { seed: 3, majors: ['jia', 'bing'] });
    const holds = edit(two, (draft) => {
      const zone = map.polities[BING]!.capitalZone;
      draft.cities[zone]!.owner = JIA;
      draft.zoneOwner[zone] = JIA;
    });
    expect(resultOf(holds)).toEqual({ kind: 'conquest', winner: JIA, turn: 1 });
    // Jia, holding both capitals, is Yi's vassal: Yi is no major and cannot win, and Jia is barred.
    const barred = withAgreement(holds, 'vassalage', YI, JIA);
    expect(resultOf(barred)).toBeNull();
    // Under a major the capitals count for the overlord.
    const three = createGame(map, { seed: 3, majors: ['jia', 'bing', 'ding'] });
    const under = withAgreement(
      edit(three, (draft) => {
        const zone = map.polities[BING]!.capitalZone;
        draft.cities[zone]!.owner = JIA;
        draft.zoneOwner[zone] = JIA;
      }),
      'vassalage',
      DING,
      JIA,
    );
    expect(resultOf(under)).toEqual({ kind: 'conquest', winner: DING, turn: 1 });
  });

  it('is still listed among the contenders, marked as barred', () => {
    const ctx = createCtx(cloneState(held));
    expect(mayWin(ctx, JIA)).toBe(false);
    expect(mayWin(ctx, YI)).toBe(true);
    expect(victoryContenders(held)).toContain(JIA);
    expect(victoryStandings(held).rows.find((row) => row.polity === JIA)?.stages).toBe(STAGES);
    expect(victoryBarred(held, JIA)).toBe(true);
    expect(victoryBarred(held, YI)).toBe(false);
    expect(victoryBarred(done, JIA)).toBe(false);
  });

  it('leaves the count at the last turn to the free nations when every contender is a vassal', () => {
    const last = edit(createGame(map, { seed: 11, turns: 1, majors: ['jia'] }), (draft) => {
      draft.polities[JIA]!.grossIncome = 9000;
      draft.polities[YI]!.grossIncome = 50;
      draft.polities[BING]!.grossIncome = 70;
    });
    const vassal = withAgreement(last, 'vassalage', YI, JIA);
    const result = resultOf(vassal);
    expect(result?.kind).toBe('economic');
    expect(result?.winner).not.toBe(JIA);
  });
});
