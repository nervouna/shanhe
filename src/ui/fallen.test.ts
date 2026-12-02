import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE, DIPLOMACY } from '../core/data.ts';
import { applyAction, createGame, spectate } from '../core/game.ts';
import type { GameEvent, GameState } from '../core/game.ts';
import { victoryBarred } from '../core/query.ts';
import { around, edit, isPlainGround, put, withAgreement, withCity } from '../core/testUtil.ts';
import { createFixtureMap } from '../shared/fixtureMap.ts';
import { createSyntheticMap } from '../shared/syntheticMap.ts';
import { setLanguage } from '../shared/i18n.ts';
import { vassalTerms, warWarning } from './diplomacy.ts';
import { createHost, createInlineRunner } from './host.ts';
import type { HostChange } from './host.ts';
import { noteDrafts } from './notes.ts';
import { exportSave, importSave } from './saves.ts';
import { sightOf } from './sight.ts';

const map = createFixtureMap();
const JIA = 0;
const YI = 1;
const BING = 2;
const WUCHENG = map.polities.findIndex((polity) => polity.kind === 'cityState');
const firstSeat = map.polities[JIA]!.capitalZone;
/** Jia's second zone: where its last city stands in these games. */
const capital = map.zones.findIndex((zone, index) => zone.id.startsWith('jia') && index !== firstSeat);
const site = map.zones[capital]!.siteHex;

afterEach(() => {
  setLanguage('zh');
});

/**
 * Jia at war with Yi, without an army, its last city about to fall to three
 * of Yi's warriors at its gates. The city is not the capital Jia began with,
 * which the city-state holds: on this small map a nation that takes a second
 * first capital has won by conquest, and the game would be over for everybody.
 */
function doomed(): GameState {
  return edit(withCity(createGame(map, { seed: 1, player: 'jia' }), capital, JIA), (draft) => {
    draft.turn = 20;
    draft.cities[firstSeat]!.owner = WUCHENG;
    draft.zoneOwner[firstSeat] = WUCHENG;
    draft.polities[JIA]!.capital = capital;
    draft.relations[`${JIA}:${YI}`] = { a: JIA, b: YI, atWar: true, since: 5, offerA: 0, offerB: 0 };
    for (const unit of draft.units.filter((entry) => entry.owner === JIA)) draft.units.splice(draft.units.indexOf(unit), 1);
    draft.cities[capital]!.hp = 1;
    const spots = around(map, site).filter((hex) => isPlainGround(map, hex) && !draft.units.some((unit) => unit.hex === hex));
    for (const hex of spots.slice(0, 3)) put(draft, 'warrior', YI, hex, { moves: 2 });
  });
}

describe('a player whose nation is annexed', () => {
  it('has no turn to end any more: the host stops there, with the event that says who took it', async () => {
    const host = createHost(map, createInlineRunner());
    host.resume(doomed());
    expect(host.fallen).toBe(false);
    const events: GameEvent[] = [];
    host.subscribe((change: HostChange) => {
      if (change.kind === 'turn') events.push(...change.events);
    });
    // asked for ten turns, it plays the one in which the nation falls
    const report = await host.runTurns(10);
    expect(report.turns).toBe(1);
    expect(report.result).toBeNull();
    expect(host.state.polities[JIA]!.alive).toBe(false);
    expect(host.fallen).toBe(true);
    expect(events.filter((event) => event.type === 'polityAnnexed')).toEqual([{ type: 'polityAnnexed', polity: JIA, by: YI }]);
    // nothing is left to do or to wait for
    expect(await host.endTurn()).toBe(false);
    expect((await host.runTurns(5)).turns).toBe(0);
    expect(host.pending()).toEqual([]);
    expect(host.act({ type: 'setResearch', polity: JIA, tech: 'farming' }).ok).toBe(false);
  });

  it('can keep watching: the same game goes on with nobody playing, and its save is read back', async () => {
    const host = createHost(map, createInlineRunner());
    host.resume(doomed());
    await host.runTurns(1);
    const turn = host.state.turn;
    const changes: string[] = [];
    host.subscribe((change) => changes.push(change.kind));
    host.watch();
    expect(changes).toEqual(['started']);
    expect(host.state.player).toBe(-1);
    expect(host.fallen).toBe(false);
    expect(host.playing).toBe(true);
    expect(host.state.turn).toBe(turn);
    expect((await host.runTurns(3)).turns).toBe(3);
    expect(host.state.turn).toBe(turn + 3);
    // the autosave of a watched game is an observer's game
    const back = importSave(exportSave(host.state), map);
    expect(back.ok && back.state.player).toBe(-1);
  });

  it('is found again in its save: Continue leads to the same choice', () => {
    const host = createHost(map, createInlineRunner());
    const fallen = edit(doomed(), (draft) => {
      draft.polities[JIA]!.alive = false;
      draft.polities[JIA]!.capital = -1;
      draft.cities[capital]!.owner = YI;
      for (const unit of draft.units.filter((entry) => entry.owner === YI)) draft.units.splice(draft.units.indexOf(unit), 1);
      draft.zoneOwner.forEach((owner, zone) => {
        if (owner === JIA) draft.zoneOwner[zone] = YI;
      });
    });
    const saved = importSave(exportSave(fallen), map);
    if (!saved.ok) throw new Error(saved.error);
    host.resume(saved.state);
    expect(host.fallen).toBe(true);
    // a game that has a result is over for everybody: that is the ordinary end screen
    host.resume({ ...saved.state, result: { winner: YI, kind: 'conquest', turn: saved.state.turn } });
    expect(host.fallen).toBe(false);
  });

  it('keeps no seen hexes of a nation that kept them only as the player', () => {
    // the fixture's nations are all major: a map with more nations than majors has the other kind
    const large = createSyntheticMap();
    const majors = createGame(large).majors;
    const minor = large.polities.findIndex((polity, index) => polity.kind === 'nation' && !majors.includes(index));
    expect(minor).toBeGreaterThanOrEqual(0);
    const state = createGame(large, { seed: 1, player: large.polities[minor]!.id });
    expect(state.explored[minor]).not.toBe('');
    // only the majors and the player keep what they saw: a save that says otherwise is refused
    expect(importSave(exportSave({ ...state, player: -1 }), large).ok).toBe(false);
    const watched = spectate(state);
    expect(watched.explored[minor]).toBe('');
    expect(watched.explored[majors[0]!]).toBe(state.explored[majors[0]!]);
    expect(importSave(exportSave(watched), large).ok).toBe(true);
  });
});

describe('the player as a vassal', () => {
  const free = createGame(map, { seed: 1, player: 'jia' });
  const vassal = withAgreement(free, 'vassalage', YI, JIA);

  it('is told that a vassal cannot win and how the tie ends, with the rules\' numbers', () => {
    expect(vassalTerms(free, JIA)).toBeNull();
    const terms = vassalTerms(vassal, JIA);
    expect(terms?.overlord).toBe(YI);
    expect(victoryBarred(vassal, JIA)).toBe(true);
    const overlord = map.polities[YI]!.nameZh;
    expect(terms?.cannotWin).toContain(overlord);
    expect(terms?.cannotWin).toContain('不能获胜');
    expect(terms?.ends).toContain(`满 ${DIPLOMACY.minTurns} 回合`);
    expect(terms?.ends).toContain(`不高于 −${Math.abs(BALANCE.vassalLeavesFavour)}`);
    expect(terms?.ends).toContain(`${BALANCE.vassalAweRatio} 倍`);
    setLanguage('en');
    const english = vassalTerms(vassal, JIA);
    expect(english?.cannotWin).toBe(`You are a vassal of ${map.polities[YI]!.nameEn}: a vassal cannot win.`);
    expect(english?.ends).toContain(`the ${DIPLOMACY.minTurns}-turn minimum`);
    expect(english?.ends).toContain(`${BALANCE.vassalAweRatio} times`);
  });

  it('gets that as the notification when it becomes one, and other vassalages stay one line', () => {
    const offered = edit(free, (draft) => {
      draft.offers.push({ id: draft.nextId++, type: 'agreement', from: YI, to: JIA, turn: draft.turn, agreement: 'vassalage' });
    });
    const result = applyAction(offered, { type: 'respond', polity: JIA, offer: offered.offers[0]!.id, accept: true });
    if (!result.ok) throw new Error(result.reason);
    expect(result.state.polities[JIA]!.overlord).toBe(YI);
    const drafts = noteDrafts(result.state, result.events, sightOf(result.state));
    const terms = vassalTerms(result.state, JIA)!;
    const note = drafts.find((draft) => draft.text().includes(terms.cannotWin));
    expect(note?.text()).toBe(`${terms.cannotWin} ${terms.ends}`);
    // it follows the language, like every notification
    setLanguage('en');
    expect(note?.text()).toContain('a vassal cannot win');

    // the player as overlord, and the observer, read the plain news
    setLanguage('zh');
    const event: GameEvent = { type: 'vassalized', vassal: BING, overlord: JIA, forced: false };
    const plain = noteDrafts(free, [event], sightOf(free)).map((draft) => draft.text());
    expect(plain).toHaveLength(1);
    expect(plain[0]).not.toContain('不能获胜');
  });
});

describe('warWarning', () => {
  const base = edit(createGame(map, { seed: 1, player: 'jia' }), (draft) => {
    draft.turn = 40;
  });

  it('has a line for each thing the war ends and each polity it brings in', () => {
    const resource = map.resources[0]!;
    let state = withAgreement(base, 'tradePact', JIA, YI);
    state = withAgreement(state, 'vassalage', YI, BING);
    state = edit(state, (draft) => {
      draft.deals.push({ id: draft.nextId++, seller: YI, buyer: JIA, resource: resource.id, goldPerTurn: 3, since: draft.turn, until: draft.turn + 20 });
    });
    const warning = warWarning(state, JIA, YI);
    expect(warning).toMatchObject({ target: YI, agreements: 1, deals: 1, routes: 0, joins: 1 });
    const name = (polity: number): string => map.polities[polity]!.nameZh;
    expect(warning?.lines).toEqual([
      `${name(JIA)}与${name(YI)}的通商条约终止`,
      `${name(YI)}向${name(JIA)}出售${resource.nameZh}的交易终止`,
      `${name(BING)}将随${name(YI)}对${name(JIA)}开战`,
    ]);
    setLanguage('en');
    expect(warWarning(state, JIA, YI)?.lines[0]).toBe(`The Trade pact between ${map.polities[JIA]!.nameEn} and ${map.polities[YI]!.nameEn} ends`);
  });

  it('has no line where nothing ends, and is null where the rules refuse the war', () => {
    expect(warWarning(base, JIA, YI)).toMatchObject({ agreements: 0, deals: 0, routes: 0, joins: 0, lines: [] });
    expect(warWarning(withAgreement(base, 'alliance', JIA, YI), JIA, YI)).toBeNull();
  });
});
