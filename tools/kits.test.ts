/**
 * The nation kits against the committed map in `public/data/`: every nation
 * of the map has its kit, every specialty of the kits is a resource of the
 * map under the same names, and every part of every kit has something to
 * act on in its nation's own starting land (`checkKits`). The nations whose
 * unique unit takes a strategic resource build it from their own cities, and
 * the buffs that the third rules review found dead at home are shown at work.
 */

import { describe, expect, it } from 'vitest';
import { cloneState, createCtx } from '../src/core/context.ts';
import { UNITS } from '../src/core/data.ts';
import { applyAction, createGame, endTurn } from '../src/core/game.ts';
import { checkKits, countKitParts } from '../src/core/kitCheck.ts';
import { KITS, KIT_NATIONS, WASTELAND_LUXURIES } from '../src/core/kits.ts';
import { fightPercent } from '../src/core/modifiers.ts';
import { ownsResource } from '../src/core/tech.ts';
import { edit, learn, put } from '../src/core/testUtil.ts';
import type { GameState } from '../src/core/types.ts';
import { dictionaries } from '../src/shared/i18n.ts';
import { loadMap } from './pipeline/loadMap.ts';

const { map } = loadMap();
const state = createGame(map, { seed: 1 });
const ctx = createCtx(cloneState(state));
const text = (language: 'zh' | 'en', key: string): string | undefined =>
  (dictionaries[language] as Record<string, string>)[key];

/** The 50 nations of doc 02, in its order: id, Chinese name, English name. */
const NATIONS: readonly (readonly [id: string, zh: string, en: string])[] = [
  ['yan', '燕', 'Yan'], ['jin', '晋', 'Jin'], ['qi', '齐', 'Qi'], ['zhongzhou', '中州', 'Zhongzhou'], ['qin', '秦', 'Qin'],
  ['longyou', '陇右', 'Longyou'], ['xixia', '西夏', 'Xixia'], ['qingtang', '青唐', 'Qingtang'], ['shu', '蜀', 'Shu'],
  ['ba', '巴', 'Ba'], ['dian', '滇', 'Dian'], ['yelang', '夜郎', 'Yelang'], ['tubo', '吐蕃', 'Tubo'], ['chu', '楚', 'Chu'],
  ['xiaoxiang', '潇湘', 'Xiaoxiang'], ['yuzhang', '豫章', 'Yuzhang'], ['huainan', '淮南', 'Huainan'], ['wu', '吴', 'Wu'],
  ['yue', '越', 'Yue'], ['min', '闽', 'Min'], ['dongning', '东宁', 'Dongning'], ['lingnan', '岭南', 'Lingnan'],
  ['luoyue', '骆越', 'Luoyue'], ['qiongya', '琼崖', 'Qiongya'], ['liaodong', '辽东', 'Liaodong'], ['fuyu', '扶余', 'Fuyu'],
  ['heishui', '黑水', 'Heishui'], ['monan', '漠南', 'Monan'], ['mobei', '漠北', 'Mobei'], ['goryeo', '高丽', 'Goryeo'],
  ['ezo', '虾夷', 'Ezo'], ['togoku', '东国', 'Togoku'], ['yamato', '大和', 'Yamato'], ['tsukushi', '筑紫', 'Tsukushi'],
  ['ryukyu', '琉球', 'Ryukyu'], ['beihai', '北海', 'Beihai'], ['shuaibin', '率宾', 'Shuaibin'], ['jiaozhi', '交趾', 'Jiaozhi'],
  ['champa', '占城', 'Champa'], ['lanxang', '澜沧', 'Lan Xang'], ['chenla', '真腊', 'Chenla'], ['siam', '暹罗', 'Siam'],
  ['pagan', '蒲甘', 'Pagan'], ['malacca', '满剌加', 'Malacca'], ['srivijaya', '三佛齐', 'Srivijaya'], ['shepo', '阇婆', 'Shepo'],
  ['boni', '渤泥', 'Boni'], ['luzon', '吕宋', 'Luzon'], ['sulu', '苏禄', 'Sulu'], ['maluku', '美洛居', 'Maluku'],
];

describe('the kits on the real map', () => {
  it('cover the 50 nations of the map, in its order', () => {
    const nations = map.polities.filter((polity) => polity.kind === 'nation').map((polity) => polity.id);
    expect(nations).toEqual(KIT_NATIONS);
  });

  it('find every nation of doc 02 on the map under its Chinese and its English name', () => {
    expect(NATIONS).toHaveLength(50);
    expect(NATIONS.map((row) => row[0])).toEqual(KIT_NATIONS);
    for (const [id, zh, en] of NATIONS) {
      const polity = map.polities.find((entry) => entry.id === id);
      expect(polity?.kind, id).toBe('nation');
      expect(polity?.nameZh, id).toBe(zh);
      expect(polity?.nameEn, id).toBe(en);
    }
  });

  it('find all 54 specialties on the map, named alike in both languages', () => {
    const specialties = [...KIT_NATIONS.map((nation) => KITS[nation]!.specialty), ...Object.values(WASTELAND_LUXURIES)];
    expect(new Set(specialties).size).toBe(54);
    for (const id of specialties) {
      const index = map.resources.findIndex((resource) => resource.id === id);
      expect(index, id).toBeGreaterThanOrEqual(0);
      expect(text('zh', `specialty.${id}`), id).toBe(map.resources[index]!.nameZh);
      expect(text('en', `specialty.${id}`), id).toBe(map.resources[index]!.nameEn);
      expect(ctx.topo.resourceHexes[index]!.length, id).toBeGreaterThan(0);
    }
    // Each lies in its own nation or region, where the rules for luxuries find it.
    map.polities.forEach((polity, index) => {
      const id = KITS[polity.id]?.specialty ?? WASTELAND_LUXURIES[polity.id];
      if (id === undefined) return;
      const resource = map.resources.findIndex((entry) => entry.id === id);
      const inside = ctx.topo.resourceHexes[resource]!.some((hex) => {
        const zone = map.zone[hex]! >= 0 ? map.zone[hex]! : ctx.topo.workZone[hex]!;
        return zone >= 0 && map.zones[zone]!.polity === index;
      });
      expect(inside, `${id} in ${polity.id}`).toBe(true);
    });
  });

  it('let every nation use every part of its kit from its own starting land', () => {
    // 50 nations: each trait clause, the unique unit, the unique building or improvement, each leader buff.
    expect(countKitParts(map)).toBeGreaterThanOrEqual(4 * 50);
    const findings = checkKits(map).map((entry) => `${entry.nation} ${entry.part}: ${entry.what} (${entry.why})`);
    expect(findings).toEqual([]);
  });
});

/** The nations whose unique unit is cavalry built from horses that the map's real horse regions leave out. */
const HORSE_NATIONS: readonly (readonly [nation: string, zh: string, unit: string])[] = [
  ['yan', '燕', 'youzhouCavalry'],
  ['jin', '晋', 'bingzhouCavalry'],
  ['xixia', '西夏', 'ironHawk'],
  ['liaodong', '辽东', 'guanningCavalry'],
  ['fuyu', '扶余', 'armouredCavalry'],
];

describe('unique units built from a strategic resource, on the real map', () => {
  const indexOf = (nation: string): number => map.polities.findIndex((entry) => entry.id === nation && entry.kind === 'nation');

  /** A game the nation plays itself, knowing the unit's tech and the tech that shows the resource. */
  function ready(nation: string): { state: GameState; polity: number; capital: number } {
    const polity = indexOf(nation);
    const def = UNITS[KITS[nation]!.unit]!;
    const state = learn(createGame(map, { seed: 1, player: nation }), polity, ['husbandry', def.tech!]);
    return { state, polity, capital: map.polities[polity]!.capitalZone };
  }

  it.each(HORSE_NATIONS)('%s %s queues its %s in its own capital, with horses from its own land and no deal', (nation, _zh, unit) => {
    const def = UNITS[unit]!;
    expect(def.nation).toBe(nation);
    expect(def.resource).toBe('horses');
    expect(KITS[nation]!.unit).toBe(unit);
    const { state, polity, capital } = ready(nation);
    expect(state.deals).toEqual([]);
    expect(state.cities[capital]?.owner).toBe(polity);
    // The generic id stands for the unique unit, as in the game's build list.
    const item = { kind: 'unit', unit: def.replaces ?? def.id } as const;
    const queued = applyAction(state, { type: 'queueBuild', polity, city: capital, item });
    expect(queued.ok, queued.ok ? '' : queued.reason).toBe(true);
    expect(ownsResource(createCtx(cloneState(state)), polity, 'horses')).toBe(true);
    // The horses lie in one of its own zones, and it is the horses that allow the unit: without them it is refused.
    const horses = map.resources.findIndex((entry) => entry.id === 'horses');
    const own = [...map.resource.keys()].filter((hex) => map.resource[hex] === horses && map.zones[map.zone[hex]!]?.polity === polity);
    expect(own.length).toBeGreaterThan(0);
    const bare = Int16Array.from(map.resource);
    for (const hex of own) bare[hex] = -1;
    const without = learn(createGame({ ...map, resource: bare }, { seed: 1, player: nation }), polity, ['husbandry', def.tech!]);
    const refused = applyAction(without, { type: 'queueBuild', polity, city: capital, item });
    expect(refused.ok ? 'ok' : refused.reason).toBe('needsResource');
  });

  it('gives every nation the strategic resource of its unique unit on its own land', () => {
    const start = createCtx(cloneState(learn(state, 'all')));
    for (const nation of KIT_NATIONS) {
      const def = UNITS[KITS[nation]!.unit]!;
      if (def.resource !== null) expect(ownsResource(start, indexOf(nation), def.resource), `${nation}: ${def.resource}`).toBe(true);
    }
  });

  it('lets 西夏 build an Iron Hawk that starts with its leader\'s experience', () => {
    const def = UNITS.ironHawk!;
    const { state: known, polity, capital } = ready('xixia');
    expect(KITS.xixia!.leader).toEqual([{ type: 'startXp', xp: 4, unit: { classes: ['cavalry'] } }]);
    const queued = applyAction(known, { type: 'queueBuild', polity, city: capital, item: { kind: 'unit', unit: def.replaces ?? def.id } });
    if (!queued.ok) throw new Error(queued.reason);
    // The work is done by hand; the turn delivers the unit.
    const built = endTurn(edit(queued.state, (draft) => {
      draft.cities[capital]!.progress = 10_000;
    })).state;
    const hawks = built.units.filter((unit) => unit.owner === polity && unit.type === 'ironHawk');
    expect(hawks).toHaveLength(1);
    expect(hawks[0]!.xp).toBe(4);
    // The buff is the leader's: the same unit of a nation without it starts with none.
    expect(def.abilities.some((ability) => ability.type === 'startXp')).toBe(false);
  });
});

describe("吴's leader on the real map", () => {
  it('strengthens a unit that defends on a river hex of its own land', () => {
    const wu = map.polities.findIndex((entry) => entry.id === 'wu');
    const foe = map.polities.findIndex((entry) => entry.id === 'huainan');
    const own = (hex: number): boolean =>
      map.zone[hex]! >= 0 && map.zones[map.zone[hex]!]!.polity === wu && ctx.topo.enterable[hex] === 1 && ctx.topo.siteZone[hex] === -1;
    const hexes = [...map.riverEdges.keys()].filter(own);
    const river = hexes.find((hex) => map.riverEdges[hex] !== 0)!;
    const dry = hexes.find((hex) => map.riverEdges[hex] === 0)!;
    expect(river).toBeGreaterThanOrEqual(0);
    expect(dry).toBeGreaterThanOrEqual(0);
    const percent = (owner: number, hex: number, role: 'attack' | 'defend'): number => {
      let id = 0;
      let enemy = 0;
      const set = createCtx(cloneState(edit(state, (draft) => {
        draft.units = [];
        id = put(draft, 'warrior', owner, hex).id;
        enemy = put(draft, 'warrior', owner === wu ? foe : wu, hex === river ? dry : river).id;
      })));
      const unit = set.unitById.get(id)!;
      const rival = set.unitById.get(enemy)!;
      // A warrior has no ability of its own, and nothing else is in play on turn 1: what is left is the leader's.
      return fightPercent(set, unit, { role, ranged: false, acrossRiver: false, enemy: rival.owner, enemyUnit: rival, enemyCity: null });
    };
    expect(percent(wu, river, 'defend')).toBe(5);
    // Not off the river, not in the attack, and not for another nation.
    expect(percent(wu, dry, 'defend')).toBe(0);
    expect(percent(wu, river, 'attack')).toBe(0);
    expect(percent(foe, river, 'defend')).toBe(0);
  });
});

describe('the kit check on the real map without the five deposits', () => {
  it('fails: the map as it was before the horses names the five units and 西夏\'s leader', () => {
    const horses = map.resources.findIndex((entry) => entry.id === 'horses');
    const resource = Int16Array.from(map.resource);
    for (const [nation] of HORSE_NATIONS) {
      const polity = map.polities.findIndex((entry) => entry.id === nation);
      resource.forEach((value, hex) => {
        if (value === horses && map.zones[map.zone[hex]!]?.polity === polity) resource[hex] = -1;
      });
    }
    const findings = checkKits({ ...map, resource }).map((entry) => `${entry.nation} ${entry.part}: ${entry.what}`);
    expect(findings).toEqual([
      'yan unit: youzhouCavalry',
      'jin unit: bingzhouCavalry',
      'xixia unit: ironHawk',
      'xixia leader: {"type":"startXp","xp":4,"unit":{"classes":["cavalry"]}}',
      'liaodong unit: guanningCavalry',
      'fuyu unit: armouredCavalry',
    ]);
  });
});
