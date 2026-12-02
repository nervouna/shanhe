import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE, DIPLOMACY, FAVOUR } from '../core/data.ts';
import { applyAction, createGame } from '../core/game.ts';
import type { GameState, Offer } from '../core/game.ts';
import { favourStanding } from '../core/query.ts';
import { edit, learn, withAgreement } from '../core/testUtil.ts';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { setLanguage } from '../shared/i18n.ts';
import {
  agreementsBetween,
  causeText,
  controlReasonText,
  dealsBetween,
  diplomaticControls,
  favourRows,
  offerText,
  offersFrom,
  panelControls,
  peaceRow,
  proposalText,
  standingWith,
} from './diplomacy.ts';
import type { DiplomaticControl } from './diplomacy.ts';

const map = createFixtureMap();
const JIA = 0;
const nation = (id: string): number => map.polities.findIndex((polity) => polity.id === id);
const YI = nation('yi');
const DING = nation('ding');
const cityState = map.polities.findIndex((polity) => polity.kind === 'cityState');
const wasteland = map.polities.findIndex((polity) => polity.kind === 'wastelandRegion');

const base = createGame(map, { seed: 3, player: 'jia' });

function ids(state: GameState, other: number): string[] {
  return diplomaticControls(state, JIA, other).map((control) => control.id);
}

function control(state: GameState, other: number, id: string): DiplomaticControl {
  const found = diplomaticControls(state, JIA, other).find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no control ${id}`);
  return found;
}

function withFavour(state: GameState, other: number, favour: number): GameState {
  return edit(state, (draft) => {
    draft.favour[`${Math.min(JIA, other)}:${Math.max(JIA, other)}`] = favour;
  });
}

afterEach(() => {
  setLanguage('zh');
});

describe('diplomaticControls', () => {
  it('offers a nation at peace war, every agreement and the gifts', () => {
    expect(ids(base, YI)).toEqual([
      'declareWar',
      'propose:tradePact',
      'propose:openBorders',
      'propose:alliance',
      'propose:vassalage',
      'gift:20',
      'gift:100',
    ]);
  });

  it('gives each control the action the rules accept or the reason they refuse it', () => {
    const friendly = withFavour(edit(base, (draft) => {
      draft.polities[JIA]!.gold = 500;
    }), YI, 80);
    for (const entry of diplomaticControls(friendly, JIA, YI)) {
      const result = applyAction(friendly, entry.action);
      expect(result.ok ? null : result.reason, entry.id).toBe(entry.reason);
    }
    expect(control(friendly, YI, 'propose:alliance').reason).toBeNull();
    expect(control(friendly, YI, 'gift:100').reason).toBeNull();
    // without favour the other side would say no, and without gold there is nothing to give
    expect(control(base, YI, 'propose:alliance').reason).toBe('refused');
    expect(control(base, YI, 'gift:100').reason).toBe('notEnoughGold');
  });

  it('offers only peace at war', () => {
    const war = applyAction(base, { type: 'declareWar', polity: JIA, target: YI }).state;
    expect(ids(war, YI)).toEqual(['makePeace']);
    expect(control(war, YI, 'makePeace').reason).toBe('warTooYoung');
  });

  it('swaps a proposal for a cancellation once the agreement is in force', () => {
    const signed = edit(base, (draft) => {
      draft.agreements.push({ kind: 'tradePact', a: JIA, b: YI, since: 1, until: 30 });
    });
    expect(ids(signed, YI)).toContain('cancel:tradePact');
    expect(ids(signed, YI)).not.toContain('propose:tradePact');
    expect(control(signed, YI, 'cancel:tradePact').reason).toBe('agreementTooYoung');
    const later = edit(signed, (draft) => {
      draft.turn = 1 + DIPLOMACY.minTurns;
    });
    expect(control(later, YI, 'cancel:tradePact').reason).toBeNull();
  });

  it('lets an overlord release its vassal, and gives a vassal no control over its vassalage', () => {
    const overlord = edit(base, (draft) => {
      draft.agreements.push({ kind: 'vassalage', a: JIA, b: YI, since: 1, until: 0 });
      draft.polities[YI]!.overlord = JIA;
    });
    expect(control(overlord, YI, 'cancel:vassalage').reason).toBeNull();
    const vassal = edit(base, (draft) => {
      draft.agreements.push({ kind: 'vassalage', a: YI, b: JIA, since: 1, until: 0 });
      draft.polities[JIA]!.overlord = YI;
    });
    expect(ids(vassal, YI).filter((id) => id.endsWith('vassalage'))).toEqual([]);
    expect(control(vassal, YI, 'declareWar').reason).toBe('vassal');
  });

  it('lists the resource deals both ways and the cancellation of one in force', () => {
    // Jia has horses and Ding has none
    const horsed = learn(base, 'all', ['husbandry']);
    expect(ids(horsed, DING)).toContain('deal:sell:horses');
    const sell = control(horsed, DING, 'deal:sell:horses');
    expect(sell).toMatchObject({ kind: 'deal', buying: false, resource: 'horses' });
    expect(sell.action).toMatchObject({ type: 'proposeDeal', seller: JIA, target: DING });
    const dealt = edit(horsed, (draft) => {
      draft.deals.push({ id: 5, seller: JIA, buyer: DING, resource: 'horses', goldPerTurn: 4, since: 1, until: 20 });
    });
    expect(ids(dealt, DING)).toContain('cancelDeal:5');
    expect(ids(dealt, DING)).not.toContain('deal:sell:horses');
    expect(control(dealt, DING, 'cancelDeal:5').reason).toBeNull();
    expect(dealsBetween(dealt, DING, JIA)).toHaveLength(1);
    expect(dealsBetween(dealt, YI, JIA)).toEqual([]);
  });

  it('offers a city-state war and gifts, and nothing to wasteland, to oneself or in observer mode', () => {
    expect(ids(base, cityState)).toEqual(['declareWar', 'gift:20', 'gift:100']);
    expect(ids(base, wasteland)).toEqual([]);
    expect(ids(base, JIA)).toEqual([]);
    expect(diplomaticControls(createGame(map), -1, YI)).toEqual([]);
  });
});

describe('controlReasonText', () => {
  it('is null for a control the rules accept', () => {
    expect(controlReasonText(control(base, YI, 'declareWar'))).toBeNull();
  });

  it('says that the other side would decline a proposal, in both languages', () => {
    const alliance = control(base, YI, 'propose:alliance');
    expect(controlReasonText(alliance)).toBe('对方不会答应');
    setLanguage('en');
    expect(controlReasonText(alliance)).toBe('They would decline');
  });

  it('uses the rules\' own sentence for every other reason', () => {
    expect(controlReasonText(control(base, YI, 'gift:100'))).toBe('金钱不足');
    const war = applyAction(base, { type: 'declareWar', polity: JIA, target: YI }).state;
    setLanguage('en');
    expect(controlReasonText(control(war, YI, 'makePeace'))).toBe('The war is too young for peace');
    const old = edit(war, (draft) => {
      draft.turn = 30;
      draft.polities[YI]!.warWeariness = 0;
    });
    const peace = control(old, YI, 'makePeace');
    if (peace.reason === 'refused') expect(controlReasonText(peace)).toBe('They refuse peace');
  });
});

describe('standingWith and the lists between two polities', () => {
  it('names the strongest tie', () => {
    expect(standingWith(base, JIA, JIA)).toBe('self');
    expect(standingWith(base, JIA, YI)).toBe('peace');
    const pact = edit(base, (draft) => {
      draft.agreements.push({ kind: 'tradePact', a: JIA, b: YI, since: 1, until: 30 });
    });
    expect(standingWith(pact, JIA, YI)).toBe('friendly');
    expect(agreementsBetween(pact, YI, JIA)).toHaveLength(1);
    const allied = edit(pact, (draft) => {
      draft.agreements.push({ kind: 'alliance', a: JIA, b: YI, since: 1, until: 0 });
    });
    expect(standingWith(allied, JIA, YI)).toBe('alliance');
    const vassal = edit(base, (draft) => {
      draft.agreements.push({ kind: 'vassalage', a: JIA, b: YI, since: 1, until: 0 });
      draft.polities[YI]!.overlord = JIA;
    });
    expect(standingWith(vassal, JIA, YI)).toBe('vassal');
    expect(standingWith(vassal, YI, JIA)).toBe('overlord');
    const war = applyAction(base, { type: 'declareWar', polity: JIA, target: YI }).state;
    expect(standingWith(war, JIA, YI)).toBe('war');
    const truce = edit(base, (draft) => {
      draft.agreements.push({ kind: 'truce', a: JIA, b: YI, since: 1, until: 10 });
    });
    expect(standingWith(truce, JIA, YI)).toBe('truce');
  });

  it('finds the offers of one polity to the player', () => {
    const offered = edit(base, (draft) => {
      draft.offers.push({ id: 3, type: 'agreement', from: YI, to: JIA, turn: 1, agreement: 'openBorders' });
      draft.offers.push({ id: 4, type: 'agreement', from: DING, to: JIA, turn: 1, agreement: 'tradePact' });
    });
    expect(offersFrom(offered, YI).map((offer) => offer.id)).toEqual([3]);
    expect(offersFrom(base, YI)).toEqual([]);
  });

  it('words every proposal as a sentence in its notification and as a row in the panel, in both languages', () => {
    const offers: Offer[] = [
      { id: 1, type: 'deal', from: YI, to: JIA, turn: 1, seller: YI, resource: 'horses', goldPerTurn: 4 },
      { id: 2, type: 'deal', from: YI, to: JIA, turn: 1, seller: JIA, resource: 'horses', goldPerTurn: 4 },
      { id: 3, type: 'agreement', from: YI, to: JIA, turn: 1, agreement: 'tradePact' },
      { id: 4, type: 'agreement', from: YI, to: JIA, turn: 1, agreement: 'openBorders' },
      { id: 5, type: 'agreement', from: YI, to: JIA, turn: 1, agreement: 'alliance' },
      { id: 6, type: 'agreement', from: YI, to: JIA, turn: 1, agreement: 'vassalage' },
    ];
    expect(offers.map((offer) => proposalText(map, offer))).toEqual([
      '乙国愿向你出售马，每回合 4 金',
      '乙国想买你的马，每回合付 4 金',
      '乙国提议订立通商条约',
      '乙国提议互相开放边界',
      '乙国提议结为同盟',
      '乙国要求你称藩',
    ]);
    expect(offers.map((offer) => offerText(map, offer))).toEqual([
      '出售马，每回合 4 金',
      '求购马，每回合付 4 金',
      '通商条约',
      '开放边界',
      '同盟',
      '要求你称藩',
    ]);
    setLanguage('en');
    expect(offers.map((offer) => proposalText(map, offer))).toEqual([
      'Yi offers to sell you Horses for 4 gold a turn',
      'Yi offers to buy your Horses for 4 gold a turn',
      'Yi proposes a trade pact',
      'Yi proposes open borders',
      'Yi proposes an alliance',
      'Yi asks you to become its vassal',
    ]);
    expect(offers.map((offer) => offerText(map, offer))).toEqual([
      'Offers to sell you Horses for 4 gold a turn',
      'Offers to buy your Horses for 4 gold a turn',
      'Trade pact',
      'Open borders',
      'Alliance',
      'Asks you to become its vassal',
    ]);
  });
});

describe('the causes of favour', () => {
  const BING = nation('bing');
  /** All four nations are in the race, late in the game, and Jia has earned three times what the others have. */
  const runaway = edit(createGame(map, { seed: 2, player: 'yi', majors: ['jia', 'yi', 'bing', 'ding'] }), (draft) => {
    draft.turn = BALANCE.fullTurn + 10;
    for (const polity of [JIA, YI, BING, DING]) draft.polities[polity]!.grossIncome = 1000;
    draft.polities[JIA]!.grossIncome = 3000;
  });
  const sum = (state: GameState, a: number, b: number): number =>
    favourRows(favourStanding(state, a, b)!).reduce((total, row) => total + row.value, 0);

  afterEach(() => {
    setLanguage('zh');
  });

  it('add up to the favour shown for a pair with a feared leader', () => {
    const standing = favourStanding(runaway, YI, JIA)!;
    const rows = favourRows(standing);
    expect(rows).toContainEqual({ cause: 'leader', value: -BALANCE.maxFear, polity: JIA });
    expect(sum(runaway, YI, JIA)).toBe(standing.target);
    // the standing terms alone do not: that is what the panel used to show
    expect(standing.terms.reduce((total, term) => total + term.value, 0)).toBe(standing.target + BALANCE.maxFear);
    // with an alliance, a trade pact and a war between them as well
    const tied = edit(withAgreement(withAgreement(runaway, 'alliance', YI, JIA), 'tradePact', YI, JIA), (draft) => {
      draft.relations[`${Math.min(YI, BING)}:${Math.max(YI, BING)}`] = { a: Math.min(YI, BING), b: Math.max(YI, BING), atWar: true, since: 5, offerA: 0, offerB: 0 };
    });
    for (const other of [JIA, BING, DING]) {
      const target = favourStanding(tied, YI, other)!.target;
      expect(Math.abs(target)).toBeLessThan(FAVOUR.max);
      expect(sum(tied, YI, other)).toBe(target);
    }
  });

  it('add up for two nations that stand against the same leader, and name it', () => {
    const standing = favourStanding(runaway, YI, BING)!;
    const rows = favourRows(standing);
    const threat = rows.find((row) => row.cause === 'commonThreat');
    expect(threat).toEqual({ cause: 'commonThreat', value: BALANCE.commonThreat, polity: JIA });
    expect(sum(runaway, YI, BING)).toBe(standing.target);
    expect(causeText(map, threat!)).toBe(`共同的威胁：${map.polities[JIA]!.nameZh}`);
    const leader = favourRows(favourStanding(runaway, YI, JIA)!).find((row) => row.cause === 'leader')!;
    expect(causeText(map, leader)).toBe(`领先遭忌：${map.polities[JIA]!.nameZh}`);
    setLanguage('en');
    expect(causeText(map, threat!)).toBe(`A common threat: ${map.polities[JIA]!.nameEn}`);
    expect(causeText(map, leader)).toBe(`Feared as the leader: ${map.polities[JIA]!.nameEn}`);
    expect(causeText(map, { cause: 'border', value: -5, polity: -1 })).toBe('Shared border');
    expect(causeText(map, { cause: 'alliance', value: 30, polity: -1 })).toBe('Alliance');
  });

  it('lists nothing of the balance of power while nobody is ahead', () => {
    const level = edit(runaway, (draft) => {
      draft.polities[JIA]!.grossIncome = 1000;
    });
    const standing = favourStanding(level, YI, JIA)!;
    expect(favourRows(standing).map((row) => row.cause)).toEqual(standing.terms.map((term) => term.cause));
    expect(sum(level, YI, JIA)).toBe(standing.target);
  });
});

describe('the peace offer in the panel', () => {
  /** Yi has been at war with the player for twelve turns and offered peace during the last one. */
  const offered = edit(base, (draft) => {
    draft.turn = 14;
    draft.relations[`${JIA}:${YI}`] = { a: JIA, b: YI, atWar: true, since: 2, offerA: 0, offerB: 13 };
  });
  const shown = (state: GameState, declined?: Set<number>): string[] => panelControls(state, JIA, YI, declined).map((entry) => entry.id);

  it('is one row with the action the rules take, and no second peace button while it waits', () => {
    const row = peaceRow(offered, JIA, YI);
    expect(row).toMatchObject({ action: { type: 'makePeace', polity: JIA, target: YI }, reason: null, vassal: false });
    expect(applyAction(offered, row!.action).ok).toBe(true);
    // the controls are those of a war without the peace button: the row is the one place that makes peace
    expect(ids(offered, YI)).toEqual(['makePeace']);
    expect(shown(offered)).toEqual([]);
  });

  it('leaves the panel once it is declined, and the peace button is back', () => {
    const declined = new Set([YI]);
    expect(peaceRow(offered, JIA, YI, declined)).toBeNull();
    expect(shown(offered, declined)).toEqual(['makePeace']);
    // declining one polity's offer leaves another's alone
    expect(peaceRow(offered, JIA, YI, new Set([DING]))).not.toBeNull();
  });

  it('is not there without an offer, for an offer that has lapsed, or towards somebody who offered nothing', () => {
    expect(peaceRow(base, JIA, YI)).toBeNull();
    expect(shown(base)).toEqual(ids(base, YI));
    const stale = edit(offered, (draft) => {
      draft.turn = 16;
    });
    expect(peaceRow(stale, JIA, YI)).toBeNull();
    expect(shown(stale)).toEqual(['makePeace']);
    expect(peaceRow(offered, JIA, DING)).toBeNull();
    expect(panelControls(offered, JIA, DING).map((entry) => entry.id)).toEqual(ids(offered, DING));
  });
});
