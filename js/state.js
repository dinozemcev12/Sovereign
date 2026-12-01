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

const stateCache = new Map();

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

const LEADER_GIVEN_NAMES = {
  male: ['Александр', 'Андрей', 'Борис', 'Вадим', 'Валерий', 'Василий', 'Виктор', 'Владимир', 'Георгий', 'Даниил', 'Дмитрий', 'Евгений', 'Иван', 'Игорь', 'Константин', 'Лев', 'Максим', 'Михаил', 'Николай', 'Олег', 'Павел', 'Пётр', 'Роман', 'Сергей', 'Станислав', 'Тимур', 'Фёдор', 'Юрий', 'Ярослав', 'Арсений'],
  female: ['Александра', 'Алина', 'Алёна', 'Анна', 'Валентина', 'Варвара', 'Вера', 'Виктория', 'Галина', 'Дарья', 'Екатерина', 'Елена', 'Ирина', 'Кира', 'Ксения', 'Лариса', 'Лидия', 'Любовь', 'Мария', 'Надежда', 'Наталья', 'Ольга', 'Полина', 'Раиса', 'Светлана', 'Тамара', 'Татьяна', 'Ульяна', 'Юлия', 'Яна'],
};
const LEADER_SURNAMES = ['Агапов', 'Алексеев', 'Андреев', 'Белов', 'Богданов', 'Борисов', 'Васильев', 'Виноградов', 'Волков', 'Воробьёв', 'Гаврилов', 'Голубев', 'Горбачёв', 'Громов', 'Давыдов', 'Данилов', 'Дорофеев', 'Егоров', 'Ершов', 'Жуков', 'Захаров', 'Зорин', 'Ильин', 'Казаков', 'Калинин', 'Карпов', 'Климов', 'Ковалёв', 'Комаров', 'Кондратьев', 'Королёв', 'Котов', 'Крылов', 'Кузнецов', 'Лазарев', 'Лебедев', 'Макаров', 'Мартынов', 'Медведев', 'Миронов', 'Михайлов', 'Морозов', 'Назаров', 'Никитин', 'Орлов', 'Осипов', 'Павлов', 'Петров', 'Поляков', 'Попов', 'Романов', 'Савельев', 'Семёнов', 'Сидоров', 'Смирнов', 'Соколов', 'Соловьёв', 'Степанов', 'Тарасов', 'Титов', 'Фёдоров', 'Филиппов', 'Харитонов', 'Цветков', 'Чернов', 'Шестаков', 'Щербаков', 'Яковлев'];

function getCountryLeaderName(iso3, party) {
  const feminine = /Анна|Мария|Ольга/.test(party.leader.name);
  const givenNames = LEADER_GIVEN_NAMES[feminine ? 'female' : 'male'];
  const seed = hashString(iso3);
  const given = givenNames[seed % givenNames.length];
  const fatherName = LEADER_GIVEN_NAMES.male[Math.floor(seed / givenNames.length) % LEADER_GIVEN_NAMES.male.length];
  const patronymicStem = fatherName.replace(/ий$/, 'и').replace(/й$/, 'е').replace(/ь$/, '');
  const patronymic = `${patronymicStem}${feminine ? 'евна' : 'евич'}`;
  const surname = LEADER_SURNAMES[Math.floor(seed / (givenNames.length * LEADER_GIVEN_NAMES.male.length)) % LEADER_SURNAMES.length];
  return `${given} ${patronymic} ${feminine ? surname + 'а' : surname}`;
}

const PARTY_PORTRAITS = {
  national_revival: 'portraits/men/National Revival/leader.jpg',
  social_democratic_union: 'portraits/women/Social Democrats/leader.jpg',
  liberal_front: 'portraits/men/Liberal Front/leader.jpg',
  people_labour: "portraits/women/People's Labour/leader.jpg",
  order_and_law: 'portraits/men/Order and Law/leader.jpg',
  green_alternative: 'portraits/women/Greens/leader.jpg',
};

// Детерминированный генератор: одна и та же страна всегда получает одинаковые стартовые данные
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
  const rng = mulberry32(hashString(iso3));

  const baseStability = 45 + Math.floor(rng() * 45); // 45..89
  const baseSupport = 30 + Math.floor(rng() * 50);   // 30..79
  const baseManpower = 40 + Math.floor(rng() * 80);  // 40..119
  const baseIncome = Math.round((1 + rng() * 4) * 1_000_000); // 1..5 млн
  const treasury = Math.round((100 + rng() * 900) * 1_000_000); // 100..1000 млн
  const politicalPoints = Math.round(50 + rng() * 50); // 50..100

  // Стартовая поддержка партий: базовые значения + небольшой детерминированный разброс
  const rawSupport = PARTIES.map((party) =>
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
    parties: PARTIES.map((party, index) => ({
      id: party.id,
      support: normalizedSupport[index],
    })),
    rulingPartyId: PARTIES[rulingIndex].id,
    // Активные кампании: partyId -> [{ perDay, remainingDays }]
    boosts: {},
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

// ===== Правитель, партии и политический курс =====

export function getRulingParty(state) {
  return getPartyById(state.rulingPartyId) || PARTIES[0];
}

export function getPartyRows(iso3) {
  const state = getCountryState(iso3);
  const displayed = getDisplayedSupports(state);

  const rows = PARTIES.map((party, index) => ({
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
  const index = PARTIES.findIndex((party) => party.id === partyId);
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
    name: getCountryLeaderName(iso3, party),
    role: party.leader.role,
    portrait: PARTY_PORTRAITS[party.id] || party.leader.portrait || '',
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

export function getIncomeBreakdown(iso3) {
  const state = getCountryState(iso3);
  const lawModifier = getLawIncomeModifier(iso3);
  const partyModifier = getPartyIncomeModifier(iso3);
  const modifier = lawModifier + partyModifier;
  const daily = Math.max(0, Math.round(state.baseIncome * (1 + modifier / 100)));

  return {
    base: state.baseIncome,
    lawModifier,
    partyModifier,
    modifier,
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

  // 1. Начисляем дневной доход в казну
  const income = getDailyIncome(iso3);
  state.treasury = Math.max(0, state.treasury + income);

  // 2. Меняем популярность партий: базовый дрейф + активные кампании
  const deltas = new Map(PARTIES.map((party) => [party.id, party.dailySupport || 0]));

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
  const party = getPartyById(partyId);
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
  const party = getPartyById(partyId);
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
  const winner = getPartyById(winnerRow.id);

  state.rulingPartyId = winner.id;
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
