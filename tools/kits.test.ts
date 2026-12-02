/**
 * The nation kits against the committed map in `public/data/`: every nation
 * of the map has its kit, every specialty of the kits is a resource of the
 * map under the same names, and every part of every kit has something to
 * act on in its nation's own starting land (`checkKits`).
 */

import { describe, expect, it } from 'vitest';
import { cloneState, createCtx } from '../src/core/context.ts';
import { createGame } from '../src/core/game.ts';
import { checkKits, countKitParts } from '../src/core/kitCheck.ts';
import { KITS, KIT_NATIONS, WASTELAND_LUXURIES } from '../src/core/kits.ts';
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
