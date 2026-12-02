/** What happens when a turn ends: income, cities, healing, victory, the next turn. */

import {
  BUILDINGS,
  CITY_STATE,
  COMBAT,
  DIPLOMACY,
  FREE_UNITS_PER_CITY,
  PROJECT,
  UNIT_UPKEEP,
  WAR,
  conquestTarget,
  noYields,
  supplyLimitFor,
  supplySurcharge,
  unitDef,
} from './data.ts';
import type { Yields } from './data.ts';
import { YIELD_KEYS, processCity } from './cities.ts';
import { militaryStrength } from './combat.ts';
import { at, atWar, dropKey, ownerOf, polityOf, random, removeUnit, warCount } from './context.ts';
import type { Ctx } from './context.ts';
import { processInfluence } from './cityStates.ts';
import { endDeal, processDiplomacy } from './diplomacy.ts';
import { rememberSight } from './fog.ts';
import { hexMatches, modsOf, percentOf, unitMatches } from './modifiers.ts';
import { followWorld, processResearch, worldEra } from './tech.ts';
import { processRoads, processRoutes } from './trade.ts';
import { NO_POLITY } from './types.ts';
import type { GameResult, Unit } from './types.ts';

/**
 * The polities that can win: the major nations and the player, if still
 * alive. Should none of them be left, every living polity is ranked instead,
 * so that the game still ends with a result.
 */
export function contenders(ctx: Ctx): number[] {
  const { state } = ctx;
  const list = [...state.majors];
  if (state.player !== NO_POLITY && !list.includes(state.player)) list.push(state.player);
  const alive = list.filter((polity) => polityOf(ctx, polity).alive).sort((a, b) => a - b);
  if (alive.length > 0) return alive;
  return state.polities.flatMap((polity, index) => (polity.alive ? [index] : []));
}

/** Number of major nations' original capitals `polity` holds, itself or through a vassal. */
export function capitalsHeld(ctx: Ctx, polity: number): number {
  let held = 0;
  for (const major of ctx.state.majors) {
    const city = ctx.state.cities[at(ctx.map.polities, major).capitalZone];
    if (city === undefined || city === null) continue;
    if (city.owner === polity || polityOf(ctx, city.owner).overlord === polity) held++;
  }
  return held;
}

/** Percentage of its income the payer hands the receiver, with the receiver's Tribute card. */
function tributePercent(ctx: Ctx, receiver: number, base: number): number {
  return (base * (100 + percentOf(ctx, receiver, 'tribute'))) / 100;
}

/**
 * Gold per turn a unit costs its owner before the free units are taken off:
 * its type's upkeep, with the modifiers that name its kind and the upkeep
 * abilities of its type.
 */
export function unitUpkeep(ctx: Ctx, unit: Unit): number {
  const def = unitDef(unit.type);
  let percent = 0;
  for (const modifier of modsOf(ctx, unit.owner, 'unitUpkeep')) {
    if (modifier.unit !== undefined && unitMatches(modifier.unit, def)) percent += modifier.percent;
  }
  for (const ability of def.abilities) if (ability.type === 'unitUpkeep') percent += ability.percent;
  return (def.upkeep * Math.max(0, 100 + percent)) / 100;
}

/** True for a unit that counts against its owner's supply limit: everything that fights, on land or at sea. */
export function needsSupply(unit: Unit): boolean {
  return unitDef(unit.type).strength > 0;
}

/** The polity's supply: its limit (`supplyLimitFor` of its cities and people), the units that count against it, and what the excess costs a turn. */
export function supplyOf(ctx: Ctx, polity: number): { limit: number; used: number; surcharge: number } {
  let cities = 0;
  let pop = 0;
  for (const city of ctx.state.cities) {
    if (city === null || city.owner !== polity) continue;
    cities++;
    pop += city.pop;
  }
  let used = 0;
  for (const unit of ctx.state.units) if (unit.owner === polity && needsSupply(unit)) used++;
  const limit = supplyLimitFor(cities, pop);
  return { limit, used, surcharge: supplySurcharge(used - limit) };
}

/** HP a resting unit regains this turn. */
export function healAmount(ctx: Ctx, unit: Unit): number {
  const own = ownerOf(ctx, unit.hex) === unit.owner;
  let heal: number = own ? COMBAT.healOwnTerritory : COMBAT.healNeutral;
  if (unit.owner === NO_POLITY) return heal;
  const def = unitDef(unit.type);
  const count = (territory: 'own' | 'foreign' | undefined): boolean =>
    territory === undefined || (territory === 'own') === own;
  for (const modifier of modsOf(ctx, unit.owner, 'heal')) {
    if (count(modifier.territory) && unitMatches(modifier.unit, def)) heal += modifier.hp;
  }
  for (const ability of def.abilities) if (ability.type === 'heal' && count(ability.territory)) heal += ability.hp;
  return heal;
}

/** HP the unit loses this turn to the land it stands on: that of a polity at war with its owner that wears enemies down. */
export function attritionOn(ctx: Ctx, unit: Unit): number {
  if (unit.owner === NO_POLITY) return 0;
  const holder = ownerOf(ctx, unit.hex);
  if (holder === NO_POLITY || holder === unit.owner || !atWar(ctx, holder, unit.owner)) return 0;
  let hp = 0;
  for (const modifier of modsOf(ctx, holder, 'attrition')) if (hexMatches(ctx, modifier.hex, unit.hex)) hp += modifier.hp;
  return hp;
}

/** Gold a ship with the tribute-trade ability earns this turn: it lies in the waters of a foreign city at peace. */
function tributeTrade(ctx: Ctx, unit: Unit): number {
  if (unit.owner === NO_POLITY || ctx.topo.water[unit.hex] !== 1) return 0;
  let gold = 0;
  for (const ability of unitDef(unit.type).abilities) if (ability.type === 'tributeTrade') gold += ability.gold;
  if (gold === 0) return 0;
  const zone = ctx.topo.workZone[unit.hex] as number;
  const host = zone < 0 ? NO_POLITY : at(ctx.state.zoneOwner, zone);
  if (host === NO_POLITY || host === unit.owner || atWar(ctx, host, unit.owner)) return 0;
  return ctx.state.cities[zone] === null ? 0 : gold;
}

/**
 * True if `polity` can be declared the winner right now: it is nobody's
 * vassal. A vassal wins nothing while it is one; what it has built and
 * earned stands, and counts again from the turn it is free.
 */
export function mayWin(ctx: Ctx, polity: number): boolean {
  return polityOf(ctx, polity).overlord === NO_POLITY;
}

/**
 * The one of `tied` that stands highest on the measures, taken in order:
 * each measure only separates those the ones before it left level. If every
 * measure is level, the game's own dice decide. The order of the polities
 * on the map never does.
 */
export function breakTie(ctx: Ctx, tied: readonly number[], measures: readonly ((polity: number) => number)[]): number {
  let level = [...tied];
  for (const measure of measures) {
    if (level.length < 2) break;
    const values = level.map(measure);
    const top = Math.max(...values);
    level = level.filter((_, index) => values[index] === top);
  }
  return level.length === 1 ? at(level, 0) : at(level, Math.floor(random(ctx) * level.length));
}

/**
 * The result of the game as the state stands at the end of a turn, or null
 * while nobody has won. Conquest is looked at before the project, the
 * project before the count of income at the last turn. Only a contender
 * that is nobody's vassal can win. Where several meet a condition in the
 * same turn, a dead heat is settled on what they have achieved:
 *
 * - Conquest: the capitals held, then the strength of the army, then income.
 * - Science: the science gathered in all, then the culture, then income.
 * - Economic: the income earned in all, then the science, then the culture.
 */
export function victoryResult(ctx: Ctx): GameResult | null {
  const { state } = ctx;
  const candidates = contenders(ctx).filter((polity) => mayWin(ctx, polity));
  const income = (polity: number): number => polityOf(ctx, polity).grossIncome;
  const science = (polity: number): number => polityOf(ctx, polity).science;
  const culture = (polity: number): number => polityOf(ctx, polity).culture;
  const needed = conquestTarget(state.majors.length);
  const conquerors = candidates.filter((polity) => capitalsHeld(ctx, polity) >= needed);
  if (conquerors.length > 0) {
    const winner = breakTie(ctx, conquerors, [(polity) => capitalsHeld(ctx, polity), (polity) => militaryStrength(ctx, polity), income]);
    return { kind: 'conquest', winner, turn: state.turn };
  }
  const finished = candidates.filter((polity) => polityOf(ctx, polity).projectStage >= PROJECT.stages.length);
  if (finished.length > 0) {
    return { kind: 'science', winner: breakTie(ctx, finished, [science, culture, income]), turn: state.turn };
  }
  if (state.turn < state.lastTurn) return null;
  // Should every contender be somebody's vassal, the count is taken among all the living that are free.
  const ranked =
    candidates.length > 0
      ? candidates
      : state.polities.flatMap((polity, index) => (polity.alive && polity.overlord === NO_POLITY ? [index] : []));
  if (ranked.length === 0) return null;
  return { kind: 'economic', winner: breakTie(ctx, ranked, [income, science, culture]), turn: state.turn };
}

/** Ends the current turn for everybody and, unless the game is over, starts the next one. */
export function endRound(ctx: Ctx): void {
  const { state } = ctx;
  const eraBefore = worldEra(state);

  // War weariness first, so that this turn's morale reflects it.
  state.polities.forEach((polity, index) => {
    if (!polity.alive) return;
    const wars = warCount(ctx, index);
    polity.warWeariness =
      wars > 0
        ? Math.min(WAR.wearinessMax, polity.warWeariness + WAR.wearinessPerWarTurn)
        : Math.max(0, polity.warWeariness - WAR.wearinessDecay);
  });

  // Cities.
  const totals: Yields[] = state.polities.map(() => noYields());
  const upkeep: number[] = state.polities.map(() => 0);
  const cityCount: number[] = state.polities.map(() => 0);
  const popCount: number[] = state.polities.map(() => 0);
  for (let zone = 0; zone < state.cities.length; zone++) {
    const city = state.cities[zone];
    if (city === undefined || city === null) continue;
    processCity(ctx, city);
    const total = at(totals, city.owner);
    for (const key of YIELD_KEYS) total[key] += city.yields[key];
    for (const id of city.buildings) upkeep[city.owner] = at(upkeep, city.owner) + BUILDINGS[id].upkeep;
    cityCount[city.owner] = at(cityCount, city.owner) + 1;
    popCount[city.owner] = at(popCount, city.owner) + city.pop;
  }

  // Trade routes, then the tribute of vassals to their overlord and of city-states to their suzerain.
  const routeIncome = processRoutes(ctx);
  const received: number[] = state.polities.map(() => 0);
  const paid: number[] = state.polities.map(() => 0);
  state.polities.forEach((polity, index) => {
    if (!polity.alive) return;
    const income = at(totals, index).gold + at(routeIncome, index);
    let receiver = NO_POLITY;
    let percent = 0;
    if (polity.overlord !== NO_POLITY) {
      receiver = polity.overlord;
      percent = tributePercent(ctx, receiver, DIPLOMACY.vassalTributePercent);
    } else if (polity.suzerain !== NO_POLITY) {
      receiver = polity.suzerain;
      percent = tributePercent(ctx, receiver, CITY_STATE.tributePercent);
    }
    if (receiver === NO_POLITY || !polityOf(ctx, receiver).alive) return;
    const tribute = Math.floor((income * percent) / 100);
    paid[index] = tribute;
    received[receiver] = at(received, receiver) + tribute;
  });

  // Treasuries.
  const unitCosts: number[] = state.polities.map(() => 0);
  const shipTrade: number[] = state.polities.map(() => 0);
  const supplied: number[] = state.polities.map(() => 0);
  for (const unit of state.units) {
    if (unit.owner === NO_POLITY) continue;
    if (needsSupply(unit)) supplied[unit.owner] = at(supplied, unit.owner) + 1;
    unitCosts[unit.owner] = at(unitCosts, unit.owner) + unitUpkeep(ctx, unit);
    shipTrade[unit.owner] = at(shipTrade, unit.owner) + tributeTrade(ctx, unit);
  }
  state.polities.forEach((polity, index) => {
    if (!polity.alive) return;
    const total = at(totals, index);
    const free = FREE_UNITS_PER_CITY * at(cityCount, index) * UNIT_UPKEEP;
    const units = Math.max(0, at(unitCosts, index) - free);
    // A modifier that names no kind of unit applies to what is left after the free units.
    let unitPercent = 0;
    for (const modifier of modsOf(ctx, index, 'unitUpkeep')) if (modifier.unit === undefined) unitPercent += modifier.percent;
    polity.yields = total;
    // Units beyond the supply limit cost more, each more than the last; no modifier softens that.
    const beyond = at(supplied, index) - supplyLimitFor(at(cityCount, index), at(popCount, index));
    polity.upkeep =
      Math.floor((at(upkeep, index) * (100 + percentOf(ctx, index, 'buildingUpkeep'))) / 100) +
      Math.floor((units * (100 + unitPercent)) / 100) +
      supplySurcharge(beyond);
    polity.routeIncome = at(routeIncome, index);
    polity.tributeReceived = at(received, index);
    polity.tributePaid = at(paid, index);
    polity.dealIncome = 0;
    const income = total.gold + polity.routeIncome + polity.tributeReceived + at(shipTrade, index);
    polity.grossIncome += income;
    polity.gold += income - polity.tributePaid - polity.upkeep;
    polity.science += total.science;
    polity.culture += total.culture;
    if (at(ctx.map.polities, index).kind === 'nation') polity.cultureProgress += total.culture;
    if (polity.gold < 0) {
      // Out of gold: the newest unit goes home.
      polity.gold = 0;
      for (let i = state.units.length - 1; i >= 0; i--) {
        const unit = at(state.units, i);
        if (unit.owner !== index) continue;
        removeUnit(ctx, unit);
        ctx.events.push({ type: 'unitDisbanded', unit: unit.id, owner: index, hex: unit.hex });
        break;
      }
    }
  });

  // Resource deals: the buyer pays out of what it now has; a deal it cannot pay ends.
  for (const deal of [...state.deals]) {
    const buyer = polityOf(ctx, deal.buyer);
    const seller = polityOf(ctx, deal.seller);
    if (buyer.gold < deal.goldPerTurn) {
      endDeal(ctx, deal, 'unpaid');
      continue;
    }
    buyer.gold -= deal.goldPerTurn;
    buyer.dealIncome -= deal.goldPerTurn;
    let bonus = 0;
    for (const modifier of modsOf(ctx, deal.seller, 'dealGold')) if (modifier.resource === deal.resource) bonus += modifier.gold;
    seller.gold += deal.goldPerTurn + bonus;
    seller.grossIncome += deal.goldPerTurn + bonus;
    seller.dealIncome += deal.goldPerTurn + bonus;
  }

  // Research, then the polities that follow it.
  processResearch(ctx);
  followWorld(ctx);

  // Diplomacy, city-states, roads, and improvements that have been repaired.
  processDiplomacy(ctx);
  processInfluence(ctx);
  processRoads(ctx);
  for (const key of Object.keys(state.pillaged)) {
    if ((state.pillaged[key] ?? 0) <= state.turn) dropKey(state.pillaged, key);
  }

  // Units: rest heals, hostile land wears down, and everybody gets their movement back.
  for (const unit of state.units) {
    if (!unit.acted && unit.hp < COMBAT.maxHp) unit.hp = Math.min(COMBAT.maxHp, unit.hp + healAmount(ctx, unit));
    // Attrition never kills: it leaves a unit at 1 HP.
    const attrition = attritionOn(ctx, unit);
    if (attrition > 0) unit.hp = Math.max(1, unit.hp - attrition);
    unit.acted = false;
    unit.moves = unitDef(unit.type).moves;
  }

  // Everybody with a memory adds what it sees now that all have moved.
  rememberSight(ctx);

  const result = victoryResult(ctx);
  if (result !== null) {
    state.result = result;
    ctx.events.push({ type: 'gameEnded', result });
    return;
  }
  state.turn++;
  const era = worldEra(state);
  if (era > eraBefore) ctx.events.push({ type: 'eraStarted', era });
  ctx.events.push({ type: 'turnStarted', turn: state.turn });
}
