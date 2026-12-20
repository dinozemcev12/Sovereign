/**
 * Точка входа. ES-модуль, подключается как <script type="module">.
 *
 * Здесь — карта, меню, вкладки «Обзор», «Политика», «Законы», таймлайн,
 * уведомления и подробные тултипы. Вся математика политики и экономики
 * находится в js/state.js, а баланс — в js/game.config.js.
 */
import { Game } from './game.js';
import { Timeline } from './timeline.js';
import { Warfare } from './warfare.js';
import { ArmyManager, UNIT_TYPES, FORTIFICATION_COST } from './army.js';
import { drawTerrain } from './terrain.js';
import { DiplomacyManager } from './diplomacy.js';
import {
  ECONOMY_LAWS,
  MANPOWER_LAWS,
  ACTIONS,
  MAX_LAW_TIER,
  findLaw,
} from './game.config.js';
import {
  BUILDING_TYPES,
  setEconomyHooks,
  getBuildings,
  getCountryResources,
  constructBuilding,
  demolishBuilding,
  getCountryState,
  getCountryStateSeed,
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
  exportCountryStates,
  importCountryStates,
  resetCountryStates,
} from './state.js';

const canvas = document.getElementById('game');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const loader = document.getElementById('loader');
const mapTooltip = document.getElementById('tooltip');

let selectedCountry = null;
let playerCountryIso3 = null;
let foreignCountry = null;
let foreignMenuHideTimer = null;
let selectedPartyId = null;
let currentMenuTab = 'overview';
let activePeaceConference = null;
let peaceSelectionMode = false;
let peaceDraft = null;
let peacePolygon = null;
let peaceDrawActive = false;
let suppressPeaceClick = false;
let warfare;
let army;
const diplomacy = new DiplomacyManager();
let activeMapMode = 'political';
const supplyAverageCache = new Map();
let armyBoxSelect = null;
let armyBoxActive = false;
let armyCommandMode = null;
let armyCommandActive = false;
let pendingSupplyLineStartId = null;
let suppressArmyClick = false;
let lastPointerShift = false;
let gameSaveTimer = null;
let lastSimulationUiRefresh = 0;
let pendingBuildingType = null;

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
  disableMapDrag: () => peaceSelectionMode || armyBoxActive || armyCommandMode !== null,
  territorialClaims: () => warfare.territorialClaims,
  onTerritoriesDraw: (ctx) => game.countries.drawTerritorialClaims(ctx, warfare.territorialClaims),
  onTerrainDraw: (ctx) => { if (activeMapMode === 'terrain') drawTerrain(game.map, game.countries, ctx); },
  onOverlayDraw: (ctx) => {
    drawPeaceDraft(ctx);
    if (army && timeline) {
      const spd = timeline.speed === 4 ? 10 : timeline.speed === 5 ? 20 : timeline.speed;
      army.updateFrame(spd, timeline.isPaused);
    }
    army?.draw(ctx, playerCountryIso3, armyBoxSelect);
  },
  onReady: () => {
    loader.style.display = 'none';
    showMainMenu();
  },
  onMapClick: (city) => {
    if (!pendingBuildingType) return false;
    if (!city) {
      showNotification(i18n.lang === 'en' ? 'Click directly on a city to place the building.' : 'Нажми прямо на город, чтобы разместить постройку.', true);
      return true;
    }
    const ownerIso3 = getEconomyCityOwner(city.id);
    if (ownerIso3 !== playerCountryIso3) {
      showNotification(i18n.lang === 'en' ? 'You can only build in a city you control.' : 'Строить можно только в городе под вашим контролем.', true);
      return true;
    }
    const result = constructBuilding(playerCountryIso3, pendingBuildingType, city.id);
    if (!result.ok) {
      const messages = i18n.lang === 'en'
        ? { 'no-treasury': 'Not enough money.', 'max-level': 'You have reached the limit for this building.' }
        : { 'no-treasury': 'Недостаточно денег.', 'max-level': 'Достигнут лимит этого типа построек.' };
      showNotification(messages[result.reason] || (i18n.lang === 'en' ? 'Could not place the building.' : 'Не удалось разместить постройку.'), true);
      return true;
    }
    const buildingName = i18n.lang === 'en' ? BUILDING_TYPES[pendingBuildingType].nameEn : BUILDING_TYPES[pendingBuildingType].nameRu;
    const cityName = i18n.lang === 'en' ? city.name : (city.nameRu || city.name);
    pendingBuildingType = null;
    scheduleGameSave();
    updateTopPanel(selectedCountry);
    if (isMenuOpen() && currentMenuTab === 'economy') renderEconomyTab();
    showNotification(i18n.lang === 'en' ? `${buildingName} placed in ${cityName}.` : `${buildingName} построен в городе ${cityName}.`);
    return true;
  },
  onCountrySelect: (country, territoryOwnerIso3) => {
    if (activePeaceConference) {
      if (country) togglePeaceTerritory(country.iso3);
      return;
    }
    if (isCountrySelectionMode) {
      selectedCountry = country;
      if (country) {
        selectedCountryForStart = country;
        showCountryCard(country);
      } else {
        hideCountryCard();
      }
      return;
    }

    // Приказ «Занять границу»: после нажатия кнопки ждём выбор страны на карте.
    if (armyCommandMode === 'border' && playerCountryIso3) {
      if (!country) return;
      const result = army.orderGroupBorder(country.iso3, playerCountryIso3);
      notifyGroupOrder(result, 'Не удалось занять границу. Выберите страну с общей границей и доступным путём.');
      setArmyCommandMode(null);
      updateArmyPanel();
      return;
    }

    if (!activePeaceConference && !isCountrySelectionMode && playerCountryIso3) {
      if (suppressArmyClick) {
        suppressArmyClick = false;
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const sx = game.input.mouse.x - rect.left;
      const sy = game.input.mouse.y - rect.top;
      const clickedUnit = army?.getUnitAtScreen(sx, sy, canvas, playerCountryIso3);
      if (clickedUnit) {
        army.selectUnit(clickedUnit.id, lastPointerShift);
        updateArmyPanel();
        return;
      }
      if (!lastPointerShift && army?.selectedIds.size) {
        army.clearSelection();
        updateArmyPanel();
      }
    }

    if (!country) {
      closeForeignCountryMenu();
      return;
    }
    const ownerIso3 = territoryOwnerIso3 || country.owner || country.iso3;
    const ownerCountry = game.countries.countries.get(ownerIso3) || country;
    if (playerCountryIso3 && ownerIso3 !== playerCountryIso3) {
      showForeignCountryMenu(ownerCountry);
      return;
    }
    selectedCountry = ownerCountry;
    if (playerCountryIso3) openCountryMenu();
  }
});

warfare = new Warfare(game.countries, getCountryState);
army = new ArmyManager(game.map, game.countries, game.cities, warfare, getCountryState);
warfare.logisticsProvider = (ownerIso3, targetIso3) => army.getLogisticsSupplyRatio(ownerIso3, targetIso3);

function peaceWorldPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  return {
    x: (x - canvas.width / 2) / game.map.zoom + game.map.camera.x,
    y: (y - canvas.height / 2) / game.map.zoom + game.map.camera.y,
  };
}

function setPeaceDrawingMode(enabled) {
  peaceSelectionMode = Boolean(enabled);
  peaceDrawActive = false;
  peaceDraft = null;
  canvas.classList.toggle('peace-drawing-active', peaceSelectionMode);
  const button = document.getElementById('peace-draw-button');
  if (button) button.textContent = peaceSelectionMode
    ? (i18n.lang === 'en' ? 'Cancel drawing' : 'Отменить рисование')
    : (i18n.lang === 'en' ? 'Draw territory' : 'Обвести территорию');
}

function togglePeaceTerritory(iso3) {
  if (!activePeaceConference.territories.includes(iso3)) return;
  const selected = new Set(activePeaceConference.selectedTerritories || []);
  warfare.selectConferenceTerritory(activePeaceConference.id, iso3, !selected.has(iso3));
  renderPeaceConferencePanel();
}

function drawPeaceDraft(ctx) {
  if (!activePeaceConference) return;
  const selected = activePeaceConference.selectedTerritories || [];
  if (!peaceSelectionMode && !selected.length && !peacePolygon) return;
  const map = game.map;
  ctx.save();
  ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
  ctx.scale(map.zoom, map.zoom);
  ctx.translate(-map.camera.x, -map.camera.y);
  for (const iso3 of selected) {
    const path = game.countries._getOrCreatePath(iso3);
    if (!path) continue;
    ctx.strokeStyle = 'rgba(170, 224, 213, 0.92)';
    ctx.lineWidth = 1.6 / map.zoom;
    ctx.setLineDash([7 / map.zoom, 5 / map.zoom]);
    ctx.stroke(path);
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
  }
  if (peacePolygon?.length) {
    ctx.beginPath();
    ctx.moveTo(peacePolygon[0].x, peacePolygon[0].y);
    for (let i = 1; i < peacePolygon.length; i++) ctx.lineTo(peacePolygon[i].x, peacePolygon[i].y);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255, 224, 142, .9)';
    ctx.lineWidth = 2 / map.zoom;
    ctx.setLineDash([8 / map.zoom, 6 / map.zoom]);
    ctx.stroke();
  }
  if (peaceSelectionMode && peaceDraft?.length) {
    ctx.beginPath();
    ctx.moveTo(peaceDraft[0].x, peaceDraft[0].y);
    for (let i = 1; i < peaceDraft.length; i++) ctx.lineTo(peaceDraft[i].x, peaceDraft[i].y);
    ctx.strokeStyle = '#fff0bd';
    ctx.lineWidth = 3 / map.zoom;
    ctx.setLineDash([9 / map.zoom, 5 / map.zoom]);
    ctx.shadowColor = '#ffc76a';
    ctx.shadowBlur = 12 / map.zoom;
    if (peaceDraft.length >= 3) ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}

function renderPeaceConferencePanel() {
  if (!activePeaceConference) return;
  const en = i18n.lang === 'en';
  const conference = activePeaceConference;
  const defeated = game.countries.countries.get(conference.defeated);
  document.getElementById('peace-conference-kicker').textContent = en ? 'Territory captured' : 'Захваченная территория';
  document.getElementById('peace-conference-title').textContent = en ? `${defeated?.name || conference.defeated} · Peace conference` : `${defeated?.nameRu || defeated?.name || conference.defeated} · мирная конференция`;
  document.getElementById('peace-conference-help').textContent = en
    ? 'Click a country or draw a lasso on the map. Transfer whole countries, or apply the lasso as a new border inside the captured territory.'
    : 'Нажми на страну или обведи область на карте. Можно передать целые страны или провести новую границу внутри захваченной территории.';
  const selected = conference.selectedTerritories || [];
  const list = document.getElementById('peace-selected-list');
  if (!selected.length) list.textContent = en ? 'No territory selected' : 'Ничего не выделено';
  else list.textContent = selected.map((iso3) => getCountryName(game.countries.countries.get(iso3))).join(' · ');

  const recipient = document.getElementById('peace-recipient');
  const previousRecipient = recipient.value;
  recipient.replaceChildren();
  const options = [...game.countries.countries.values()].sort((a, b) => getCountryName(a).localeCompare(getCountryName(b), i18n.lang));
  for (const country of options) {
    const option = document.createElement('option');
    option.value = country.iso3;
    option.textContent = getCountryName(country);
    recipient.append(option);
  }
  recipient.value = options.some((country) => country.iso3 === previousRecipient)
    ? previousRecipient
    : options.some((country) => country.iso3 === conference.aggressor) ? conference.aggressor : options[0]?.iso3;

  document.getElementById('peace-transfer-selected').disabled = selected.length === 0;
  document.getElementById('peace-vassalize-selected').disabled = selected.length === 0;
  document.getElementById('peace-independence-selected').disabled = selected.length === 0;
  document.getElementById('peace-transfer-drawn').disabled = !peacePolygon;
  document.getElementById('peace-drawn-hint').textContent = peacePolygon
    ? (en ? 'The latest lasso is ready; applying it will split the captured land along the drawn line.' : 'Последний рисунок готов: его линия создаст новую границу внутри захваченной территории.')
    : (en ? 'Draw a closed loop on the map, then apply it to make a new border.' : 'Нарисуй замкнутую область на карте, чтобы провести новую границу.');
}

function openPendingPeaceConference() {
  if (activePeaceConference) return;
  activePeaceConference = warfare.getPendingConference();
  if (!activePeaceConference) return;
  if (!activePeaceConference.selectedTerritories?.length) {
    activePeaceConference.selectedTerritories = [...activePeaceConference.territories];
  }
  closeForeignCountryMenu();
  document.getElementById('peace-conference-panel').classList.remove('hidden');
  setPeaceDrawingMode(false);
  peacePolygon = null;
  const captured = game.countries.countries.get(activePeaceConference.territories[0]);
  if (captured) {
    game.map.target.x = captured.centroid.x;
    game.map.target.y = captured.centroid.y;
    game.map.target.zoom = Math.max(game.map.target.zoom, 0.65);
  }
  renderPeaceConferencePanel();
}

function applyPeaceSettlement(mode) {
  if (!activePeaceConference) return;
  const ok = warfare.settleSelectedTerritories(
    activePeaceConference.id,
    mode,
    document.getElementById('peace-recipient').value
  );
  if (ok) {
    renderPeaceConferencePanel();
    saveGame();
  }
}

canvas.addEventListener('pointerdown', (event) => {
  if (!peaceSelectionMode || event.button !== 0) return;
  peaceDrawActive = true;
  canvas.setPointerCapture?.(event.pointerId);
  peaceDraft = [peaceWorldPoint(event)];
}, true);

canvas.addEventListener('pointermove', (event) => {
  if (!peaceDrawActive || !peaceDraft) return;
  const previous = peaceDraft[peaceDraft.length - 1];
  const next = peaceWorldPoint(event);
  if (Math.hypot(next.x - previous.x, next.y - previous.y) * game.map.zoom < 4) return;
  if (peaceDraft.length < 600) peaceDraft.push(next);
}, true);

canvas.addEventListener('pointerup', () => {
  if (!peaceDrawActive || !peaceDraft) return;
  peaceDrawActive = false;
  if (peaceDraft.length >= 3) {
    peacePolygon = peaceDraft.map((point) => ({ ...point }));
    const selected = new Set(activePeaceConference?.selectedTerritories || []);
    for (const iso3 of game.countries.getCountriesInPolygon(peacePolygon)) {
      if (activePeaceConference?.territories.includes(iso3)) selected.add(iso3);
    }
    if (activePeaceConference) activePeaceConference.selectedTerritories = [...selected];
    suppressPeaceClick = true;
    setTimeout(() => { suppressPeaceClick = false; }, 0);
    renderPeaceConferencePanel();
  }
  peaceDraft = null;
}, true);

canvas.addEventListener('click', (event) => {
  if (!suppressPeaceClick) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  suppressPeaceClick = false;
}, true);

document.getElementById('peace-draw-button').addEventListener('click', () => setPeaceDrawingMode(!peaceSelectionMode));
document.getElementById('peace-clear-selection').addEventListener('click', () => {
  if (!activePeaceConference) return;
  activePeaceConference.selectedTerritories = [];
  peacePolygon = null;
  renderPeaceConferencePanel();
});
document.getElementById('peace-transfer-selected').addEventListener('click', () => applyPeaceSettlement('transfer'));
document.getElementById('peace-vassalize-selected').addEventListener('click', () => applyPeaceSettlement('vassal'));
document.getElementById('peace-independence-selected').addEventListener('click', () => applyPeaceSettlement('independence'));
document.getElementById('peace-transfer-drawn').addEventListener('click', () => {
  if (!activePeaceConference || !peacePolygon) return;
  const recipient = document.getElementById('peace-recipient').value;
  const affected = warfare.settleDrawnArea(activePeaceConference.id, peacePolygon, recipient);
  if (!affected) {
    showNotification('Обведённая область не пересекает захваченную страну.', 'warning');
    return;
  }
  peacePolygon = null;
  setPeaceDrawingMode(false);
  if (army) {
    army._cityControlVersion++;
    army.cityControl.clear();
  }
  game.cities?.syncCapitals(game.countries);
  renderPeaceConferencePanel();
  saveGame();
  showNotification('Границы изменены по проведённой линии.');
});
document.getElementById('peace-finish-button').addEventListener('click', () => {
  if (!activePeaceConference) return;
  const id = activePeaceConference.id;
  const aggressor = activePeaceConference.aggressor;
  const defeated = activePeaceConference.defeated;
  const territories = new Set(activePeaceConference.territories || []);
  warfare.completeConference(id);
  if (army) {
    army.clearPeaceOrders(aggressor, defeated, territories);
    army.clearPeaceOccupation(aggressor, defeated, territories);
    army._cityControlVersion++;
    army.cityControl.clear();
  }
  game.cities?.syncCapitals(game.countries);
  activePeaceConference = null;
  setPeaceDrawingMode(false);
  document.getElementById('peace-conference-panel').classList.add('hidden');
  saveGame();
  openPendingPeaceConference();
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
      'export-save': 'Экспортировать в JSON',
      'save-game': 'Сохранить',
      'map-mode-political': 'Полит.',
      'map-mode-physical': 'Физ.',
      'map-mode-diplomatic': 'Диплом.',
      'map-mode-economy': 'Экон.',
      'map-mode-supply': 'Снабж.',
      'map-mode-terrain': 'Рельеф',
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
      'tab-economy': 'Экономика',
      'tab-army': 'Армия',
      'army-upkeep': 'Содержание армии',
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
      'foreign-country': 'Иностранное государство',
      'diplomacy-actions': 'Дипломатические действия',
      'actions-coming-soon': 'Действия пока недоступны',
      'improve-relations': 'Улучшить отношения',
      'propose-alliance': 'Предложить альянс',
      'declare-war': 'Объявить войну',
      'impose-sanctions': 'Ввести санкции',
      'worsen-relations': 'Ухудшить отношения',
      'offer-trade': 'Предложить торговлю',
    },
    en: {
      title: 'Sovereign',
      start: 'Start Game',
      load: 'Load Game',
      'export-save': 'Export as JSON',
      'save-game': 'Save',
      'map-mode-political': 'Political',
      'map-mode-physical': 'Physical',
      'map-mode-diplomatic': 'Diplomatic',
      'map-mode-economy': 'Economy',
      'map-mode-supply': 'Supply',
      'map-mode-terrain': 'Terrain',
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
      'tab-economy': 'Economy',
      'tab-army': 'Army',
      'army-upkeep': 'Army Upkeep',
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
      'foreign-country': 'Foreign Country',
      'diplomacy-actions': 'Diplomatic Actions',
      'actions-coming-soon': 'Actions are not available yet',
      'improve-relations': 'Improve Relations',
      'propose-alliance': 'Propose Alliance',
      'declare-war': 'Declare War',
      'impose-sanctions': 'Impose Sanctions',
      'worsen-relations': 'Worsen Relations',
      'offer-trade': 'Offer Trade',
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
    if (foreignCountry) showForeignCountryMenu(foreignCountry);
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
const foreignCountryPanel = document.getElementById('foreign-country-panel');
const foreignCountryCloseBtn = document.getElementById('foreign-country-close');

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
    const mpPerHour = getManpowerPerHour(country.iso3);
    mpEl.textContent = Math.round(indicators.manpower).toLocaleString('ru-RU');
    mpEl.title = `Призывники: ${Math.round(indicators.manpower)} (${formatRate(mpPerHour)})`;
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
    mpEl.title = '';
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
  const dailySign = income.daily >= 0 ? '+' : '';
  dailyIncomeEl.textContent = dailySign + formatMoney(income.daily);
  dailyIncomeEl.className = 'treasury-value ' + (income.daily >= 0 ? 'income-positive' : 'income-negative');
  dailyIncomeEl.title =
    `Базовый доход: +${formatMoney(income.base)}\n` +
    (income.factoryBonus ? `Заводы: +${formatMoney(income.factoryBonus)}\n` : '') +
    (income.farmBonus ? `Агрокомплексы: +${formatMoney(income.farmBonus)}\n` : '') +
    (income.mineBonus ? `Шахты: +${formatMoney(income.mineBonus)}\n` : '') +
    (income.powerBonus ? `Электростанции: +${formatMoney(income.powerBonus)}\n` : '') +
    (income.cityBonus ? `Города: +${formatMoney(income.cityBonus)}\n` : '') +
    `Законы: ${formatPercentModifier(income.lawModifier)}\n` +
    `Правящая партия: ${formatPercentModifier(income.partyModifier)}\n` +
    (income.infraModifier ? `Инфраструктура: ${formatPercentModifier(income.infraModifier)}\n` : '') +
    (income.tradeModifier ? `Дипломатия/торговля: ${formatPercentModifier(income.tradeModifier)}\n` : '') +
    (income.armyUpkeep ? `Содержание армии: -${formatMoney(income.armyUpkeep)}\n` : '') +
    `Итого: ${dailySign}${formatMoney(income.daily)} в день`;

  const upkeepEl = document.getElementById('income-army-upkeep');
  if (upkeepEl) {
    upkeepEl.textContent = income.armyUpkeep > 0 ? '-' + formatMoney(income.armyUpkeep) : '$0';
    upkeepEl.className = 'treasury-modifier ' + (income.armyUpkeep > 0 ? 'negative' : 'neutral');
  }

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
  closeForeignCountryMenu();
  countryMenuPanel.classList.remove('hidden');
  requestAnimationFrame(() => {
    countryMenuPanel.classList.add('visible');
  });
  renderCountryMenu();
}

function closeCountryMenu() {
  hideDetailTooltip();
  countryMenuPanel.classList.remove('visible');
  document.querySelectorAll('.side-quick-tab').forEach((btn) => btn.classList.remove('active'));
  setTimeout(() => {
    countryMenuPanel.classList.add('hidden');
  }, 400);
}

function showForeignCountryMenu(country) {
  clearTimeout(foreignMenuHideTimer);
  foreignCountry = country;
  renderForeignWarfare(country);
  renderForeignDiplomacy(country);
  countryMenuPanel.classList.remove('visible');
  countryMenuPanel.classList.add('hidden');
  const ruler = getRuler(country.iso3);
  saveGame();
  const vassalMaster = warfare.vassals.get(country.iso3);
  const vassalNote = vassalMaster
    ? (i18n.lang === 'en' ? ` · vassal of ${getCountryName(game.countries.countries.get(vassalMaster))}` : ` · вассал ${getCountryName(game.countries.countries.get(vassalMaster))}`)
    : '';
  document.getElementById('foreign-country-title').textContent = `${getCountryName(country)} — ${i18n.t('foreign-country')}${vassalNote}`;
  document.getElementById('foreign-leader-name').textContent = ruler.name;
  document.getElementById('foreign-leader-role').textContent = ruler.role;
  document.getElementById('foreign-leader-popularity').textContent = `${formatSupport(ruler.popularity)}%`;
  document.getElementById('foreign-leader-loyalty').textContent = `${ruler.loyalty}%`;
  const badge = document.getElementById('foreign-leader-party');
  badge.textContent = `${i18n.t('ruling-party')}: ${ruler.party.shortName}`;
  badge.style.color = ruler.party.color;
  badge.style.borderColor = withAlpha(ruler.party.color, '66');
  badge.style.background = withAlpha(ruler.party.color, '1f');
  const portrait = document.getElementById('foreign-leader-portrait');
  if (ruler.portrait) {
    portrait.innerHTML = `<img src="${ruler.portrait}" alt="${ruler.name}" loading="lazy">`;
  } else {
    portrait.innerHTML = `<div class="leader-placeholder">${ruler.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('') || '👤'}</div>`;
  }
  foreignCountryPanel.classList.remove('hidden');
  requestAnimationFrame(() => foreignCountryPanel.classList.add('visible'));
}

function renderForeignWarfare(country) {
  if (!playerCountryIso3 || !country) return;
  const declareButton = document.getElementById('declare-war-button');
  const endButton = document.getElementById('end-war-button');
  const status = document.getElementById('war-status');
  const frontStatus = document.getElementById('front-status');
  const front = warfare.getFront(playerCountryIso3, country.iso3);
  const war = warfare.getWar(playerCountryIso3, country.iso3);
  const adjacent = warfare.canAttack(playerCountryIso3, country.iso3);
  declareButton.disabled = Boolean(war) || !adjacent || country.owner === playerCountryIso3;
  endButton.disabled = !war;
  const en = i18n.lang === 'en';
  declareButton.textContent = war ? (en ? 'War is active' : 'Война идёт') : (en ? 'Declare war' : 'Объявить войну');
  status.textContent = country.owner === playerCountryIso3
    ? `${en ? 'You already control this territory.' : 'Эта территория уже принадлежит вам.'} ${en ? 'Garrison' : 'Гарнизон'}: ${country.garrison || 0}.`
    : adjacent
      ? (en ? 'A connected front is available.' : 'Есть доступный соседний участок фронта.')
      : (en ? 'No friendly land border. You cannot open a front here.' : 'Нет сухопутной границы с вашими территориями: открыть фронт нельзя.');
  frontStatus.classList.toggle('hidden', !front);
  if (front) {
    const percent = Math.round(front.progress);
    const label = en ? 'War in progress' : 'Идёт война';
    const supply = Math.round((front.supply ?? warfare.getSupplyRatio(playerCountryIso3, country.iso3)) * 100);
    const cityInfo = Number.isFinite(front.totalCities)
      ? `<br>${en ? 'Captured cities' : 'Захвачено городов'}: ${front.capturedCities || 0}/${front.totalCities}`
      : '';
    frontStatus.innerHTML = `<strong>${label}</strong><br>${en ? 'Capitulation' : 'Капитуляция'}: ${percent}%${cityInfo}<br>${en ? 'Supply' : 'Снабжение'}: ${supply}%<div class="front-progress"><span style="width:${percent}%"></span></div>`;
  }
}

function closeForeignCountryMenu() {
  if (!foreignCountryPanel) return;
  foreignCountryPanel.classList.remove('visible');
  clearTimeout(foreignMenuHideTimer);
  foreignMenuHideTimer = setTimeout(() => foreignCountryPanel.classList.add('hidden'), 400);
  foreignCountry = null;
}

document.getElementById('declare-war-button').addEventListener('click', () => {
  if (!foreignCountry || !playerCountryIso3) return;
  const result = warfare.declareWar(playerCountryIso3, foreignCountry.iso3);
  if (!result.ok) {
    const messages = { 'not-neighbors': 'Нужна общая граница.', 'same-owner': 'Территория уже под вашим контролем.', 'already-at-war': 'Война уже идёт.' };
    showNotification(messages[result.reason] || 'Не удалось открыть фронт.', true);
    return;
  }
  renderForeignWarfare(foreignCountry);
  diplomacy.onWarDeclared(playerCountryIso3, foreignCountry.iso3);
  pushWorldFeed(`${getCountryName(game.countries.countries.get(playerCountryIso3))} объявила войну ${getCountryName(foreignCountry)}`, 'war');
  saveGame();
});

document.getElementById('end-war-button').addEventListener('click', () => {
  if (!foreignCountry || !playerCountryIso3) return;
  warfare.endWar(playerCountryIso3, foreignCountry.iso3);
  army?.clearWarOccupation(playerCountryIso3, foreignCountry.iso3);
  renderForeignWarfare(foreignCountry);
  pushWorldFeed(`${getCountryName(game.countries.countries.get(playerCountryIso3))} и ${getCountryName(foreignCountry)} заключили перемирие`, 'peace');
  saveGame();
});

function switchMenuTab(tabName) {
  currentMenuTab = tabName;

  document.querySelectorAll('.menu-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  document.querySelectorAll('.side-quick-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.quickTab === tabName);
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
  } else if (currentMenuTab === 'economy') {
    renderEconomyTab();
  } else if (currentMenuTab === 'army') {
    updateArmyPanel();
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
  saveGame();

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
  saveGame();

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
  document.getElementById('map-mode-bar')?.classList.add('hidden');
  document.getElementById('side-quick-tabs')?.classList.add('hidden');
  document.getElementById('country-top-panel').classList.add('hidden');
  document.getElementById('treasury-panel').classList.add('hidden');
  document.getElementById('army-panel')?.classList.add('hidden');
}

function hideAllMenus() {
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.add('hidden');
  countryCardPanel.classList.remove('visible');
  countryCardPanel.classList.add('hidden');
  languageOverlay.classList.add('hidden');
  document.getElementById('treasury-panel').classList.add('hidden');
  document.getElementById('army-panel')?.classList.add('hidden');
}

function showCountrySelection() {
  resetCountryStates(createNewGameSeed());
  warfare.reset();
  army.reset();
  diplomacy.reset();
  game.cities?.syncCapitals(game.countries);
  playerCountryIso3 = null;
  foreignCountry = null;
  menuOverlay.classList.add('hidden');
  countrySelectionOverlay.classList.remove('hidden');
  languageOverlay.classList.add('hidden');
  isCountrySelectionMode = true;
  selectedCountryForStart = null;
  game.countries.selectedCountry = null;
  selectedCountry = null;
  game.start();
}

function createNewGameSeed() {
  const values = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(values);
  else values[0] = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  return values[0] || 1;
}

function confirmCountrySelection() {
  hideAllMenus();
  isCountrySelectionMode = false;

  document.getElementById('timeline').classList.remove('hidden');
  document.getElementById('map-mode-bar')?.classList.remove('hidden');
  document.getElementById('side-quick-tabs')?.classList.remove('hidden');
  document.getElementById('country-top-panel').classList.remove('hidden');
  document.getElementById('treasury-panel').classList.remove('hidden');
  document.getElementById('army-panel')?.classList.remove('hidden');

  if (selectedCountryForStart) {
    playerCountryIso3 = selectedCountryForStart.iso3;
    army.playerIso3 = playerCountryIso3;
    if (!army.units.length) {
      army.seedStartingArmies(getCountryStateSeed());
    }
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
    updateArmyPanel();
  }

  initTimeline();
  saveGame();
}

function saveGame() {
  if (!playerCountryIso3) return;
  const date = timeline?.getDate?.() || window.currentGameDate || new Date('2000-01-01T00:00:00Z');
  const save = {
    version: 3,
    playerCountryIso3,
    seed: getCountryStateSeed(),
    date: date.toISOString(),
    states: exportCountryStates(),
    warfare: warfare.exportState(),
    army: army.exportState(),
    diplomacy: diplomacy.exportState(),
  };
  try {
    localStorage.setItem('sovereign_save', JSON.stringify(save));
    return true;
  } catch (error) {
    console.warn('Не удалось сохранить игру:', error);
    return false;
  }
}

function scheduleGameSave() {
  if (gameSaveTimer !== null) return;
  gameSaveTimer = setTimeout(() => {
    gameSaveTimer = null;
    saveGame();
  }, 1000);
}

window.addEventListener('pagehide', () => {
  if (gameSaveTimer === null) return;
  clearTimeout(gameSaveTimer);
  gameSaveTimer = null;
  saveGame();
});

function loadGame() {
  let raw;
  try {
    raw = localStorage.getItem('sovereign_save');
  } catch (error) {
    console.warn('Не удалось прочитать сохранение:', error);
    return false;
  }
  if (!raw) return false;
  try {
    const save = JSON.parse(raw);
    if (![1, 2, 3].includes(save.version) || typeof save.playerCountryIso3 !== 'string' || !save.states || typeof save.states !== 'object' || Array.isArray(save.states)) return false;
    if (!Number.isFinite(Date.parse(save.date))) return false;
    const country = game.countries.countries.get(save.playerCountryIso3);
    if (!country) return false;
    resetCountryStates(save.version >= 3 && Number.isFinite(save.seed) ? save.seed : 0);
    importCountryStates(save.states);
    warfare.importState(save.warfare);
    army.importState(save.army);
    diplomacy.importState(save.diplomacy);
    game.cities?.syncCapitals(game.countries);
    playerCountryIso3 = save.playerCountryIso3;
    army.playerIso3 = playerCountryIso3;
    if (!save.army || !Array.isArray(save.army.units)) {
      army.seedStartingArmies(getCountryStateSeed());
    }
    selectedCountry = country;
    game.countries.selectedCountry = country.iso3;
    selectedPartyId = null;
    hideAllMenus();
    game.start();
    initTimeline(save.date);
    document.getElementById('timeline').classList.remove('hidden');
    document.getElementById('map-mode-bar')?.classList.remove('hidden');
    document.getElementById('side-quick-tabs')?.classList.remove('hidden');
    document.getElementById('country-top-panel').classList.remove('hidden');
    document.getElementById('treasury-panel').classList.remove('hidden');
    document.getElementById('army-panel')?.classList.remove('hidden');
    updateTopPanel(country);
    updateArmyPanel();
    openPendingPeaceConference();
    saveGame();
    return true;
  } catch (error) {
    console.warn('Не удалось загрузить сохранение:', error);
    return false;
  }
}

// ---------- Обработчики меню ----------

document.getElementById('menu-start').addEventListener('click', showCountrySelection);

document.getElementById('timeline-save').addEventListener('click', () => {
  const saved = saveGame();
  showNotification(saved
    ? (i18n.lang === 'ru' ? 'Игра сохранена.' : 'Game saved.')
    : (i18n.lang === 'ru' ? 'Не удалось сохранить игру.' : 'Could not save the game.'), !saved);
});

document.getElementById('menu-load').addEventListener('click', () => {
  let saved;
  try {
    saved = localStorage.getItem('sovereign_save');
  } catch (error) {
    alert('Не удалось прочитать сохранение.');
    return;
  }
  if (saved) {
    if (confirm('Найдено сохранение. Загрузить?')) {
      if (!loadGame()) alert('Сохранение повреждено или создано в несовместимой версии игры.');
    }
  } else {
    alert('Сохранений не найдено.');
  }
});

document.getElementById('menu-export-save').addEventListener('click', () => {
  let saved;
  try {
    saved = localStorage.getItem('sovereign_save');
  } catch (error) {
    alert(i18n.lang === 'en' ? 'Could not read the saved game.' : 'Не удалось прочитать сохранение.');
    return;
  }
  if (!saved) {
    alert(i18n.lang === 'en' ? 'No saved game found.' : 'Сохранение не найдено.');
    return;
  }

  let save;
  try {
    save = JSON.parse(saved);
  } catch (error) {
    alert(i18n.lang === 'en' ? 'The saved game is invalid.' : 'Сохранение повреждено.');
    return;
  }

  const country = /^[A-Z]{3}$/.test(save?.playerCountryIso3) ? save.playerCountryIso3 : 'game';
  const date = Number.isFinite(Date.parse(save?.date))
    ? new Date(save.date).toISOString().slice(0, 10)
    : 'unknown-date';
  const blob = new Blob([saved], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `sovereign-save-${country}-${date}.json`;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showNotification(i18n.lang === 'en' ? 'Save exported as JSON.' : 'Сохранение экспортировано в JSON.');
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
foreignCountryCloseBtn.addEventListener('click', closeForeignCountryMenu);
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

function initTimeline(startDate = null) {
  if (timeline) timeline.stop();
  timeline = new Timeline({
    currentDate: startDate,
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
    army.invalidateSupplyNetwork();
    warfare.advanceHour();
    army.advanceHour();
    supplyAverageCache.clear();
  }
  openPendingPeaceConference();

  // Дневной цикл: доход в казну + изменение популярности партий
  let daysPassed = 0;
  const dayIndex = Math.floor(hourIndex / 24);
  while (lastGameDay < dayIndex && daysPassed < 30) {
    for (const iso3 of countryIds) runDailyCycle(iso3);
    diplomacy.runDailyCycle();
    lastGameDay++;
    daysPassed++;
  }
  lastGameDay = dayIndex;
  lastGameHour = hourIndex;
  scheduleGameSave();

  const uiNow = performance.now();
  if (daysPassed === 0 && uiNow - lastSimulationUiRefresh < 250) return;
  lastSimulationUiRefresh = uiNow;
  updateArmyPanel();

  if (!selectedCountry) return;

  if (foreignCountry) renderForeignWarfare(foreignCountry);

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

  if (country && (!selectedCountry || activeMapMode !== 'political')) {
    lastTooltipCity = null;
    const tooltipText = getMapModeTooltip(country);
    if (lastTooltipCountry !== country.iso3 || mapTooltip.textContent !== tooltipText) {
      lastTooltipCountry = country.iso3;
      mapTooltip.textContent = tooltipText;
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


// ---------- Оперативная армия и приказы (в духе Tuman: Command) ----------

function updateArmyPanel() {
  if (!playerCountryIso3 || !army) return;

  const ownUnits = army.units.filter((u) => u.owner === playerCountryIso3);
  const badge = document.getElementById('army-count-badge');
  if (badge) badge.textContent = `${ownUnits.length} бриг.`;

  const state = getCountryState(playerCountryIso3);
  const infBtn = document.getElementById('recruit-infantry');
  const mechBtn = document.getElementById('recruit-mechanized');
  const artBtn = document.getElementById('recruit-artillery');

  if (infBtn) {
    infBtn.disabled = state.manpower < UNIT_TYPES.infantry.manpowerCost || state.treasury < UNIT_TYPES.infantry.treasuryCost;
  }
  if (mechBtn) {
    mechBtn.disabled = state.manpower < UNIT_TYPES.mechanized.manpowerCost || state.treasury < UNIT_TYPES.mechanized.treasuryCost;
  }
  if (artBtn) {
    artBtn.disabled = state.manpower < UNIT_TYPES.artillery.manpowerCost || state.treasury < UNIT_TYPES.artillery.treasuryCost;
  }
  const fortBtn = document.getElementById('build-fortifications');
  if (fortBtn) fortBtn.disabled = state.treasury < FORTIFICATION_COST;
  const fortSummary = document.getElementById('fortifications-summary');
  if (fortSummary) {
    const count = army.fortifications.filter((fort) => fort.owner === playerCountryIso3).length;
    fortSummary.textContent = `Укреплённых областей: ${count} · +25% к защите стоящих в них войск`;
  }
  const supplySummary = document.getElementById('supply-summary');
  if (supplySummary) {
    const depots = army.supplyDepots.filter((depot) => depot.owner === playerCountryIso3);
    const lines = army.supplyLines.filter((line) => line.owner === playerCountryIso3);
    const connected = army._getDepotRoutes(playerCountryIso3).size;
    const stock = depots.reduce((sum, depot) => sum + (depot.stock || 0), 0);
    const capacity = depots.reduce((sum, depot) => sum + (depot.maxStock || 240), 0);
    const throughput = lines.reduce((sum, line) => sum + (line.capacity || 30), 0);
    supplySummary.textContent = `Связанные склады: ${connected}/${depots.length} · Запас: ${Math.round(stock)}/${capacity} · Ж/д ${lines.length} · поток ${throughput}/ч`;
  }

  const selBox = document.getElementById('army-selection-box');
  const selInfo = document.getElementById('army-selection-info');
  const selStats = document.getElementById('army-selection-stats');
  const selected = army.getSelectedUnits(playerCountryIso3);
  document.getElementById('order-hold')?.classList.toggle('hidden', selected.length > 1);
  const groupOrders = document.getElementById('army-group-orders');
  if (groupOrders) groupOrders.classList.toggle('hidden', selected.length === 0);
  const borderButton = document.getElementById('group-order-border');
  if (borderButton) borderButton.disabled = selected.length === 0;

  if (selBox) {
    if (!selected.length) {
      selBox.classList.add('hidden');
    } else {
      selBox.classList.remove('hidden');
      if (selected.length === 1) {
        const u = selected[0];
        const orderLabel =
          u.order === 'attack' ? 'Наступление' :
          u.order === 'move' ? 'Марш' :
          u.order === 'retreat' ? 'Отступление' : 'Оборона';
        if (selInfo) selInfo.textContent = `${u.name} — ${orderLabel}${u.inCombat ? ' (Бой)' : ''}`;
        if (selStats) {
          selStats.textContent = `Люди: ${Math.round(u.men)}/${u.maxMen} • Орг: ${Math.round(u.organization)}% • Снабж: ${Math.round(u.supply)}%`;
        }
      } else {
        const totalMen = selected.reduce((sum, u) => sum + u.men, 0);
        const avgOrg = selected.reduce((sum, u) => sum + u.organization, 0) / selected.length;
        if (selInfo) selInfo.textContent = `Выбрано бригад: ${selected.length}`;
        if (selStats) selStats.textContent = `Суммарно: ${Math.round(totalMen)} • Ср. орг: ${Math.round(avgOrg)}%`;
      }
    }
  }

  const listEl = document.getElementById('army-unit-list');
  if (listEl) {
    if (!ownUnits.length) {
      listEl.innerHTML = '<div class="army-hint">У вас пока нет сформированных бригад.</div>';
    } else {
      listEl.innerHTML = '';
      for (const u of ownUnits) {
        const row = document.createElement('div');
        row.className = `army-unit-row${army.selectedIds.has(u.id) ? ' selected' : ''}`;
        const orderLabel =
          u.order === 'attack' ? 'Атака' :
          u.order === 'move' ? 'Марш' :
          u.order === 'retreat' ? 'Отступ.' : 'Оборона';
        row.innerHTML = `
          <div>
            <div><strong>${u.name}</strong> · ${orderLabel}${u.inCombat ? ' ⚔' : ''}</div>
            <div class="army-unit-meta">Люди ${Math.round(u.men)}/${u.maxMen} · Орг ${Math.round(u.organization)}% · Снабж ${Math.round(u.supply)}%</div>
          </div>
          <span style="font-size:10px;color:#93c5fd;">Перейти</span>
        `;
        row.addEventListener('click', (e) => {
          army.selectUnit(u.id, e.shiftKey);
          game.map.target.x = u.x;
          game.map.target.y = u.y;
          game.map.target.zoom = Math.max(game.map.target.zoom, 0.55);
          updateArmyPanel();
        });
        listEl.appendChild(row);
      }
    }
  }
}

function setArmyCommandMode(mode) {
  armyCommandMode = armyCommandMode === mode ? null : mode;
  if (armyCommandMode !== 'supply-line') pendingSupplyLineStartId = null;
  armyCommandActive = false;
  army.commandDraft = null;
  canvas.classList.toggle('army-command-active', Boolean(armyCommandMode));
  document.getElementById('group-order-defend')?.classList.toggle('active', armyCommandMode === 'defend');
  document.getElementById('group-order-attack')?.classList.toggle('active', armyCommandMode === 'attack');
  document.getElementById('group-order-border')?.classList.toggle('active', armyCommandMode === 'border');
  document.getElementById('build-fortifications')?.classList.toggle('active', armyCommandMode === 'fortify');
  document.getElementById('build-supply-depot')?.classList.toggle('active', armyCommandMode === 'supply-depot');
  document.getElementById('build-supply-line')?.classList.toggle('active', armyCommandMode === 'supply-line');
  const hint = document.getElementById('army-group-hint');
  if (hint) hint.textContent = armyCommandMode === 'defend'
    ? 'Перетащите мышь по карте, чтобы задать область обороны.'
    : armyCommandMode === 'attack'
      ? 'Проведите линию на карте до цели наступления.'
      : armyCommandMode === 'border'
        ? 'Нажмите на страну, границу с которой нужно занять.'
      : 'Выберите приказ, затем задайте его на карте.';
  const armyHint = document.getElementById('army-hint');
  if (armyHint) armyHint.textContent = armyCommandMode === 'fortify'
    ? 'Перетащите мышь по своей территории, чтобы построить укреплённую область.'
    : armyCommandMode === 'supply-depot'
      ? 'Нажмите на свою территорию, чтобы поставить пункт снабжения.'
      : armyCommandMode === 'supply-line'
        ? 'Нажмите на город или пункт снабжения, затем на второй узел.'
    : 'ЛКМ — выбрать (Shift+ЛКМ — рамка) • ПКМ по карте/врагу — приказ';
}

document.getElementById('build-supply-depot')?.addEventListener('click', () => {
  if (!playerCountryIso3) return;
  setArmyCommandMode('supply-depot');
  if (armyCommandMode) showNotification('Нажмите на свою территорию, чтобы разместить склад с выбранным уровнем мотоподвоза.');
});
document.getElementById('build-supply-line')?.addEventListener('click', () => {
  if (!playerCountryIso3) return;
  setArmyCommandMode('supply-line');
  if (armyCommandMode) showNotification('Выберите город или склад, затем второй узел. Уровень дороги определяет пропускную способность.');
});

function notifyFortificationResult(result) {
  if (result.ok) {
    showNotification('Укреплённая область построена: +25% к защите войск внутри.');
    updateTopPanel(selectedCountry);
    updateArmyPanel();
    return;
  }
  const message = result.reason === 'no-treasury' ? 'Не хватает средств: укрепление стоит $30M.'
    : result.reason === 'not-own-territory' ? 'Укрепления можно строить только на своей территории.'
      : result.reason === 'area-too-small' ? 'Область слишком маленькая. Выделите участок побольше.'
        : result.reason === 'overlap' ? 'Эта область уже укреплена. Выберите другой участок.'
          : 'Не удалось построить укрепление.';
  showNotification(message, true);
}

function notifyGroupOrder(result, emptyMessage) {
  if (!result?.ok) {
    showNotification(result?.reason === 'no-border' ? 'Не удалось найти доступный участок границы с этой страной.' : emptyMessage, 'warning');
  } else if (result.blocked) {
    showNotification(`Приказ получили ${result.ordered} из ${result.ordered + result.blocked} дивизий. Остальным путь недоступен.`, 'warning');
  }
}

function handleRecruit(type) {
  if (!playerCountryIso3 || !army) return;
  const result = army.recruitUnit(playerCountryIso3, type);
  if (!result.ok) {
    const msg =
      result.reason === 'low-manpower' ? 'Недостаточно призывников.' :
      result.reason === 'low-treasury' ? 'Недостаточно средств в казне.' :
      'Не удалось развернуть бригаду.';
    showNotification(msg, 'warning');
    return;
  }
  army.selectUnit(result.unit.id, false);
  supplyAverageCache.clear();
  updateTopPanel(selectedCountry);
  updateArmyPanel();
}

document.getElementById('recruit-infantry')?.addEventListener('click', () => handleRecruit('infantry'));
document.getElementById('recruit-mechanized')?.addEventListener('click', () => handleRecruit('mechanized'));
document.getElementById('recruit-artillery')?.addEventListener('click', () => handleRecruit('artillery'));

document.getElementById('group-order-defend')?.addEventListener('click', () => setArmyCommandMode('defend'));
document.getElementById('group-order-attack')?.addEventListener('click', () => setArmyCommandMode('attack'));
document.getElementById('build-fortifications')?.addEventListener('click', () => {
  setArmyCommandMode('fortify');
  if (armyCommandMode === 'fortify') showNotification('Перетащите мышь по своей территории, чтобы выбрать область укрепления.');
});
document.getElementById('group-order-border')?.addEventListener('click', () => {
  if (!playerCountryIso3 || army.getSelectedUnits(playerCountryIso3).length === 0) {
    showNotification('Сначала выберите хотя бы одну свою бригаду.', 'warning');
    return;
  }
  setArmyCommandMode('border');
});

document.getElementById('order-hold')?.addEventListener('click', () => {
  if (!playerCountryIso3) return;
  army.issueOrderToSelected('hold', null, playerCountryIso3);
  updateArmyPanel();
});

document.getElementById('order-retreat')?.addEventListener('click', () => {
  if (!playerCountryIso3) return;
  army.issueOrderToSelected('retreat', null, playerCountryIso3);
  updateArmyPanel();
});

document.getElementById('order-disband')?.addEventListener('click', () => {
  if (!playerCountryIso3) return;
  army.disbandSelected(playerCountryIso3);
  updateTopPanel(selectedCountry);
  updateArmyPanel();
});

// Выделение рамкой (Shift + ЛКМ)
canvas.addEventListener('pointerdown', (e) => {
  lastPointerShift = e.shiftKey;
  if (e.button === 0 && armyCommandMode && armyCommandMode !== 'border' && playerCountryIso3 && !peaceSelectionMode && !isCountrySelectionMode) {
    const pt = peaceWorldPoint(e);
    armyCommandActive = true;
    army.commandDraft = ['supply-depot', 'supply-line'].includes(armyCommandMode) ? null
      : armyCommandMode === 'defend' || armyCommandMode === 'fortify'
      ? { type: armyCommandMode === 'fortify' ? 'fortification' : 'defend', points: [{ x: pt.x, y: pt.y }, { x: pt.x, y: pt.y }, { x: pt.x, y: pt.y }, { x: pt.x, y: pt.y }] }
      : { type: 'attack', points: [{ x: pt.x, y: pt.y }, { x: pt.x, y: pt.y }] };
    canvas.setPointerCapture?.(e.pointerId);
    e.preventDefault();
    return;
  }
  if (e.button === 0 && e.shiftKey && !armyCommandMode && playerCountryIso3 && !peaceSelectionMode && !isCountrySelectionMode) {
    const pt = peaceWorldPoint(e);
    armyBoxActive = true;
    armyBoxSelect = { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y };
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (armyCommandActive && army.commandDraft) {
    const pt = peaceWorldPoint(e);
    if (armyCommandMode === 'defend' || armyCommandMode === 'fortify') {
      const points = army.commandDraft.points;
      points[1] = { x: pt.x, y: points[0].y };
      points[2] = { x: pt.x, y: pt.y };
      points[3] = { x: points[0].x, y: pt.y };
    } else {
      army.commandDraft.points[1] = pt;
    }
    return;
  }
  if (!armyBoxActive || !armyBoxSelect) return;
  const pt = peaceWorldPoint(e);
  armyBoxSelect.x2 = pt.x;
  armyBoxSelect.y2 = pt.y;
});

window.addEventListener('pointerup', (event) => {
  if (armyCommandActive && ['supply-depot', 'supply-line'].includes(armyCommandMode)) {
    const mode = armyCommandMode;
    armyCommandActive = false;
    const pt = peaceWorldPoint(event);
    if (mode === 'supply-depot') {
      const motorization = Number(document.getElementById('supply-motorization')?.value || 0);
      const result = army.buildSupplyDepot(playerCountryIso3, pt.x, pt.y, motorization);
      const message = result.ok ? `Склад построен · ${motorization ? `мотоподвоз ${motorization}` : 'без моторизации'} · ${formatMoney(result.cost)}.`
        : result.reason === 'no-treasury' ? `Не хватает средств: склад стоит ${formatMoney(result.cost)}.`
          : result.reason === 'too-close' ? 'Рядом уже есть пункт снабжения.'
            : 'Пункт можно строить только на своей территории.';
      showNotification(message, !result.ok);
      if (result.ok) { updateTopPanel(selectedCountry); scheduleGameSave(); }
      setArmyCommandMode(null);
    } else {
      const node = army.getSupplyNodeAt(playerCountryIso3, pt.x, pt.y);
      if (!node) {
        showNotification('Нажмите рядом со своим городом или пунктом снабжения.', true);
      } else if (!pendingSupplyLineStartId) {
        pendingSupplyLineStartId = node.id;
        showNotification('Теперь выберите второй узел сети снабжения.');
      } else {
        const railLevel = Number(document.getElementById('supply-rail-level')?.value || 1);
        const result = army.createSupplyLine(playerCountryIso3, pendingSupplyLineStartId, node.id, railLevel);
        const message = result.ok ? `Ж/д уровня ${railLevel} подключена · ${formatMoney(result.cost)}.`
          : result.reason === 'too-far' ? 'Узлы слишком далеко друг от друга.'
            : result.reason === 'blocked-route' ? 'Маршрут должен проходить по вашей территории.'
              : result.reason === 'already-connected' ? 'Эти узлы уже соединены.'
                : result.reason === 'no-treasury' ? `Не хватает средств: линия стоит ${formatMoney(result.cost)}.`
                  : 'Выберите два разных узла снабжения.';
        showNotification(message, !result.ok);
        if (result.ok) { setArmyCommandMode(null); updateTopPanel(selectedCountry); scheduleGameSave(); }
      }
    }
    army.commandDraft = null;
    updateArmyPanel();
    suppressArmyClick = true;
    setTimeout(() => { suppressArmyClick = false; }, 0);
    return;
  }
  if (armyCommandActive && army.commandDraft) {
    const draft = army.commandDraft;
    const distance = Math.hypot(draft.points[2]?.x - draft.points[0].x || draft.points[1].x - draft.points[0].x,
      draft.points[2]?.y - draft.points[0].y || draft.points[1].y - draft.points[0].y);
    armyCommandActive = false;
    army.commandDraft = null;
    if (distance * game.map.zoom >= 8) {
      if (armyCommandMode === 'fortify') {
        const result = army.constructFortification({ x1: draft.points[0].x, y1: draft.points[0].y, x2: draft.points[2].x, y2: draft.points[2].y }, playerCountryIso3);
        notifyFortificationResult(result);
      } else {
        const result = armyCommandMode === 'defend'
          ? army.orderGroupDefend({ x1: draft.points[0].x, y1: draft.points[0].y, x2: draft.points[2].x, y2: draft.points[2].y }, playerCountryIso3)
          : army.orderGroupAttack(draft.points[0], draft.points[1], playerCountryIso3);
        notifyGroupOrder(result, 'Не удалось выдать приказ. Проверьте, что рядом есть доступная суша.');
        updateArmyPanel();
      }
      armyCommandMode = null;
      canvas.classList.remove('army-command-active');
      document.getElementById('group-order-defend')?.classList.remove('active');
      document.getElementById('group-order-attack')?.classList.remove('active');
      document.getElementById('build-fortifications')?.classList.remove('active');
      const hint = document.getElementById('army-group-hint');
      if (hint) hint.textContent = 'Выберите приказ, затем задайте его на карте.';
      const armyHint = document.getElementById('army-hint');
      if (armyHint) armyHint.textContent = 'ЛКМ — выбрать (Shift+ЛКМ — рамка) • ПКМ по карте/врагу — приказ';
    }
    suppressArmyClick = true;
    setTimeout(() => { suppressArmyClick = false; }, 0);
    return;
  }
  if (!armyBoxActive || !armyBoxSelect) return;
  const moved = Math.hypot(armyBoxSelect.x2 - armyBoxSelect.x1, armyBoxSelect.y2 - armyBoxSelect.y1);
  if (moved > 8 / Math.max(game.map.zoom, 0.05)) {
    army.selectInWorldRect(armyBoxSelect.x1, armyBoxSelect.y1, armyBoxSelect.x2, armyBoxSelect.y2, playerCountryIso3);
    suppressArmyClick = true;
    updateArmyPanel();
  }
  armyBoxActive = false;
  armyBoxSelect = null;
});

// ПКМ по карте или вражеской бригаде — отдать приказ
canvas.addEventListener('contextmenu', (e) => {
  if (!playerCountryIso3 || peaceSelectionMode || isCountrySelectionMode) return;
  const selected = army?.getSelectedUnits(playerCountryIso3);
  if (!selected || !selected.length) return;

  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left;
  const sy = e.clientY - rect.top;

  const enemyUnit = army.getEnemyUnitAtScreen(sx, sy, canvas, playerCountryIso3);
  if (enemyUnit) {
    const res = army.issueOrderToSelected('attack', { x: enemyUnit.x, y: enemyUnit.y, targetUnitId: enemyUnit.id }, playerCountryIso3);
    if (res && !res.ok && res.reason === 'water-blocked') {
      showNotification('Нет пути по вашей территории или зоне войны (через воду и нейтральные границы ходить нельзя).', 'warning');
    }
    updateArmyPanel();
    return;
  }

  const worldPt = peaceWorldPoint(e);
  const targetCountry = game.countries.getCountryAt(sx, sy, warfare.territorialClaims);
  const targetOwner = targetCountry ? game.countries.getTerritoryOwnerAt(sx, sy, targetCountry.iso3, warfare.territorialClaims) : null;
  const isHostileTerritory = targetOwner && army.areAtWar(playerCountryIso3, targetOwner);

  const res = army.issueOrderToSelected(isHostileTerritory ? 'attack' : 'move', worldPt, playerCountryIso3);
  if (res && !res.ok && res.reason === 'water-blocked') {
    showNotification('Нет пути по вашей территории или зоне войны (через воду и нейтральные границы ходить нельзя).', 'warning');
  }
  updateArmyPanel();
});

// ---------- Карта режимов (Map Modes) ----------

const mapModeBar = document.getElementById('map-mode-bar');
const mapModeLegend = document.getElementById('map-mode-legend');
const mapModeButtons = [...document.querySelectorAll('[data-map-mode]')];

function getCountryPopulation(iso3) {
  if (!game.cities?.ready) return 0;
  let total = 0;
  for (const city of game.cities.cities.values()) {
    const owner = game.countries.countries.get(city.countryIso3)?.owner || city.countryIso3;
    if (owner === iso3) total += city.population || 0;
  }
  return total;
}

function getMapModeColor(iso3, mode) {
  if (mode === 'supply') {
    let supply = supplyAverageCache.get(iso3);
    if (supply === undefined) {
      const units = army?.units.filter((unit) => unit.owner === iso3) || [];
      supply = units.length ? units.reduce((sum, unit) => sum + unit.supply, 0) / units.length : 55;
      supplyAverageCache.set(iso3, supply);
    }
    const hue = Math.round(clamp(supply, 0, 100) * 1.2);
    return `hsl(${hue}, 68%, 38%)`;
  }
  if (mode === 'terrain') return 'hsl(150, 20%, 32%)';
  if (mode === 'diplomatic') {
    const refIso = foreignCountry?.iso3 || playerCountryIso3;
    if (!refIso) return 'hsl(215, 14%, 38%)';
    if (iso3 === refIso) return 'hsl(202, 75%, 48%)';
    if (warfare?.getWar(refIso, iso3)) return 'hsl(0, 78%, 50%)';
    const vassalInfo = warfare?.vassals?.get(iso3);
    const refVassalInfo = warfare?.vassals?.get(refIso);
    if (vassalInfo?.overlord === refIso || refVassalInfo?.overlord === iso3) {
      return 'hsl(272, 65%, 54%)';
    }
    if (typeof window.__getDiplomaticColor === 'function') {
      const dipColor = window.__getDiplomaticColor(refIso, iso3);
      if (dipColor) return dipColor;
    }
    return 'hsl(215, 14%, 38%)';
  }

  if (mode === 'economy') {
    const income = getIncomeBreakdown(iso3)?.daily || 0;
    const pop = getCountryPopulation(iso3);
    const score = Math.max(1, income + pop * 0.04);
    // Логарифмическая шкала от ~50K до ~5M+
    const minLog = Math.log10(50_000);
    const maxLog = Math.log10(4_000_000);
    const t = Math.max(0, Math.min(1, (Math.log10(score) - minLog) / (maxLog - minLog)));
    const h = Math.round(18 + t * 118); // от янтарно-красного (18) к зелёному (136)
    const s = Math.round(68 + t * 10);
    const l = Math.round(34 + t * 14);
    return `hsl(${h}, ${s}%, ${l}%)`;
  }

  return null;
}

function getMapModeTooltip(country) {
  const baseName = getCountryName(country);
  const ownerIso = country.owner || country.iso3;
  if (activeMapMode === 'diplomatic') {
    const refIso = foreignCountry?.iso3 || playerCountryIso3;
    if (!refIso || refIso === ownerIso) return `${baseName} · ${i18n.lang === 'en' ? 'Selected' : 'Выбрана'}`;
    if (warfare?.getWar(refIso, ownerIso)) return `${baseName} · ${i18n.lang === 'en' ? 'At War' : 'В войне'}`;
    if (warfare?.vassals?.get(ownerIso)?.overlord === refIso) return `${baseName} · ${i18n.lang === 'en' ? 'Vassal' : 'Вассал'}`;
    if (typeof window.__getDiplomaticTooltip === 'function') {
      const extra = window.__getDiplomaticTooltip(refIso, ownerIso);
      if (extra) return `${baseName} · ${extra}`;
    }
    return `${baseName} · ${i18n.lang === 'en' ? 'Neutral' : 'Нейтралитет'}`;
  }
  if (activeMapMode === 'economy') {
    const income = getIncomeBreakdown(ownerIso)?.daily || 0;
    const pop = getCountryPopulation(ownerIso);
    const popStr = pop > 0 ? `${(pop / 1_000_000).toFixed(1)}M` : '—';
    return `${baseName} · ${formatMoney(income)}/д · ${popStr} чел.`;
  }
  if (activeMapMode === 'supply') {
    const units = army?.units.filter((unit) => unit.owner === ownerIso) || [];
    const average = units.length ? Math.round(units.reduce((sum, unit) => sum + unit.supply, 0) / units.length) : 55;
    return `${baseName} · ${i18n.lang === 'en' ? 'average supply' : 'среднее снабжение'}: ${average}%`;
  }
  return baseName;
}

function updateMapModeLegend() {
  if (!mapModeLegend) return;
  const en = i18n.lang === 'en';
  if (activeMapMode === 'diplomatic') {
    mapModeLegend.classList.remove('hidden');
    mapModeLegend.innerHTML = [
      `<span><i class="legend-dot" style="background:hsl(202,75%,48%)"></i>${en ? 'You' : 'Вы'}</span>`,
      `<span><i class="legend-dot" style="background:hsl(140,72%,45%)"></i>${en ? 'Ally/Trade' : 'Союз/Торг.'}</span>`,
      `<span><i class="legend-dot" style="background:hsl(0,78%,50%)"></i>${en ? 'War' : 'Война'}</span>`,
      `<span><i class="legend-dot" style="background:hsl(272,65%,54%)"></i>${en ? 'Vassal' : 'Вассал'}</span>`,
    ].join('');
  } else if (activeMapMode === 'economy') {
    mapModeLegend.classList.remove('hidden');
    mapModeLegend.innerHTML = [
      `<span><i class="legend-dot" style="background:hsl(18,68%,34%)"></i>${en ? 'Low' : 'Низк.'}</span>`,
      `<span><i class="legend-dot" style="background:hsl(75,73%,41%)"></i>${en ? 'Mid' : 'Сред.'}</span>`,
      `<span><i class="legend-dot" style="background:hsl(136,78%,48%)"></i>${en ? 'High' : 'Высок.'}</span>`,
    ].join('');
  } else if (activeMapMode === 'supply') {
    mapModeLegend.classList.remove('hidden');
    mapModeLegend.innerHTML = [
      `<span><i class="legend-dot" style="background:#d94d4d"></i>${en ? 'Low' : 'Низкое'}</span>`,
      `<span><i class="legend-dot" style="background:#e6bd42"></i>${en ? 'Medium' : 'Среднее'}</span>`,
      `<span><i class="legend-dot" style="background:#42bf78"></i>${en ? 'Good' : 'Хорошее'}</span>`,
      `<span><i class="legend-dot" style="background:#38bdf8"></i>${en ? 'Route' : 'Линия'}</span>`,
      `<span><i class="legend-dot" style="background:#fbbf24"></i>${en ? 'Hub' : 'Склад'}</span>`,
    ].join('');
  } else if (activeMapMode === 'terrain') {
    mapModeLegend.classList.remove('hidden');
    mapModeLegend.innerHTML = [
      `<span><i class="legend-dot" style="background:#63a053"></i>${en ? 'Plains' : 'Равнины'}</span>`,
      `<span><i class="legend-dot" style="background:#c99d4d"></i>${en ? 'Hills' : 'Холмы'}</span>`,
      `<span><i class="legend-dot" style="background:#b06748"></i>${en ? 'Mountains' : 'Горы'}</span>`,
    ].join('');
  } else {
    mapModeLegend.classList.add('hidden');
    mapModeLegend.innerHTML = '';
  }
}

function setMapMode(mode) {
  const valid = ['political', 'physical', 'diplomatic', 'economy', 'supply', 'terrain'];
  activeMapMode = valid.includes(mode) ? mode : 'political';
  if (army) army.mapMode = activeMapMode;
  game.countries.setMapMode(activeMapMode, getMapModeColor);
  for (const btn of mapModeButtons) {
    btn.classList.toggle('active', btn.dataset.mapMode === activeMapMode);
  }
  updateMapModeLegend();
}

for (const btn of mapModeButtons) {
  btn.addEventListener('click', () => setMapMode(btn.dataset.mapMode));
}

document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
  if (event.key === 'F1') { event.preventDefault(); setMapMode('political'); }
  else if (event.key === 'F2') { event.preventDefault(); setMapMode('physical'); }
  else if (event.key === 'F3') { event.preventDefault(); setMapMode('diplomatic'); }
  else if (event.key === 'F4') { event.preventDefault(); setMapMode('economy'); }
  else if (event.key === 'F5') { event.preventDefault(); setMapMode('supply'); }
  else if (event.key === 'F6') { event.preventDefault(); setMapMode('terrain'); }
});

// ---------- Экономика, ресурсы и строительство ----------

function getEconomyCityOwner(cityId) {
  const city = game.cities?.cities.get(cityId);
  if (!city) return null;
  for (let i = warfare.territorialClaims.length - 1; i >= 0; i--) {
    const claim = warfare.territorialClaims[i];
    if (claim.countryIso3 === city.country && claim.owner !== city.country && game.countries._pointInClaim(claim, city.x, city.y)) return claim.owner;
  }
  return army?.getCityOwner(city) || null;
}

setEconomyHooks({
  getArmyUpkeep: (iso3) => army?.getUpkeepPerDay(iso3) || 0,
  getDiplomacyIncomeMod: (iso3) => diplomacy.getIncomeModifier(iso3),
  getCityEconomyBonus: (iso3) => Math.round(getCountryPopulation(iso3) * 0.015),
  getCityOwner: getEconomyCityOwner,
  getCityIds: (iso3) => army?.getCountryCities(iso3).map((city) => city.id) || [],
});

// ---------- Дипломатия и лента событий ----------

window.__getDiplomacyIncomeMod = (iso3) => diplomacy.getIncomeModifier(iso3);

window.__getDiplomaticColor = (refIso, iso3) => {
  if (diplomacy.isAllied(refIso, iso3)) return 'hsl(140, 72%, 45%)';
  if (diplomacy.hasTrade(refIso, iso3)) return 'hsl(165, 62%, 44%)';
  if (diplomacy.hasSanctions(refIso, iso3) || diplomacy.hasSanctions(iso3, refIso)) return 'hsl(20, 76%, 48%)';
  const rel = diplomacy.getRelation(refIso, iso3);
  if (rel >= 35) return 'hsl(150, 45%, 42%)';
  if (rel <= -35) return 'hsl(12, 62%, 44%)';
  return null;
};

window.__getDiplomaticTooltip = (refIso, iso3) => {
  const en = i18n.lang === 'en';
  const rel = diplomacy.getRelation(refIso, iso3);
  const relStr = `${rel > 0 ? '+' : ''}${rel}`;
  if (diplomacy.isAllied(refIso, iso3)) return `${en ? 'Ally' : 'Союзник'} (${relStr})`;
  if (diplomacy.hasTrade(refIso, iso3)) return `${en ? 'Trade' : 'Торговля'} (${relStr})`;
  if (diplomacy.hasSanctions(refIso, iso3)) return `${en ? 'Sanctioned' : 'Санкции'} (${relStr})`;
  return `${en ? 'Relations' : 'Отношения'}: ${relStr}`;
};

function pushWorldFeed(text, kind = 'info') {
  const feed = document.getElementById('world-feed');
  if (!feed) return;
  feed.classList.remove('hidden');
  const item = document.createElement('div');
  item.className = `world-feed-item ${kind}`;
  item.textContent = text;
  feed.prepend(item);
  while (feed.children.length > 4) feed.lastElementChild?.remove();
  setTimeout(() => {
    item.remove();
    if (!feed.children.length) feed.classList.add('hidden');
  }, 9000);
}

function renderForeignDiplomacy(country) {
  if (!playerCountryIso3 || !country) return;
  const targetIso = country.iso3;
  const rel = diplomacy.getRelation(playerCountryIso3, targetIso);
  const relEl = document.getElementById('foreign-relations-value');
  if (relEl) {
    relEl.textContent = `${rel > 0 ? '+' : ''}${rel}`;
    relEl.className = 'foreign-relations-value ' + (rel >= 20 ? 'positive' : rel <= -20 ? 'negative' : 'neutral');
  }
  const en = i18n.lang === 'en';
  const allied = diplomacy.isAllied(playerCountryIso3, targetIso);
  const trading = diplomacy.hasTrade(playerCountryIso3, targetIso);
  const sanctioned = diplomacy.hasSanctions(playerCountryIso3, targetIso);
  const atWar = Boolean(warfare.getWar(playerCountryIso3, targetIso));
  const sameOwner = country.owner === playerCountryIso3;

  const improveBtn = document.getElementById('improve-relations-button');
  const worsenBtn = document.getElementById('worsen-relations-button');
  const allianceBtn = document.getElementById('propose-alliance-button');
  const tradeBtn = document.getElementById('offer-trade-button');
  const sanctionBtn = document.getElementById('impose-sanctions-button');

  if (improveBtn) improveBtn.disabled = sameOwner || atWar;
  if (worsenBtn) worsenBtn.disabled = sameOwner;
  if (allianceBtn) {
    allianceBtn.disabled = sameOwner || atWar || (!allied && rel < 35);
    allianceBtn.textContent = allied
      ? (en ? 'Break Alliance' : 'Разорвать альянс')
      : (en ? 'Propose Alliance (25 PP)' : 'Предложить альянс (25 ПО)');
  }
  if (tradeBtn) {
    tradeBtn.disabled = sameOwner || atWar || (!trading && rel < 0);
    tradeBtn.textContent = trading
      ? (en ? 'Cancel Trade' : 'Отменить торговлю')
      : (en ? 'Offer Trade (15 PP)' : 'Предложить торговлю (15 ПО)');
  }
  if (sanctionBtn) {
    sanctionBtn.disabled = sameOwner;
    sanctionBtn.textContent = sanctioned
      ? (en ? 'Lift Sanctions' : 'Снять санкции')
      : (en ? 'Impose Sanctions (15 PP)' : 'Ввести санкции (15 ПО)');
  }
}

function handleDiplomacyAction(fn, successMsg) {
  if (!foreignCountry || !playerCountryIso3) return;
  const state = getCountryState(playerCountryIso3);
  const res = fn(state);
  if (!res.ok) {
    const reasons = {
      'no-pp': 'Недостаточно политических очков.',
      'low-relations': 'Слишком низкие отношения для этого договора.',
      'sanctioned': 'Нельзя торговать при действующих санкциях.',
    };
    showNotification(reasons[res.reason] || 'Действие недоступно.', true);
    return;
  }
  if (successMsg) pushWorldFeed(successMsg, 'diplomacy');
  renderForeignDiplomacy(foreignCountry);
  updateTopPanel(selectedCountry);
  saveGame();
}

document.getElementById('improve-relations-button')?.addEventListener('click', () => {
  handleDiplomacyAction((st) => diplomacy.improveRelations(playerCountryIso3, foreignCountry.iso3, st));
});
document.getElementById('worsen-relations-button')?.addEventListener('click', () => {
  handleDiplomacyAction((st) => diplomacy.worsenRelations(playerCountryIso3, foreignCountry.iso3, st));
});
document.getElementById('propose-alliance-button')?.addEventListener('click', () => {
  const allied = diplomacy.isAllied(playerCountryIso3, foreignCountry.iso3);
  handleDiplomacyAction(
    (st) => diplomacy.toggleAlliance(playerCountryIso3, foreignCountry.iso3, st),
    allied ? null : `Заключён альянс с ${getCountryName(foreignCountry)}`
  );
});
document.getElementById('offer-trade-button')?.addEventListener('click', () => {
  const trading = diplomacy.hasTrade(playerCountryIso3, foreignCountry.iso3);
  handleDiplomacyAction(
    (st) => diplomacy.toggleTrade(playerCountryIso3, foreignCountry.iso3, st),
    trading ? null : `Торговое соглашение с ${getCountryName(foreignCountry)}`
  );
});
document.getElementById('impose-sanctions-button')?.addEventListener('click', () => {
  const sanctioned = diplomacy.hasSanctions(playerCountryIso3, foreignCountry.iso3);
  handleDiplomacyAction(
    (st) => diplomacy.toggleSanctions(playerCountryIso3, foreignCountry.iso3, st),
    sanctioned ? null : `Введены санкции против ${getCountryName(foreignCountry)}`
  );
});

document.querySelectorAll('[data-quick-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.quickTab;
    if (!tab || !selectedCountry) return;
    const isMenuVisible = !countryMenuPanel.classList.contains('hidden') && countryMenuPanel.classList.contains('visible');
    if (isMenuVisible && currentMenuTab === tab) {
      closeCountryMenu();
      return;
    }
    if (!isMenuVisible) openCountryMenu();
    switchMenuTab(tab);
  });
});

function renderEconomyTab() {
  const iso3 = playerCountryIso3 || selectedCountry?.iso3;
  if (!iso3) return;
  const state = getCountryState(iso3);
  const res = getCountryResources(iso3);
  const buildings = getBuildings(iso3);
  const ownedCities = army?.getCountryCities(iso3) || [];
  const en = i18n.lang === 'en';

  const indEl = document.getElementById('res-industry');
  const oilEl = document.getElementById('res-oil');
  const steelEl = document.getElementById('res-steel');
  if (indEl) indEl.textContent = String(res.industry);
  if (oilEl) oilEl.textContent = String(res.oil);
  if (steelEl) steelEl.textContent = String(res.steel);

  const list = document.getElementById('economy-buildings-list');
  if (!list) return;
  list.innerHTML = '';

  const placementHint = document.getElementById('economy-placement-hint');
  if (placementHint) placementHint.classList.toggle('hidden', !pendingBuildingType);
  if (placementHint) placementHint.firstChild.textContent = en
    ? 'Click a city on the map to place this building '
    : 'Нажми на город на карте, чтобы разместить постройку ';
  canvas.classList.toggle('economy-placement-active', Boolean(pendingBuildingType));
  const cancelPlacement = document.getElementById('economy-placement-cancel');
  if (cancelPlacement) cancelPlacement.textContent = en ? 'Cancel' : 'Отмена';

  for (const cfg of Object.values(BUILDING_TYPES)) {
    const level = buildings.filter((building) => building.type === cfg.id && (!building.cityId || getEconomyCityOwner(building.cityId) === iso3)).length;
    const isMax = level >= cfg.maxLevel;
    const canAfford = state.treasury >= cfg.cost;

    const card = document.createElement('div');
    card.className = 'economy-building-card';
    card.innerHTML = `
      <div class="economy-building-info">
        <div class="economy-building-title">${en ? cfg.nameEn : cfg.nameRu} (${level}/${cfg.maxLevel})</div>
        <div class="economy-building-desc">${en ? cfg.descEn : cfg.descRu}</div>
      </div>
      <button class="economy-build-btn" type="button" ${isMax || !canAfford || !ownedCities.length ? 'disabled' : ''}>
        ${isMax ? (en ? 'Max' : 'Макс.') : pendingBuildingType === cfg.id ? (en ? 'Selected · click city' : 'Выбрано · кликни город') : `${en ? 'Place on map' : 'На карту'} · ${formatMoney(cfg.cost)}`}
      </button>
    `;
    const btn = card.querySelector('.economy-build-btn');
    btn?.addEventListener('click', () => {
      pendingBuildingType = pendingBuildingType === cfg.id ? null : cfg.id;
      renderEconomyTab();
      if (pendingBuildingType) showNotification(en ? `Click a city you control to place ${cfg.nameEn}.` : `Нажми на город под твоим контролем для постройки: ${cfg.nameRu}.`);
    });
    list.appendChild(card);
  }

  if (buildings.length) {
    const heading = document.createElement('h4');
    heading.className = 'economy-subtitle';
    heading.textContent = en ? 'Built projects' : 'Построенные объекты';
    list.appendChild(heading);
  }
  for (const building of buildings) {
    const cfg = BUILDING_TYPES[building.type];
    if (!cfg) continue;
    const city = game.cities?.cities.get(building.cityId);
    const cityName = city ? (en ? city.name : (city.nameRu || city.name)) : (en ? 'Legacy location' : 'Старое размещение');
    const active = !building.cityId || getEconomyCityOwner(building.cityId) === iso3;
    const row = document.createElement('div');
    row.className = 'economy-building-card';
    row.innerHTML = `<div class="economy-building-info"><div class="economy-building-title">${en ? cfg.nameEn : cfg.nameRu} · ${cityName}</div><div class="economy-building-desc">${active ? (en ? 'Operating' : 'Работает') : (en ? 'Captured — no income' : 'Захвачено — не приносит доход')}</div></div><button class="economy-build-btn economy-demolish-btn" type="button" ${building.cityId && !active ? 'disabled' : ''}>${en ? 'Demolish +$' + formatMoney(Math.floor(cfg.cost * 0.5)).slice(1) : 'Снести +' + formatMoney(Math.floor(cfg.cost * 0.5))}</button>`;
    row.querySelector('button')?.addEventListener('click', () => {
      const result = demolishBuilding(iso3, building.id);
      if (result.ok) {
        scheduleGameSave();
        updateTopPanel(selectedCountry);
        renderEconomyTab();
      }
    });
    list.appendChild(row);
  }
}

document.getElementById('economy-placement-cancel')?.addEventListener('click', () => {
  pendingBuildingType = null;
  renderEconomyTab();
});
