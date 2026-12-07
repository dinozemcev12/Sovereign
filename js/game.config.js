/**
 * ЕДИНЫЙ КОНФИГ государственной и политической системы Sovereign.
 *
 * Здесь в одном месте собраны все числа и тексты, которые отвечают за баланс:
 *   • базовый прирост полит. очков;
 *   • экономические законы и законы о людских ресурсах (ступени 1–5, стоимости, эффекты);
 *   • шаг цены законов и правило строгих переходов по соседним ступеням;
 *   • партии, их лидеры, баффы, дебаффы и политический курс;
 *   • стоимости и эффекты политических действий (популярность, рейды, референдум).
 *
 * Формат эффектов (effects / buffs / debuffs):
 *   incomeModifier  — модификатор дневного дохода, % (постоянный, пока активен закон/партия);
 *   stability       — изменение стабильности, % (разово);
 *   support         — изменение поддержки, % (разово);
 *   manpower        — изменение призывников, чел. (разово);
 *   manpowerPerHour — прирост призывников, чел./час (постоянный, пока активен закон);
 *   ppPerHour       — модификатор прироста полит. очков, ед./час (постоянный);
 *   popularityPerDay— изменение поддержки партии, %/день (в дневном цикле).
 */

// ===== Базовые показатели =====

// Базовый прирост полит. очков за 1 игровой час (до модификаторов законов и партии)
export const BASE_PP_PER_HOUR = 0.2;

// Базовый шаг стоимости закона: стоимость = шаг × ступень (150, 300, 450, 600, 750)
export const PP_COST_STEP = 150;

// Строгие переходы: принять можно только закон соседней ступени (текущая ±1)
export const STRICT_LAW_TIERS = true;

// Количество ступеней в каждой категории законов
export const MAX_LAW_TIER = 5;

// Стартовые законы для каждой страны
export const DEFAULT_STARTING_LAWS = {
  economy: 'laissez_faire',
  manpower: 'volunteer_only',
};

// Стоимость закона по его ступени: 1 → 150, 2 → 300, ... 5 → 750
export function getLawCost(tier) {
  return PP_COST_STEP * tier;
}

// ===== Метаданные эффектов (подписи и форматирование для тултипов) =====

export const EFFECT_META = {
  incomeModifier: { label: 'Доход в день', unit: '%', timing: 'passive' },
  stability: { label: 'Стабильность', unit: '%', timing: 'instant' },
  support: { label: 'Поддержка', unit: '%', timing: 'instant' },
  manpower: { label: 'Призывники', unit: '', timing: 'instant' },
  manpowerPerHour: { label: 'Призывники', unit: '/ч', timing: 'passive' },
  ppPerHour: { label: 'Полит. очки', unit: '/ч', timing: 'passive' },
  popularityPerDay: { label: 'Популярность партии', unit: '%/день', timing: 'daily' },
};

// ===== Категории законов (порядок отображения сверху вниз) =====

export const LAW_CATEGORIES = [
  { id: 'economy', title: 'Экономические законы', listId: 'economy-laws' },
  { id: 'manpower', title: 'Законы о людских ресурсах', listId: 'manpower-laws' },
];

function withComputedCost(law) {
  return { ...law, ppCost: getLawCost(law.tier) };
}

// ===== Экономические законы (ступени 1–5) =====

export const ECONOMY_LAWS = [
  {
    id: 'laissez_faire',
    name: 'Вольная экономика',
    shortDesc: 'Минимальное гос. вмешательство',
    fullDesc:
      'Государство почти не вмешивается в хозяйственную жизнь: низкие налоги, ' +
      'свободное ценообразование и минимум регулирования. Бизнес получает свободу, ' +
      'рынок оживает, а доходы бюджета растут. Плата за это — меньше контроля над ' +
      'экономикой и более скромные социальные гарантии.',
    tier: 1,
    effects: { incomeModifier: 25, stability: 4, support: 2, manpower: 0, ppPerHour: 0.1 },
  },
  {
    id: 'regulated_market',
    name: 'Регулируемый рынок',
    shortDesc: 'Государство регулирует ключевые отрасли',
    fullDesc:
      'Рынок остаётся частным, но государство регулирует ключевые отрасли, ' +
      'защищает конкуренцию и устанавливает социальные стандарты. ' +
      'Сбалансированный курс между свободой предпринимательства и заботой об обществе.',
    tier: 2,
    effects: { incomeModifier: 10, stability: 2, support: 3, manpower: 0, ppPerHour: 0 },
  },
  {
    id: 'state_capitalism',
    name: 'Госкапитализм',
    shortDesc: 'Крупные предприятия в госсобственности',
    fullDesc:
      'Крупнейшие предприятия, банки и ресурсные отрасли переходят под контроль ' +
      'государства. Малый бизнес сохраняется, экономика становится более управляемой, ' +
      'но всё сильнее зависит от решений власти и качества бюрократии.',
    tier: 3,
    effects: { incomeModifier: 5, stability: 1, support: 1, manpower: 0, ppPerHour: 0.05 },
  },
  {
    id: 'planned_economy',
    name: 'Плановая экономика',
    shortDesc: 'Государство планирует производство',
    fullDesc:
      'Государство централизованно планирует производство, цены и распределение ресурсов. ' +
      'Управляемость экономики растёт, часть общества поддерживает гарантии занятости, ' +
      'но эффективность и гибкость снижаются, а недовольство бюрократией усиливается.',
    tier: 4,
    effects: { incomeModifier: -15, stability: -4, support: 3, manpower: 0, ppPerHour: -0.05 },
  },
  {
    id: 'war_economy',
    name: 'Военная экономика',
    shortDesc: 'Экономика переведена на военные рельсы',
    fullDesc:
      'Экономика полностью переведена на нужды войны: заводы выпускают военную продукцию, ' +
      'ресурсы распределяются приказом, мобилизационная способность максимальна. ' +
      'Мирное потребление сокращается, стабильность и поддержка падают.',
    tier: 5,
    effects: { incomeModifier: -30, stability: -8, support: -6, manpowerPerHour: 1.5, ppPerHour: -0.1 },
  },
].map(withComputedCost);

// ===== Законы о людских ресурсах (ступени 1–5) =====

export const MANPOWER_LAWS = [
  {
    id: 'volunteer_only',
    name: 'Только волонтёры',
    shortDesc: 'Армия формируется исключительно добровольцами',
    fullDesc:
      'Вооружённые силы комплектуются исключительно на добровольной основе. ' +
      'Граждане не призываются на срочную службу, а армия остаётся профессиональной и ' +
      'мотивированной. Численность войск растёт медленно, зато общество относится к службе спокойно.',
    tier: 1,
    effects: { incomeModifier: 0, stability: 3, support: 2, manpowerPerHour: 0.5, ppPerHour: 0 },
  },
  {
    id: 'limited_conscription',
    name: 'Ограниченный призыв',
    shortDesc: 'Призыв части призывников на службу',
    fullDesc:
      'Государство призывает на срочную службу лишь часть призывников — по жребию и с учётом ' +
      'семейных обстоятельств. Это увеличивает армию без массового недовольства, ' +
      'но требует большего аппарата учёта и распределения.',
    tier: 2,
    effects: { incomeModifier: -5, stability: 0, support: -1, manpowerPerHour: 1.5, ppPerHour: 0 },
  },
  {
    id: 'full_conscription',
    name: 'Всеобщий призыв',
    shortDesc: 'Обязательная воинская повинность',
    fullDesc:
      'Все мужчины призывного возраста обязаны пройти военную службу. ' +
      'Армия быстро пополняется резервистами, однако часть общества недовольна ' +
      'потерей времени и ограничением личной свободы.',
    tier: 3,
    effects: { incomeModifier: -10, stability: -3, support: -3, manpowerPerHour: 3, ppPerHour: 0.05 },
  },
  {
    id: 'extended_conscription',
    name: 'Продлённая служба',
    shortDesc: 'Увеличенный срок службы',
    fullDesc:
      'Срок военной службы увеличен до 2–3 лет. Больше подготовленных бойцов остаётся ' +
      'в строю, но семьи и работодатели несут дополнительные потери, а недовольство растёт.',
    tier: 4,
    effects: { incomeModifier: -15, stability: -6, support: -6, manpowerPerHour: 4.5, ppPerHour: 0.05 },
  },
  {
    id: 'total_mobilization',
    name: 'Тотальная мобилизация',
    shortDesc: 'Мобилизация всех способных к службе',
    fullDesc:
      'На службу призываются все способные держать оружие, включая женщин и специалистов. ' +
      'Армия получает огромный людской ресурс, но экономика и общество испытывают ' +
      'тяжёлый шок: стабильность и поддержка резко падают.',
    tier: 5,
    effects: { incomeModifier: -20, stability: -12, support: -10, manpowerPerHour: 6.5, ppPerHour: -0.1 },
  },
].map(withComputedCost);

// Все законы одним списком
export const ALL_LAWS = [...ECONOMY_LAWS, ...MANPOWER_LAWS];

export function getLawList(categoryId) {
  return categoryId === 'manpower' ? MANPOWER_LAWS : ECONOMY_LAWS;
}

export function getLawById(lawId) {
  return ALL_LAWS.find((law) => law.id === lawId) || null;
}

export function findLaw(categoryId, lawId) {
  return getLawList(categoryId).find((law) => law.id === lawId) || null;
}

export function getAdjacentTiers(tier) {
  return [tier - 1, tier + 1].filter((t) => t >= 1 && t <= MAX_LAW_TIER);
}

// ===== Партии, их лидеры, баффы и дебаффы =====

/**
 * Каждая партия задаёт:
 *   description — полное описание (для тултипа);
 *   leader      — имя, роль/статус, портрет (пустая строка = заглушка), бонус к лояльности;
 *   axes        — политический курс по осям -100..+100;
 *   baseSupport — стартовая поддержка (нормализуется до 100%);
 *   dailySupport— дневной дрейф поддержки, %/день;
 *   buffs/debuffs — элементы { stat, value, text }.
 *                    stability/support/manpower применяются разово при приходе к власти,
 *                    incomeModifier/ppPerHour действуют постоянно, пока партия правит.
 */
export const PARTIES = [
  {
    id: 'national_revival',
    name: 'Партия национального возрождения',
    shortName: 'Национальное возрождение',
    ideology: 'Национал-консерватизм',
    color: '#d9534f',
    description:
      'Партия сильного государства и национального единства. Выступает за протекционизм, ' +
      'жёсткую внешнюю политику, поддержку армии и приоритет отечественного производителя. ' +
      'Считает, что порядок и суверенитет важнее международных обязательств.',
    baseSupport: 22,
    dailySupport: 0.1,
    leader: {
      name: 'Виктор Соколов',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 4,
    },
    axes: { authority: -30, economy: 40, military: -55, globalism: 65 },
    buffs: [
      { stat: 'incomeModifier', value: 10, text: '+10% к доходу в день' },
      { stat: 'stability', value: 3, text: '+3% стабильности при приходе к власти' },
      { stat: 'manpower', value: 8, text: '+8 призывников при приходе к власти' },
    ],
    debuffs: [
      { stat: 'support', value: -2, text: '−2% поддержки при приходе к власти' },
      { stat: 'ppPerHour', value: -0.02, text: '−0.02 полит. очков/ч' },
    ],
  },
  {
    id: 'social_democratic_union',
    name: 'Социал-демократический союз',
    shortName: 'Социал-демократы',
    ideology: 'Социал-демократия',
    color: '#e06c75',
    description:
      'Партия социальных гарантий, сильных общественных институтов и переговорного решения ' +
      'конфликтов. Требует роста расходов на медицину, образование и поддержку семей, ' +
      'но избегает крайностей как плановой, так и полностью свободной экономики.',
    baseSupport: 20,
    dailySupport: 0.05,
    leader: {
      name: 'Анна Ковалёва',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 2,
    },
    axes: { authority: 30, economy: -45, military: 35, globalism: -25 },
    buffs: [
      { stat: 'support', value: 4, text: '+4% поддержки при приходе к власти' },
      { stat: 'stability', value: 2, text: '+2% стабильности при приходе к власти' },
      { stat: 'ppPerHour', value: 0.03, text: '+0.03 полит. очков/ч' },
    ],
    debuffs: [
      { stat: 'incomeModifier', value: -5, text: '−5% к доходу в день' },
      { stat: 'manpower', value: -3, text: '−3 призывника при приходе к власти' },
    ],
  },
  {
    id: 'liberal_front',
    name: 'Либеральный фронт',
    shortName: 'Либеральный фронт',
    ideology: 'Либерализм',
    color: '#e5c07b',
    description:
      'Партия свободного рынка, частной инициативы и ограниченного государства. ' +
      'Выступает за снижение налогов, дерегулирование и открытую экономику. ' +
      'Социальные программы рассматривает как временную меру, а не постоянную основу бюджета.',
    baseSupport: 17,
    dailySupport: 0,
    leader: {
      name: 'Алексей Воронцов',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 0,
    },
    axes: { authority: 55, economy: 65, military: 45, globalism: -50 },
    buffs: [
      { stat: 'incomeModifier', value: 18, text: '+18% к доходу в день' },
      { stat: 'ppPerHour', value: 0.04, text: '+0.04 полит. очков/ч' },
    ],
    debuffs: [
      { stat: 'stability', value: -3, text: '−3% стабильности при приходе к власти' },
      { stat: 'support', value: -2, text: '−2% поддержки при приходе к власти' },
      { stat: 'manpower', value: -5, text: '−5 призывников при приходе к власти' },
    ],
  },
  {
    id: 'people_labour',
    name: 'Народно-трудовая партия',
    shortName: 'Народно-трудовая',
    ideology: 'Левый популизм',
    color: '#c678dd',
    description:
      'Партия трудящихся и социальной справедливости. Обещает защиту занятости, ' +
      'перераспределение доходов и контроль над крупным капиталом. Пользуется поддержкой ' +
      'профсоюзов, но её экономическая программа тревожит инвесторов и предпринимателей.',
    baseSupport: 16,
    dailySupport: 0.08,
    leader: {
      name: 'Мария Лебедева',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 3,
    },
    axes: { authority: 20, economy: -70, military: 20, globalism: -15 },
    buffs: [
      { stat: 'support', value: 5, text: '+5% поддержки при приходе к власти' },
      { stat: 'stability', value: 3, text: '+3% стабильности при приходе к власти' },
    ],
    debuffs: [
      { stat: 'incomeModifier', value: -12, text: '−12% к доходу в день' },
      { stat: 'ppPerHour', value: -0.03, text: '−0.03 полит. очков/ч' },
      { stat: 'manpower', value: -2, text: '−2 призывника при приходе к власти' },
    ],
  },
  {
    id: 'order_and_law',
    name: 'Партия порядка и закона',
    shortName: 'Порядок и закон',
    ideology: 'Консерватизм',
    color: '#61afef',
    description:
      'Партия сильной вертикали власти, дисциплины и борьбы с преступностью. ' +
      'Делает ставку на правопорядок, армию и традиционные институты. ' +
      'Готова ограничивать гражданские свободы ради управляемости и безопасности.',
    baseSupport: 15,
    dailySupport: -0.05,
    leader: {
      name: 'Сергей Грачёв',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 5,
    },
    axes: { authority: -45, economy: 20, military: -30, globalism: 20 },
    buffs: [
      { stat: 'stability', value: 5, text: '+5% стабильности при приходе к власти' },
      { stat: 'manpower', value: 10, text: '+10 призывников при приходе к власти' },
    ],
    debuffs: [
      { stat: 'support', value: -3, text: '−3% поддержки при приходе к власти' },
      { stat: 'incomeModifier', value: -6, text: '−6% к доходу в день' },
      { stat: 'ppPerHour', value: -0.02, text: '−0.02 полит. очков/ч' },
    ],
  },
  {
    id: 'green_alternative',
    name: 'Зелёная альтернатива',
    shortName: 'Зелёные',
    ideology: 'Экологизм',
    color: '#98c379',
    description:
      'Партия экологической модернизации, чистой энергии и устойчивого развития. ' +
      'Требует жёстких экологических стандартов и перехода к возобновляемой энергетике. ' +
      'Её программы популярны в городах, но ограничивают промышленность и армию.',
    baseSupport: 10,
    dailySupport: 0.03,
    leader: {
      name: 'Ольга Миронова',
      role: 'Председатель партии',
      portrait: '',
      loyaltyBonus: 1,
    },
    axes: { authority: 40, economy: -20, military: 60, globalism: -40 },
    buffs: [
      { stat: 'support', value: 3, text: '+3% поддержки при приходе к власти' },
      { stat: 'incomeModifier', value: 5, text: '+5% к доходу в день' },
      { stat: 'stability', value: 2, text: '+2% стабильности при приходе к власти' },
    ],
    debuffs: [
      { stat: 'manpower', value: -8, text: '−8 призывников при приходе к власти' },
      { stat: 'ppPerHour', value: -0.05, text: '−0.05 полит. очков/ч' },
    ],
  },
];

export function getPartyById(partyId) {
  return PARTIES.find((party) => party.id === partyId) || null;
}

// Суммарные эффекты партии по всем баффам и дебаффам
export function getPartyEffectTotals(party) {
  const totals = {};
  if (!party) return totals;
  for (const item of [...(party.buffs || []), ...(party.debuffs || [])]) {
    totals[item.stat] = (totals[item.stat] || 0) + item.value;
  }
  return totals;
}

// ===== Политические действия =====

export const ACTIONS = {
  boostPopularity: {
    id: 'boost_popularity',
    name: 'Увеличить популярность',
    description:
      'Организовать кампанию в поддержку выбранной партии: митинги, агитация, заказные ' +
      'публикации и работа с местными отделениями. Поддержка партии будет расти на каждом ' +
      'дневном обновлении в течение нескольких дней. Кампания стоит полит. очков и слегка ' +
      'бьёт по стабильности, зато повышает общую поддержку власти.',
    cost: 100,
    target: 'party',
    effects: { stability: -1, support: 1 },
    partySupportPerDay: 2.5,
    durationDays: 3,
    maxStacks: 3,
  },
  raids: {
    id: 'raids',
    name: 'Провести рейды',
    description:
      'Провести проверки, обыски и информационную кампанию против выбранной партии. ' +
      'Её поддержка немедленно снижается, а освободившиеся проценты перераспределяются ' +
      'между остальными партиями. Метод эффективен, но подрывает стабильность и доверие общества.',
    cost: 80,
    target: 'party',
    effects: { stability: -3, support: -2 },
    partySupportHit: -4,
  },
  referendum: {
    id: 'referendum',
    name: 'Провести референдум',
    description:
      'Назначить референдум о доверии действующей власти. Проводится только при поддержке ' +
      'хотя бы одной партии не ниже 50%. Побеждает самая популярная партия: она становится ' +
      'правящей, её баффы и дебаффы активируются, а лидер партии становится правителем страны.',
    cost: 250,
    target: 'none',
    threshold: 50,
    effects: { stability: -5 },
  },
};

export const ACTION_LIST = Object.values(ACTIONS);
