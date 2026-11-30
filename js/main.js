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
  // Скрываем таймлайн и верхнюю панель
  document.getElementById('timeline').classList.add('hidden');
  document.getElementById('country-top-panel').classList.add('hidden');
}

function hideAllMenus() {
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('visible');
  countryCardPanel.classList.add('hidden');
  languageOverlay.classList.add('hidden');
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

  // Показываем таймлайн и верхнюю панель
  document.getElementById('timeline').classList.remove('hidden');
  document.getElementById('country-top-panel').classList.remove('hidden');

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
      // Показываем таймлайн и верхнюю панель при загрузке
      document.getElementById('timeline').classList.remove('hidden');
      document.getElementById('country-top-panel').classList.remove('hidden');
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
  }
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