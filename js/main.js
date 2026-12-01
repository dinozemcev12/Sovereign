/**
 * Точка входа. ES-модуль, подключается как <script type="module">.
 *
 * Здесь — карта, меню, вкладки «Обзор», «Политика», «Законы», таймлайн,
 * уведомления и подробные тултипы. Вся математика политики и экономики
 * находится в js/state.js, а баланс — в js/game.config.js.
 */
import { Game } from './game.js';
import { Timeline } from './timeline.js';
import {
  ECONOMY_LAWS,
  MANPOWER_LAWS,
  ACTIONS,
  MAX_LAW_TIER,
  findLaw,
} from './game.config.js';
import {
  getCountryState,
  getPartyRows,
  getRuler,
  getPoliticalCourse,
  getIndicators,
  getPoliticalPointsPerHour,
  getPoliticalPointsBreakdown,
  getManpowerPerHour,
  getIncomeBreakdown,
  getActiveLaw,
  getLawBlockReason,
  enactLaw,
  boostPartyPopularity,
  conductRaids,
  conductReferendum,
  getReferendumInfo,
  runHourlyCycle,
  runDailyCycle,
  formatSupport,
} from './state.js';

const canvas = document.getElementById('game');
const loader = document.getElementById('loader');
const mapTooltip = document.getElementById('tooltip');

let selectedCountry = null;
let selectedPartyId = null;
let currentMenuTab = 'overview';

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
    showMainMenu();
  },
  onCountrySelect: (country) => {
    selectedCountry = country;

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
  BHS: 'BS', BMU: 'BM', BRN: 'BN', 'CS-KM': 'XK', CYN: 'CYN', FLK: 'FK', GAZA: 'PS',
  GMB: 'GM', GNB: 'GW', GRL: 'GL', GUF: 'GF', GUY: 'GY', LBY: 'LBY', LSO: 'LS',
  MRT: 'MR', MWI: 'MW', NZL: 'NZ', PRI: 'PR', SUR: 'SR', SWZ: 'SZ',
  SML: 'SML',
  ESH: 'ESH',
};

function iso3ToFlagUrl(iso3) {
  const iso2 = ISO3_TO_ISO2[iso3];
  if (!iso2) return '';
  return `flags/${iso2.toLowerCase()}.webp`;
}

function getCountryName(country) {
  if (!country) return '—';
  if (i18n.lang === 'ru' && country.nameRu) return country.nameRu;
  return country.name;
}

// ---------- Форматирование ----------

function formatMoney(amount) {
  return '$' + Math.floor(amount).toLocaleString('ru-RU');
}

function formatSigned(value) {
  const rounded = Math.round(value * 100) / 100;
  return (rounded > 0 ? '+' : '') + rounded;
}

function formatRate(value) {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded}/ч`;
}

function formatPercentModifier(value) {
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded}%`;
}

function formatDuration(hours) {
  if (!Number.isFinite(hours) || hours <= 0) return '—';
  if (hours < 24) return `${hours} ч`;
  const days = Math.ceil(hours / 24);
  return `${days} дн. (${hours} ч)`;
}

function withAlpha(hex, alpha = '22') {
  return /^#[0-9a-f]{6}$/i.test(hex) ? `${hex}${alpha}` : hex;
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
      'laws-effect': 'Законы',
      'party-effect': 'Партия',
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
      'manpower-laws': 'Законы о людских ресурсах',
      'economy-laws': 'Экономические законы',
      'active': 'Активно',
      'inactive': 'Неактивно',
      'parties': 'Партии',
      'party-select-hint': 'Выберите партию для действий',
      'ruling-party': 'Правящая партия',
      'party-leader': 'Лидер партии',
      'action-boost': 'Увеличить популярность',
      'action-raids': 'Провести рейды',
      'action-referendum': 'Провести референдум',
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
      'laws-effect': 'Laws',
      'party-effect': 'Party',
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
      'manpower-laws': 'Manpower Laws',
      'economy-laws': 'Economy Laws',
      'active': 'Active',
      'inactive': 'Inactive',
      'parties': 'Parties',
      'party-select-hint': 'Select a party for actions',
      'ruling-party': 'Ruling party',
      'party-leader': 'Party leader',
      'action-boost': 'Boost popularity',
      'action-raids': 'Conduct raids',
      'action-referendum': 'Hold referendum',
    },
  },
  t(key, ...args) {
    const s = this.strings[this.lang][key];
    return typeof s === 'function' ? s(...args) : (s ?? key);
  },
  setLang(lang) {
    this.lang = lang;
    localStorage.setItem('sovereign_lang', lang);
    this.apply();
    if (game && game.countries) game.countries.setLanguage(lang);
    if (game && game.cities) game.cities.setLanguage(lang);
    if (selectedCountry && isMenuOpen()) renderCountryMenu();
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

const cardStatPoliticalPointsEl = document.getElementById('card-stat-political-points');
const cardStatStabilityEl = document.getElementById('card-stat-stability');
const cardStatWarSupportEl = document.getElementById('card-stat-war-support');
const cardStatManpowerEl = document.getElementById('card-stat-manpower');
const cardStatPPPerHourEl = document.getElementById('card-stat-pp-per-hour');

const countryMenuPanel = document.getElementById('country-menu-panel');
const countryMenuCloseBtn = document.getElementById('country-menu-close');
const countryMenuTabs = document.getElementById('country-menu-tabs');
const countryMenuContentEl = document.querySelector('.country-menu-content');

const detailTooltipEl = document.getElementById('law-tooltip');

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

function isMenuOpen() {
  return !countryMenuPanel.classList.contains('hidden');
}

// ---------- Верхняя панель и казна ----------

function updateTopPanel(country) {
  const flagEl = document.getElementById('top-panel-flag');
  const ppEl = document.getElementById('stat-political-points');
  const ppPerHourEl = document.getElementById('stat-pp-per-hour');
  const stabEl = document.getElementById('stat-stability');
  const wsEl = document.getElementById('stat-war-support');
  const mpEl = document.getElementById('stat-manpower');

  if (country && flagEl) {
    const flagUrl = iso3ToFlagUrl(country.iso3);
    flagEl.innerHTML = flagUrl ? `<img src="${flagUrl}" alt="${country.iso3}" loading="lazy">` : '';
    flagEl.style.background = flagUrl ? 'transparent' : '#333';
  } else if (flagEl) {
    flagEl.innerHTML = '';
    flagEl.style.background = '#333';
  }

  if (country) {
    const iso3 = country.iso3;
    const state = getCountryState(iso3);
    const ppPerHour = getPoliticalPointsPerHour(iso3);
    const ppBreakdown = getPoliticalPointsBreakdown(iso3);
    const indicators = getIndicators(iso3);

    const ppInt = Math.floor(state.politicalPoints);
    ppEl.textContent = ppInt;
    ppEl.title =
      `Полит. очки: ${ppInt}\n` +
      `Прирост: ${formatRate(ppPerHour)}\n` +
      `База: ${formatRate(ppBreakdown.base)}, законы: ${formatRate(ppBreakdown.lawModifier)}, ` +
      `партия: ${formatRate(ppBreakdown.partyModifier)}`;
    if (ppPerHourEl) {
      ppPerHourEl.textContent = formatRate(ppPerHour);
      ppPerHourEl.classList.toggle('negative', ppPerHour < 0);
    }
    stabEl.textContent = `${Math.round(indicators.stability)}%`;
    wsEl.textContent = `${Math.round(indicators.support)}%`;
    mpEl.textContent = Math.round(indicators.manpower).toLocaleString('ru-RU');
  } else {
    ppEl.textContent = '—';
    ppEl.title = '';
    if (ppPerHourEl) {
      ppPerHourEl.textContent = '';
      ppPerHourEl.classList.remove('negative');
    }
    stabEl.textContent = '—';
    wsEl.textContent = '—';
    mpEl.textContent = '—';
  }

  updateTreasuryPanel(country);
}

function updateTreasuryPanel(country) {
  const treasuryPanel = document.getElementById('treasury-panel');
  const treasuryValueEl = document.getElementById('treasury-value');
  const dailyIncomeEl = document.getElementById('daily-income');
  const lawsModifierEl = document.getElementById('income-laws-modifier');
  const partyModifierEl = document.getElementById('income-party-modifier');

  if (!country) {
    treasuryPanel.classList.add('hidden');
    return;
  }

  treasuryPanel.classList.remove('hidden');

  const iso3 = country.iso3;
  const state = getCountryState(iso3);
  const income = getIncomeBreakdown(iso3);

  treasuryValueEl.textContent = formatMoney(state.treasury);
  dailyIncomeEl.textContent = '+' + formatMoney(income.daily);
  dailyIncomeEl.className = 'treasury-value ' + (income.daily >= 0 ? 'income-positive' : 'income-negative');
  dailyIncomeEl.title =
    `Базовый доход: +${formatMoney(income.base)}\n` +
    `Законы: ${formatPercentModifier(income.lawModifier)}\n` +
    `Правящая партия: ${formatPercentModifier(income.partyModifier)}\n` +
    `Итого: +${formatMoney(income.daily)} в день`;

  const updateModifier = (el, value, title) => {
    if (!el) return;
    el.textContent = formatPercentModifier(value);
    el.className = 'treasury-modifier ' +
      (value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral');
    el.title = title;
  };

  updateModifier(
    lawsModifierEl,
    income.lawModifier,
    `Суммарное влияние активных законов на доход в день: ${formatPercentModifier(income.lawModifier)}`
  );
  updateModifier(
    partyModifierEl,
    income.partyModifier,
    `Влияние правящей партии на доход в день: ${formatPercentModifier(income.partyModifier)}`
  );
}

function updateCountryCardStats(country) {
  if (!country) return;

  const iso3 = country.iso3;
  const state = getCountryState(iso3);
  const ppPerHour = getPoliticalPointsPerHour(iso3);
  const indicators = getIndicators(iso3);

  if (cardStatPoliticalPointsEl) {
    const valueEl = cardStatPoliticalPointsEl.querySelector('.card-stat-value');
    if (valueEl) valueEl.textContent = Math.floor(state.politicalPoints);
    cardStatPoliticalPointsEl.title =
      `Полит. очки: ${Math.floor(state.politicalPoints)}\nПрирост: ${formatRate(ppPerHour)}`;
  }
  if (cardStatPPPerHourEl) {
    cardStatPPPerHourEl.textContent = formatRate(ppPerHour);
    cardStatPPPerHourEl.classList.toggle('negative', ppPerHour < 0);
  }

  if (cardStatStabilityEl) {
    const valueEl = cardStatStabilityEl.querySelector('.card-stat-value');
    if (valueEl) valueEl.textContent = `${Math.round(indicators.stability)}%`;
  }

  if (cardStatWarSupportEl) {
    const valueEl = cardStatWarSupportEl.querySelector('.card-stat-value');
    if (valueEl) valueEl.textContent = `${Math.round(indicators.support)}%`;
  }

  if (cardStatManpowerEl) {
    const valueEl = cardStatManpowerEl.querySelector('.card-stat-value');
    if (valueEl) valueEl.textContent = Math.round(indicators.manpower).toLocaleString('ru-RU');
    cardStatManpowerEl.title = `Призывники: ${Math.round(indicators.manpower)}`;
  }
}

// ---------- Общие тултипы ----------

let tooltipHideTimer = null;

function showDetailTooltip(anchor, html, avoidEl) {
  if (!detailTooltipEl) return;
  clearTimeout(tooltipHideTimer);
  detailTooltipEl.innerHTML = html;
  detailTooltipEl.classList.add('visible');
  positionDetailTooltip(anchor, avoidEl);
}

function hideDetailTooltip() {
  if (!detailTooltipEl) return;
  clearTimeout(tooltipHideTimer);
  detailTooltipEl.classList.remove('visible');
}

function scheduleHideTooltip() {
  clearTimeout(tooltipHideTimer);
  tooltipHideTimer = setTimeout(hideDetailTooltip, 160);
}

function positionDetailTooltip(anchor, avoidEl) {
  if (!detailTooltipEl) return;

  const margin = 12;
  const rect = anchor.getBoundingClientRect();
  const avoidRect = avoidEl && avoidEl !== anchor ? avoidEl.getBoundingClientRect() : null;
  const tw = detailTooltipEl.offsetWidth;
  const th = detailTooltipEl.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  const clampLeft = (value) =>
    Math.min(Math.max(margin, value), Math.max(margin, vw - tw - margin));
  const clampTop = (value) =>
    Math.min(Math.max(margin, value), Math.max(margin, vh - th - margin));

  const overlaps = (pos, target) => {
    if (!target) return false;
    return !(
      pos.left + tw <= target.left ||
      pos.left >= target.right ||
      pos.top + th <= target.top ||
      pos.top >= target.bottom
    );
  };

  const withinViewport = (pos) =>
    pos.left >= margin &&
    pos.top >= margin &&
    pos.left + tw <= vw - margin &&
    pos.top + th <= vh - margin;

  const candidates = [
    { left: rect.right + margin, top: rect.top },
    { left: rect.left - tw - margin, top: rect.top },
    { left: rect.left, top: rect.top - th - margin },
    { left: rect.left, top: rect.bottom + margin },
  ].map((pos) => ({ left: clampLeft(pos.left), top: clampTop(pos.top) }));

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const pos of candidates) {
    let score = 0;
    if (withinViewport(pos)) score += 100;
    if (!overlaps(pos, rect)) score += 30;
    if (!overlaps(pos, avoidRect)) score += 45;
    if (score > bestScore) {
      bestScore = score;
      best = pos;
    }
  }

  detailTooltipEl.style.left = `${Math.round(best.left)}px`;
  detailTooltipEl.style.top = `${Math.round(best.top)}px`;
}

function wasLongPress(el) {
  const timestamp = Number(el?.dataset?.longPress || 0);
  if (!timestamp) return false;
  delete el.dataset.longPress;
  return Date.now() - timestamp < 900;
}

// hover мышью + долгое нажатие на тачскринах
function bindDetailTooltip(el, getHtml, getAvoidEl) {
  let pressTimer = null;

  const show = () => {
    if (!selectedCountry) return;
    const avoid = typeof getAvoidEl === 'function' ? getAvoidEl() : el;
    showDetailTooltip(el, getHtml(), avoid);
  };

  el.addEventListener('mouseenter', show);
  el.addEventListener('mouseleave', scheduleHideTooltip);
  el.addEventListener('focus', show);
  el.addEventListener('blur', scheduleHideTooltip);

  el.addEventListener('touchstart', () => {
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      el.dataset.longPress = String(Date.now());
      show();
    }, 450);
  }, { passive: true });

  el.addEventListener('touchend', () => clearTimeout(pressTimer));
  el.addEventListener('touchcancel', () => {
    clearTimeout(pressTimer);
    hideDetailTooltip();
  });
  el.addEventListener('touchmove', () => clearTimeout(pressTimer), { passive: true });
}

if (detailTooltipEl) {
  detailTooltipEl.addEventListener('mouseenter', () => clearTimeout(tooltipHideTimer));
  detailTooltipEl.addEventListener('mouseleave', scheduleHideTooltip);
}

if (countryMenuContentEl) {
  countryMenuContentEl.addEventListener('scroll', hideDetailTooltip, { passive: true });
}
document.addEventListener('pointerdown', (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest('#law-tooltip')) return;
  hideDetailTooltip();
}, true);
window.addEventListener('resize', hideDetailTooltip);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideDetailTooltip();
});

// ---------- Содержимое тултипов ----------

function effectText(stat, value) {
  switch (stat) {
    case 'incomeModifier':
      return `${formatSigned(value)}% к доходу в день`;
    case 'stability':
      return `${formatSigned(value)}% стабильности`;
    case 'support':
      return `${formatSigned(value)}% поддержки`;
    case 'manpower':
      return `${formatSigned(value)} призывников`;
    case 'manpowerPerHour':
      return `${formatSigned(value)} призывников/ч`;
    case 'ppPerHour':
      return `${formatSigned(value)} полит. очков/ч`;
    case 'popularityPerDay':
      return `${formatSigned(value)}% популярности партии в день`;
    default:
      return `${formatSigned(value)} ${stat}`;
  }
}

function effectSectionsHtml(plusLines, minusLines) {
  const plusHtml = plusLines.length
    ? `<div class="lt-subhead plus">Прибавится (+)</div>
       <ul class="lt-effects">${plusLines.map((line) => `<li class="lt-effect plus">${line}</li>`).join('')}</ul>`
    : '';
  const minusHtml = minusLines.length
    ? `<div class="lt-subhead minus">Убавится (−)</div>
       <ul class="lt-effects">${minusLines.map((line) => `<li class="lt-effect minus">${line}</li>`).join('')}</ul>`
    : '';
  if (!plusHtml && !minusHtml) {
    return '<div class="lt-note">Показатели государства не изменятся.</div>';
  }
  return plusHtml + minusHtml;
}

function costStatusHtml(cost, iso3, { active = false } = {}) {
  const state = getCountryState(iso3);
  const pp = state.politicalPoints;
  const rate = getPoliticalPointsPerHour(iso3);

  if (active) {
    return '<div class="lt-cost-status ok">Этот закон уже активен.</div>';
  }

  if (pp >= cost) {
    return `<div class="lt-cost-status ok">Стоимость: ${cost} ПО · очков хватает ` +
      `(${Math.floor(pp)} из ${cost}).</div>`;
  }

  const missing = Math.ceil(cost - pp);
  const hours = rate > 0 ? Math.ceil(missing / rate) : null;
  const timeText = hours !== null
    ? ` Копить при ${formatRate(rate)}: ≈ ${formatDuration(hours)}.`
    : ' Прирост полит. очков сейчас не положительный — накопить не получится.';

  return `<div class="lt-cost-status bad">Стоимость: ${cost} ПО · не хватает ${missing}.${timeText}</div>`;
}

function buildLawTooltipHtml(law, categoryId) {
  const iso3 = selectedCountry.iso3;
  const state = getCountryState(iso3);
  const activeLaw = getActiveLaw(iso3, categoryId);
  const isActive = !!activeLaw && activeLaw.id === law.id;
  const blockReason = getLawBlockReason(iso3, categoryId, law.id);

  const plus = [];
  const minus = [];
  const order = ['incomeModifier', 'stability', 'support', 'manpower', 'manpowerPerHour', 'ppPerHour'];
  for (const stat of order) {
    const value = law.effects?.[stat];
    if (!value) continue;
    (value > 0 ? plus : minus).push(effectText(stat, value));
  }
  minus.unshift(`−${law.ppCost} полит. очков (стоимость)`);

  const transitionHtml = !isActive && activeLaw
    ? `<div class="lt-transition">Текущая ступень: ${activeLaw.tier} → ${law.tier}</div>`
    : '';
  const blockHtml = blockReason
    ? `<div class="lt-cost-status blocked">Недоступно: ${blockReason}</div>`
    : '';

  return `
    <div class="lt-head">
      <span class="lt-title-wrap">
        <span class="lt-title">${law.name}</span>
        <span class="lt-tier">Ступень ${law.tier} / ${MAX_LAW_TIER}</span>
      </span>
      <span class="lt-cost-badge ${isActive || state.politicalPoints >= law.ppCost ? 'ok' : 'bad'}">
        ${isActive ? 'Активно' : `−${law.ppCost} ПО`}
      </span>
    </div>
    ${transitionHtml}
    <p class="lt-desc">${law.fullDesc}</p>
    ${effectSectionsHtml(plus, minus)}
    ${costStatusHtml(law.ppCost, iso3, { active: isActive })}
    ${blockHtml}
  `;
}

function buildPartyTooltipHtml(party) {
  const plus = (party.buffs || []).map((item) => item.text);
  const minus = (party.debuffs || []).map((item) => item.text);

  const statusHtml = party.isRuling
    ? '<div class="lt-cost-status ok">Правящая партия: её баффы и дебаффы активны.</div>'
    : '';

  return `
    <div class="lt-head">
      <span class="lt-title-wrap">
        <span class="lt-party-head">
          <span class="lt-party-dot" style="background:${party.color}"></span>
          <span class="lt-title">${party.name}</span>
        </span>
        <span class="lt-tier">${party.ideology}</span>
      </span>
      <span class="lt-support">${formatSupport(party.support)}%</span>
    </div>
    ${statusHtml}
    <p class="lt-desc">${party.description}</p>
    <div class="lt-leader">Лидер партии: <strong>${party.leader.name}</strong> — ${party.leader.role}</div>
    <div class="lt-subhead plus">Баффы партии (+)</div>
    <ul class="lt-effects">${plus.map((text) => `<li class="lt-effect plus">${text}</li>`).join('')}</ul>
    <div class="lt-subhead minus">Дебаффы партии (−)</div>
    <ul class="lt-effects">${minus.map((text) => `<li class="lt-effect minus">${text}</li>`).join('')}</ul>
    <div class="lt-note">
      Доход в день и прирост полит. очков действуют постоянно, пока партия у власти.
      Стабильность, поддержка и призывники применяются разово при приходе к власти.
    </div>
  `;
}

function getSelectedPartyRow() {
  if (!selectedCountry || !selectedPartyId) return null;
  return getPartyRows(selectedCountry.iso3).find((party) => party.id === selectedPartyId) || null;
}

function buildActionTooltipHtml(action) {
  const iso3 = selectedCountry.iso3;
  const state = getCountryState(iso3);
  const selectedParty = getSelectedPartyRow();
  const plus = [];
  const minus = [];

  for (const [stat, value] of Object.entries(action.effects || {})) {
    if (!value) continue;
    (value > 0 ? plus : minus).push(effectText(stat, value));
  }

  if (action.id === 'boost_popularity') {
    if (selectedParty) {
      plus.push(
        `+${action.partySupportPerDay}% к поддержке «${selectedParty.shortName}» ` +
        `на каждом дневном обновлении (${action.durationDays} дн., до ${action.maxStacks} усилений)`
      );
    } else {
      minus.push('Партия не выбрана — действие недоступно');
    }
  }

  if (action.id === 'raids') {
    if (selectedParty) {
      minus.push(
        `${action.partySupportHit}% к поддержке «${selectedParty.shortName}» сразу ` +
        '(освободившиеся проценты перераспределяются между другими партиями)'
      );
    } else {
      minus.push('Партия не выбрана — действие недоступно');
    }
  }

  minus.unshift(`−${action.cost} полит. очков (стоимость)`);

  let extraHtml = '';
  if (action.id === 'referendum') {
    const info = getReferendumInfo(iso3);
    const topText = info.topParty
      ? ` Сейчас лидирует «${info.topParty.shortName}» — ${formatSupport(info.topParty.support)}%.`
      : '';
    extraHtml = `<div class="lt-cost-status ${info.available ? 'ok' : 'blocked'}">` +
      `Условие: поддержка партии ≥ ${action.threshold}%.${topText} ` +
      `${info.available ? 'Референдум доступен.' : 'Референдум недоступен.'}</div>`;

    if (info.available) {
      plus.push(`«${info.topParty.shortName}» становится правящей партией`);
      plus.push(`Новый правитель страны — ${info.topParty.leader.name}`);
    }
  }

  const targetNote = action.target === 'party'
    ? ` Действие применяется к выбранной партии: ${selectedParty ? `«${selectedParty.shortName}»` : 'партия не выбрана'}.`
    : '';

  return `
    <div class="lt-head">
      <span class="lt-title-wrap">
        <span class="lt-title">${action.name}</span>
        <span class="lt-tier">${action.target === 'party' ? 'Политическое действие' : 'Государственное решение'}</span>
      </span>
      <span class="lt-cost-badge ${state.politicalPoints >= action.cost ? 'ok' : 'bad'}">−${action.cost} ПО</span>
    </div>
    <p class="lt-desc">${action.description}${targetNote}</p>
    ${effectSectionsHtml(plus, minus)}
    ${extraHtml}
    ${costStatusHtml(action.cost, iso3)}
  `;
}

// ---------- Карточка страны до старта ----------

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
  updateCountryCardStats(country);
  updateTopPanel(country);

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
  updateTopPanel(null);
  setTimeout(() => {
    countryCardPanel.classList.add('hidden');
  }, 350);
}

// ---------- Меню страны ----------

function openCountryMenu() {
  if (!selectedCountry) return;
  countryMenuPanel.classList.remove('hidden');
  requestAnimationFrame(() => {
    countryMenuPanel.classList.add('visible');
  });
  renderCountryMenu();
}

function closeCountryMenu() {
  hideDetailTooltip();
  countryMenuPanel.classList.remove('visible');
  setTimeout(() => {
    countryMenuPanel.classList.add('hidden');
  }, 400);
}

function switchMenuTab(tabName) {
  currentMenuTab = tabName;

  document.querySelectorAll('.menu-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.menu-tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });

  hideDetailTooltip();
  renderCountryMenu();
}

function renderCountryMenu() {
  if (!selectedCountry) return;

  document.getElementById('country-menu-title').textContent =
    `${getCountryName(selectedCountry)} — ${i18n.t('country-menu')}`;

  if (currentMenuTab === 'overview') {
    renderOverviewTab();
  } else if (currentMenuTab === 'politics') {
    renderPoliticsTab();
  } else {
    renderLawsTab();
  }
}

// ---------- Обзор ----------

const POLITICAL_AXES = [
  { id: 'authority', label: 'Авторитаризм ↔ Демократия', left: 'Авторитаризм', right: 'Демократия' },
  { id: 'economy', label: 'Левые ↔ Правые (экономика)', left: 'Левые (социализм)', right: 'Правые (капитализм)' },
  { id: 'military', label: 'Милитаризм ↔ Пацифизм', left: 'Милитаризм', right: 'Пацифизм' },
  { id: 'globalism', label: 'Глобализм ↔ Национализм', left: 'Глобализм', right: 'Национализм' },
];

function renderOverviewTab() {
  const iso3 = selectedCountry.iso3;
  const ruler = getRuler(iso3);
  const course = getPoliticalCourse(iso3);
  const parties = getPartyRows(iso3);

  document.getElementById('leader-name').textContent = ruler.name;
  document.getElementById('leader-title').textContent = ruler.role;
  document.getElementById('leader-popularity').textContent = `${formatSupport(ruler.popularity)}%`;
  document.getElementById('leader-loyalty').textContent = `${ruler.loyalty}%`;

  const partyBadgeEl = document.getElementById('leader-party');
  if (partyBadgeEl) {
    partyBadgeEl.textContent = `${i18n.t('ruling-party')}: ${ruler.party.shortName}`;
    partyBadgeEl.style.color = ruler.party.color;
    partyBadgeEl.style.borderColor = withAlpha(ruler.party.color, '66');
    partyBadgeEl.style.background = withAlpha(ruler.party.color, '1f');
  }

  const portraitEl = document.getElementById('leader-portrait');
  if (ruler.portrait) {
    portraitEl.innerHTML = `<img src="${ruler.portrait}" alt="${ruler.name}" loading="lazy">`;
  } else {
    const initials = ruler.name
      .split(' ')
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('');
    portraitEl.innerHTML = `<div class="leader-placeholder">${initials || '👤'}</div>`;
  }

  const courseBarsEl = document.getElementById('political-course-bars');
  courseBarsEl.innerHTML = POLITICAL_AXES.map((axis) => {
    const value = course?.[axis.id] ?? 0;
    const percent = (value + 100) / 2;
    const fillColor = value < 0 ? '#f87171' : '#4ade80';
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

  const partyListEl = document.getElementById('party-support-list');
  partyListEl.innerHTML = parties.map((party) => `
    <div class="party-item ${party.isRuling ? 'is-ruling' : ''}" data-party-id="${party.id}">
      <div class="party-header">
        <div class="party-name">
          <span class="party-color" style="background: ${party.color};"></span>
          <span class="party-name-text">${party.shortName}</span>
          <span class="party-head-badges">
            ${party.isRuling ? '<span class="ruling-badge">Правящая</span>' : ''}
          </span>
        </div>
        <span class="party-percentage">${formatSupport(party.support)}%</span>
      </div>
      <div class="party-bar-track">
        <div class="party-bar-fill" style="width: ${party.support}%; background: ${party.color};"></div>
      </div>
      <div class="party-leader">Лидер: <strong>${party.leader.name}</strong> · ${party.leader.role}</div>
    </div>
  `).join('');

  partyListEl.querySelectorAll('.party-item').forEach((item) => {
    const party = parties.find((row) => row.id === item.dataset.partyId);
    if (party) bindDetailTooltip(item, () => buildPartyTooltipHtml(party), () => item);
  });
}

// ---------- Политика ----------

function renderPartyChips(party) {
  const chips = [];
  party.buffs.slice(0, 2).forEach((item) => {
    chips.push(`<span class="effect-chip plus">${item.text}</span>`);
  });
  party.debuffs.slice(0, 2).forEach((item) => {
    chips.push(`<span class="effect-chip minus">${item.text}</span>`);
  });
  const hiddenCount = Math.max(0, party.buffs.length + party.debuffs.length - chips.length);
  if (hiddenCount > 0) {
    chips.push(`<span class="effect-chip neutral">ещё ${hiddenCount}</span>`);
  }
  return chips.join('');
}

function renderPoliticsPartyCard(party) {
  return `
    <button class="party-card ${party.isRuling ? 'is-ruling' : ''} ${party.id === selectedPartyId ? 'selected' : ''}"
            type="button" data-party-id="${party.id}" aria-pressed="${party.id === selectedPartyId}">
      <span class="party-card-accent" style="background:${party.color}"></span>
      <span class="party-card-main">
        <span class="party-card-top">
          <span class="party-card-name">${party.shortName}</span>
          ${party.isRuling ? '<span class="ruling-badge">Правящая</span>' : ''}
          <span class="party-card-support">${formatSupport(party.support)}%</span>
        </span>
        <span class="party-card-meta">${party.ideology} · Лидер: ${party.leader.name}</span>
        <span class="party-bar-track">
          <span class="party-bar-fill" style="width:${party.support}%; background:${party.color}; display:block;"></span>
        </span>
        <span class="party-card-effects">${renderPartyChips(party)}</span>
      </span>
    </button>
  `;
}

function renderPoliticsTab() {
  const iso3 = selectedCountry.iso3;
  const parties = getPartyRows(iso3);
  const state = getCountryState(iso3);

  if (!selectedPartyId || !parties.some((party) => party.id === selectedPartyId)) {
    selectedPartyId = state.rulingPartyId;
  }
  if (!parties.some((party) => party.id === selectedPartyId)) {
    selectedPartyId = parties[0]?.id || null;
  }

  const listEl = document.getElementById('politics-party-list');
  listEl.innerHTML = parties.map((party) => renderPoliticsPartyCard(party)).join('');

  listEl.querySelectorAll('.party-card').forEach((card) => {
    const party = parties.find((row) => row.id === card.dataset.partyId);
    if (!party) return;

    bindDetailTooltip(card, () => buildPartyTooltipHtml(party), () => card);

    card.addEventListener('click', () => {
      if (wasLongPress(card)) return;
      selectedPartyId = card.dataset.partyId;
      renderPoliticsTab();
    });
  });

  const selectedEl = document.getElementById('politics-selected');
  const selected = parties.find((party) => party.id === selectedPartyId);
  selectedEl.innerHTML = selected
    ? `<span>Выбрана партия:</span>
       <strong style="color:${selected.color}">${selected.name}</strong>
       <span class="selected-support">${formatSupport(selected.support)}%</span>
       ${selected.isRuling ? '<span class="ruling-badge">Правящая</span>' : ''}`
    : '<span>Выберите партию в списке выше.</span>';

  renderPoliticsActions();
}

function renderPoliticsActions() {
  if (!selectedCountry) return;

  const iso3 = selectedCountry.iso3;
  const state = getCountryState(iso3);
  const boost = ACTIONS.boostPopularity;
  const raids = ACTIONS.raids;
  const referendum = ACTIONS.referendum;
  const refInfo = getReferendumInfo(iso3);
  const hasParty = !!selectedPartyId;

  const boostBtn = document.getElementById('action-boost');
  const raidsBtn = document.getElementById('action-raids');
  const referendumBtn = document.getElementById('action-referendum');

  boostBtn.innerHTML = `<span>${boost.name}</span><span class="action-cost">−${boost.cost} ПО</span>`;
  raidsBtn.innerHTML = `<span>${raids.name}</span><span class="action-cost">−${raids.cost} ПО</span>`;
  referendumBtn.innerHTML =
    `<span>${referendum.name}</span><span class="action-cost">−${referendum.cost} ПО</span>`;

  const boostDisabled = !hasParty || state.politicalPoints < boost.cost;
  const raidsDisabled = !hasParty || state.politicalPoints < raids.cost;
  const referendumDisabled = !refInfo.available || state.politicalPoints < referendum.cost;

  boostBtn.classList.toggle('is-disabled', boostDisabled);
  raidsBtn.classList.toggle('is-disabled', raidsDisabled);
  referendumBtn.classList.toggle('is-disabled', referendumDisabled);

  boostBtn.setAttribute('aria-disabled', String(boostDisabled));
  raidsBtn.setAttribute('aria-disabled', String(raidsDisabled));
  referendumBtn.setAttribute('aria-disabled', String(referendumDisabled));
}

function handleActionClick(actionId) {
  if (!selectedCountry) return;

  const iso3 = selectedCountry.iso3;
  const action = ACTIONS[actionId];
  if (!action) return;

  if (action.target === 'party' && !selectedPartyId) {
    showNotification('Сначала выберите партию в списке.', true);
    return;
  }

  let result;
  if (actionId === 'boostPopularity') {
    result = boostPartyPopularity(iso3, selectedPartyId);
  } else if (actionId === 'raids') {
    result = conductRaids(iso3, selectedPartyId);
  } else if (actionId === 'referendum') {
    result = conductReferendum(iso3);
  } else {
    return;
  }

  if (!result.ok) {
    showNotification(result.error, true);
    return;
  }

  hideDetailTooltip();
  updateTopPanel(selectedCountry);
  updateCountryCardStats(selectedCountry);
  showNotification(result.message);

  // После референдума сразу показываем «Обзор» с новым правителем
  if (actionId === 'referendum') {
    switchMenuTab('overview');
  } else {
    renderCountryMenu();
  }
}

// ---------- Законы ----------

function renderEffectChips(law) {
  const lines = [];
  const order = ['incomeModifier', 'stability', 'support', 'manpower', 'manpowerPerHour', 'ppPerHour'];
  for (const stat of order) {
    const value = law.effects?.[stat];
    if (!value) continue;
    lines.push({
      text: effectText(stat, value),
      positive: value > 0,
    });
  }
  if (!lines.length) {
    return '<span class="law-chip law-chip-neutral">Без эффектов</span>';
  }
  return lines.map((line) =>
    `<span class="law-chip ${line.positive ? 'law-chip-plus' : 'law-chip-minus'}">${line.text}</span>`
  ).join('');
}

function renderLawCard(law, categoryId, state, iso3) {
  const isActive = state.laws[categoryId] === law.id;
  const blockReason = getLawBlockReason(iso3, categoryId, law.id);
  const blocked = !isActive && !!blockReason;
  const canAfford = state.politicalPoints >= law.ppCost;
  const buttonLabel = isActive ? 'Активно' : blocked ? 'Недоступно' : 'Принять';

  return `
    <div class="law-card ${isActive ? 'is-active' : ''} ${blocked ? 'is-blocked' : ''}"
         data-law-type="${categoryId}"
         data-law-id="${law.id}">
      <div class="law-card-body">
        <div class="law-card-head">
          <span class="law-card-name">${law.name}</span>
          <span class="law-card-tags">
            <span class="law-card-tier">Ступень ${law.tier}</span>
            ${isActive
              ? '<span class="law-state-badge active">✓ Активно</span>'
              : `<span class="law-card-cost ${canAfford ? '' : 'insufficient'}">−${law.ppCost} ПО</span>`}
          </span>
        </div>
        <p class="law-card-desc">${law.shortDesc}</p>
        <div class="law-card-effects">${renderEffectChips(law)}</div>
      </div>
      <button class="law-select ${isActive ? 'active' : ''} ${blocked ? 'blocked' : ''} ${!canAfford && !isActive && !blocked ? 'cannot-afford' : ''}"
              data-law-type="${categoryId}"
              data-law-id="${law.id}"
              ${isActive || blocked ? 'disabled' : ''}>
        ${buttonLabel}
      </button>
    </div>
  `;
}

function renderLawStats(iso3) {
  const el = document.getElementById('law-stats');
  if (!el) return;

  const state = getCountryState(iso3);
  const pp = Math.floor(state.politicalPoints);
  const ppPerHour = getPoliticalPointsPerHour(iso3);
  const mpPerHour = getManpowerPerHour(iso3);
  const indicators = getIndicators(iso3);
  const perHourClass = ppPerHour < 0 ? 'neg' : '';
  const mpPerHourClass = mpPerHour < 0 ? 'neg' : 'mp';

  el.innerHTML = `
    <div class="law-stat">
      <span class="law-stat-label">Полит. очки</span>
      <span class="law-stat-value">${pp}<em class="${perHourClass}">${formatRate(ppPerHour)}</em></span>
    </div>
    <div class="law-stat">
      <span class="law-stat-label">Стабильность</span>
      <span class="law-stat-value">${Math.round(indicators.stability)}%</span>
    </div>
    <div class="law-stat">
      <span class="law-stat-label">Поддержка</span>
      <span class="law-stat-value">${Math.round(indicators.support)}%</span>
    </div>
    <div class="law-stat">
      <span class="law-stat-label">Призывники</span>
      <span class="law-stat-value">${Math.round(indicators.manpower).toLocaleString('ru-RU')}<em class="${mpPerHourClass}">${mpPerHour !== 0 ? formatRate(mpPerHour).replace('/ч', '/ч') : ''}</em></span>
    </div>
  `;
}

function updateLawCardAffordability(iso3) {
  const state = getCountryState(iso3);

  document.querySelectorAll('#tab-laws .law-card').forEach((card) => {
    if (card.classList.contains('is-active')) return;

    const law = findLaw(card.dataset.lawType, card.dataset.lawId);
    if (!law) return;

    const canAfford = state.politicalPoints >= law.ppCost;
    const costEl = card.querySelector('.law-card-cost');
    if (costEl) costEl.classList.toggle('insufficient', !canAfford);

    const btn = card.querySelector('.law-select');
    if (btn && !card.classList.contains('is-blocked')) {
      btn.classList.toggle('cannot-afford', !canAfford);
    }
  });
}

function renderLawsTab() {
  if (!selectedCountry) return;

  const iso3 = selectedCountry.iso3;
  const state = getCountryState(iso3);

  renderLawStats(iso3);

  const categories = [
    { id: 'economy', list: ECONOMY_LAWS, containerId: 'economy-laws' },
    { id: 'manpower', list: MANPOWER_LAWS, containerId: 'manpower-laws' },
  ];

  for (const category of categories) {
    const container = document.getElementById(category.containerId);
    container.innerHTML = category.list
      .map((law) => renderLawCard(law, category.id, state, iso3))
      .join('');

    container.querySelectorAll('.law-card').forEach((card) => {
      const law = findLaw(category.id, card.dataset.lawId);
      if (!law) return;

      bindDetailTooltip(
        card,
        () => buildLawTooltipHtml(law, category.id),
        () => card.querySelector('.law-select')
      );

      const btn = card.querySelector('.law-select');
      if (!btn || btn.disabled) return;

      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (wasLongPress(btn)) return;
        handleEnactLaw(category.id, law.id);
      });
    });
  }
}

function handleEnactLaw(categoryId, lawId) {
  if (!selectedCountry) return;

  const result = enactLaw(selectedCountry.iso3, categoryId, lawId);
  if (!result.ok) {
    showNotification(result.error, true);
    return;
  }

  hideDetailTooltip();
  updateTopPanel(selectedCountry);
  updateCountryCardStats(selectedCountry);
  renderLawsTab();
  showNotification(`Закон «${result.law.name}» принят! (−${result.law.ppCost} полит. очков)`);
}

// ---------- Уведомления ----------

function showNotification(message, isError = false) {
  const notification = document.createElement('div');
  const accent = isError ? '248, 113, 113' : '79, 157, 255';
  notification.style.cssText = `
    position: fixed;
    bottom: 100px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(17, 18, 22, 0.95);
    border: 1px solid rgba(${accent}, 0.5);
    border-radius: 8px;
    padding: 12px 24px;
    color: ${isError ? '#f87171' : '#4ade80'};
    font-family: 'Unbounded', sans-serif;
    font-size: 0.9rem;
    font-weight: 600;
    z-index: 1000;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
    animation: slideUp 0.3s ease;
    max-width: min(640px, calc(100vw - 32px));
    text-align: center;
  `;
  notification.textContent = message;
  document.body.appendChild(notification);

  setTimeout(() => {
    notification.style.animation = 'slideUp 0.3s ease reverse';
    setTimeout(() => notification.remove(), 300);
  }, 3600);
}

// ---------- Главное меню и выбор страны ----------

function showMainMenu() {
  menuOverlay.classList.remove('hidden');
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('visible');
  countryCardPanel.classList.add('hidden');
  languageOverlay.classList.add('hidden');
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

function showCountrySelection() {
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.remove('hidden');
  languageOverlay.classList.add('hidden');
  isCountrySelectionMode = true;
  selectedCountryForStart = null;
  game.countries.selectedCountry = null;
  selectedCountry = null;
  game.start();
}

function confirmCountrySelection() {
  hideAllMenus();
  isCountrySelectionMode = false;

  document.getElementById('timeline').classList.remove('hidden');
  document.getElementById('country-top-panel').classList.remove('hidden');
  document.getElementById('treasury-panel').classList.remove('hidden');

  if (selectedCountryForStart) {
    game.countries.selectedCountry = selectedCountryForStart.iso3;
    selectedCountry = selectedCountryForStart;
    selectedPartyId = null;

    const c = game.countries.countries.get(selectedCountryForStart.iso3);
    if (c) {
      game.map.target.x = c.centroid.x;
      game.map.target.y = c.centroid.y;
      game.map.target.zoom = Math.max(game.map.target.zoom, 0.5);
    }
    updateTopPanel(selectedCountry);
  }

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

document.getElementById('top-panel-flag').addEventListener('click', openCountryMenu);
countryMenuCloseBtn.addEventListener('click', closeCountryMenu);

countryMenuTabs.addEventListener('click', (event) => {
  const tabBtn = event.target.closest('.menu-tab');
  if (tabBtn) switchMenuTab(tabBtn.dataset.tab);
});

// Кнопки политических действий
const actionButtons = [
  { id: 'boostPopularity', el: document.getElementById('action-boost') },
  { id: 'raids', el: document.getElementById('action-raids') },
  { id: 'referendum', el: document.getElementById('action-referendum') },
];

for (const button of actionButtons) {
  if (!button.el) continue;
  const action = ACTIONS[button.id];
  button.el.addEventListener('click', () => {
    if (wasLongPress(button.el)) return;
    handleActionClick(button.id);
  });
  bindDetailTooltip(button.el, () => buildActionTooltipHtml(action), () => button.el);
}

// ---------- Таймлайн: часовой и дневной циклы ----------

let timeline = null;
let lastGameHour = null;
let lastGameDay = null;

function getLoadedCountryIds() {
  if (!game.countries || !game.countries.countries) return [];
  return Array.from(game.countries.countries.keys());
}

function initTimeline() {
  timeline = new Timeline({
    onTimeChange: handleTimeChange,
    onSpeedChange: (speed) => {
      console.log(`Скорость изменена: ${speed}×`);
    },
    onPauseChange: (paused) => {
      console.log(paused ? 'Пауза' : 'Продолжение');
    }
  });

  const now = timeline.getDate();
  window.currentGameDate = now;
  lastGameHour = Math.floor(now.getTime() / 3600000);
  lastGameDay = Math.floor(lastGameHour / 24);

  timeline.start();
  window.timeline = timeline;
}

function handleTimeChange(date) {
  window.currentGameDate = date;

  const hourIndex = Math.floor(date.getTime() / 3600000);

  if (lastGameHour === null) {
    lastGameHour = hourIndex;
    lastGameDay = Math.floor(hourIndex / 24);
    return;
  }

  // При откате времени просто синхронизируем счётчики
  if (hourIndex <= lastGameHour) {
    lastGameHour = hourIndex;
    lastGameDay = Math.floor(hourIndex / 24);
    return;
  }

  const hoursPassed = Math.min(hourIndex - lastGameHour, 240);
  const countryIds = getLoadedCountryIds();

  // Часовой цикл: только полит. очки (стабильность/поддержка/призывники не тикают)
  for (let h = 0; h < hoursPassed; h++) {
    for (const iso3 of countryIds) runHourlyCycle(iso3);
  }

  // Дневной цикл: доход в казну + изменение популярности партий
  let daysPassed = 0;
  const dayIndex = Math.floor(hourIndex / 24);
  while (lastGameDay < dayIndex && daysPassed < 30) {
    for (const iso3 of countryIds) runDailyCycle(iso3);
    lastGameDay++;
    daysPassed++;
  }
  lastGameDay = dayIndex;
  lastGameHour = hourIndex;

  if (!selectedCountry) return;

  updateTopPanel(selectedCountry);

  if (!isMenuOpen()) return;

  if (daysPassed > 0) {
    // Раз в игровой день популлярность партий могла измениться — перерисовываем вкладку
    renderCountryMenu();
  } else if (currentMenuTab === 'laws') {
    // Каждый час обновляем только показатели и доступность карточек, не ломая тултип
    renderLawStats(selectedCountry.iso3);
    updateLawCardAffordability(selectedCountry.iso3);
  } else if (currentMenuTab === 'politics') {
    renderPoliticsActions();
  }
}

// Применить язык при загрузке
i18n.apply();
buildLanguageList();

// Для отладки в консоли
window.game = game;

// ---------- Подсказка на карте ----------

let lastTooltipCountry = null;
let lastTooltipCity = null;

canvas.addEventListener('mousemove', (event) => {
  if (!game.countries.ready) return;

  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;

  const country = game.countries.getCountryAt(x, y);

  if (country && !selectedCountry) {
    lastTooltipCity = null;
    if (lastTooltipCountry !== country.iso3) {
      lastTooltipCountry = country.iso3;
      mapTooltip.textContent = getCountryName(country);
    }
    mapTooltip.style.left = (event.clientX + 12) + 'px';
    mapTooltip.style.top = (event.clientY + 12) + 'px';
    mapTooltip.style.display = 'block';
  } else {
    lastTooltipCountry = null;
    if (game.cities && game.cities.ready) {
      const city = game.cities.getCityAt(x, y);
      if (city && !selectedCountry) {
        if (lastTooltipCity !== city.id) {
          lastTooltipCity = city.id;
          const popStr = city.population ? city.population.toLocaleString('ru-RU') : '?';
          const capitalMark = city.isCapital ? ' ⭐' : '';
          mapTooltip.textContent = `${city.name} (${popStr} чел.)${capitalMark}`;
        }
        mapTooltip.style.left = (event.clientX + 12) + 'px';
        mapTooltip.style.top = (event.clientY + 12) + 'px';
        mapTooltip.style.display = 'block';
      } else {
        lastTooltipCity = null;
        mapTooltip.style.display = 'none';
      }
    } else {
      mapTooltip.style.display = 'none';
    }
  }
});

canvas.addEventListener('mouseleave', () => {
  mapTooltip.style.display = 'none';
});
