/**
 * Ядро игры: цикл, связка ввода + карта, обновление UI.
 * ES-модуль.
 */
import { Input } from './input.js';
import { WorldMap } from './map.js';
import { CountryLayer } from './countries.js';
import { CitiesLayer } from './cities.js';

export class Game {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = options;

    this.ctx = canvas.getContext('2d', { alpha: false });
    this.input = new Input(canvas);
    this.map = new WorldMap(options.map || {});
    this.countries = new CountryLayer(this.map, this.canvas, this.ctx, {
      dataUrl: options.countriesData || 'data/countries_2000_proper.geojson',
      language: options.language || 'en',
      onReady: () => {
        console.log('CountryLayer готов');
      }
    });
    this.cities = new CitiesLayer(this.map, this.canvas, this.ctx, {
      dataUrl: options.citiesData || 'data/cities.geojson',
      language: options.language || 'en',
      // Показывать больше городов: меньше мин. радиус, понижен порог для подписей
      style: {
        minRadius: 0.8,
        maxRadius: 5,
        popMin: 50000,
        popMax: 10000000,
        labelMinPop: 100000,
        labelMinZoom: 0.25,
        labelFadeStartZoom: 0.15,
        capitalStarRadius: 4,
      },
      onReady: () => {
        console.log('CitiesLayer готов');
        this.cities.syncCapitals?.(this.countries);
      }
    });

    // Когда карта загрузится — пересчитываем проекцию стран и передаём наружу колбэк onReady
    this.map.onReady = () => {
      this.map._clampCamera();
      if (this.countries.ready) {
        this.countries.reproject();
        this.cities?.syncCapitals?.(this.countries);
      }
      if (this.cities.ready) {
        // CitiesLayer не требует репроекции (координаты уже в проекции карты)
      }
      if (typeof this.options.onReady === 'function') this.options.onReady();
    };

    this.lastTime = performance.now();
    this.running = false;
    this.lastHoverCheck = 0;
    this.lastHoverX = NaN;
    this.lastHoverY = NaN;
    this.lastHoverCameraX = NaN;
    this.lastHoverCameraY = NaN;
    this.lastHoverZoom = NaN;

    // Обработка кликов
    this._onClick = this._onClick.bind(this);
    this.canvas.addEventListener('click', this._onClick);

    this._resize = this._resize.bind(this);
    this._loop   = this._loop.bind(this);

    window.addEventListener('resize', this._resize);
    this._resize();
  }

  _onClick(e) {
    if (!this.countries.ready) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const city = this.cities?.getCityAt(x, y) || null;
    if (typeof this.options.onMapClick === 'function' && this.options.onMapClick(city, x, y, e) === true) {
      e.preventDefault();
      return;
    }
    const country = this.countries.getCountryAt(x, y);
    if (country) {
      this.countries.selectedCountry = country.iso3;
      const claims = this.options.territorialClaims?.() || [];
      const territoryOwner = this.countries.getTerritoryOwnerAt(x, y, country.iso3, claims);
      if (typeof this.options.onCountrySelect === 'function') {
        this.options.onCountrySelect(country, territoryOwner);
      }
    } else {
      this.countries.selectedCountry = null;
      if (typeof this.options.onCountrySelect === 'function') {
        this.options.onCountrySelect(null);
      }
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
  }

  _resize() {
    this.canvas.width  = window.innerWidth;
    this.canvas.height = window.innerHeight;
    this.map._clampCamera();
  }

  _loop(now) {
    if (!this.running) return;

    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    this._update(dt);
    this._draw();

    requestAnimationFrame(this._loop);
  }

  _update(dt) {
    const map = this.map;
    const input = this.input;
    const screenW = window.innerWidth;
    const screenH = window.innerHeight;
    const speed = 600; // пикселей мира в секунду

    // Перетаскивание мышью
    if (input.pointerDown && !this.options.disableMapDrag?.()) {
      const d = input.consumeDrag();
      const dx = -d.x / map.zoom;
      const dy = -d.y / map.zoom;
      map.move(dx, dy);
    }

    // Зум колёсиком — вокруг курсора мыши
    const wheel = input.consumeWheel();
    if (wheel !== 0) {
      map.zoomAt(wheel, input.mouse.x, input.mouse.y, screenW, screenH);
    }

    // Ховер над страной
    // Hit-testing walks detailed country polygons. Run it only when the pointer
    // moves, and cap it at 20 checks per second while it is moving.
    if (this.countries.ready && (
      input.mouse.x !== this.lastHoverX || input.mouse.y !== this.lastHoverY
      || map.camera.x !== this.lastHoverCameraX || map.camera.y !== this.lastHoverCameraY
      || map.zoom !== this.lastHoverZoom
    )
      && performance.now() - this.lastHoverCheck >= 50) {
      const hovered = this.countries.getCountryAt(input.mouse.x, input.mouse.y, this.options.territorialClaims?.() || []);
      this.countries.hoveredCountry = hovered ? hovered.iso3 : null;
      this.lastHoverX = input.mouse.x;
      this.lastHoverY = input.mouse.y;
      this.lastHoverCameraX = map.camera.x;
      this.lastHoverCameraY = map.camera.y;
      this.lastHoverZoom = map.zoom;
      this.lastHoverCheck = performance.now();
    }

    map.update(dt);
  }

  _draw() {
    const ctx = this.ctx;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    this.map.draw(ctx);
    this.countries.draw(ctx);
    const claims = this.options.territorialClaims?.() || [];
    this.options.onTerritoriesDraw?.(ctx);
    this.countries.drawPoliticalBorders(ctx, claims);
    this.options.onTerrainDraw?.(ctx);
    this.countries.drawLabels(ctx, claims);
    this.cities.draw(ctx);
    this.options.onOverlayDraw?.(ctx);
  }
}
