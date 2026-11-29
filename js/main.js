/**
 * Точка входа. ES-модуль, подключается как <script type="module">.
 */
import { Game } from './game.js';
import { Timeline } from './timeline.js';

const canvas = document.getElementById('game');
const loader = document.getElementById('loader');
const countryPanel = document.getElementById('country-panel');
const tooltip = document.getElementById('tooltip');
const panelClose = document.getElementById('panel-close');
const btnCenter = document.getElementById('btn-center');
const btnDispute = document.getElementById('btn-dispute');

let selectedCountry = null;

const game = new Game(canvas, {
  mapTexture: 'map.png',
  countriesData: 'data/countries_2000_proper.geojson',
  onReady: () => {
    loader.style.display = 'none';
    // document.getElementById('stat-size').textContent = '24000 × 12000';
    
    // Инициализируем и запускаем таймлайн после загрузки игры
    initTimeline();
  },
  onCountrySelect: (country) => {
    selectedCountry = country;
    updateCountryPanel(country);
  }
});

// Для отладки в консоли
window.game = game;

// Таймлайн
let timeline = null;

function initTimeline() {
  timeline = new Timeline({
    onTimeChange: (date) => {
      // Здесь можно добавить логику обновления игры при смене времени
      // Например: game.updateDate(date);
      window.currentGameDate = date;
    },
    onSpeedChange: (speed) => {
      console.log(`Скорость изменена: ${speed}×`);
    },
    onPauseChange: (paused) => {
      console.log(paused ? 'Пауза' : 'Продолжение');
    }
  });
  
  // Запускаем таймлайн
  timeline.start();
  
  // Экспортим для отладки
  window.timeline = timeline;
}

// Обновление панели информации
function updateCountryPanel(country) {
  if (!country) {
    countryPanel.style.display = 'none';
    return;
  }

  countryPanel.style.display = 'block';
  document.getElementById('country-name').textContent = country.name;
  document.getElementById('country-iso').textContent = country.iso3;
  
  const owner = game.countries.getCountry(country.owner);
  document.getElementById('country-owner').textContent = owner ? owner.name : country.owner;
  
  const status = country.disputed ? '⚠️ Оспариваемая территория' : '✅ Стабильна';
  document.getElementById('country-status').textContent = status;
  document.getElementById('country-status').style.color = country.disputed ? '#ff9600' : '#4ade80';
}

// Закрытие панели
panelClose.addEventListener('click', () => {
  countryPanel.style.display = 'none';
  game.countries.selectedCountry = null;
  selectedCountry = null;
});

// Центрировать на стране
btnCenter.addEventListener('click', () => {
  if (selectedCountry) {
    const map = game.map;
    map.target.x = selectedCountry.centroid.x;
    map.target.y = selectedCountry.centroid.y;
    map.target.zoom = Math.max(map.target.zoom, 0.5);
  }
});

// Отметить конфликт
btnDispute.addEventListener('click', () => {
  if (selectedCountry) {
    const isDisputed = !selectedCountry.disputed;
    game.countries.setDisputed(selectedCountry.iso3, isDisputed, isDisputed ? 0.8 : 0);
    updateCountryPanel(selectedCountry);
  }
});

// Tooltip при наведении
let lastTooltipCountry = null;
canvas.addEventListener('mousemove', (e) => {
  if (!game.countries.ready) return;
  
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  
  const country = game.countries.getCountryAt(x, y);
  
  if (country && !selectedCountry) {
    // Показываем tooltip если страна сменилась
    if (lastTooltipCountry !== country.iso3) {
      lastTooltipCountry = country.iso3;
      tooltip.textContent = country.name;
      tooltip.style.left = (e.clientX + 12) + 'px';
      tooltip.style.top = (e.clientY + 12) + 'px';
      tooltip.style.display = 'block';
    } else {
      // Обновляем позицию
      tooltip.style.left = (e.clientX + 12) + 'px';
      tooltip.style.top = (e.clientY + 12) + 'px';
    }
  } else if (!country) {
    lastTooltipCountry = null;
    tooltip.style.display = 'none';
  }
});

canvas.addEventListener('mouseleave', () => {
  tooltip.style.display = 'none';
});

game.start();