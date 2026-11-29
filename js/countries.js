/**
 * Country Layer — отрисовка границ стран и названий поверх карты.
 * Поддерживает динамическое изменение границ (для войн).
 * Проекция: equirectangular (x: 0..width = -180..+180°, y: 0..height = +90..-90°)
 */
export class CountryLayer {
  constructor(map, canvas, ctx, options = {}) {
    this.map = map;
    this.canvas = canvas;
    this.ctx = ctx;
    this.countries = new Map();      // iso3 -> CountryData
    this.boundaries = new Map();     // iso3 -> GeoJSON Feature
    this.labels = new Map();         // iso3 -> {x, y, name}
    this.ready = false;

    // Кэш цветов стран (детерминированные по ISO коду)
    this.colorCache = new Map();

    // Стиль
    this.style = {
      strokeColor: options.strokeColor || '#ffffff',
      strokeWidth: options.strokeWidth || 1.2,
      fillOpacity: options.fillOpacity || 0.15,
      hoverFillColor: options.hoverFillColor || 'rgba(255, 255, 0, 0.3)',
      hoverStrokeColor: options.hoverStrokeColor || '#ffff00',
      hoverStrokeWidth: options.hoverStrokeWidth || 2.5,
      labelColor: options.labelColor || '#ffffff',
      labelFont: options.labelFont || '11px sans-serif',
      labelMinZoom: options.labelMinZoom || 0.25,
      showLabels: options.showLabels !== false,
      ...options.style
    };

    this.hoveredCountry = null;
    this.selectedCountry = null;

    // Кэш путей для каждого зума
    this.pathCache = new Map(); // zoomLevel -> Map<iso3, Path2D>

    this._loadData(options.dataUrl || 'data/countries_2000_proper.geojson');
  }

  // Генерация детерминированного цвета для страны
  _getCountryColor(iso3) {
    if (this.colorCache.has(iso3)) return this.colorCache.get(iso3);
    
    // Хеш от ISO кода для детерминированного цвета
    let hash = 0;
    for (let i = 0; i < iso3.length; i++) {
      hash = ((hash << 5) - hash) + iso3.charCodeAt(i);
      hash |= 0;
    }
    
    // HSL: красивые насыщенные цвета
    const h = Math.abs(hash) % 360;
    const s = 45 + (Math.abs(hash * 7) % 30); // 45-75%
    const l = 35 + (Math.abs(hash * 13) % 20); // 35-55%
    
    const color = `hsl(${h}, ${s}%, ${l}%)`;
    this.colorCache.set(iso3, color);
    return color;
  }

  async _loadData(url) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const geojson = await response.json();
      this._processGeoJSON(geojson);
      this.ready = true;
      this._invalidatePathCache();
      if (typeof this.onReady === 'function') this.onReady();
    } catch (e) {
      console.error('Ошибка загрузки данных стран:', e);
      // Fallback: создаём минимальный набор программно
      this._createFallbackData();
      this.ready = true;
      if (typeof this.onReady === 'function') this.onReady();
    }
  }

  _processGeoJSON(geojson) {
    this.countries.clear();
    this.boundaries.clear();
    this.labels.clear();

    if (geojson.type === 'FeatureCollection') {
      for (const feature of geojson.features) {
        this._addCountry(feature);
      }
    } else if (geojson.type === 'Feature') {
      this._addCountry(geojson);
    }
    console.log(`Загружено стран: ${this.countries.size}`);
  }

  _addCountry(feature) {
    const props = feature.properties || {};
    // ISO код может быть в feature.id (top-level) или в properties
    const iso3 = props.ISO_A3 || props.ADM0_A3 || props.iso3 || feature.id;
    if (!iso3) return;

    const name = props.NAME || props.ADMIN || props.name || props.name_ru || iso3;
    const geometry = feature.geometry;

    // Вычисляем центроид для подписи
    const centroid = this._computeCentroid(geometry);

    this.boundaries.set(iso3, feature);
    this.countries.set(iso3, {
      iso3,
      name,
      geometry,
      properties: props,
      centroid,
      // Динамические свойства для войн
      owner: props.owner || iso3,        // текущий владелец
      originalOwner: props.owner || iso3, // изначальный владелец
      disputed: false,
      conflictIntensity: 0
    });
    this.labels.set(iso3, { x: centroid.x, y: centroid.y, name });
  }

  _computeCentroid(geometry) {
    if (!geometry) return { x: 0, y: 0 };
    
    let x = 0, y = 0, count = 0;
    const coords = this._getAllCoordinates(geometry);
    for (const [lon, lat] of coords) {
      x += this._lonToX(lon);
      y += this._latToY(lat);
      count++;
    }
    return count > 0 ? { x: x / count, y: y / count } : { x: this.map.width / 2, y: this.map.height / 2 };
  }

  _getAllCoordinates(geometry) {
    const coords = [];
    const addCoords = (geom) => {
      if (!geom) return;
      if (geom.type === 'Point') {
        coords.push(geom.coordinates);
      } else if (geom.type === 'LineString' || geom.type === 'MultiPoint') {
        coords.push(...geom.coordinates);
      } else if (geom.type === 'Polygon' || geom.type === 'MultiLineString') {
        for (const ring of geom.coordinates) coords.push(...ring);
      } else if (geom.type === 'MultiPolygon') {
        for (const polygon of geom.coordinates) {
          for (const ring of polygon) coords.push(...ring);
        }
      } else if (geom.type === 'GeometryCollection') {
        for (const g of geom.geometries) addCoords(g);
      }
    };
    addCoords(geometry);
    return coords;
  }

  // === Проекция координат (equirectangular, синхронизирована с Map) ===
  _lonToX(lon) {
    return this.map.lonToX(lon);
  }

  _latToY(lat) {
    return this.map.latToY(lat);
  }

  reproject() {
    for (const [iso3, country] of this.countries) {
      const centroid = this._computeCentroid(country.geometry);
      country.centroid = centroid;
      this.labels.set(iso3, { x: centroid.x, y: centroid.y, name: country.name });
    }
    this._invalidatePathCache();
  }

  _projectCoords(coords) {
    return coords.map(([lon, lat]) => [this._lonToX(lon), this._latToY(lat)]);
  }

  // === Кэширование путей ===
  _getZoomLevel() {
    const z = this.map.zoom;
    if (z >= 1) return '1.0';
    if (z >= 0.5) return '0.5';
    if (z >= 0.25) return '0.25';
    if (z >= 0.125) return '0.125';
    return '0.0625';
  }

  _invalidatePathCache() {
    this.pathCache.clear();
  }

  _getOrCreatePath(iso3) {
    const level = this._getZoomLevel();
    let levelCache = this.pathCache.get(level);
    if (!levelCache) {
      levelCache = new Map();
      this.pathCache.set(level, levelCache);
    }

    let path = levelCache.get(iso3);
    if (path) return path;

    const feature = this.boundaries.get(iso3);
    if (!feature) return null;

    path = new Path2D();
    const geom = feature.geometry;
    if (geom.type === 'Polygon') {
      this._addPolygonToPath(path, geom.coordinates);
    } else if (geom.type === 'MultiPolygon') {
      for (const polygon of geom.coordinates) {
        this._addPolygonToPath(path, polygon);
      }
    }
    levelCache.set(iso3, path);
    return path;
  }

  _addPolygonToPath(path, coordinates) {
    const [outerRing, ...holes] = coordinates;
    if (outerRing && outerRing.length > 0) {
      const projected = this._projectCoords(outerRing);
      path.moveTo(projected[0][0], projected[0][1]);
      for (let i = 1; i < projected.length; i++) {
        path.lineTo(projected[i][0], projected[i][1]);
      }
      path.closePath();
    }
    for (const hole of holes) {
      if (hole.length > 0) {
        const projected = this._projectCoords(hole);
        path.moveTo(projected[0][0], projected[0][1]);
        for (let i = 1; i < projected.length; i++) {
          path.lineTo(projected[i][0], projected[i][1]);
        }
        path.closePath();
      }
    }
  }

  // === Публичный API для изменения границ (войны) ===

  /**
   * Изменить владельца страны/региона
   * @param {string} iso3 - код страны
   * @param {string} newOwner - iso3 нового владельца
   */
  setOwner(iso3, newOwner) {
    const country = this.countries.get(iso3);
    if (country) {
      country.owner = newOwner;
      this._invalidatePathCache(); // пересчитаем при следующем кадре
    }
  }

  /**
   * Установить оспариваемый статус (граничный конфликт)
   */
  setDisputed(iso3, disputed, intensity = 1) {
    const country = this.countries.get(iso3);
    if (country) {
      country.disputed = disputed;
      country.conflictIntensity = Math.max(0, Math.min(1, intensity));
    }
  }

  /**
   * Изменить геометрию границы (после войны/договора)
   * @param {string} iso3 - код страны
   * @param {GeoJSON.Geometry} newGeometry - новая геометрия
   */
  setGeometry(iso3, newGeometry) {
    const country = this.countries.get(iso3);
    if (country) {
      country.geometry = newGeometry;
      // Обновляем границу в кэше
      const feature = this.boundaries.get(iso3);
      if (feature) {
        feature.geometry = newGeometry;
      }
      // Пересчитываем центроид
      const centroid = this._computeCentroid(newGeometry);
      country.centroid = centroid;
      this.labels.set(iso3, { x: centroid.x, y: centroid.y, name: country.name });
      this._invalidatePathCache();
    }
  }

  /**
   * Получить страну по координатам экрана (для ховера/клика)
   */
  getCountryAt(screenX, screenY) {
    if (!this.ready || !this.map.ready || !this.canvas) return null;

    const map = this.map;
    // Мировые координаты под курсором
    const worldX = (screenX - this.canvas.width / 2) / map.zoom + map.camera.x;
    const worldY = (screenY - this.canvas.height / 2) / map.zoom + map.camera.y;

    // Проверяем страны в обратном порядке (последние сверху)
    for (const [iso3, country] of this.countries) {
      if (this._pointInCountry(country, worldX, worldY)) {
        return country;
      }
    }
    return null;
  }

  // Проверка попадания точки в страну (без зависимости от контекста)
  _pointInCountry(country, x, y) {
    const geom = country.geometry;
    if (!geom) return false;

    const coords = this._getPolygonCoords(geom);
    for (const polygon of coords) {
      if (this._pointInPolygon(x, y, polygon)) {
        return true;
      }
    }
    return false;
  }

  _getPolygonCoords(geometry) {
    const polygons = [];
    if (geometry.type === 'Polygon') {
      polygons.push(geometry.coordinates[0]); // outer ring
    } else if (geometry.type === 'MultiPolygon') {
      for (const poly of geometry.coordinates) {
        polygons.push(poly[0]); // outer ring of each polygon
      }
    }
    return polygons.map(ring => this._projectCoords(ring));
  }

  // Ray casting algorithm
  _pointInPolygon(x, y, polygon) {
    if (!polygon || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0], yi = polygon[i][1];
      const xj = polygon[j][0], yj = polygon[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // === Отрисовка ===

  draw(ctx) {
    if (!this.ready || !this.map.ready || this.countries.size === 0) return;

    const map = this.map;
    const zoom = map.zoom;

    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-map.camera.x, -map.camera.y);

    // Рисуем все страны
    for (const [iso3, country] of this.countries) {
      this._drawCountry(ctx, country, zoom);
    }

    // Подписи (только при достаточном зуме)
    if (zoom >= this.style.labelMinZoom) {
      this._drawLabels(ctx, zoom);
    }

    ctx.restore();
  }

  _drawCountry(ctx, country, zoom) {
    const path = this._getOrCreatePath(country.iso3);
    if (!path) return;

    const isHovered = this.hoveredCountry === country.iso3;
    const isSelected = this.selectedCountry === country.iso3;
    const isDisputed = country.disputed;
    const intensity = country.conflictIntensity;

    // Цвет страны (детерминированный по ISO коду)
    const countryColor = this._getCountryColor(country.iso3);
    const fillColor = this._hexToRgba(countryColor, this.style.fillOpacity);
    const strokeColor = this._hexToRgba(countryColor, 0.8);
    
    ctx.lineWidth = this.style.strokeWidth / zoom;
    
    if (isHovered || isSelected) {
      // Ховер/выбор — яркая заливка
      ctx.fillStyle = this.style.hoverFillColor;
      ctx.fill(path);
      ctx.strokeStyle = this.style.hoverStrokeColor;
      ctx.lineWidth = this.style.hoverStrokeWidth / zoom;
      ctx.stroke(path);
    } else if (isDisputed) {
      // Оспариваемая территория — пульсирующая граница
      const alpha = 0.3 + 0.4 * intensity * (0.5 + 0.5 * Math.sin(Date.now() / 200));
      ctx.strokeStyle = `rgba(255, 100, 0, ${alpha})`;
      ctx.lineWidth = (this.style.strokeWidth * (1 + intensity)) / zoom;
      ctx.setLineDash([5 / zoom, 5 / zoom]);
      ctx.stroke(path);
      ctx.setLineDash([]);
      
      // Тонкая заливка цвета конфликта
      ctx.fillStyle = `rgba(255, 100, 0, ${0.08 * intensity})`;
      ctx.fill(path);
    } else {
      // Обычная страна — свой цвет
      ctx.fillStyle = fillColor;
      ctx.fill(path);
      ctx.strokeStyle = strokeColor;
      ctx.stroke(path);
    }
  }

  // HSL -> RGBA
  _hexToRgba(hsl, alpha) {
    // Парсим hsl(h, s%, l%)
    const match = hsl.match(/hsl\((\d+),\s*(\d+)%,\s*(\d+)%\)/);
    if (!match) return `rgba(255,255,255,${alpha})`;
    
    const h = parseInt(match[1]) / 360;
    const s = parseInt(match[2]) / 100;
    const l = parseInt(match[3]) / 100;
    
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };
    
    let r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1/3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1/3);
    }
    
    return `rgba(${Math.round(r*255)}, ${Math.round(g*255)}, ${Math.round(b*255)}, ${alpha})`;
  }

  _drawLabels(ctx, zoom) {
    if (!this.style.showLabels) return;
    
    ctx.font = this.style.labelFont;
    ctx.fillStyle = this.style.labelColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Вычисляем примерный размер текста для фильтрации
    const textHeight = parseInt(this.style.labelFont) / zoom;
    
    for (const [iso3, label] of this.labels) {
      const country = this.countries.get(iso3);
      if (!country) continue;

      const path = this._getOrCreatePath(iso3);
      if (!path) continue;

      // Фильтруем: не рисуем подписи для мелких стран при низком зуме
      // Используем bounding box пути
      const bbox = this._getPathBBox(path);
      if (bbox) {
        const screenWidth = (bbox.maxX - bbox.minX) * zoom;
        const screenHeight = (bbox.maxY - bbox.minY) * zoom;
        // Не подписываем если страна меньше 60 пикселей на экране
        if (Math.max(screenWidth, screenHeight) < 60) continue;
      }

      // Тень для читаемости
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 2 / zoom;
      ctx.shadowOffsetX = 1 / zoom;
      ctx.shadowOffsetY = 1 / zoom;
      ctx.fillText(label.name, label.x, label.y);
      ctx.restore();
    }
  }

  _getPathBBox(path) {
    // Примерный bbox через кэш или вычисление
    // Path2D не дает доступ к координатам, используем центроид как приближение
    return null;
  }

  // === Утилиты ===

  getCountry(iso3) {
    return this.countries.get(iso3);
  }

  getAllCountries() {
    return Array.from(this.countries.values());
  }

  // Fallback: минимальный набор стран если данные не загрузились
  _createFallbackData() {
    console.warn('Используются fallback-данные стран');
    // Создаём несколько крупных стран как прямоугольники для теста
    const testCountries = [
      { iso3: 'RUS', name: 'Россия', coords: [[30, 70], [180, 70], [180, 40], [30, 40], [30, 70]] },
      { iso3: 'USA', name: 'США', coords: [[-130, 50], [-60, 50], [-60, 25], [-130, 25], [-130, 50]] },
      { iso3: 'CHN', name: 'Китай', coords: [[75, 55], [135, 55], [135, 18], [75, 18], [75, 55]] },
      { iso3: 'CAN', name: 'Канада', coords: [[-140, 83], [-50, 83], [-50, 42], [-140, 42], [-140, 83]] },
      { iso3: 'BRA', name: 'Бразилия', coords: [[-75, 6], [-35, 6], [-35, -34], [-75, -34], [-75, 6]] },
      { iso3: 'AUS', name: 'Австралия', coords: [[112, -10], [154, -10], [154, -44], [112, -44], [112, -10]] },
      { iso3: 'IND', name: 'Индия', coords: [[68, 37], [98, 37], [98, 7], [68, 7], [68, 37]] },
    ];

    for (const c of testCountries) {
      const feature = {
        type: 'Feature',
        properties: { ISO_A3: c.iso3, NAME: c.name, owner: c.iso3 },
        geometry: { type: 'Polygon', coordinates: [c.coords] }
      };
      this._addCountry(feature);
    }
  }
}