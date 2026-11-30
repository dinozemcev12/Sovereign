/**
 * Точка входа. ES-модуль, подключается как <script type="module">.
 */
import { Game } from './game.js';
import { Timeline } from './timeline.js';

const canvas = document.getElementById('game');
const loader = document.getElementById('loader');
const tooltip = document.getElementById('tooltip');

let selectedCountry = null;

const game = new Game(canvas, {
  map: {
    tilesUrl: 'tiles',
    worldWidth: 28800,
    worldHeight: 14400,
    resolutionScale: 3,
    tileSize: 2160,
    maxLevel: 6,
  },
  countriesData: 'data/countries_2000_proper.geojson',
  citiesData: 'data/cities_expanded.geojson',
  language: localStorage.getItem('sovereign_lang') || 'ru',
  onReady: () => {
    loader.style.display = 'none';
    // Игровой цикл запускается из главного меню / выбора страны
    showMainMenu();
  },
  onCountrySelect: (country) => {
    selectedCountry = country;

    // В режиме выбора страны показываем карточку страны слева
    if (isCountrySelectionMode) {
      if (country) {
        selectedCountryForStart = country;
        showCountryCard(country);
      } else {
        hideCountryCard();
      }
      return;
    }
  }
});

// Выбранная страна перед стартом игры (выбирается на карте ЛКМ)
let selectedCountryForStart = null;
let isCountrySelectionMode = false;

// ---------- Флаги стран (ISO3 -> ISO2 -> файл flags/{iso2}.webp) ----------
const ISO3_TO_ISO2 = {
  RUS: 'RU', USA: 'US', CHN: 'CN', GBR: 'GB', FRA: 'FR', DEU: 'DE', JPN: 'JP', IND: 'IN',
  BRA: 'BR', CAN: 'CA', AUS: 'AU', ZAF: 'ZA', ARG: 'AR', MEX: 'MX', IDN: 'ID', TUR: 'TR',
  SAU: 'SA', EGY: 'EG', NGA: 'NG', ETH: 'ET', KEN: 'KE', MAR: 'MA', DZA: 'DZ', TUN: 'TN',
  LIB: 'LY', SDN: 'SD', SOM: 'SO', SSD: 'SS', DRC: 'CD', COD: 'CD', AGO: 'AO', ZMB: 'ZM', ZWE: 'ZW',
  NAM: 'NA', BWA: 'BW', MOZ: 'MZ', MDG: 'MG', CMR: 'CM', NER: 'NE', MLI: 'ML', BFA: 'BF',
  SEN: 'SN', GIN: 'GN', CIV: 'CI', LBR: 'LR', SLE: 'SL', TGO: 'TG', BEN: 'BJ', GHA: 'GH',
  TZA: 'TZ', UGA: 'UG', RWA: 'RW', BDI: 'BI', CAF: 'CF', TCD: 'TD',
  COG: 'CG', GAB: 'GA', GNQ: 'GQ', STP: 'ST', ERI: 'ER', DJI: 'DJ', COM: 'KM', MUS: 'MU',
  SYC: 'SC', MDV: 'MV', LKA: 'LK', BGD: 'BD', NPL: 'NP', BTN: 'BT', MMR: 'MM', THA: 'TH',
  LAO: 'LA', KHM: 'KH', VNM: 'VN', PHL: 'PH', MYS: 'MY', SGP: 'SG', IDN: 'ID', TLS: 'TL',
  PNG: 'PG', FJI: 'FJ', SLB: 'SB', VUT: 'VU', NCL: 'NC', PYF: 'PF', WSM: 'WS', TON: 'TO',
  KIR: 'KI', NRU: 'NR', TUV: 'TV', MHL: 'MH', PLW: 'PW', FSM: 'FM', CAN: 'CA', USA: 'US',
  MEX: 'MX', GTM: 'GT', BLZ: 'BZ', SLV: 'SV', HND: 'HN', NIC: 'NI', CRI: 'CR', PAN: 'PA',
  CUB: 'CU', DOM: 'DO', HTI: 'HT', JAM: 'JM', TTO: 'TT', BRB: 'BB', LCA: 'LC', GRD: 'GD',
  VCT: 'VC', DMA: 'DM', ATG: 'AG', KNA: 'KN', BLM: 'BL', SXM: 'SX', BES: 'BQ',
  COL: 'CO', VEN: 'VE', ECU: 'EC', PER: 'PE', BOL: 'BO', PRY: 'PY', URY: 'UY', CHL: 'CL',
  ESP: 'ES', PRT: 'PT', ITA: 'IT', NLD: 'NL', BEL: 'BE', CHE: 'CH', AUT: 'AT', SWE: 'SE',
  NOR: 'NO', DNK: 'DK', FIN: 'FI', ISL: 'IS', IRL: 'IE', LUX: 'LU', LIE: 'LI', MON: 'MC',
  AND: 'AD', SMR: 'SM', VAT: 'VA', MCO: 'MC', GRC: 'GR', CYP: 'CY', MLT: 'MT', ALB: 'AL',
  HRV: 'HR', BIH: 'BA', SRB: 'RS', MNE: 'ME', MKD: 'MK', SVN: 'SI', SVK: 'SK', CZE: 'CZ',
  POL: 'PL', HUN: 'HU', ROU: 'RO', BGR: 'BG', UKR: 'UA', MDA: 'MD', BLR: 'BY', LTU: 'LT',
  LVA: 'LV', EST: 'EE', GEO: 'GE', ARM: 'AM', AZE: 'AZ', KAZ: 'KZ', UZB: 'UZ', TKM: 'TM',
  KGZ: 'KG', TJK: 'TJ', AFG: 'AF', PAK: 'PK', IRN: 'IR', IRQ: 'IQ', SYR: 'SY', JOR: 'JO',
  LBN: 'LB', ISR: 'IL', PSE: 'PS', KWT: 'KW', BHR: 'BH', QAT: 'QA', ARE: 'AE', OMN: 'OM',
  YEM: 'YE', MNG: 'MN', PRK: 'KP', KOR: 'KR', HKG: 'HK', MAC: 'MO', TWN: 'TW',
  // Остальные страны и территории
  BHS: 'BS', BMU: 'BM', BRN: 'BN', 'CS-KM': 'XK', CYN: 'CYN', FLK: 'FK', GAZA: 'PS',
  GMB: 'GM', GNB: 'GW', GRL: 'GL', GUF: 'GF', GUY: 'GY', LBY: 'LBY', LSO: 'LS',
  MRT: 'MR', MWI: 'MW', NZL: 'NZ', PRI: 'PR', SUR: 'SR', SWZ: 'SZ',
  // Сомалиленд — непризнанная территория, свой файл флага
  SML: 'SML',
  // Западная Сахара
  ESH: 'ESH',
};

function iso3ToFlagUrl(iso3) {
  const iso2 = ISO3_TO_ISO2[iso3];
  if (!iso2) return '';
  return `flags/${iso2.toLowerCase()}.webp`;
}

// Название страны с учётом текущего языка
function getCountryName(country) {
  if (!country) return '—';
  if (i18n.lang === 'ru' && country.nameRu) return country.nameRu;
  return country.name;
}

// ---------- Статистика страны ----------
// Кэш статистик стран (генерируются детерминированно по ISO3)
const countryStatsCache = new Map();

// Кэш текущих полит. очков (изменяются во времени)
const countryPoliticalPointsCache = new Map();

// Кэзны стран (доллары)
const countryTreasuryCache = new Map();

// Ежедневный доход стран
const countryDailyIncomeCache = new Map();

function getTreasury(iso3) {
  if (!countryTreasuryCache.has(iso3)) {
    // Стартовая казна: 100 млн - 1 млрд в зависимости от страны
    const stats = getCountryStats(iso3, null);
    const baseTreasury = stats ? 100000000 + (stats.manpower / 1000) * 50000 : 100000000;
    countryTreasuryCache.set(iso3, Math.floor(baseTreasury));
  }
  return countryTreasuryCache.get(iso3);
}

function setTreasury(iso3, value) {
  countryTreasuryCache.set(iso3, Math.max(0, Math.floor(value)));
}

function addTreasury(iso3, amount) {
  const current = getTreasury(iso3);
  setTreasury(iso3, current + amount);
}

function getDailyIncome(iso3) {
  if (!countryDailyIncomeCache.has(iso3)) {
    const stats = getCountryStats(iso3, null);
    // Базовый доход: 1-5 млн в день в зависимости от призывного ресурса и стабильности
    const baseIncome = stats ? Math.floor((stats.manpower / 1000) * 100 * (stats.stability / 100)) : 1000000;
    countryDailyIncomeCache.set(iso3, Math.max(100000, baseIncome));
  }
  return countryDailyIncomeCache.get(iso3);
}

function formatMoney(amount) {
  return '$' + Math.floor(amount).toLocaleString('ru-RU');
}

function getCurrentPoliticalPoints(iso3) {
  if (!countryPoliticalPointsCache.has(iso3)) {
    const stats = getCountryStats(iso3, null);
    countryPoliticalPointsCache.set(iso3, stats.politicalPoints);
  }
  return countryPoliticalPointsCache.get(iso3);
}

function setCurrentPoliticalPoints(iso3, value) {
  countryPoliticalPointsCache.set(iso3, Math.max(0, Math.floor(value)));
}

function addPoliticalPoints(iso3, amount) {
  const current = getCurrentPoliticalPoints(iso3);
  setCurrentPoliticalPoints(iso3, current + amount);
}

function generateCountryStats(iso3, countryData) {
  // Детерминированная генерация на основе ISO3
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  // Базовые значения с вариацией
  const basePoliticalPoints = 50 + (Math.abs(hash) % 50); // 50-100
  const baseStability = 40 + (Math.abs(hash * 3) % 60);   // 40-100%
  const baseWarSupport = 20 + (Math.abs(hash * 7) % 60);  // 20-80%
  // Пассивный рост полит. очков в час: 0.5 - 3.0 (зависит от страны)
  const politicalPointsPerHour = 0.5 + (Math.abs(hash * 13) % 250) / 100; // 0.5 - 3.0
  
  // Призывной ресурс — примерно 1-5% от населения (грубая оценка по площади)
  // Используем площадь геометрии как прокси для населения
  let area = 1;
  if (countryData?.geometry) {
    // Грубая оценка площади в км² из координат
    const geom = countryData.geometry;
    if (geom.type === 'Polygon') {
      area = Math.abs(polygonArea(geom.coordinates[0]));
    } else if (geom.type === 'MultiPolygon') {
      area = geom.coordinates.reduce((sum, poly) => sum + Math.abs(polygonArea(poly[0])), 0);
    }
  }
  // Масштабируем: 100000 км² ≈ 10 млн чел → призывной ресурс ~200к
  const manpower = Math.floor((area / 100000) * 200000 * (0.5 + (Math.abs(hash * 11) % 100) / 100));
  
  return {
    politicalPoints: basePoliticalPoints,
    politicalPointsPerHour,
    stability: baseStability,
    warSupport: baseWarSupport,
    manpower: manpower
  };
}

// ===== Данные для меню страны =====

// Лидеры стран (детерминированные по ISO3)
const LEADER_DATA = {
  RUS: { name: 'Владимир Путин', title: 'Президент', popularity: 72, loyalty: 85, portrait: '' },
  USA: { name: 'Джо Байден', title: 'Президент', popularity: 42, loyalty: 60, portrait: '' },
  CHN: { name: 'Си Цзиньпин', title: 'Председатель КНР', popularity: 78, loyalty: 92, portrait: '' },
  GBR: { name: 'Риши Сунак', title: 'Премьер-министр', popularity: 35, loyalty: 55, portrait: '' },
  FRA: { name: 'Эммануэль Макрон', title: 'Президент', popularity: 38, loyalty: 58, portrait: '' },
  DEU: { name: 'Олаф Шольц', title: 'Канцлер', popularity: 40, loyalty: 62, portrait: '' },
  JPN: { name: 'Фумио Кисида', title: 'Премьер-министр', popularity: 33, loyalty: 52, portrait: '' },
  IND: { name: 'Нарендра Моди', title: 'Премьер-министр', popularity: 68, loyalty: 78, portrait: '' },
  BRA: { name: 'Лула да Сильва', title: 'Президент', popularity: 48, loyalty: 65, portrait: '' },
  CAN: { name: 'Джастин Трюдо', title: 'Премьер-министр', popularity: 36, loyalty: 55, portrait: '' },
  AUS: { name: 'Энтони Албанизи', title: 'Премьер-министр', popularity: 45, loyalty: 60, portrait: '' },
  // Остальные - генерируются процедурно
};

function getLeaderData(iso3) {
  if (LEADER_DATA[iso3]) return LEADER_DATA[iso3];
  
  // Процедурная генерация для остальных стран
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  const firstNames = ['Александр', 'Михаил', 'Дмитрий', 'Сергей', 'Андрей', 'Алексей', 'Владимир', 'Николай', 'Иван', 'Павел'];
  const lastNames = ['Иванов', 'Петров', 'Сидоров', 'Смирнов', 'Кузнецов', 'Попов', 'Соколов', 'Лебедев', 'Козлов', 'Новиков'];
  const titles = ['Президент', 'Премьер-министр', 'Король', 'Канцлер', 'Вождь', 'Глава государства'];
  
  return {
    name: `${firstNames[Math.abs(hash) % firstNames.length]} ${lastNames[Math.abs(hash * 3) % lastNames.length]}`,
    title: titles[Math.abs(hash * 7) % titles.length],
    popularity: 30 + (Math.abs(hash * 11) % 50), // 30-80%
    loyalty: 40 + (Math.abs(hash * 13) % 50),   // 40-90%
    portrait: ''
  };
}

// Политический курс (оси: авторитаризм-демократия, левые-правые, милитаризм-пацифизм, глобализм-национализм)
const POLITICAL_AXES = [
  { id: 'authority', label: 'Авторитаризм ↔ Демократия', left: 'Авторитаризм', right: 'Демократия' },
  { id: 'economy', label: 'Левые ↔ Правые (экономика)', left: 'Левые (социализм)', right: 'Правые (капитализм)' },
  { id: 'military', label: 'Милитаризм ↔ Пацифизм', left: 'Милитаризм', right: 'Пацифизм' },
  { id: 'globalism', label: 'Глобализм ↔ Национализм', left: 'Глобализм', right: 'Национализм' },
];

function getPoliticalCourse(iso3) {
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  return {
    authority: -100 + (Math.abs(hash) % 201),      // -100 to 100
    economy: -100 + (Math.abs(hash * 3) % 201),    // -100 to 100
    military: -100 + (Math.abs(hash * 7) % 201),   // -100 to 100
    globalism: -100 + (Math.abs(hash * 11) % 201)  // -100 to 100
  };
}

// Партии
const PARTY_TEMPLATES = [
  { name: 'Коммунистическая партия', ideology: 'Коммунизм', color: '#CC0000', baseSupport: 15 },
  { name: 'Социалистическая партия', ideology: 'Социализм', color: '#FF0000', baseSupport: 12 },
  { name: 'Социал-демократы', ideology: 'Социал-демократия', color: '#E60000', baseSupport: 18 },
  { name: 'Либеральная партия', ideology: 'Либерализм', color: '#FFD700', baseSupport: 14 },
  { name: 'Консервативная партия', ideology: 'Консервативизм', color: '#0033A0', baseSupport: 16 },
  { name: 'Националистическая партия', ideology: 'Национализм', color: '#000000', baseSupport: 10 },
  { name: 'Зелёные', ideology: 'Экологизм', color: '#00A000', baseSupport: 8 },
  { name: 'Либертарианцы', ideology: 'Либертарианство', color: '#FFD700', baseSupport: 5 },
];

function getParties(iso3) {
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  // Выбираем 4-6 партий для страны
  const partyCount = 4 + (Math.abs(hash) % 3);
  const shuffled = [...PARTY_TEMPLATES].sort(() => 0.5 - Math.random());
  const selected = shuffled.slice(0, partyCount);
  
  // Распределяем поддержку
  let remaining = 100;
  return selected.map((party, i) => {
    let support;
    if (i === selected.length - 1) {
      support = remaining;
    } else {
      const max = remaining - (selected.length - i - 1) * 5;
      support = Math.floor(5 + Math.random() * Math.max(5, max - 5));
      remaining -= support;
    }
    return { ...party, support: Math.max(1, support) };
  }).sort((a, b) => b.support - a.support);
}

// Типы правительств
const GOVERNMENT_TYPES = [
  { type: 'Президентская республика', ideologies: ['Либерализм', 'Консервативизм', 'Национализм'] },
  { type: 'Парламентская республика', ideologies: ['Социал-демократия', 'Либерализм', 'Консервативизм'] },
  { type: 'Конституционная монархия', ideologies: ['Консервативизм', 'Либерализм', 'Традиционализм'] },
  { type: 'Абсолютная монархия', ideologies: ['Традиционализм', 'Авторитаризм', 'Национализм'] },
  { type: 'Одно партийная диктатура', ideologies: ['Коммунизм', 'Фашизм', 'Национализм'] },
  { type: 'Военная хунта', ideologies: ['Милитаризм', 'Авторитаризм', 'Национализм'] },
  { type: 'Теократия', ideologies: ['Фундаментализм', 'Традиционализм', 'Консервативизм'] },
];

function getGovernment(iso3) {
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  const gov = GOVERNMENT_TYPES[Math.abs(hash) % GOVERNMENT_TYPES.length];
  const ideology = gov.ideologies[Math.abs(hash * 3) % gov.ideologies.length];
  
  return { type: gov.type, ideology };
}

// Реформы
const REFORMS = [
  { id: 'universal_suffrage', name: 'Всеобщее избирательное право', desc: 'Право голоса для всех взрослых граждан', category: 'political', cost: 100 },
  { id: 'free_press', name: 'Свобода прессы', desc: 'Независимые СМИ без цензуры', category: 'political', cost: 150 },
  { id: 'term_limits', name: 'Ограничение сроков власти', desc: 'Максимально 2 срока у власти', category: 'political', cost: 80 },
  { id: 'judicial_independence', name: 'Независимый суд', desc: 'Судебная система не подвластна исполнительной власти', category: 'political', cost: 120 },
  { id: 'anti_corruption', name: 'Антикоррупционные меры', desc: 'Прозрачность госрасходов и наказание за коррупцию', category: 'political', cost: 200 },
  { id: 'decentralization', name: 'Децентрализация власти', desc: 'Передача полномочий регионам', category: 'political', cost: 100 },
];

function getCountryReforms(iso3) {
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  // Каждая страна имеет случайный набор принятых реформ
  return REFORMS.map(reform => ({
    ...reform,
    active: (Math.abs(hash * (reform.id.charCodeAt(0) || 1)) % 100) < 40 // 40% шанс
  }));
}

// Законы о людских ресурсах
const MANPOWER_LAWS = [
  { id: 'volunteer_only', name: 'Только волонтёры', desc: 'Армия формируется исключительно на добровольной основе', manpowerFactor: 0.5, stability: 5, ppCost: 0 },
  { id: 'limited_conscription', name: 'Ограниченный призыв', desc: 'Призыв части призывников на срочную службу', manpowerFactor: 1.0, stability: 0, ppCost: 50 },
  { id: 'full_conscription', name: 'Всеобщий призыв', desc: 'Обязательная воинская повинность для всех мужчин', manpowerFactor: 1.5, stability: -5, ppCost: 100 },
  { id: 'extended_conscription', name: 'Продлённая служба', desc: 'Срок службы увеличен до 2-3 лет', manpowerFactor: 1.8, stability: -10, ppCost: 150 },
  { id: 'total_mobilization', name: 'Тотальная мобилизация', desc: 'Мобилизация всех способных к службе, включая женщин', manpowerFactor: 2.5, stability: -20, ppCost: 300 },
];

// Экономические законы
const ECONOMY_LAWS = [
  { id: 'laissez_faire', name: 'Вольная экономика', desc: 'Минимальное гос. вмешательство, низкие налоги', gdpFactor: 1.1, stability: 5, ppCost: 0 },
  { id: 'regulated_market', name: 'Регулируемый рынок', desc: 'Государство регулирует ключевые сектора', gdpFactor: 1.0, stability: 0, ppCost: 50 },
  { id: 'state_capitalism', name: 'Госкапитализм', desc: 'Крупные предприятия в госсобственности', gdpFactor: 0.95, stability: 5, ppCost: 100 },
  { id: 'planned_economy', name: 'Плановая экономика', desc: 'Государство планирует производство и цены', gdpFactor: 0.85, stability: 10, ppCost: 200 },
  { id: 'war_economy', name: 'Военная экономика', desc: 'Экономика полностью переведена на военные рельсы', gdpFactor: 0.7, stability: -10, ppCost: 300 },
];

function getCountryLaws(iso3) {
  let hash = 0;
  for (let i = 0; i < iso3.length; i++) {
    hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
    hash |= 0;
  }
  
  // Случайный текущий закон для каждой категории
  const manpowerLaw = MANPOWER_LAWS[Math.abs(hash) % MANPOWER_LAWS.length].id;
  const economyLaw = ECONOMY_LAWS[Math.abs(hash * 3) % ECONOMY_LAWS.length].id;
  
  return { manpowerLaw, economyLaw };
}

// Вспомогательная функция для площади полигона (в градусах^2, примерно)
function polygonArea(coords) {
  let area = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    area += coords[i][0] * coords[i + 1][1] - coords[i + 1][0] * coords[i][1];
  }
  return area / 2;
}

function getCountryStats(iso3, countryData) {
  if (!countryStatsCache.has(iso3)) {
    countryStatsCache.set(iso3, generateCountryStats(iso3, countryData));
  }
  return countryStatsCache.get(iso3);
}

// Обновление верхней панели страны
function updateTopPanel(country) {
  const flagEl = document.getElementById('top-panel-flag');
  const stats = country ? getCountryStats(country.iso3, country) : null;
  const currentPP = country ? getCurrentPoliticalPoints(country.iso3) : null;
  
  if (country && flagEl) {
    const flagUrl = iso3ToFlagUrl(country.iso3);
    flagEl.innerHTML = flagUrl ? `<img src="${flagUrl}" alt="${country.iso3}" loading="lazy">` : '';
    flagEl.style.background = flagUrl ? 'transparent' : '#333';
  } else if (flagEl) {
    flagEl.innerHTML = '';
    flagEl.style.background = '#333';
  }
  
  // Обновляем значения статистик
  const ppEl = document.getElementById('stat-political-points');
  const stabEl = document.getElementById('stat-stability');
  const wsEl = document.getElementById('stat-war-support');
  const mpEl = document.getElementById('stat-manpower');
  
  if (stats && currentPP !== null) {
    ppEl.textContent = currentPP;
    // Tooltip с пассивным доходом в час
    ppEl.title = `${i18n.t('political-points')}: ${currentPP}\nПрирост: +${stats.politicalPointsPerHour.toFixed(1)}/ч`;
    stabEl.textContent = `${stats.stability}%`;
    wsEl.textContent = `${stats.warSupport}%`;
    mpEl.textContent = stats.manpower.toLocaleString('ru-RU');
  } else {
    ppEl.textContent = '—';
    ppEl.title = '';
    stabEl.textContent = '—';
    wsEl.textContent = '—';
    mpEl.textContent = '—';
  }
  
  // Обновляем казне
  updateTreasuryPanel(country);
}

// Обновление панели казна
function updateTreasuryPanel(country) {
  const treasuryPanel = document.getElementById('treasury-panel');
  const treasuryValueEl = document.getElementById('treasury-value');
  const dailyIncomeEl = document.getElementById('daily-income');
  
  if (!country) {
    treasuryPanel.classList.add('hidden');
    return;
  }
  
  treasuryPanel.classList.remove('hidden');
  
  const treasury = getTreasury(country.iso3);
  const dailyIncome = getDailyIncome(country.iso3);
  
  treasuryValueEl.textContent = formatMoney(treasury);
  dailyIncomeEl.textContent = '+' + formatMoney(dailyIncome);
  dailyIncomeEl.className = 'treasury-value income-positive';
}

// Обновление казна для текущей выбранной страны (если панель открыта)
function updateTreasuryPanelForCurrentCountry() {
  if (selectedCountry) {
    updateTreasuryPanel(selectedCountry);
  }
}

// Обновление полит. очков для текущей выбранной страны (если панель открыта)
function updateTopPanelPoliticalPoints() {
  if (selectedCountry) {
    const ppEl = document.getElementById('stat-political-points');
    const currentPP = getCurrentPoliticalPoints(selectedCountry.iso3);
    const stats = getCountryStats(selectedCountry.iso3, null);
    if (ppEl) {
      ppEl.textContent = currentPP;
      if (stats) {
        ppEl.title = `${i18n.t('political-points')}: ${currentPP}\nПрирост: +${stats.politicalPointsPerHour.toFixed(1)}/ч`;
      }
    }
  }
}

// Обновление статистик в карточке страны (левая панель при выборе)
function updateCountryCardStats(country) {
  if (!country) return;
  
  const stats = getCountryStats(country.iso3, country);
  const currentPP = getCurrentPoliticalPoints(country.iso3);
  
  if (stats) {
    // Полит. очки
    if (cardStatPoliticalPointsEl) {
      const valueEl = cardStatPoliticalPointsEl.querySelector('.card-stat-value');
      if (valueEl) valueEl.textContent = currentPP;
      
      // Tooltip с пассивным доходом в час
      cardStatPoliticalPointsEl.title = `${i18n.t('political-points')}: ${currentPP}\nПрирост: +${stats.politicalPointsPerHour.toFixed(1)}/ч`;
    }
    if (cardStatPPPerHourEl) {
      cardStatPPPerHourEl.textContent = `+${stats.politicalPointsPerHour.toFixed(1)}/ч`;
    }
    
    // Стабильность
    if (cardStatStabilityEl) {
      const valueEl = cardStatStabilityEl.querySelector('.card-stat-value');
      if (valueEl) valueEl.textContent = `${stats.stability}%`;
    }
    
    // Поддержка войны
    if (cardStatWarSupportEl) {
      const valueEl = cardStatWarSupportEl.querySelector('.card-stat-value');
      if (valueEl) valueEl.textContent = `${stats.warSupport}%`;
    }
    
    // Призывной ресурс
    if (cardStatManpowerEl) {
      const valueEl = cardStatManpowerEl.querySelector('.card-stat-value');
      if (valueEl) valueEl.textContent = stats.manpower.toLocaleString('ru-RU');
    }
  }
}

// ---------- i18n ----------
const i18n = {
  lang: localStorage.getItem('sovereign_lang') || 'ru',
  strings: {
    ru: {
      title: 'Sovereign',
      start: 'Начать игру',
      load: 'Загрузить игру',
      language: 'Язык',
      version: 'v0.1.0',
      back: 'Назад',
      confirm: 'Подтвердить',
      deselect: 'Отмена',
      'select-country-on-map': 'Выберите страну',
      'select-hint': 'Кликните левой кнопкой мыши по стране на карте.',
      'none-selected': 'Страна не выбрана',
      'no-country': '—',
      'political-points': 'Полит. очки',
      'stability': 'Стабильность',
      'war-support': 'Поддержка',
      'manpower': 'Призывники',
      'treasury': 'Казна',
      'daily-income': 'Доход в день',
      // Меню страны
      'country-menu': 'Меню страны',
      'close': 'Закрыть',
      'tab-overview': 'Обзор',
      'tab-politics': 'Политика',
      'tab-laws': 'Законы',
      'leader-title': 'Правитель',
      'popularity': 'Популярность',
      'loyalty': 'Лояльность',
      'political-course': 'Политический курс',
      'party-support': 'Поддержка партий',
      'government-type': 'Тип правительства',
      'political-reforms': 'Политические реформы',
      'manpower-laws': 'Законы о людских ресурсах',
      'economy-laws': 'Экономические законы',
      'active': 'Активно',
      'inactive': 'Неактивно',
    },
    en: {
      title: 'Sovereign',
      start: 'Start Game',
      load: 'Load Game',
      language: 'Language',
      version: 'v0.1.0',
      back: 'Back',
      confirm: 'Confirm',
      deselect: 'Cancel',
      'select-country-on-map': 'Choose a country',
      'select-hint': 'Left-click a country on the map.',
      'none-selected': 'No country selected',
      'no-country': '—',
      'political-points': 'Political Points',
      'stability': 'Stability',
      'war-support': 'Support',
      'manpower': 'Manpower',
      'treasury': 'Treasury',
      'daily-income': 'Daily Income',
      // Country menu
      'country-menu': 'Country Menu',
      'close': 'Close',
      'tab-overview': 'Overview',
      'tab-politics': 'Politics',
      'tab-laws': 'Laws',
      'leader-title': 'Leader',
      'popularity': 'Popularity',
      'loyalty': 'Loyalty',
      'political-course': 'Political Course',
      'party-support': 'Party Support',
      'government-type': 'Government Type',
      'political-reforms': 'Political Reforms',
      'manpower-laws': 'Manpower Laws',
      'economy-laws': 'Economy Laws',
      'active': 'Active',
      'inactive': 'Inactive',
    },
  },
  t(key, ...args) {
    const s = this.strings[this.lang][key];
    return typeof s === 'function' ? s(...args) : s;
  },
  setLang(lang) {
    this.lang = lang;
    localStorage.setItem('sovereign_lang', lang);
    this.apply();
    // Обновляем язык подписей на карте
    if (game && game.countries) {
      game.countries.setLanguage(lang);
    }
    if (game && game.cities) {
      game.cities.setLanguage(lang);
    }
  },
  apply() {
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = this.t(el.dataset.i18n);
    });
  },
};

// ---------- Элементы меню ----------
const menuOverlay = document.getElementById('menu-overlay');
const countrySelectionOverlay = document.getElementById('country-selection-overlay');
const countryCardPanel = document.getElementById('country-card-panel');
const languageOverlay = document.getElementById('language-menu-overlay');
const languageList = document.getElementById('language-list');
const cardCountryNameEl = document.getElementById('card-country-name');
const cardCountryCodeEl = document.getElementById('card-country-code');
const cardFlagEl = document.getElementById('country-card-flag');
const cardConfirmBtn = document.getElementById('card-confirm');

// Элементы статистик в карточке страны
const cardStatPoliticalPointsEl = document.getElementById('card-stat-political-points');
const cardStatStabilityEl = document.getElementById('card-stat-stability');
const cardStatWarSupportEl = document.getElementById('card-stat-war-support');
const cardStatManpowerEl = document.getElementById('card-stat-manpower');
const cardStatPPPerHourEl = document.getElementById('card-stat-pp-per-hour');

// Элементы меню страны
const countryMenuPanel = document.getElementById('country-menu-panel');
const countryMenuCloseBtn = document.getElementById('country-menu-close');
const countryMenuTabs = document.getElementById('country-menu-tabs');
const tabOverview = document.getElementById('tab-overview');
const tabPolitics = document.getElementById('tab-politics');
const tabLaws = document.getElementById('tab-laws');

// Языки
const languages = [
  { code: 'ru', name: 'Русский' },
  { code: 'en', name: 'English' },
];

function buildLanguageList() {
  languageList.innerHTML = '';
  languages.forEach((lg) => {
    const btn = document.createElement('button');
    btn.className = `lang-btn${i18n.lang === lg.code ? ' active' : ''}`;
    btn.textContent = lg.name;
    btn.addEventListener('click', () => {
      i18n.setLang(lg.code);
      buildLanguageList();
    });
    languageList.appendChild(btn);
  });
}

function showMainMenu() {
  menuOverlay.classList.remove('hidden');
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('visible');
  countryCardPanel.classList.add('hidden');
  languageOverlay.classList.add('hidden');
  // Скрываем таймлайн, верхнюю панель и казне
  document.getElementById('timeline').classList.add('hidden');
  document.getElementById('country-top-panel').classList.add('hidden');
  document.getElementById('treasury-panel').classList.add('hidden');
}

function hideAllMenus() {
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('visible');
  countryCardPanel.classList.add('hidden');
  languageOverlay.classList.add('hidden');
  document.getElementById('treasury-panel').classList.add('hidden');
}

function showCountryCard(country) {
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('hidden');

  cardCountryNameEl.textContent = getCountryName(country);
  cardCountryCodeEl.textContent = country.iso3;
  cardFlagEl.title = country.iso3;
  const flagUrl = iso3ToFlagUrl(country.iso3);
  if (flagUrl) {
    cardFlagEl.style.backgroundImage = `url('${flagUrl}')`;
    cardFlagEl.style.backgroundSize = 'contain';
    cardFlagEl.style.backgroundPosition = 'center';
    cardFlagEl.style.backgroundRepeat = 'no-repeat';
    cardFlagEl.textContent = '';
  } else {
    cardFlagEl.style.backgroundImage = 'none';
    cardFlagEl.textContent = '🏳️';
    cardFlagEl.style.display = 'flex';
    cardFlagEl.style.alignItems = 'center';
    cardFlagEl.style.justifyContent = 'center';
    cardFlagEl.style.fontSize = '36px';
  }

  cardConfirmBtn.disabled = false;

  // Обновляем статистики в карточке страны
  updateCountryCardStats(country);

  // Обновляем верхнюю панель (скрыта до подтверждения)
  updateTopPanel(country);

  // Даем браузеру отрисовать начальное состояние (translateX(-100%)),
  // затем добавляем visible для запуска анимации выезда слева
  requestAnimationFrame(() => {
    countryCardPanel.classList.add('visible');
  });
}

function hideCountryCard() {
  countryCardPanel.classList.remove('visible');
  cardConfirmBtn.disabled = true;
  selectedCountryForStart = null;
  game.countries.selectedCountry = null;
  selectedCountry = null;
  // Очищаем верхнюю панель
  updateTopPanel(null);
  // Через время анимации скрываем полностью
  setTimeout(() => {
    countryCardPanel.classList.add('hidden');
  }, 350);
}

// ===== Меню страны =====
let currentMenuTab = 'overview';

function openCountryMenu() {
  if (!selectedCountry) return;
  
  countryMenuPanel.classList.remove('hidden');
  requestAnimationFrame(() => {
    countryMenuPanel.classList.add('visible');
  });
  renderCountryMenu();
}

function closeCountryMenu() {
  countryMenuPanel.classList.remove('visible');
  setTimeout(() => {
    countryMenuPanel.classList.add('hidden');
  }, 400);
}

function switchMenuTab(tabName) {
  currentMenuTab = tabName;
  
  // Обновляем активные вкладки
  document.querySelectorAll('.menu-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  
  // Обновляем панели
  document.querySelectorAll('.menu-tab-panel').forEach(panel => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
  
  renderCountryMenu();
}

function renderCountryMenu() {
  if (!selectedCountry) return;
  
  const iso3 = selectedCountry.iso3;
  const leader = getLeaderData(iso3);
  const course = getPoliticalCourse(iso3);
  const parties = getParties(iso3);
  const government = getGovernment(iso3);
  const reforms = getCountryReforms(iso3);
  const laws = getCountryLaws(iso3);
  const stats = getCountryStats(iso3, null);
  
  // Заголовок
  document.getElementById('country-menu-title').textContent = `${getCountryName(selectedCountry)} — ${i18n.t('country-menu')}`;
  
  if (currentMenuTab === 'overview') {
    renderOverviewTab(leader, course, parties);
  } else if (currentMenuTab === 'politics') {
    renderPoliticsTab(government, reforms);
  } else if (currentMenuTab === 'laws') {
    renderLawsTab(laws, stats);
  }
}

function renderOverviewTab(leader, course, parties) {
  // Лидер
  document.getElementById('leader-name').textContent = leader.name;
  document.getElementById('leader-popularity').textContent = `${leader.popularity}%`;
  document.getElementById('leader-loyalty').textContent = `${leader.loyalty}%`;
  
  // Портрет (пока плейсхолдер)
  const portraitEl = document.getElementById('leader-portrait');
  if (leader.portrait) {
    portraitEl.innerHTML = `<img src="${leader.portrait}" alt="${leader.name}" loading="lazy">`;
  } else {
    portraitEl.innerHTML = '<div class="leader-placeholder">👤</div>';
  }
  
  // Политический курс
  const courseBarsEl = document.getElementById('political-course-bars');
  courseBarsEl.innerHTML = POLITICAL_AXES.map(axis => {
    const value = course[axis.id];
    const percent = (value + 100) / 2; // -100..100 -> 0..100
    const isLeft = value < 0;
    const fillColor = isLeft ? '#f87171' : '#4ade80';
    return `
      <div class="course-bar">
        <div class="course-bar-header">
          <span class="course-bar-name">${axis.label}</span>
          <span class="course-bar-value">${value > 0 ? '+' : ''}${value}</span>
        </div>
        <div class="course-bar-track">
          <div class="course-bar-fill" style="width: ${percent}%; background: ${fillColor};"></div>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 0.65rem; color: #888; text-transform: uppercase;">
          <span>${axis.left}</span>
          <span>${axis.right}</span>
        </div>
      </div>
    `;
  }).join('');
  
  // Поддержка партий
  const partyListEl = document.getElementById('party-support-list');
  partyListEl.innerHTML = parties.map(party => `
    <div class="party-item">
      <div class="party-header">
        <div class="party-name">
          <span class="party-color" style="background: ${party.color};"></span>
          <span class="party-name-text">${party.name}</span>
        </div>
        <span class="party-percentage">${party.support}%</span>
      </div>
      <div class="party-bar-track">
        <div class="party-bar-fill" style="width: ${party.support}%; background: ${party.color};"></div>
      </div>
    </div>
  `).join('');
}

function renderPoliticsTab(government, reforms) {
  document.getElementById('government-type-text').textContent = government.type;
  document.getElementById('government-ideology').textContent = government.ideology;
  
  const reformsListEl = document.getElementById('political-reforms-list');
  reformsListEl.innerHTML = reforms.map(reform => `
    <div class="reform-item">
      <div class="reform-info">
        <span class="reform-name">${reform.name}</span>
        <span class="reform-desc">${reform.desc}</span>
      </div>
      <span class="reform-status ${reform.active ? 'active' : 'inactive'}">
        ${reform.active ? i18n.t('active') : i18n.t('inactive')}
      </span>
    </div>
  `).join('');
}

function renderLawsTab(laws, stats) {
  // Законы о людских ресурсах
  const manpowerLawsEl = document.getElementById('manpower-laws');
  const currentMP = getCurrentPoliticalPoints(selectedCountry.iso3);
  manpowerLawsEl.innerHTML = MANPOWER_LAWS.map(law => {
    const isActive = laws.manpowerLaw === law.id;
    const canAfford = currentMP >= law.ppCost;
    return `
      <div class="law-item">
        <div class="law-info">
          <span class="law-name">${law.name} ${isActive ? '✓' : ''}</span>
          <span class="law-desc">${law.desc} | Призывной ресурс: ×${law.manpowerFactor} | Стабильность: ${law.stability >= 0 ? '+' : ''}${law.stability}%</span>
        </div>
        <button class="law-select ${isActive ? 'active' : ''}" 
                data-law-type="manpower" 
                data-law-id="${law.id}"
                ${isActive || !canAfford ? 'disabled' : ''}
                title="${isActive ? 'Текущий закон' : canAfford ? `Стоимость: ${law.ppCost} полит. очков` : `Недостаточно полит. очков (нужно ${law.ppCost})`}">
          ${isActive ? i18n.t('active') : 'Принять'}
        </button>
      </div>
    `;
  }).join('');
  
  // Экономические законы
  const economyLawsEl = document.getElementById('economy-laws');
  economyLawsEl.innerHTML = ECONOMY_LAWS.map(law => {
    const isActive = laws.economyLaw === law.id;
    const canAfford = currentMP >= law.ppCost;
    return `
      <div class="law-item">
        <div class="law-info">
          <span class="law-name">${law.name} ${isActive ? '✓' : ''}</span>
          <span class="law-desc">${law.desc} | ВВП: ×${law.gdpFactor} | Стабильность: ${law.stability >= 0 ? '+' : ''}${law.stability}%</span>
        </div>
        <button class="law-select ${isActive ? 'active' : ''}" 
                data-law-type="economy" 
                data-law-id="${law.id}"
                ${isActive || !canAfford ? 'disabled' : ''}
                title="${isActive ? 'Текущий закон' : canAfford ? `Стоимость: ${law.ppCost} полит. очков` : `Недостаточно полит. очков (нужно ${law.ppCost})`}">
          ${isActive ? i18n.t('active') : 'Принять'}
        </button>
      </div>
    `;
  }).join('');
  
  // Добавляем обработчики для кнопок законов
  document.querySelectorAll('.law-select:not(.active):not([disabled])').forEach(btn => {
    btn.addEventListener('click', () => {
      const lawType = btn.dataset.lawType;
      const lawId = btn.dataset.lawId;
      enactLaw(lawType, lawId);
    });
  });
}

function enactLaw(lawType, lawId) {
  if (!selectedCountry) return;
  
  const iso3 = selectedCountry.iso3;
  const currentMP = getCurrentPoliticalPoints(iso3);
  let law, cost;
  
  if (lawType === 'manpower') {
    law = MANPOWER_LAWS.find(l => l.id === lawId);
  } else {
    law = ECONOMY_LAWS.find(l => l.id === lawId);
  }
  
  if (!law || currentMP < law.ppCost) return;
  
  // Списываем полит. очки
  setCurrentPoliticalPoints(iso3, currentMP - law.ppCost);
  
  // Применяем закон (в реальной игре здесь была бы логика применения эффектов)
  // Для демо просто обновляем UI
  renderCountryMenu();
  updateTopPanelPoliticalPoints();
  
  // Показываем уведомление
  showNotification(`${law.name} принят! (-${law.ppCost} полит. очков)`);
}

function showNotification(message) {
  // Простое уведомление (можно заменить на красивый toast)
  const notification = document.createElement('div');
  notification.style.cssText = `
    position: fixed;
    bottom: 100px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(17, 18, 22, 0.95);
    border: 1px solid rgba(79, 157, 255, 0.5);
    border-radius: 8px;
    padding: 12px 24px;
    color: #4ade80;
    font-family: 'Unbounded', sans-serif;
    font-size: 0.9rem;
    font-weight: 600;
    z-index: 1000;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
    animation: slideUp 0.3s ease;
  `;
  notification.textContent = message;
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.style.animation = 'slideUp 0.3s ease reverse';
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

function showCountrySelection() {
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.remove('hidden');
  languageOverlay.classList.add('hidden');
  isCountrySelectionMode = true;
  selectedCountryForStart = null;
  game.countries.selectedCountry = null;
  selectedCountry = null;

  // Запускаем цикл отрисовки, чтобы карта была видна и можно было перемещаться
  game.start();
}

function confirmCountrySelection() {
  hideAllMenus();
  isCountrySelectionMode = false;

  // Показываем таймлайн, верхнюю панель и казне
  document.getElementById('timeline').classList.remove('hidden');
  document.getElementById('country-top-panel').classList.remove('hidden');
  document.getElementById('treasury-panel').classList.remove('hidden');

  if (selectedCountryForStart) {
    game.countries.selectedCountry = selectedCountryForStart.iso3;
    selectedCountry = selectedCountryForStart;
    const c = game.countries.countries.get(selectedCountryForStart.iso3);
    if (c) {
      game.map.target.x = c.centroid.x;
      game.map.target.y = c.centroid.y;
      game.map.target.zoom = Math.max(game.map.target.zoom, 0.5);
    }
    // Обновляем верхнюю панель с данными страны
    updateTopPanel(selectedCountryForStart);
  }

  // Игра уже запущена (game.start в showCountrySelection), запускаем таймлайн
  initTimeline();
}

// ---------- Обработчики меню ----------
document.getElementById('menu-start').addEventListener('click', showCountrySelection);

document.getElementById('menu-load').addEventListener('click', () => {
  const saved = localStorage.getItem('sovereign_save');
  if (saved) {
    if (confirm('Найдено сохранение. Загрузить?')) {
      hideAllMenus();
      game.start();
      initTimeline();
      // Показываем таймлайн, верхнюю панель и казне при загрузке
      document.getElementById('timeline').classList.remove('hidden');
      document.getElementById('country-top-panel').classList.remove('hidden');
      document.getElementById('treasury-panel').classList.remove('hidden');
    }
  } else {
    alert('Сохранений не найдено.');
  }
});

document.getElementById('menu-language').addEventListener('click', () => {
  menuOverlay.classList.add('hidden');
  languageOverlay.classList.remove('hidden');
  buildLanguageList();
});

document.getElementById('selection-back').addEventListener('click', () => {
  game.stop();
  showMainMenu();
});

document.getElementById('card-deselect').addEventListener('click', () => {
  hideCountryCard();
  countrySelectionOverlay.classList.remove('hidden');
});

cardConfirmBtn.addEventListener('click', confirmCountrySelection);

document.getElementById('language-back').addEventListener('click', showMainMenu);

// Обработчики меню страны
document.getElementById('top-panel-flag').addEventListener('click', openCountryMenu);
countryMenuCloseBtn.addEventListener('click', closeCountryMenu);

countryMenuTabs.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.menu-tab');
  if (tabBtn) {
    switchMenuTab(tabBtn.dataset.tab);
  }
});

// Применить язык при загрузке
i18n.apply();
buildLanguageList();

// Для отладки в консоли
window.game = game;

// Таймлайн
let timeline = null;
let lastGameHour = -1;

function initTimeline() {
  timeline = new Timeline({
    onTimeChange: (date) => {
      window.currentGameDate = date;
      
      // Получаем текущий игровой час (timestamp в часах)
      const currentHour = Math.floor(date.getTime() / 3600000);
      
      // Если час сменился, добавляем пассивные полит. очки всем странам
      if (currentHour !== lastGameHour) {
        if (lastGameHour !== -1) { // Не на первом запуске
          addPoliticalPointsToAllCountries();
        }
        lastGameHour = currentHour;
        
        // Обновляем отображение для текущей выбранной страны
        updateTopPanelPoliticalPoints();
      }
    },
    onSpeedChange: (speed) => {
      console.log(`Скорость изменена: ${speed}×`);
    },
    onPauseChange: (paused) => {
      console.log(paused ? 'Пауза' : 'Продолжение');
    }
  });

  // Инициализируем lastGameHour при старте
  lastGameHour = Math.floor(window.currentGameDate?.getTime() / 3600000) || Math.floor(Date.now() / 3600000);

  // Запускаем таймлайн
  timeline.start();

  // Экспортим для отладки
  window.timeline = timeline;
}

// Добавляет пассивные полит. очки всем странам за прошедший час
function addPoliticalPointsToAllCountries() {
  // Перебираем все загруженные страны
  for (const [iso3, country] of game.countries.countries) {
    const stats = getCountryStats(iso3, country);
    if (stats && stats.politicalPointsPerHour > 0) {
      addPoliticalPoints(iso3, stats.politicalPointsPerHour);
    }
    
    // Добавляем ежедневный доход в казну (раз в 24 игровых часа)
    const currentHour = Math.floor(window.currentGameDate?.getTime() / 3600000) || 0;
    if (currentHour % 24 === 0) {
      const dailyIncome = getDailyIncome(iso3);
      addTreasury(iso3, dailyIncome);
    }
  }
  
  // Обновляем отображение казны для текущей страны
  updateTreasuryPanelForCurrentCountry();
}

// Tooltip при наведении
let lastTooltipCountry = null;
let lastTooltipCity = null;
canvas.addEventListener('mousemove', (e) => {
  if (!game.countries.ready) return;
  
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  const country = game.countries.getCountryAt(x, y);
  
  if (country && !selectedCountry) {
    // Показываем tooltip страны
    lastTooltipCity = null;
    if (lastTooltipCountry !== country.iso3) {
      lastTooltipCountry = country.iso3;
      tooltip.textContent = getCountryName(country);
      tooltip.style.left = (e.clientX + 12) + 'px';
      tooltip.style.top = (e.clientY + 12) + 'px';
      tooltip.style.display = 'block';
    } else {
      tooltip.style.left = (e.clientX + 12) + 'px';
      tooltip.style.top = (e.clientY + 12) + 'px';
    }
  } else {
    lastTooltipCountry = null;
    // Проверяем города только если нет страны под курсором
    if (game.cities && game.cities.ready) {
      const city = game.cities.getCityAt(x, y);
      if (city && !selectedCountry) {
        if (lastTooltipCity !== city.id) {
          lastTooltipCity = city.id;
          const popStr = city.population ? city.population.toLocaleString('ru-RU') : '?';
          const capitalMark = city.isCapital ? ' ⭐' : '';
          tooltip.textContent = `${city.name} (${popStr} чел.)${capitalMark}`;
          tooltip.style.left = (e.clientX + 12) + 'px';
          tooltip.style.top = (e.clientY + 12) + 'px';
          tooltip.style.display = 'block';
        } else {
          tooltip.style.left = (e.clientX + 12) + 'px';
          tooltip.style.top = (e.clientY + 12) + 'px';
        }
      } else {
        lastTooltipCity = null;
        tooltip.style.display = 'none';
      }
    } else {
      tooltip.style.display = 'none';
    }
  }
});

canvas.addEventListener('mouseleave', () => {
  tooltip.style.display = 'none';
});