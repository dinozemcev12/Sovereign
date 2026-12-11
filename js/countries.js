import { splitGeometryByPolygon } from './polybool.js';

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
    this.originalGeometries = new Map(); // iso3 -> исходная геометрия GeoJSON
    this.labels = new Map();         // iso3 -> {x, y, name}
    this.ready = false;

    // Кэш цветов стран (детерминированные по ISO коду)
    this.colorCache = new Map();

    // Стиль
    this.style = {
      strokeColor: options.strokeColor || '#ffffff',
      strokeWidth: options.strokeWidth || 1.2,
      fillOpacity: options.fillOpacity || 0.15,
      // Динамическая заливка в зависимости от зума:
      //   zoom <= 0.7  -> 70% заливки
      //   0.7..1.2     -> плавное затухание до 20%
      //   zoom >= 1.2  -> 20% (минимум)
      fillOpacityLow: options.fillOpacityLow !== undefined ? options.fillOpacityLow : 0.50,
      fillOpacityHigh: options.fillOpacityHigh !== undefined ? options.fillOpacityHigh : 0.30,
      fillFadeStartZoom: options.fillFadeStartZoom || 0.7,
      fillFadeEndZoom: options.fillFadeEndZoom || 1.2,
      hoverFillColor: options.hoverFillColor || 'rgba(255, 255, 0, 0.3)',
      hoverStrokeColor: options.hoverStrokeColor || '#ffff00',
      hoverStrokeWidth: options.hoverStrokeWidth || 2.5,
      borderColor: options.borderColor || 'rgba(255, 255, 255, 0.35)', // единый аккуратный цвет границ
      borderWidth: options.borderWidth || 1.2,
      labelColor: options.labelColor || '#ffffff',
      labelFont: options.labelFont || '28px "Unbounded", "Georgia", "Times New Roman", serif',
      labelMinZoom: options.labelMinZoom || 0.09,  // Показывать с минимального зума (9%)
      labelMaxZoom: options.labelMaxZoom || 0.6,    // Полностью скрыть при зуме > 60%
      labelBlurStartZoom: options.labelBlurStartZoom || 0.5, // Начать размытие от 50%
      labelMinArea: options.labelMinArea || 11000, // Скрывать названия стран меньше Коcово (~11,200 км²)
      // Масштаб шрифта по площади (логарифмический)
      labelFontBaseSize: options.labelFontBaseSize || 20,    // базовый размер для "средней" страны (px)
      labelFontMaxSize: options.labelFontMaxSize || 80,      // максимум для гигантов (Россия, Канада)
      labelFontMinSize: options.labelFontMinSize || 11,      // минимум для малых (но > labelMinArea)
      labelAreaRefSmall: options.labelAreaRefSmall || 50000,   // эталон "малая страна" км² (~Хорватия, Коста-Рика)
      labelAreaRefLarge: options.labelAreaRefLarge || 3000000, // эталон "огромная страна" км² (~Индия, Аргентина)
      showLabels: options.showLabels !== false,
      ...options.style
    };

    this.hoveredCountry = null;
    this._claimAdjustedLabelSignature = null;
    this.selectedCountry = null;
    this.currentLang = options.language || 'en'; // Текущий язык для подписей
    this.mapMode = 'political'; // 'political' | 'physical' | 'diplomatic' | 'economy'
    this.mapModeColorProvider = null;

    // Кэш путей для каждого зума
    this.pathCache = new Map(); // zoomLevel -> Map<iso3, Path2D>
    this._borderSegmentsCache = new Map();
    this._politicalBorderPathCache = new Map();
    this._simplifiedGeometryCache = new Map();
    this._detailGeometries = new Map();
    this._geometryOverrides = new Set();
    this._detailGeometryLoading = null;
    this._detailGeometryFailed = false;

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

  getCountryColor(iso3) {
    return this._getCountryColor(iso3);
  }

  setMapMode(mode, colorProvider = null) {
    this.mapMode = mode || 'political';
    this.mapModeColorProvider = typeof colorProvider === 'function' ? colorProvider : null;
  }

  _getFillColorForOwner(ownerIso3) {
    if (this.mapMode !== 'political' && typeof this.mapModeColorProvider === 'function') {
      const provided = this.mapModeColorProvider(ownerIso3, this.mapMode);
      if (provided) return provided;
    }
    return this._getCountryColor(ownerIso3);
  }

  async _loadData(url) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const geojson = await response.json();
      this._processGeoJSON(geojson);
      this._addExtraCountries(); // Добавляем Сомалиленд и Западную Сахару
      this.setLanguage(this.currentLang); // Применяем текущий язык подписей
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

  _addExtraCountries() {
    // Somaliland (unrecognized state) - boundaries from Natural Earth
    if (!this.countries.has('SML')) {
      const somaliland = {
        type: 'Feature',
        properties: { ISO_A3: 'SML', NAME: 'Somaliland', ADMIN: 'Somaliland', owner: 'SML', name_ru: 'Сомалиленд' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [48.93813, 9.451749], [48.486736, 8.837626], [47.78942, 8.003], [46.948328, 7.996877],
            [43.67875, 9.18358], [43.296975, 9.540477], [42.92812, 10.02194], [42.55876, 10.57258],
            [42.776852, 10.926879], [43.145305, 11.46204], [43.47066, 11.27771], [43.666668, 10.864169],
            [44.117804, 10.445538], [44.614259, 10.442205], [45.556941, 10.698029], [46.645401, 10.816549],
            [47.525658, 11.127228], [48.021596, 11.193064], [48.378784, 11.375482], [48.948206, 11.410622],
            [48.942005, 11.394266], [48.938491, 10.982327], [48.938233, 9.9735], [48.93813, 9.451749]
          ]]
        }
      };
      this._addCountry(somaliland);
    }

    // Western Sahara - boundaries from Natural Earth
    if (!this.countries.has('ESH')) {
      const westernSahara = {
        type: 'Feature',
        properties: { ISO_A3: 'ESH', NAME: 'Western Sahara', ADMIN: 'Western Sahara', owner: 'ESH', disputed: false, name_ru: 'Западная Сахара' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [-8.794884, 27.120696], [-8.817828, 27.656426], [-8.66559, 27.656426], [-8.665124, 27.589479],
            [-8.6844, 27.395744], [-8.687294, 25.881056], [-11.969419, 25.933353], [-11.937224, 23.374594],
            [-12.874222, 23.284832], [-13.118754, 22.77122], [-12.929102, 21.327071], [-16.845194, 21.333323],
            [-17.063423, 20.999752], [-17.020428, 21.42231], [-17.002962, 21.420734], [-14.750955, 21.5006],
            [-14.630833, 21.86094], [-14.221168, 22.310163], [-13.89111, 23.691009], [-12.500963, 24.770116],
            [-12.030759, 26.030866], [-11.71822, 26.104092], [-11.392555, 26.883424], [-10.551263, 26.990808],
            [-10.189424, 26.860945], [-9.735343, 26.860945], [-9.413037, 27.088476], [-8.794884, 27.120696]
          ]]
        }
      };
      this._addCountry(westernSahara);
      // No longer disputed
      this.setDisputed('ESH', false, 0);
    }

    // Northern Cyprus (unrecognized state) - boundaries from Natural Earth
    if (!this.countries.has('CYN')) {
      const northernCyprus = {
        type: 'Feature',
        properties: { ISO_A3: 'CYN', NAME: 'Northern Cyprus', ADMIN: 'Northern Cyprus', owner: 'CYN', name_ru: 'Северный Кипр' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [32.73178, 35.140026], [32.802474, 35.145504], [32.946961, 35.386703],
            [33.667227, 35.373216], [34.576474, 35.671596], [33.900804, 35.245756],
            [33.973617, 35.058506], [33.86644, 35.093595], [33.675392, 35.017863],
            [33.525685, 35.038688], [33.475817, 35.000345], [33.455922, 35.101424],
            [33.383833, 35.162712], [33.190977, 35.173125], [32.919572, 35.087833],
            [32.73178, 35.140026]
          ]]
        }
      };
      this._addCountry(northernCyprus);
    }

    // Gaza Strip - narrow slanted strip (41 km long, 6-12 km wide), real crossing coords:
    // Rafah (SW) 34.258,31.245 | Kerem Shalom (SE) 34.286,31.227 | Erez (N) 34.546,31.559
    if (!this.countries.has('GAZA')) {
      const gazaStrip = {
        type: 'Feature',
        properties: { ISO_A3: 'GAZA', NAME: 'Palestine', ADMIN: 'Palestine', owner: 'PSE', name_ru: 'Палестина' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            // South border (Egypt): Rafah -> Kerem Shalom
            [34.255, 31.235], [34.270, 31.231], [34.286, 31.227],
            // East border (Israel / Green Line): SE -> NE (Kerem Shalom -> Erez)
            [34.320, 31.270], [34.355, 31.310], [34.390, 31.350], [34.425, 31.390],
            [34.460, 31.430], [34.495, 31.470], [34.525, 31.510], [34.545, 31.545],
            [34.550, 31.560],
            // North border (Israel): Erez -> north tip of coast
            [34.535, 31.570], [34.515, 31.578], [34.500, 31.585], [34.490, 31.590],
            // Mediterranean coast (west): north -> south back to Rafah
            [34.475, 31.575], [34.450, 31.550], [34.425, 31.520], [34.395, 31.480],
            [34.365, 31.440], [34.340, 31.400], [34.315, 31.360], [34.295, 31.320],
            [34.275, 31.280], [34.265, 31.255], [34.255, 31.235]
          ]]
        }
      };
      this._addCountry(gazaStrip);
    }

    // South Sudan - boundaries from Natural Earth
    if (!this.countries.has('SSD')) {
      const southSudan = {
        type: 'Feature',
        properties: { ISO_A3: 'SSD', NAME: 'South Sudan', ADMIN: 'South Sudan', owner: 'SSD' },
        geometry: {
          type: 'Polygon',
          coordinates: [[
            [33.963393, 9.464285], [33.97498, 8.68456], [33.8255, 8.37916], [33.2948, 8.35458],
            [32.95418, 7.78497], [33.56829, 7.71334], [34.0751, 7.22595], [34.25032, 6.82607],
            [34.70702, 6.59422], [35.298007, 5.506], [34.620196, 4.847123], [34.005, 4.249885],
            [33.39, 3.79], [32.68642, 3.79232], [31.88145, 3.55827], [31.24556, 3.7819],
            [30.83385, 3.50917], [29.95349, 4.1737], [29.715995, 4.600805], [29.159078, 4.389267],
            [28.696678, 4.455077], [28.428994, 4.287155], [27.979977, 4.408413], [27.374226, 5.233944],
            [27.213409, 5.550953], [26.465909, 5.946717], [26.213418, 6.546603], [25.796648, 6.979316],
            [25.124131, 7.500085], [25.114932, 7.825104], [24.567369, 8.229188], [23.88698, 8.61973],
            [24.194068, 8.728696], [24.537415, 8.917538], [24.794926, 9.810241], [25.069604, 10.27376],
            [25.790633, 10.411099], [25.962307, 10.136421], [26.477328, 9.55273], [26.752006, 9.466893],
            [27.112521, 9.638567], [27.833551, 9.604232], [27.97089, 9.398224], [28.966597, 9.398224],
            [29.000932, 9.604232], [29.515953, 9.793074], [29.618957, 10.084919], [29.996639, 10.290927],
            [30.837841, 9.707237], [31.352862, 9.810241], [31.850716, 10.531271], [32.400072, 11.080626],
            [32.314235, 11.681484], [32.073892, 11.97333], [32.67475, 12.024832], [32.743419, 12.248008],
            [33.206938, 12.179338], [33.086766, 11.441141], [33.206938, 10.720112], [33.721959, 10.325262],
            [33.842131, 9.981915], [33.824963, 9.484061], [33.963393, 9.464285]
          ]]
        }
      };
      this._addCountry(southSudan);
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
    const nameRu = props.name_ru || name;
    const geometry = feature.geometry;

    // Вычисляем центроид для подписи
    const centroid = this._computeCentroid(geometry);

    this.boundaries.set(iso3, feature);
    if (!this.originalGeometries.has(iso3)) {
      this.originalGeometries.set(iso3, JSON.stringify(geometry));
    }
    this.countries.set(iso3, {
      iso3,
      name,
      nameRu,
      geometry,
      properties: props,
      centroid,
      // Динамические свойства для войн
      owner: props.owner || iso3,        // текущий владелец
      originalOwner: props.owner || iso3, // изначальный владелец
      disputed: false,
      conflictIntensity: 0
    });
    // Храним оба варианта названия для переключения языка
    this.labels.set(iso3, { x: centroid.x, y: centroid.y, name, nameRu });
  }

  _computeCentroid(geometry) {
    if (!geometry) return { x: this.map.width / 2, y: this.map.height / 2 };
    
    // Для MultiPolygon берём самый большой полигон по площади
    const polygons = this._getPolygons(geometry);
    if (polygons.length === 0) return { x: this.map.width / 2, y: this.map.height / 2 };
    
    // Находим полигон с наибольшей площадью
    let largestPoly = polygons[0];
    let maxArea = 0;
    for (const poly of polygons) {
      const area = this._polygonArea(poly);
      if (area > maxArea) {
        maxArea = area;
        largestPoly = poly;
      }
    }
    
    // Вычисляем истинный центроид полигона (формула Гаусса)
    const centroid = this._polygonCentroid(largestPoly);
    
    // Проверяем, находится ли центроид внутри полигона
    // Если нет (вогнутый полигон), ищем точку внутри
    if (!this._pointInPolygon(centroid.x, centroid.y, largestPoly)) {
      return this._findInteriorPoint(largestPoly);
    }
    
    return centroid;
  }

  _getPolygons(geometry) {
    const polygons = [];
    const addCoords = (geom) => {
      if (!geom) return;
      if (geom.type === 'Polygon') {
        polygons.push(geom.coordinates[0]); // внешнее кольцо
      } else if (geom.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) {
          polygons.push(poly[0]); // внешнее кольцо каждого полигона
        }
      } else if (geom.type === 'GeometryCollection') {
        for (const g of geom.geometries) addCoords(g);
      }
    };
    addCoords(geometry);
    return polygons.map(ring => this._projectCoords(ring));
  }

  _polygonArea(polygon) {
    // Формула шнурка (Shoelace formula)
    let area = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      area += (polygon[j][0] - polygon[i][0]) * (polygon[j][1] + polygon[i][1]);
    }
    return Math.abs(area) / 2;
  }

  _polygonCentroid(polygon) {
    // Центроид полигона (формула Гаусса)
    let cx = 0, cy = 0;
    let area = 0;
    
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0], yi = polygon[i][1];
      const xj = polygon[j][0], yj = polygon[j][1];
      const cross = xi * yj - xj * yi;
      area += cross;
      cx += (xi + xj) * cross;
      cy += (yi + yj) * cross;
    }
    
    area *= 0.5;
    if (Math.abs(area) < 1e-10) {
      // Вырожденный полигон - возвращаем среднее
      let x = 0, y = 0;
      for (const [px, py] of polygon) {
        x += px; y += py;
      }
      return { x: x / polygon.length, y: y / polygon.length };
    }
    
    cx /= (6 * area);
    cy /= (6 * area);
    return { x: cx, y: cy };
  }

  _findInteriorPoint(polygon) {
    // Берём центроид bounding box'а и проверяем, внутри ли он
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const [x, y] of polygon) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    
    // Пробуем центр bbox
    let testX = (minX + maxX) / 2;
    let testY = (minY + maxY) / 2;
    
    if (this._pointInPolygon(testX, testY, polygon)) {
      return { x: testX, y: testY };
    }
    
    // Если центр bbox снаружи, делаем поиск по сетке
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps; j++) {
        const x = minX + (maxX - minX) * i / steps;
        const y = minY + (maxY - minY) * j / steps;
        if (this._pointInPolygon(x, y, polygon)) {
          return { x, y };
        }
      }
    }
    
    // Фоллбэк: берём первую вершину полигона
    return { x: polygon[0][0], y: polygon[0][1] };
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
      const labelName = (this.currentLang === 'ru' && country.nameRu) ? country.nameRu : country.name;
      this.labels.set(iso3, { x: centroid.x, y: centroid.y, name: labelName, nameRu: country.nameRu });
    }
    this._invalidatePathCache();
  }

  // Установка языка для подписей на карте
  setLanguage(lang) {
    this.currentLang = lang;
    // Обновляем name во всех лейблах под текущий язык
    for (const [iso3, label] of this.labels) {
      const country = this.countries.get(iso3);
      if (country) {
        label.name = (lang === 'ru' && country.nameRu) ? country.nameRu : country.name;
        label.nameRu = country.nameRu;
      }
    }
  }

  _projectCoords(coords) {
    return coords.map(([lon, lat]) => [this._lonToX(lon), this._latToY(lat)]);
  }

  // === Кэширование путей ===
  _getZoomLevel() {
    const zoom = this.map.zoom;
    if (zoom < 0.16) return 'overview-coarse';
    if (zoom < 0.22) return 'overview-medium-coarse';
    if (zoom < 0.3) return 'overview-medium';
    if (zoom < 0.42) return 'overview-medium-fine';
    if (zoom < 0.65) return 'overview-fine';
    return this._detailGeometries.size ? 'detail' : 'base';
  }

  _invalidatePathCache() {
    this.pathCache.clear();
    this._simplifiedGeometryCache.clear();
    this._areaCache.clear();
    if (this._bboxCache) this._bboxCache.clear();
    this._borderSegmentsCache.clear();
    this._politicalBorderPathCache.clear();
    this._politicalBorderSignature = null;
  }

  _ensureDetailGeometries() {
    if (this._detailGeometryLoading || this._detailGeometryFailed || this._detailGeometries.size) return;
    if (typeof DecompressionStream !== 'function') return;
    this._detailGeometryLoading = (async () => {
      const response = await fetch('data/countries_2000_detail.geojson.gz');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const data = await new Response(stream).json();
      for (const feature of data.features || []) {
        const owner = feature.properties?.owner;
        if (owner && feature.geometry && this.boundaries.has(owner)) this._detailGeometries.set(owner, feature.geometry);
      }
      this._invalidatePathCache();
    })().catch((error) => {
      this._detailGeometryFailed = true;
      console.warn('Не удалось загрузить подробные границы:', error);
    }).finally(() => {
      this._detailGeometryLoading = null;
    });
  }

  _getBorderSegments(level = this._getZoomLevel()) {
    if (this._borderSegmentsCache.has(level)) return this._borderSegmentsCache.get(level);
    const segments = new Map();
    const pointKey = ([lon, lat]) => `${Math.round(lon * 1000)},${Math.round(lat * 1000)}`;
    for (const [iso3, feature] of this.boundaries) {
      const sourceGeometry = this._geometryOverrides.has(iso3)
        ? feature.geometry
        : (level === 'detail' ? this._detailGeometries.get(iso3) : null) || feature.geometry;
      const geometry = this._getGeometryForLevel(iso3, sourceGeometry, level);
      const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
        : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
      for (const polygon of polygons) for (let ringIndex = 0; ringIndex < polygon.length; ringIndex++) {
        const ring = polygon[ringIndex];
        if (ring.length < 3) continue;
        const projectedRing = this._projectCoords(ring);
        let signedArea = 0;
        for (let i = 0; i < projectedRing.length; i++) {
          const a = projectedRing[i];
          const b = projectedRing[(i + 1) % projectedRing.length];
          signedArea += a[0] * b[1] - b[0] * a[1];
        }
        const interiorSide = (signedArea >= 0 ? 1 : -1) * (ringIndex === 0 ? 1 : -1);
        for (let i = 1; i < projectedRing.length; i++) {
          const rawA = ring[i - 1], rawB = ring[i];
          if (!rawA || !rawB) continue;
          const keyA = pointKey(rawA), keyB = pointKey(rawB);
          if (keyA === keyB) continue;
          const forward = keyA < keyB;
          const key = forward ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
          if (!segments.has(key)) {
            segments.set(key, {
              a: projectedRing[forward ? i - 1 : i],
              b: projectedRing[forward ? i : i - 1],
              owners: new Map(),
              ownerCounts: new Map(),
            });
          }
          const segment = segments.get(key);
          if (!segment.owners.has(iso3)) segment.owners.set(iso3, interiorSide * (forward ? 1 : -1));
          segment.ownerCounts.set(iso3, (segment.ownerCounts.get(iso3) || 0) + 1);
        }
      }
    }
    const result = [...segments.values()];
    this._borderSegmentsCache.set(level, result);
    return result;
  }

  _getGeometryForLevel(iso3, geometry, level) {
    const tolerance = {
      'overview-coarse': 0.35,
      'overview-medium-coarse': 0.24,
      'overview-medium': 0.16,
      'overview-medium-fine': 0.1,
      'overview-fine': 0.06,
    }[level];
    if (!tolerance || !geometry) return geometry;

    const cacheKey = `${iso3}:${level}`;
    const cached = this._simplifiedGeometryCache.get(cacheKey);
    if (cached?.source === geometry) return cached.geometry;
    const simplifyRing = (ring) => this._simplifyRing(ring, tolerance);
    let simplified;
    if (geometry.type === 'Polygon') {
      simplified = { type: 'Polygon', coordinates: geometry.coordinates.map(simplifyRing) };
    } else if (geometry.type === 'MultiPolygon') {
      simplified = { type: 'MultiPolygon', coordinates: geometry.coordinates.map((polygon) => polygon.map(simplifyRing)) };
    } else {
      return geometry;
    }
    this._simplifiedGeometryCache.set(cacheKey, { source: geometry, geometry: simplified });
    return simplified;
  }

  _simplifyRing(points, tolerance) {
    if (!Array.isArray(points) || points.length <= 4) return points;
    const closed = points[0][0] === points.at(-1)[0] && points[0][1] === points.at(-1)[1];
    const ring = closed ? points.slice(0, -1) : points;
    if (ring.length <= 3) return points;

    const farthestFrom = (index) => {
      const origin = ring[index];
      let farthest = index, maxDistance = -1;
      for (let i = 0; i < ring.length; i++) {
        const dx = ring[i][0] - origin[0], dy = ring[i][1] - origin[1];
        const distance = dx * dx + dy * dy;
        if (distance > maxDistance) { farthest = i; maxDistance = distance; }
      }
      return farthest;
    };
    const simplifyOpen = (sequence) => {
      if (sequence.length <= 2) return sequence;
      const keep = new Uint8Array(sequence.length);
      keep[0] = keep[sequence.length - 1] = 1;
      const stack = [[0, sequence.length - 1]];
      const toleranceSquared = tolerance * tolerance;
      while (stack.length) {
        const [start, end] = stack.pop();
        const a = sequence[start], b = sequence[end];
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const lengthSquared = dx * dx + dy * dy;
        let farthest = -1, maxDistance = toleranceSquared;
        for (let i = start + 1; i < end; i++) {
          const point = sequence[i];
          const t = lengthSquared ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared)) : 0;
          const px = a[0] + t * dx, py = a[1] + t * dy;
          const distance = (point[0] - px) ** 2 + (point[1] - py) ** 2;
          if (distance > maxDistance) { farthest = i; maxDistance = distance; }
        }
        if (farthest >= 0) {
          keep[farthest] = 1;
          stack.push([start, farthest], [farthest, end]);
        }
      }
      return sequence.filter((_, index) => keep[index]);
    };
    const first = farthestFrom(0);
    const second = farthestFrom(first);
    const arc = (start, end) => {
      const sequence = [];
      for (let index = start; ; index = (index + 1) % ring.length) {
        sequence.push(ring[index]);
        if (index === end) break;
      }
      return sequence;
    };
    const a = simplifyOpen(arc(first, second));
    const b = simplifyOpen(arc(second, first));
    let result = a.slice(0, -1).concat(b.slice(0, -1));
    if (result.length < 3) result = ring;
    if (closed) result = result.concat([result[0]]);
    return result;
  }

  _claimOwnerAtWorld(iso3, x, y, claimsByCountry) {
    const country = this.countries.get(iso3);
    const claims = claimsByCountry.get(iso3) || [];
    for (let claimIndex = claims.length - 1; claimIndex >= 0; claimIndex--) {
      const claim = claims[claimIndex];
      const polygon = claim.polygon;
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      if (inside) return claim.owner;
    }
    return country?.owner || iso3;
  }

  _getClaimCuts(a, b, claims) {
    if (!claims?.length) return [0, 1];
    const rx = b[0] - a[0], ry = b[1] - a[1];
    const cuts = [0, 1];
    for (const claim of claims) {
      const polygon = claim.polygon;
      for (let i = 0; i < polygon.length; i++) {
        const c = polygon[i], d = polygon[(i + 1) % polygon.length];
        const sx = d.x - c.x, sy = d.y - c.y;
        const denominator = rx * sy - ry * sx;
        if (Math.abs(denominator) < 1e-8) continue;
        const qx = c.x - a[0], qy = c.y - a[1];
        const t = (qx * sy - qy * sx) / denominator;
        const u = (qx * ry - qy * rx) / denominator;
        if (t > 1e-8 && t < 1 - 1e-8 && u >= 0 && u <= 1) cuts.push(t);
      }
    }
    cuts.sort((x, y) => x - y);
    return cuts.filter((value, index) => index === 0 || value - cuts[index - 1] > 1e-7);
  }

  drawPoliticalBorders(ctx, claims = []) {
    if (!this.ready || !this.map.ready) return;
    const map = this.map;
    const zoom = map.zoom;
    const claimsByCountry = new Map();
    for (const claim of claims) {
      if (!claim.polygon || claim.polygon.length < 3) continue;
      if (!claimsByCountry.has(claim.countryIso3)) claimsByCountry.set(claim.countryIso3, []);
      claimsByCountry.get(claim.countryIso3).push(claim);
    }
    const signature = `${this._getZoomLevel()}|${[...this.countries.values()].map((country) => `${country.iso3}=${country.owner}`).join(',')}|${claims.map((claim) => `${claim.id}:${claim.owner}:${claim.polygon?.length || 0}`).join(';')}`;
    const halfW = ctx.canvas.width / (2 * zoom);
    const halfH = ctx.canvas.height / (2 * zoom);
    const view = {
      left: map.camera.x - halfW,
      right: map.camera.x + halfW,
      top: map.camera.y - halfH,
      bottom: map.camera.y + halfH,
    };
    // Build boundary paths only for nearby world cells. The extra cell on
    // each side keeps the cached path valid while the camera moves within a cell.
    const cullCell = 2048;
    const cellLeft = Math.floor(view.left / cullCell) - 1;
    const cellRight = Math.floor(view.right / cullCell) + 1;
    const cellTop = Math.floor(view.top / cullCell) - 1;
    const cellBottom = Math.floor(view.bottom / cullCell) + 1;
    const cullBounds = {
      left: cellLeft * cullCell,
      right: (cellRight + 1) * cullCell,
      top: cellTop * cullCell,
      bottom: (cellBottom + 1) * cullCell,
    };
    const cacheKey = `${signature}|${cellLeft},${cellTop},${cellRight},${cellBottom}`;
    let borderPath = this._politicalBorderPathCache.get(cacheKey);
    if (!borderPath) {
      const path = new Path2D();
      for (const segment of this._getBorderSegments()) {
        if (Math.max(segment.a[0], segment.b[0]) < cullBounds.left
          || Math.min(segment.a[0], segment.b[0]) > cullBounds.right
          || Math.max(segment.a[1], segment.b[1]) < cullBounds.top
          || Math.min(segment.a[1], segment.b[1]) > cullBounds.bottom) continue;
        const owners = [...segment.owners.entries()];
        const dx = segment.b[0] - segment.a[0], dy = segment.b[1] - segment.a[1];
        const length = Math.hypot(dx, dy);
        if (!length) continue;
        const relevantClaims = owners.flatMap(([iso3]) => claimsByCountry.get(iso3) || []);
        const cuts = this._getClaimCuts(segment.a, segment.b, relevantClaims);
        for (let i = 1; i < cuts.length; i++) {
          const start = cuts[i - 1], end = cuts[i];
          const midX = segment.a[0] + dx * (start + end) / 2;
          const midY = segment.a[1] + dy * (start + end) / 2;
          if (owners.length === 1) {
            const [iso3, side] = owners[0];
            if ((segment.ownerCounts?.get(iso3) || 1) > 1) continue;
            const x = midX - dy / length * side * 2;
            const y = midY + dx / length * side * 2;
            if (this._claimOwnerAtWorld(iso3, x, y, claimsByCountry) !== (this.countries.get(iso3)?.owner || iso3)) continue;
            path.moveTo(segment.a[0] + dx * start, segment.a[1] + dy * start);
            path.lineTo(segment.a[0] + dx * end, segment.a[1] + dy * end);
            continue;
          }
          const effectiveOwners = new Set();
          for (const [iso3, side] of owners) {
            const x = midX - dy / length * side * 2;
            const y = midY + dx / length * side * 2;
            effectiveOwners.add(this._claimOwnerAtWorld(iso3, x, y, claimsByCountry));
            if (effectiveOwners.size > 1) break;
          }
          if (effectiveOwners.size < 2) continue;
          path.moveTo(segment.a[0] + dx * start, segment.a[1] + dy * start);
          path.lineTo(segment.a[0] + dx * end, segment.a[1] + dy * end);
        }
      }
      borderPath = path;
      this._politicalBorderPathCache.set(cacheKey, borderPath);
      if (this._politicalBorderPathCache.size > 6) {
        this._politicalBorderPathCache.delete(this._politicalBorderPathCache.keys().next().value);
      }
    }
    this._politicalBorderPath = borderPath;
    this._politicalBorderSignature = cacheKey;
    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-map.camera.x, -map.camera.y);
    ctx.strokeStyle = this.style.borderColor;
    ctx.lineWidth = this.style.borderWidth / zoom;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(this._politicalBorderPath);
    ctx.restore();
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
    const sourceGeometry = this._geometryOverrides.has(iso3)
      ? feature.geometry
      : (level === 'detail' ? this._detailGeometries.get(iso3) : null) || feature.geometry;
    const geom = this._getGeometryForLevel(iso3, sourceGeometry, level);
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

  setCaptureProgress(iso3, progress, attackerIso3) {
    const country = this.countries.get(iso3);
    if (!country) return;
    if (progress === null || !Number.isFinite(progress)) {
      country.captureFront = null;
      return;
    }
    const previousProgress = country.captureFront?.attackerIso3 === attackerIso3
      ? country.captureFront.progress
      : progress;
    const speed = window.timeline?.getSpeed?.() || 1;
    const hoursPerSecond = speed === 4 ? 10 : speed === 5 ? 20 : speed;
    country.captureFront = {
      progress: Math.max(0, Math.min(100, progress)),
      previousProgress,
      attackerIso3,
      updatedAt: performance.now(),
      stepDuration: 1000 / hoursPerSecond,
    };
  }

  _clipPolygonByProjection(polygon, directionX, directionY, limit) {
    const result = [];
    for (let i = 0; i < polygon.length; i++) {
      const current = polygon[i];
      const next = polygon[(i + 1) % polygon.length];
      const currentValue = current.x * directionX + current.y * directionY - limit;
      const nextValue = next.x * directionX + next.y * directionY - limit;
      const currentInside = currentValue <= 0;
      const nextInside = nextValue <= 0;
      if (currentInside) result.push(current);
      if (currentInside !== nextInside) {
        const ratio = currentValue / (currentValue - nextValue);
        result.push({ x: current.x + (next.x - current.x) * ratio, y: current.y + (next.y - current.y) * ratio });
      }
    }
    return result;
  }

  _drawCaptureFront(ctx, country, path, zoom) {
    const front = country.captureFront;
    if (!front || front.progress <= 0) return;
    const attacker = this.countries.get(front.attackerIso3);
    const bbox = this._getCountryBBox(country.iso3, country);
    if (!attacker?.centroid || !bbox) return;

    let dx = country.centroid.x - attacker.centroid.x;
    let dy = country.centroid.y - attacker.centroid.y;
    const magnitude = Math.hypot(dx, dy);
    if (!magnitude) return;
    dx /= magnitude;
    dy /= magnitude;

    const bounds = [
      { x: bbox.minX, y: bbox.minY }, { x: bbox.maxX, y: bbox.minY },
      { x: bbox.maxX, y: bbox.maxY }, { x: bbox.minX, y: bbox.maxY },
    ];
    const projections = bounds.map((point) => point.x * dx + point.y * dy);
    const min = Math.min(...projections);
    const max = Math.max(...projections);
    const interpolation = Math.max(0, Math.min(1, (performance.now() - front.updatedAt) / front.stepDuration));
    const visualProgress = front.previousProgress + (front.progress - front.previousProgress) * interpolation;
    const progress = Math.max(0, Math.min(1, visualProgress / 100));
    const limit = min + (max - min) * progress;
    const sweep = this._clipPolygonByProjection(bounds, dx, dy, limit);
    if (sweep.length < 3) return;

    const attackColor = this._getCountryColor(front.attackerIso3);
    const opacity = 0.18 + 0.32 * Math.sin(Math.PI * progress);
    ctx.save();
    ctx.clip(path);
    ctx.beginPath();
    ctx.moveTo(sweep[0].x, sweep[0].y);
    for (let i = 1; i < sweep.length; i++) ctx.lineTo(sweep[i].x, sweep[i].y);
    ctx.closePath();
    ctx.fillStyle = this._hexToRgba(attackColor, opacity);
    ctx.fill();

    const intersections = [];
    for (let i = 0; i < bounds.length; i++) {
      const a = bounds[i], b = bounds[(i + 1) % bounds.length];
      const pa = projections[i], pb = projections[(i + 1) % bounds.length];
      if ((pa - limit) * (pb - limit) > 0 || pa === pb) continue;
      const t = (limit - pa) / (pb - pa);
      if (t >= 0 && t <= 1) intersections.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    if (intersections.length >= 2) {
      const bandWidth = Math.max(10 / zoom, (max - min) * 0.012);
      const gradient = ctx.createLinearGradient(
        intersections[0].x - dx * bandWidth, intersections[0].y - dy * bandWidth,
        intersections[0].x + dx * bandWidth, intersections[0].y + dy * bandWidth
      );
      gradient.addColorStop(0, 'rgba(255,190,90,0)');
      gradient.addColorStop(0.5, 'rgba(255,226,154,0.95)');
      gradient.addColorStop(1, 'rgba(255,190,90,0)');
      ctx.beginPath();
      ctx.moveTo(intersections[0].x, intersections[0].y);
      ctx.lineTo(intersections[1].x, intersections[1].y);
      ctx.strokeStyle = gradient;
      ctx.lineWidth = Math.max(7 / zoom, 1);
      ctx.shadowColor = '#ffc76a';
      ctx.shadowBlur = 16 / zoom;
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Изменить геометрию границы (после войны/договора)
   * @param {string} iso3 - код страны
   * @param {GeoJSON.Geometry} newGeometry - новая геометрия
   */
  setGeometry(iso3, newGeometry) {
    const country = this.countries.get(iso3);
    if (country) {
      this._geometryOverrides.add(iso3);
      country.geometry = newGeometry;
      // Обновляем границу в кэше
      const feature = this.boundaries.get(iso3);
      if (feature) {
        feature.geometry = newGeometry;
      }
      // Пересчитываем центроид
      const centroid = this._computeCentroid(newGeometry);
      country.centroid = centroid;
      const labelName = (this.currentLang === 'ru' && country.nameRu) ? country.nameRu : country.name;
      this.labels.set(iso3, { x: centroid.x, y: centroid.y, name: labelName, nameRu: country.nameRu });
      this._invalidatePathCache();
    }
  }

  /**
   * Получить страну по координатам экрана (для ховера/клика)
   */
  getCountryAt(screenX, screenY, claims = []) {
    if (!this.ready || !this.map.ready || !this.canvas) return null;

    const map = this.map;
    // Мировые координаты под курсором
    const worldX = (screenX - this.canvas.width / 2) / map.zoom + map.camera.x;
    const worldY = (screenY - this.canvas.height / 2) / map.zoom + map.camera.y;

    // Проверяем страны в обратном порядке (последние сверху)
    for (const [iso3, country] of this.countries) {
      if (this._pointInCountry(country, worldX, worldY)) {
        for (let i = claims.length - 1; i >= 0; i--) {
          const claim = claims[i];
          if (claim.countryIso3 === iso3 && claim.owner !== iso3 && this._pointInClaim(claim, worldX, worldY)) {
            return this.countries.get(claim.owner) || country;
          }
        }
        return country;
      }
    }
    return null;
  }

  getTerritoryOwnerAt(screenX, screenY, countryIso3, claims = this.territorialClaims || []) {
    const country = this.countries.get(countryIso3);
    if (!country || !this.canvas || !this.map.zoom) return country?.owner || countryIso3;
    const worldX = (screenX - this.canvas.width / 2) / this.map.zoom + this.map.camera.x;
    const worldY = (screenY - this.canvas.height / 2) / this.map.zoom + this.map.camera.y;
    for (let i = claims.length - 1; i >= 0; i--) {
      const claim = claims[i];
      if (claim.countryIso3 !== countryIso3 || !claim.polygon?.length) continue;
      if (this._pointInClaim(claim, worldX, worldY)) return claim.owner;
    }
    return country.owner || country.iso3;
  }

  _pointInClaim(claim, x, y) {
    let inside = false;
    for (let i = 0, j = claim.polygon.length - 1; i < claim.polygon.length; j = i++) {
      const a = claim.polygon[i], b = claim.polygon[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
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

  getCountriesInPolygon(polygon) {
    if (!Array.isArray(polygon) || polygon.length < 3) return [];
    const xs = polygon.map((point) => point.x);
    const ys = polygon.map((point) => point.y);
    const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    const pointInside = (x, y) => {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    };
    const result = [];
    for (const [iso3, country] of this.countries) {
      const box = this._getCountryBBox(iso3, country);
      if (!box || box.maxX < bounds.minX || box.minX > bounds.maxX || box.maxY < bounds.minY || box.minY > bounds.maxY) continue;
      let intersects = pointInside(country.centroid.x, country.centroid.y);
      const sampleStep = Math.max(1, Math.floor(polygon.length / 48));
      if (!intersects) {
        for (let i = 0; i < polygon.length; i += sampleStep) {
          const point = polygon[i];
          if (this._pointInCountry(country, point.x, point.y)) { intersects = true; break; }
        }
      }
      if (!intersects) {
        const rings = this._getPolygons(country.geometry);
        const step = Math.max(1, Math.ceil(rings.reduce((sum, ring) => sum + ring.length, 0) / 256));
        for (const ring of rings) {
          for (let i = 0; i < ring.length; i += step) {
            if (pointInside(ring[i][0], ring[i][1])) { intersects = true; break; }
          }
          if (intersects) break;
        }
      }
      if (intersects) result.push(iso3);
    }
    return result;
  }

  _toMultiPolygonCoords(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'Polygon') return [geometry.coordinates];
    if (geometry.type === 'MultiPolygon') return geometry.coordinates.slice();
    return [];
  }

  _setCountryGeometry(iso3, newGeometry) {
    const country = this.countries.get(iso3);
    const feature = this.boundaries.get(iso3);
    if (!country || !feature) return;
    this._geometryOverrides.add(iso3);
    feature.geometry = newGeometry;
    country.geometry = newGeometry;
    country.centroid = this._computeCentroid(newGeometry);
    const label = this.labels.get(iso3);
    if (label) {
      label.x = country.centroid.x;
      label.y = country.centroid.y;
    }
  }

  /**
   * Реально вырезает нарисованную область (в мировых px) из страны sourceIso3
   * и присоединяет её к геометрии recipientIso3.
   */
  transferPolygonArea(sourceIso3, recipientIso3, worldPolygon) {
    if (!sourceIso3 || !recipientIso3 || sourceIso3 === recipientIso3) return false;
    const source = this.countries.get(sourceIso3);
    const recipient = this.countries.get(recipientIso3);
    if (!source || !recipient || !Array.isArray(worldPolygon) || worldPolygon.length < 3) return false;

    const lonMin = this.map.lonMin;
    const lonSpan = this.map.lonMax - this.map.lonMin;
    const latMax = this.map.latMax;
    const latSpan = this.map.latMax - this.map.latMin;

    const clipRing = worldPolygon.map((pt) => [
      lonMin + (pt.x / this.map.width) * lonSpan,
      latMax - (pt.y / this.map.height) * latSpan,
    ]);

    const { insidePolygons, outsidePolygons } = splitGeometryByPolygon(source.geometry, clipRing);
    if (!insidePolygons.length) return false;

    this._setCountryGeometry(sourceIso3, {
      type: 'MultiPolygon',
      coordinates: outsidePolygons,
    });

    const recipientCoords = this._toMultiPolygonCoords(recipient.geometry);
    this._setCountryGeometry(recipientIso3, {
      type: 'MultiPolygon',
      coordinates: [...recipientCoords, ...insidePolygons],
    });

    this._invalidatePathCache();
    return true;
  }

  /**
   * Полностью объединяет геометрию страны sourceIso3 с recipientIso3.
   */
  mergeCountryInto(sourceIso3, recipientIso3) {
    if (!sourceIso3 || !recipientIso3 || sourceIso3 === recipientIso3) return false;
    const source = this.countries.get(sourceIso3);
    const recipient = this.countries.get(recipientIso3);
    if (!source || !recipient) return false;

    const srcCoords = this._toMultiPolygonCoords(source.geometry);
    if (!srcCoords.length) return false;

    const dstCoords = this._toMultiPolygonCoords(recipient.geometry);
    this._setCountryGeometry(recipientIso3, {
      type: 'MultiPolygon',
      coordinates: [...dstCoords, ...srcCoords],
    });
    this._setCountryGeometry(sourceIso3, {
      type: 'MultiPolygon',
      coordinates: [],
    });
    source.owner = recipientIso3;
    this._invalidatePathCache();
    return true;
  }

  resetGeometries() {
    this._geometryOverrides.clear();
    for (const [iso3, raw] of this.originalGeometries) {
      try {
        this._setCountryGeometry(iso3, JSON.parse(raw));
      } catch {}
    }
    this._geometryOverrides.clear();
    this._invalidatePathCache();
  }

  exportGeometries() {
    const changed = {};
    for (const [iso3, country] of this.countries) {
      const orig = this.originalGeometries.get(iso3);
      const cur = JSON.stringify(country.geometry);
      if (orig && cur !== orig) {
        changed[iso3] = country.geometry;
      }
    }
    return changed;
  }

  importGeometries(saved) {
    this.resetGeometries();
    if (!saved || typeof saved !== 'object') return;
    for (const [iso3, geom] of Object.entries(saved)) {
      if (geom && (geom.type === 'Polygon' || geom.type === 'MultiPolygon')) {
        this._setCountryGeometry(iso3, geom);
      }
    }
    this._invalidatePathCache();
  }

  drawTerritorialClaims(ctx, claims = []) {
    if (!this.ready || !claims.length) return;
    const map = this.map;
    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(map.zoom, map.zoom);
    ctx.translate(-map.camera.x, -map.camera.y);
    const halfW = ctx.canvas.width / (2 * map.zoom);
    const halfH = ctx.canvas.height / (2 * map.zoom);
    const view = {
      left: map.camera.x - halfW,
      right: map.camera.x + halfW,
      top: map.camera.y - halfH,
      bottom: map.camera.y + halfH,
    };
    if (!this.claimPathCache) this.claimPathCache = new Map();
    for (const claim of claims) {
      if (!claim.polygon || claim.polygon.length < 3) continue;
      let cached = this.claimPathCache.get(claim.id);
      if (!cached || cached.polygon !== claim.polygon) {
        const fillPath = new Path2D();
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        fillPath.moveTo(claim.polygon[0].x, claim.polygon[0].y);
        for (let i = 0; i < claim.polygon.length; i++) {
          const point = claim.polygon[i];
          minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
          maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
          if (i > 0) fillPath.lineTo(point.x, point.y);
        }
        fillPath.closePath();
        cached = { path: fillPath, polygon: claim.polygon, minX, minY, maxX, maxY };
        this.claimPathCache.set(claim.id, cached);
      }
      if (cached.maxX < view.left || cached.minX > view.right
        || cached.maxY < view.top || cached.minY > view.bottom) continue;
      const country = this.countries.get(claim.countryIso3);
      if (!country) continue;
      const countryPath = this._getOrCreatePath(claim.countryIso3);
      if (!countryPath) continue;
      ctx.save();
      ctx.clip(countryPath);
      // Clear the former owner's tint inside the claim, then apply the same
      // opacity used for the new owner's country fill.
      ctx.save();
      ctx.clip(cached.path);
      if (this.mapMode !== 'physical') {
        // draw() expects screen coordinates and installs its own world transform.
        // Reset the existing world transform first; the clip stays fixed on canvas.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.map.draw(ctx);
        ctx.restore();
        ctx.fillStyle = this._hexToRgba(this._getFillColorForOwner(claim.owner), this._computeFillOpacity(map.zoom));
        ctx.fill(cached.path);
      } else {
        ctx.restore();
      }
      // Граница переданного участка становится частью новой границы владельца.
      ctx.strokeStyle = this.style.borderColor;
      ctx.lineWidth = this.style.borderWidth / map.zoom;
      ctx.stroke(cached.path);
      ctx.restore();
    }
    ctx.restore();
  }

  // === Отрисовка ===

  draw(ctx) {
    if (!this.ready || !this.map.ready || this.countries.size === 0) return;

    const map = this.map;
    const zoom = map.zoom;
    if (zoom >= 0.65) this._ensureDetailGeometries();
    const halfW = ctx.canvas.width / (2 * zoom);
    const halfH = ctx.canvas.height / (2 * zoom);
    const view = {
      minX: map.camera.x - halfW,
      maxX: map.camera.x + halfW,
      minY: map.camera.y - halfH,
      maxY: map.camera.y + halfH,
    };

    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-map.camera.x, -map.camera.y);

    // Рисуем все страны
    for (const [iso3, country] of this.countries) {
      const bounds = this._getCountryBBox(iso3, country);
      if (bounds && (bounds.maxX < view.minX || bounds.minX > view.maxX || bounds.maxY < view.minY || bounds.minY > view.maxY)) continue;
      this._drawCountry(ctx, country, zoom);
    }

    ctx.restore();
  }

  drawLabels(ctx, claims = []) {
    if (!this.ready || !this.map.ready || this.map.zoom >= this.style.labelMaxZoom) return;
    this._updateClaimAdjustedLabels(claims);
    const map = this.map;
    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(map.zoom, map.zoom);
    ctx.translate(-map.camera.x, -map.camera.y);
    const halfW = ctx.canvas.width / (2 * map.zoom);
    const halfH = ctx.canvas.height / (2 * map.zoom);
    const view = { left: map.camera.x - halfW, right: map.camera.x + halfW, top: map.camera.y - halfH, bottom: map.camera.y + halfH };
    ctx.beginPath();
    ctx.rect(view.left, view.top, view.right - view.left, view.bottom - view.top);
    ctx.clip();
    this._drawLabels(ctx, map.zoom);
    ctx.restore();
  }

  _updateClaimAdjustedLabels(claims) {
    const signature = claims.map((claim) => `${claim.id}:${claim.countryIso3}:${claim.owner}:${claim.polygon?.length || 0}`).join('|');
    if (signature === this._claimAdjustedLabelSignature) return;
    this._claimAdjustedLabelSignature = signature;
    if (!claims.length) {
      for (const [iso3, country] of this.countries) {
        const label = this.labels.get(iso3);
        if (label && country.centroid) { label.x = country.centroid.x; label.y = country.centroid.y; }
      }
      this._invalidatePathCache();
      return;
    }

    const affected = new Set();
    for (const claim of claims) {
      if (claim.owner !== claim.countryIso3) {
        affected.add(claim.countryIso3);
        affected.add(claim.owner);
      }
    }
    const centers = new Map([...affected].map((iso3) => [iso3, { x: 0, y: 0, n: 0 }]));
    const addPoint = (iso3, x, y) => {
      const center = centers.get(iso3);
      if (center) { center.x += x; center.y += y; center.n++; }
    };
    const resolution = 64;
    for (const iso3 of affected) {
      const country = this.countries.get(iso3);
      if (!country?.geometry) continue;
      const rings = this._getPolygons(country.geometry);
      if (!rings.length) continue;
      const box = this._getCountryBBox(iso3, country);
      if (!box) continue;
      for (let iy = 0; iy < resolution; iy++) for (let ix = 0; ix < resolution; ix++) {
        const x = box.minX + (ix + 0.5) / resolution * (box.maxX - box.minX);
        const y = box.minY + (iy + 0.5) / resolution * (box.maxY - box.minY);
        if (!rings.some((ring) => this._pointInPolygon(x, y, ring))) continue;
        let owner = iso3;
        for (let i = claims.length - 1; i >= 0; i--) {
          const claim = claims[i];
          if (claim.countryIso3 === iso3 && this._pointInClaim(claim, x, y)) { owner = claim.owner; break; }
        }
        addPoint(owner, x, y);
      }
    }
    // Add samples from transferred polygons to recipients, even when they lie
    // outside the recipient's original geometry.
    const sampledClaims = new Set();
    for (const claim of claims) {
      if (!centers.has(claim.owner) || !claim.polygon?.length) continue;
      const claimKey = `${claim.owner}:${claim.polygon.map((p) => `${p.x},${p.y}`).join(';')}`;
      if (sampledClaims.has(claimKey)) continue;
      sampledClaims.add(claimKey);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const point of claim.polygon) {
        minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
        minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
      }
      for (let iy = 0; iy < resolution; iy++) for (let ix = 0; ix < resolution; ix++) {
        const x = minX + (ix + 0.5) / resolution * (maxX - minX);
        const y = minY + (iy + 0.5) / resolution * (maxY - minY);
        if (this._pointInClaim(claim, x, y)) addPoint(claim.owner, x, y);
      }
    }
    for (const [iso3, center] of centers) {
      if (!center.n) continue;
      const label = this.labels.get(iso3);
      if (label) { label.x = center.x / center.n; label.y = center.y / center.n; }
    }
  }

  _drawCountry(ctx, country, zoom) {
    const path = this._getOrCreatePath(country.iso3);
    if (!path) return;

    const isHovered = this.hoveredCountry === country.iso3;
    const isSelected = this.selectedCountry === country.iso3;

    // Единый аккуратный цвет границ для всех стран
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = this.style.borderWidth / zoom;

    if (this.mapMode !== 'physical') {
      // Цвет страны (политический или из активного режима карты)
      const countryColor = this._getFillColorForOwner(country.owner || country.iso3);
      // Заливка зависит от зума: 70% при малом, плавно до 20% при приближении
      ctx.fillStyle = countryColor;
      ctx.globalAlpha = this._computeFillOpacity(zoom);
      ctx.fill(path);
      ctx.globalAlpha = 1;
    }

    if (isHovered || isSelected) {
      ctx.fillStyle = isSelected ? 'rgba(255, 255, 255, 0.045)' : 'rgba(255, 255, 255, 0.025)';
      ctx.fill(path);
    }
  }

  // Прозрачность заливки стран в зависимости от зума:
  // zoom <= 0.7 -> 60%, 0.7..1.2 -> плавно к 30%, zoom >= 1.2 -> 30%
  _computeFillOpacity(zoom) {
    const start = this.style.fillFadeStartZoom; // 0.7
    const end = this.style.fillFadeEndZoom;      // 1.2
    const low = this.style.fillOpacityLow;       // 0.50
    const high = this.style.fillOpacityHigh;     // 0.30
    if (zoom <= start) return low;
    if (zoom >= end) return high;
    const t = (zoom - start) / (end - start);
    return low + (high - low) * t;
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
    
    // Вычисляем прозрачность и размытие в зависимости от зума
    // zoom < 0.5 (50%) - полностью видимые
    // 0.5 <= zoom < 0.6 - плавное затухание и размытие
    // zoom >= 0.6 - не рисуются (проверка выше)
    let labelOpacity = 1;
    let labelBlur = 0;
    
    const blurStart = this.style.labelBlurStartZoom; // 0.5
    const blurEnd = this.style.labelMaxZoom;          // 0.6
    
    if (zoom >= blurStart) {
      const progress = Math.min(1, (zoom - blurStart) / (blurEnd - blurStart));
      labelOpacity = 1 - progress * progress;
      labelBlur = progress * 8; // максимум 8px размытия
    }
    
    // Параметры масштабирования шрифта по площади (логарифмический)
    const baseSize = this.style.labelFontBaseSize;
    const maxSize = this.style.labelFontMaxSize;
    const minSize = this.style.labelFontMinSize;
    const areaSmall = this.style.labelAreaRefSmall;
    const areaLarge = this.style.labelAreaRefLarge;
    const logSmall = Math.log10(areaSmall);
    const logLarge = Math.log10(areaLarge);
    const logRange = logLarge - logSmall;
    const fontFamily = '"Unbounded", "Georgia", "Times New Roman", serif';

    // 1) Собираем кандидатов на подпись
    const candidates = [];
    for (const [iso3, label] of this.labels) {
      const country = this.countries.get(iso3);
      if (!country) continue;
      const halfW = ctx.canvas.width / (2 * zoom);
      const halfH = ctx.canvas.height / (2 * zoom);
      const camera = this.map.camera;
      if (label.x < camera.x - halfW || label.x > camera.x + halfW || label.y < camera.y - halfH || label.y > camera.y + halfH) continue;

      const path = this._getOrCreatePath(iso3);
      if (!path) continue;

      // Фильтр: слишком маленькие на экране при низком зуме
      const bbox = this._getCountryBBox(iso3, country);
      let screenWidth = Infinity, screenHeight = Infinity;
      if (bbox) {
        screenWidth = (bbox.maxX - bbox.minX) * zoom;
        screenHeight = (bbox.maxY - bbox.minY) * zoom;
        if (Math.max(screenWidth, screenHeight) < 60) continue;
      }

      // Фильтр по реальной площади
      const areaKm2 = this._getCountryAreaKm2(iso3);
      if (areaKm2 < this.style.labelMinArea) continue;

      // Размер шрифта по площади (лог-шкала)
      let fontSize;
      if (areaKm2 <= areaSmall) {
        fontSize = minSize;
      } else if (areaKm2 >= areaLarge) {
        fontSize = maxSize;
      } else {
        const logArea = Math.log10(areaKm2);
        const t = (logArea - logSmall) / logRange;
        fontSize = baseSize + t * (maxSize - baseSize);
      }

      // Ограничиваем размер экранным размером страны
      if (bbox) {
        const maxFontByScreen = Math.min(screenWidth, screenHeight) * 0.6;
        if (fontSize * zoom > maxFontByScreen) {
          fontSize = maxFontByScreen / zoom;
        }
      }

      candidates.push({ label, fontSize, areaKm2 });
    }

    // 2) Крупные страны получают приоритет (чтобы мелкие уступали им место)
    candidates.sort((a, b) => b.fontSize - a.fontSize || b.areaKm2 - a.areaKm2);

    // 3) Размещаем подписи без наложений
    ctx.fillStyle = this.style.labelColor;
    ctx.globalAlpha = labelOpacity;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const placed = [];           // прямоугольники уже размещённых подписей (мировые координаты)
    const pad = 3 / zoom;        // отступ между подписями (~3 экранных px)

    for (const c of candidates) {
      ctx.font = `${c.fontSize}px ${fontFamily}`;
      const textWidth = ctx.measureText(c.label.name).width;
      const textHeight = c.fontSize;

      const x0 = c.label.x - textWidth / 2 - pad;
      const x1 = c.label.x + textWidth / 2 + pad;
      const y0 = c.label.y - textHeight / 2 - pad;
      const y1 = c.label.y + textHeight / 2 + pad;

      // Проверка пересечения с уже размещёнными подписями
      let overlaps = false;
      for (const r of placed) {
        if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue; // пропускаем подпись, чтобы не наложить

      placed.push({ x0, x1, y0, y1 });

      // Тень для читаемости + размытие при зуме > 50%
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = (2 + labelBlur) / zoom;
      ctx.shadowOffsetX = 1 / zoom;
      ctx.shadowOffsetY = 1 / zoom;
      ctx.fillText(c.label.name, c.label.x, c.label.y);
      ctx.restore();
    }
    
    ctx.globalAlpha = 1; // Сбрасываем прозрачность
  }

  // Кэш площадей стран
  _areaCache = new Map();

  _getCountryAreaKm2(iso3) {
    if (this._areaCache.has(iso3)) return this._areaCache.get(iso3);
    
    const country = this.countries.get(iso3);
    if (!country || !country.geometry) return 0;
    
    // Считаем площадь через shoelace formula в deg^2, потом переводим в km^2
    const coords = this._getAllCoordinates(country.geometry);
    if (coords.length < 3) return 0;
    
    let areaDeg2 = 0;
    for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
      areaDeg2 += coords[j][0] * coords[i][1] - coords[i][0] * coords[j][1];
    }
    areaDeg2 = Math.abs(areaDeg2) / 2;
    
    // Перевод deg^2 в km^2 (приближенно, для широты центроида)
    const centroidLat = country.centroid ? this.map.latToY(country.centroid.y) : 0;
    // Ищем реальную широту через центроид
    const centerLat = country.centroid ? (this.map.latMax - (country.centroid.y / this.map.height) * (this.map.latMax - this.map.latMin)) : 0;
    const kmPerLat = 110.9;
    const kmPerLon = 111.32 * Math.cos(centerLat * Math.PI / 180);
    
    const areaKm2 = areaDeg2 * kmPerLat * kmPerLon;
    this._areaCache.set(iso3, areaKm2);
    return areaKm2;
  }

  _getPathBBox(path) {
    // Path2D не даёт доступ к координатам — не используется
    return null;
  }

  // Кэш bounding box стран (в мировых пикселях)
  _bboxCache = new Map();

  _getCountryBBox(iso3, country) {
    if (this._bboxCache.has(iso3)) return this._bboxCache.get(iso3);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const polys = this._getPolygons(country.geometry); // спроецированные кольца
    for (const ring of polys) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const bbox = (minX === Infinity) ? null : { minX, minY, maxX, maxY };
    this._bboxCache.set(iso3, bbox);
    return bbox;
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
      { iso3: 'RUS', name: 'Russia', coords: [[30, 70], [180, 70], [180, 40], [30, 40], [30, 70]] },
      { iso3: 'USA', name: 'United States', coords: [[-130, 50], [-60, 50], [-60, 25], [-130, 25], [-130, 50]] },
      { iso3: 'CHN', name: 'China', coords: [[75, 55], [135, 55], [135, 18], [75, 18], [75, 55]] },
      { iso3: 'CAN', name: 'Canada', coords: [[-140, 83], [-50, 83], [-50, 42], [-140, 42], [-140, 83]] },
      { iso3: 'BRA', name: 'Brazil', coords: [[-75, 6], [-35, 6], [-35, -34], [-75, -34], [-75, 6]] },
      { iso3: 'AUS', name: 'Australia', coords: [[112, -10], [154, -10], [154, -44], [112, -44], [112, -10]] },
      { iso3: 'IND', name: 'India', coords: [[68, 37], [98, 37], [98, 7], [68, 7], [68, 37]] },
      // Somaliland (unrecognized state)
      { iso3: 'SML', name: 'Somaliland', coords: [[48.94, 9.45], [48.49, 8.84], [47.79, 8.00], [46.95, 8.00], [43.68, 9.18], [43.30, 9.54], [42.93, 10.02], [42.56, 10.57], [42.78, 10.93], [43.15, 11.46], [43.47, 11.28], [43.67, 10.86], [44.12, 10.45], [44.61, 10.44], [45.56, 10.70], [46.65, 10.82], [47.53, 11.13], [48.02, 11.19], [48.38, 11.38], [48.95, 11.41], [48.94, 11.39], [48.94, 10.98], [48.94, 9.97], [48.94, 9.45]] },
      // Western Sahara (disputed territory)
      { iso3: 'ESH', name: 'Western Sahara', coords: [[-8.79, 27.12], [-8.82, 27.66], [-8.67, 27.66], [-8.67, 27.59], [-8.68, 27.40], [-8.69, 25.88], [-11.97, 25.93], [-11.94, 23.37], [-12.87, 23.28], [-13.12, 22.77], [-12.93, 21.33], [-16.85, 21.33], [-17.06, 21.00], [-17.02, 21.42], [-17.00, 21.42], [-14.75, 21.50], [-14.63, 21.86], [-14.22, 22.31], [-13.89, 23.69], [-12.50, 24.77], [-12.03, 26.03], [-11.72, 26.10], [-11.39, 26.88], [-10.55, 26.99], [-10.19, 26.86], [-9.74, 26.86], [-9.41, 27.09], [-8.79, 27.12]] },
      // Northern Cyprus (unrecognized state)
      { iso3: 'CYN', name: 'Northern Cyprus', coords: [[32.73, 35.14], [32.80, 35.15], [32.95, 35.39], [33.67, 35.37], [34.58, 35.67], [33.90, 35.25], [33.97, 35.06], [33.87, 35.09], [33.68, 35.02], [33.53, 35.04], [33.48, 35.00], [33.46, 35.10], [33.38, 35.16], [33.19, 35.17], [32.92, 35.09], [32.73, 35.14]] },
      // Palestine / Gaza Strip (narrow slanted strip, controlled by West Bank)
      { iso3: 'GAZA', name: 'Palestine', owner: 'PSE', coords: [[34.255, 31.235], [34.286, 31.227], [34.320, 31.270], [34.390, 31.350], [34.460, 31.430], [34.525, 31.510], [34.550, 31.560], [34.490, 31.590], [34.450, 31.550], [34.395, 31.480], [34.340, 31.400], [34.295, 31.320], [34.265, 31.255], [34.255, 31.235]] },
      // Federal Republic of Yugoslavia: Serbia and Montenegro in 2000 (Kosovo was part of Serbia)
      { iso3: 'YUG', name: 'Yugoslavia', coords: [[18.43, 41.85], [19.37, 41.88], [18.88, 42.28], [18.45, 42.48], [18.71, 43.20], [19.22, 43.52], [19.60, 44.04], [19.12, 44.42], [19.39, 45.24], [18.83, 45.91], [20.22, 46.13], [20.87, 45.42], [22.99, 43.21], [22.60, 42.90], [22.38, 42.32], [21.58, 42.25], [20.07, 42.59], [19.80, 42.50], [19.30, 42.20], [19.16, 41.96], [18.43, 41.85]] },
      // South Sudan
      { iso3: 'SSD', name: 'South Sudan', coords: [[33.96, 9.46], [33.97, 8.68], [33.83, 8.38], [33.29, 8.35], [32.95, 7.78], [33.57, 7.71], [34.08, 7.23], [34.25, 6.83], [34.71, 6.59], [35.30, 5.51], [34.62, 4.85], [34.01, 4.25], [33.39, 3.79], [32.69, 3.79], [31.88, 3.56], [31.25, 3.78], [30.83, 3.51], [29.95, 4.17], [29.72, 4.60], [29.16, 4.39], [28.70, 4.46], [28.43, 4.29], [27.98, 4.41], [27.37, 5.23], [27.21, 5.55], [26.47, 5.95], [26.21, 6.55], [25.80, 6.98], [25.12, 7.50], [25.11, 7.83], [24.57, 8.23], [23.89, 8.62], [24.19, 8.73], [24.54, 8.92], [24.79, 9.81], [25.07, 10.27], [25.79, 10.41], [25.96, 10.14], [26.48, 9.55], [26.75, 9.47], [27.11, 9.64], [27.83, 9.60], [27.97, 9.40], [28.97, 9.40], [29.00, 9.60], [29.52, 9.79], [29.62, 10.08], [30.00, 10.29], [30.84, 9.71], [31.35, 9.81], [31.85, 10.53], [32.40, 11.08], [32.31, 11.68], [32.07, 11.97], [32.67, 12.02], [32.74, 12.25], [33.21, 12.18], [33.09, 11.44], [33.21, 10.72], [33.72, 10.33], [33.84, 9.98], [33.82, 9.48], [33.96, 9.46]] },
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
