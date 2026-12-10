/**
 * Состояние государственной и политической системы.
 *
 * Для каждой страны хранится один объект состояния: полит. очки, стабильность,
 * поддержка, призывники, казна, активные законы, партии, правящая партия и
 * активные кампании по росту популярности. Здесь же — вся математика:
 * пересчёт дохода, прироста полит. очков, действия, дневной и часовой циклы.
 *
 * UI (js/main.js) только читает состояние и вызывает эти функции.
 */

import {
  BASE_PP_PER_HOUR,
  DEFAULT_STARTING_LAWS,
  PARTIES,
  ACTIONS,
  STRICT_LAW_TIERS,
  getAdjacentTiers,
  findLaw,
  getLawById,
  getPartyById,
  getPartyEffectTotals,
} from './game.config.js';
import { createCountryPartyCatalog, getNationalName } from './country-profiles.js';

const stateCache = new Map();
let activeGameSeed = 0;
let economyHooks = {
  getArmyUpkeep: null,
  getDiplomacyIncomeMod: null,
  getCityEconomyBonus: null,
  getCityOwner: null,
  getCityIds: null,
};

export function setEconomyHooks(hooks = {}) {
  economyHooks = { ...economyHooks, ...hooks };
}

export const BUILDING_TYPES = {
  factories: {
    id: 'factories',
    nameRu: 'Заводы',
    nameEn: 'Factories',
    descRu: '+$200K/д к доходу, +5 к промышленности',
    descEn: '+$200K/day income, +5 industry',
    cost: 15_000_000,
    maxLevel: 10,
  },
  farms: {
    id: 'farms', nameRu: 'Агрокомплексы', nameEn: 'Farms',
    descRu: '+$120K/д к доходу', descEn: '+$120K/day income', cost: 9_000_000, maxLevel: 10,
  },
  mines: {
    id: 'mines', nameRu: 'Шахты', nameEn: 'Mines',
    descRu: '+$160K/д и +3 к промышленности', descEn: '+$160K/day and +3 industry', cost: 12_000_000, maxLevel: 10,
  },
  powerPlants: {
    id: 'powerPlants', nameRu: 'Электростанции', nameEn: 'Power plants',
    descRu: '+$100K/д к доходу и +2% к доходу экономики', descEn: '+$100K/day and +2% economy income', cost: 14_000_000, maxLevel: 10,
  },
  infrastructure: {
    id: 'infrastructure',
    nameRu: 'Инфраструктура',
    nameEn: 'Infrastructure',
    descRu: '+8% к доходу экономики за уровень',
    descEn: '+8% economy income per level',
    cost: 18_000_000,
    maxLevel: 10,
  },
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

// Генератор: стартовые данные страны зависят от seed текущей партии
function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Приводит набор значений поддержки к сумме 100%, каждое значение >= 0
export function normalizeSupportValues(values) {
  const safe = values.map((value) =>
    Number.isFinite(value) ? Math.max(0, value) : 0
  );
  const total = safe.reduce((sum, value) => sum + value, 0);

  if (total <= 0) {
    const equal = 100 / Math.max(1, safe.length);
    return safe.map(() => equal);
  }

  return safe.map((value) => (value / total) * 100);
}

function normalizeStateSupports(state) {
  const normalized = normalizeSupportValues(state.parties.map((party) => party.support));
  state.parties.forEach((party, index) => {
    party.support = normalized[index];
  });
}

// Поддержка для отображения: один знак после запятой, сумма ровно 100.0
export function getDisplayedSupports(state) {
  const values = state.parties.map((party) => party.support);
  const rounded = values.map((value) => Math.round(value * 10) / 10);
  const sum = rounded.reduce((acc, value) => acc + value, 0);
  const diff = Math.round((100 - sum) * 10) / 10;

  if (Math.abs(diff) >= 0.05 && rounded.length > 0) {
    let maxIndex = 0;
    for (let i = 1; i < rounded.length; i++) {
      if (rounded[i] > rounded[maxIndex]) maxIndex = i;
    }
    rounded[maxIndex] = Math.max(0, Math.round((rounded[maxIndex] + diff) * 10) / 10);
  }

  return rounded;
}

function applyEffects(state, effects = {}) {
  if (typeof effects.stability === 'number') {
    state.stability = clamp(state.stability + effects.stability, 0, 100);
  }
  if (typeof effects.support === 'number') {
    state.support = clamp(state.support + effects.support, 0, 100);
  }
  if (typeof effects.manpower === 'number') {
    state.manpower = Math.max(0, state.manpower + effects.manpower);
  }
}

function applyPartyInstantEffects(state, party) {
  if (!party) return;
  const totals = getPartyEffectTotals(party);
  applyEffects(state, {
    stability: totals.stability || 0,
    support: totals.support || 0,
    manpower: totals.manpower || 0,
  });
}

function createState(iso3) {
  const rng = mulberry32(hashString(`${iso3}:${activeGameSeed}`));
  const partyCatalog = createCountryPartyCatalog(iso3, activeGameSeed);

  const baseStability = 45 + Math.floor(rng() * 45); // 45..89
  const baseSupport = 30 + Math.floor(rng() * 50);   // 30..79
  const baseManpower = 40 + Math.floor(rng() * 80);  // 40..119
  const baseIncome = Math.round((400 + rng() * 1_600) * 1_000); // 400 тыс. .. 2 млн.
  const treasury = Math.round((10 + rng() * 90) * 1_000_000); // 10..100 млн
  const politicalPoints = Math.round(50 + rng() * 50); // 50..100

  // Стартовая поддержка партий: базовые значения + небольшой детерминированный разброс
  const rawSupport = partyCatalog.map((party) =>
    Math.max(1, party.baseSupport + (rng() - 0.5) * 8)
  );
  const normalizedSupport = normalizeSupportValues(rawSupport);

  let rulingIndex = 0;
  for (let i = 1; i < normalizedSupport.length; i++) {
    if (normalizedSupport[i] > normalizedSupport[rulingIndex]) rulingIndex = i;
  }

  const state = {
    iso3,
    baseIncome,
    treasury,
    politicalPoints,
    stability: clamp(baseStability, 0, 100),
    support: clamp(baseSupport, 0, 100),
    manpower: baseManpower,
    laws: { ...DEFAULT_STARTING_LAWS },
    parties: partyCatalog.map((party, index) => ({
      id: party.id,
      support: normalizedSupport[index],
    })),
    partyCatalog,
    rulingPartyId: partyCatalog[rulingIndex].id,
    leader: {
      name: partyCatalog[rulingIndex].leader.name,
      portrait: partyCatalog[rulingIndex].leader.portrait,
    },
    // Активные кампании: partyId -> [{ perDay, remainingDays }]
    boosts: {},
    buildings: [],
    resources: {
      industry: Math.round(10 + rng() * 40),
      oil: Math.round(rng() * 35),
      steel: Math.round(5 + rng() * 35),
    },
  };

  // Стартовые законы тоже дают разовые эффекты и работают в экономике
  for (const lawId of Object.values(state.laws)) {
    const law = getLawById(lawId);
    if (law) applyEffects(state, law.effects);
  }

  // Приводим стартовые показатели после эффектов законов к допустимым значениям
  state.stability = clamp(state.stability, 0, 100);
  state.support = clamp(state.support, 0, 100);
  state.manpower = Math.max(0, state.manpower);

  normalizeStateSupports(state);
  return state;
}

export function getCountryState(iso3) {
  if (!stateCache.has(iso3)) {
    stateCache.set(iso3, createState(iso3));
  }
  return stateCache.get(iso3);
}

export function resetCountryStates(seed = 0) {
  activeGameSeed = Number.isFinite(seed) ? seed >>> 0 : 0;
  stateCache.clear();
}

export function getCountryStateSeed() {
  return activeGameSeed;
}

export function exportCountryStates() {
  return Object.fromEntries(Array.from(stateCache, ([iso3, state]) => {
    const saved = JSON.parse(JSON.stringify(state));
    saved.partyCatalog = state.partyCatalog.map((party) => ({
      id: party.id,
      name: party.name,
      shortName: party.shortName,
      leader: { ...party.leader },
    }));
    return [iso3, saved];
  }));
}

export function importCountryStates(states) {
  stateCache.clear();
  if (!states || typeof states !== 'object' || Array.isArray(states)) return;
  for (const [iso3, saved] of Object.entries(states)) {
    if (!saved || typeof saved !== 'object' || saved.iso3 !== iso3) continue;
    const freshState = createState(iso3);
    const savedCatalog = Array.isArray(saved.partyCatalog) ? saved.partyCatalog : [];
    const partyCatalog = savedCatalog.length >= 3 && savedCatalog.every((party) => getPartyById(party.id))
      ? savedCatalog.map((party) => {
        const template = getPartyById(party.id);
        return { ...template, ...party, leader: { ...template.leader, ...party.leader } };
      })
      : freshState.partyCatalog;
    const catalogIds = new Set(partyCatalog.map((party) => party.id));
    const previousPartyValues = new Map((Array.isArray(saved.parties) ? saved.parties : []).map((party) => [party.id, party.support]));
    const parties = partyCatalog.map((party) => ({
      id: party.id,
      support: Number.isFinite(previousPartyValues.get(party.id))
        ? previousPartyValues.get(party.id)
        : freshState.parties.find((entry) => entry.id === party.id)?.support ?? 0,
    }));
    const rulingPartyId = catalogIds.has(saved.rulingPartyId)
      ? saved.rulingPartyId
      : freshState.rulingPartyId;
    const rulingParty = partyCatalog.find((party) => party.id === rulingPartyId);
    const buildings = Array.isArray(saved.buildings)
      ? saved.buildings.filter((b) => b && BUILDING_TYPES[b.type] && typeof b.id === 'string')
      : Object.entries(saved.buildings && typeof saved.buildings === 'object' ? saved.buildings : {})
        .flatMap(([type, count]) => BUILDING_TYPES[type]
          ? Array.from({ length: Math.max(0, Math.min(10, Number(count) || 0)) }, (_, i) => ({ id: `legacy-${type}-${i}`, type, cityId: null }))
          : []);
    stateCache.set(iso3, {
      ...saved,
      partyCatalog,
      parties,
      rulingPartyId,
      leader: {
        name: typeof saved.leader?.name === 'string' && saved.leader.name ? saved.leader.name : rulingParty.leader.name,
        portrait: typeof saved.leader?.portrait === 'string' ? saved.leader.portrait : (rulingParty.leader.portrait || ''),
      },
      laws: saved.laws && typeof saved.laws === 'object' ? saved.laws : { ...DEFAULT_STARTING_LAWS },
      boosts: saved.boosts && typeof saved.boosts === 'object' ? saved.boosts : {},
      buildings,
      resources: saved.resources && typeof saved.resources === 'object'
        ? saved.resources
        : freshState.resources,
    });
  }
}

// ===== Правитель, партии и политический курс =====

export function getRulingParty(state) {
  return state.partyCatalog?.find((party) => party.id === state.rulingPartyId) || getPartyById(state.rulingPartyId) || PARTIES[0];
}

export function getPartyRows(iso3) {
  const state = getCountryState(iso3);
  const displayed = getDisplayedSupports(state);

  const rows = (state.partyCatalog || PARTIES).map((party, index) => ({
    ...party,
    support: displayed[index],
    rawSupport: state.parties[index]?.support ?? 0,
    isRuling: party.id === state.rulingPartyId,
    boostPerDay: getPartyBoostPerDay(state, party.id),
  }));

  rows.sort((a, b) => b.support - a.support || a.name.localeCompare(b.name, 'ru'));
  return rows;
}

export function getPartySupport(iso3, partyId) {
  const state = getCountryState(iso3);
  const index = state.partyCatalog.findIndex((party) => party.id === partyId);
  if (index === -1) return 0;
  return getDisplayedSupports(state)[index] ?? 0;
}

export function getRuler(iso3) {
  const state = getCountryState(iso3);
  const party = getRulingParty(state);
  const popularity = getPartySupport(iso3, party.id);
  const loyalty = clamp(
    Math.round(state.stability * 0.65 + state.support * 0.35 + (party.leader.loyaltyBonus || 0)),
    0,
    100
  );

  return {
    name: state.leader?.name || party.leader.name,
    role: party.leader.role,
    portrait: state.leader?.portrait || party.leader.portrait || '',
    popularity,
    loyalty,
    party,
  };
}

export function getPoliticalCourse(iso3) {
  const state = getCountryState(iso3);
  return getRulingParty(state).axes;
}

export function getIndicators(iso3) {
  const state = getCountryState(iso3);
  return {
    stability: state.stability,
    support: state.support,
    manpower: state.manpower,
  };
}

// ===== Законодательство =====

export function getActiveLaw(iso3, categoryId) {
  const state = getCountryState(iso3);
  return findLaw(categoryId, state.laws[categoryId]);
}

export function getLawBlockReason(iso3, categoryId, lawId) {
  if (!STRICT_LAW_TIERS) return null;

  const law = findLaw(categoryId, lawId);
  const activeLaw = getActiveLaw(iso3, categoryId);
  if (!law || !activeLaw || activeLaw.id === law.id) return null;
  if (Math.abs(law.tier - activeLaw.tier) <= 1) return null;

  const allowedTiers = getAdjacentTiers(activeLaw.tier);
  const allowedText = allowedTiers.length
    ? allowedTiers.map((tier) => `ступень ${tier}`).join(' или ')
    : 'соседних ступеней нет';

  return `Доступен только переход на соседнюю ступень: ${allowedText}. ` +
    `Сейчас активна ступень ${activeLaw.tier} («${activeLaw.name}»).`;
}

export function enactLaw(iso3, categoryId, lawId) {
  const state = getCountryState(iso3);
  const law = findLaw(categoryId, lawId);
  if (!law) return { ok: false, error: 'Закон не найден.' };

  if (state.laws[categoryId] === law.id) {
    return { ok: false, error: `Закон «${law.name}» уже активен.` };
  }

  const blockReason = getLawBlockReason(iso3, categoryId, lawId);
  if (blockReason) return { ok: false, error: blockReason };

  if (state.politicalPoints < law.ppCost) {
    const missing = Math.ceil(law.ppCost - state.politicalPoints);
    return { ok: false, error: `Недостаточно полит. очков: нужно ещё ${missing}.` };
  }

  state.politicalPoints -= law.ppCost;
  applyEffects(state, law.effects);
  state.laws[categoryId] = law.id;

  return { ok: true, law };
}

// ===== Экономика и полит. очки =====

export function getLawIncomeModifier(iso3) {
  const state = getCountryState(iso3);
  let modifier = 0;
  for (const lawId of Object.values(state.laws)) {
    const law = getLawById(lawId);
    if (law && typeof law.effects?.incomeModifier === 'number') {
      modifier += law.effects.incomeModifier;
    }
  }
  return modifier;
}

export function getPartyIncomeModifier(iso3) {
  const state = getCountryState(iso3);
  const totals = getPartyEffectTotals(getRulingParty(state));
  return totals.incomeModifier || 0;
}

export function getBuildings(iso3) {
  const state = getCountryState(iso3);
  if (!Array.isArray(state.buildings)) state.buildings = [];
  const legacy = state.buildings.filter((b) => !b.cityId && b.id.startsWith('legacy-'));
  const cityIds = economyHooks.getCityIds?.(iso3) || [];
  if (cityIds.length) legacy.forEach((building, index) => { building.cityId = cityIds[index % cityIds.length]; });
  return state.buildings;
}

export function getCountryResources(iso3) {
  const state = getCountryState(iso3);
  const buildings = getBuildings(iso3);
  const base = state.resources || { industry: 20, oil: 10, steel: 15 };
  const active = buildings.filter((b) => !b.cityId || economyHooks.getCityOwner?.(b.cityId) === iso3);
  return {
    industry: base.industry + active.filter((b) => b.type === 'factories').length * 5 + active.filter((b) => b.type === 'mines').length * 3,
    oil: base.oil,
    steel: base.steel,
  };
}

let nextBuildingId = 1;

export function constructBuilding(iso3, buildingId, cityId) {
  const cfg = BUILDING_TYPES[buildingId];
  if (!cfg) return { ok: false, reason: 'unknown' };
  const state = getCountryState(iso3);
  const buildings = getBuildings(iso3);
  if (!cityId || economyHooks.getCityOwner?.(cityId) !== iso3) return { ok: false, reason: 'not-owned' };
  const level = buildings.filter((b) => b.type === buildingId && (!b.cityId || economyHooks.getCityOwner?.(b.cityId) === iso3)).length;
  if (level >= cfg.maxLevel) return { ok: false, reason: 'max-level' };
  if (state.treasury < cfg.cost) return { ok: false, reason: 'no-treasury' };
  state.treasury -= cfg.cost;
  let id;
  do { id = `building-${nextBuildingId++}`; } while (buildings.some((building) => building.id === id));
  const building = { id, type: buildingId, cityId };
  buildings.push(building);
  return { ok: true, level: level + 1, cost: cfg.cost, building };
}

export function demolishBuilding(iso3, buildingId) {
  const state = getCountryState(iso3);
  const buildings = getBuildings(iso3);
  const index = buildings.findIndex((b) => b.id === buildingId);
  if (index < 0) return { ok: false, reason: 'unknown' };
  const building = buildings[index];
  if (building.cityId && economyHooks.getCityOwner?.(building.cityId) !== iso3) return { ok: false, reason: 'not-owned' };
  const refund = Math.floor((BUILDING_TYPES[building.type]?.cost || 0) * 0.5);
  buildings.splice(index, 1);
  state.treasury += refund;
  return { ok: true, refund };
}

export function getIncomeBreakdown(iso3) {
  const state = getCountryState(iso3);
  const buildings = getBuildings(iso3);
  const activeBuildings = buildings.filter((b) => !b.cityId || economyHooks.getCityOwner?.(b.cityId) === iso3);
  const count = (type) => activeBuildings.filter((b) => b.type === type).length;
  const factoryBonus = count('factories') * 200_000;
  const farmBonus = count('farms') * 120_000;
  const mineBonus = count('mines') * 160_000;
  const powerBonus = count('powerPlants') * 100_000;
  const cityBonus = economyHooks.getCityEconomyBonus?.(iso3) || 0;
  const lawModifier = getLawIncomeModifier(iso3);
  const partyModifier = getPartyIncomeModifier(iso3);
  const infraModifier = (count('infrastructure') * 8) + (count('powerPlants') * 2);
  const tradeModifier = economyHooks.getDiplomacyIncomeMod?.(iso3) || 0;
  const modifier = lawModifier + partyModifier + infraModifier + tradeModifier;
  const grossDaily = Math.max(0, Math.round((state.baseIncome + factoryBonus + farmBonus + mineBonus + powerBonus + cityBonus) * (1 + modifier / 100)));
  const armyUpkeep = economyHooks.getArmyUpkeep?.(iso3) || 0;
  const daily = grossDaily - armyUpkeep;

  return {
    base: state.baseIncome,
    factoryBonus,
    farmBonus,
    mineBonus,
    powerBonus,
    cityBonus,
    lawModifier,
    partyModifier,
    infraModifier,
    tradeModifier,
    modifier,
    grossDaily,
    armyUpkeep,
    daily,
  };
}

export function getDailyIncome(iso3) {
  return getIncomeBreakdown(iso3).daily;
}

export function getPoliticalPointsBreakdown(iso3) {
  const state = getCountryState(iso3);
  let lawModifier = 0;
  for (const lawId of Object.values(state.laws)) {
    const law = getLawById(lawId);
    if (law && typeof law.effects?.ppPerHour === 'number') {
      lawModifier += law.effects.ppPerHour;
    }
  }

  const totals = getPartyEffectTotals(getRulingParty(state));
  const partyModifier = totals.ppPerHour || 0;
  const total = Math.max(0, BASE_PP_PER_HOUR + lawModifier + partyModifier);

  return { base: BASE_PP_PER_HOUR, lawModifier, partyModifier, total };
}

export function getPoliticalPointsPerHour(iso3) {
  return getPoliticalPointsBreakdown(iso3).total;
}

export function getManpowerPerHour(iso3) {
  const state = getCountryState(iso3);
  let rate = 0;
  for (const lawId of Object.values(state.laws)) {
    const law = getLawById(lawId);
    if (law && typeof law.effects?.manpowerPerHour === 'number') {
      rate += law.effects.manpowerPerHour;
    }
  }
  return rate;
}

// ===== Циклы =====

export function runHourlyCycle(iso3) {
  const state = getCountryState(iso3);
  const ppRate = getPoliticalPointsPerHour(iso3);
  state.politicalPoints = Math.max(0, state.politicalPoints + ppRate);

  const mpRate = getManpowerPerHour(iso3);
  if (mpRate !== 0) {
    state.manpower = Math.max(0, state.manpower + mpRate);
  }
}

function getPartyBoostPerDay(state, partyId) {
  const boosts = state.boosts[partyId] || [];
  return boosts.reduce((sum, boost) => sum + boost.perDay, 0);
}

export function runDailyCycle(iso3) {
  const state = getCountryState(iso3);

  // 1. Начисляем дневной доход в казну (с учётом содержания армии)
  const income = getDailyIncome(iso3);
  state.treasury += income;
  if (state.treasury < 0) {
    state.treasury = 0;
    state.stability = clamp(state.stability - 0.5, 0, 100);
  }

  // 2. Меняем популярность партий: базовый дрейф + активные кампании
  const deltas = new Map(state.partyCatalog.map((party) => [party.id, party.dailySupport || 0]));

  for (const [partyId, boosts] of Object.entries(state.boosts)) {
    const active = boosts.filter((boost) => boost.remainingDays > 0);
    const total = active.reduce((sum, boost) => sum + boost.perDay, 0);
    if (total !== 0) {
      deltas.set(partyId, (deltas.get(partyId) || 0) + total);
    }
    // Тик кампании: остался ли ещё хотя бы один день
    for (const boost of active) boost.remainingDays -= 1;
    state.boosts[partyId] = active.filter((boost) => boost.remainingDays > 0);
    if (state.boosts[partyId].length === 0) delete state.boosts[partyId];
  }

  state.parties.forEach((party) => {
    party.support = Math.max(0, party.support + (deltas.get(party.id) || 0));
  });

  normalizeStateSupports(state);

  return { income };
}

// ===== Политические действия =====

function spendPoliticalPoints(state, cost) {
  if (state.politicalPoints < cost) {
    const missing = Math.ceil(cost - state.politicalPoints);
    return { ok: false, error: `Недостаточно полит. очков: нужно ещё ${missing}.` };
  }
  state.politicalPoints -= cost;
  return { ok: true };
}

export function boostPartyPopularity(iso3, partyId) {
  const state = getCountryState(iso3);
  const party = state.partyCatalog.find((item) => item.id === partyId);
  const action = ACTIONS.boostPopularity;

  if (!party) return { ok: false, error: 'Партия не найдена.' };

  const payment = spendPoliticalPoints(state, action.cost);
  if (!payment.ok) return payment;

  applyEffects(state, action.effects);

  const list = state.boosts[partyId] || (state.boosts[partyId] = []);
  list.push({
    perDay: action.partySupportPerDay,
    remainingDays: action.durationDays,
  });
  while (list.length > action.maxStacks) list.shift();

  return {
    ok: true,
    message: `Кампания запущена: «${party.shortName}» +${action.partySupportPerDay}% к поддержке ` +
      `на каждом дневном обновлении (${action.durationDays} дн.).`,
  };
}

export function conductRaids(iso3, partyId) {
  const state = getCountryState(iso3);
  const party = state.partyCatalog.find((item) => item.id === partyId);
  const action = ACTIONS.raids;

  if (!party) return { ok: false, error: 'Партия не найдена.' };

  const payment = spendPoliticalPoints(state, action.cost);
  if (!payment.ok) return payment;

  applyEffects(state, action.effects);

  const target = state.parties.find((item) => item.id === partyId);
  if (target) {
    target.support = Math.max(0, target.support + action.partySupportHit);
  }
  normalizeStateSupports(state);

  return {
    ok: true,
    message: `Рейды проведены против «${party.shortName}»: поддержка партии снижена.`,
  };
}

export function getReferendumInfo(iso3) {
  const rows = getPartyRows(iso3);
  const topParty = rows[0] || null;
  const threshold = ACTIONS.referendum.threshold;
  return {
    threshold,
    topParty,
    available: !!topParty && topParty.support >= threshold,
  };
}

export function conductReferendum(iso3) {
  const state = getCountryState(iso3);
  const action = ACTIONS.referendum;
  const info = getReferendumInfo(iso3);

  if (!info.available) {
    const topText = info.topParty
      ? `Сейчас максимум: «${info.topParty.shortName}» — ${formatSupport(info.topParty.support)}%.`
      : 'Нет данных о партиях.';
    return {
      ok: false,
      error: `Референдум недоступен: нужна поддержка партии не ниже ${action.threshold}%. ${topText}`,
    };
  }

  const payment = spendPoliticalPoints(state, action.cost);
  if (!payment.ok) return payment;

  applyEffects(state, action.effects);

  const previousParty = getRulingParty(state);
  const winnerRow = info.topParty;
  const winner = state.partyCatalog.find((party) => party.id === winnerRow.id);

  state.rulingPartyId = winner.id;
  state.leader = {
    name: winner.leader.name,
    portrait: winner.leader.portrait || '',
  };
  applyPartyInstantEffects(state, winner);

  return {
    ok: true,
    winner,
    previousParty,
    message: `Референдум завершён. Победила «${winner.name}» (${formatSupport(winnerRow.support)}%). ` +
      `Новый правитель — ${winner.leader.name}.`,
  };
}

export function formatSupport(value) {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

// Принудительный пересчёт/нормализация (например, после загрузки сохранения)
export function normalizeCountrySupports(iso3) {
  normalizeStateSupports(getCountryState(iso3));
}
