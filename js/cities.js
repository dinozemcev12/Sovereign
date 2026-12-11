/**
 * Cities Layer — отрисовка населённых пунктов (городов) поверх карты.
 * Проекция: equirectangular (x: 0..width = -180..+180°, y: 0..height = +90..-90°)
 */
export class CitiesLayer {
  constructor(map, canvas, ctx, options = {}) {
    this.map = map;
    this.canvas = canvas;
    this.ctx = ctx;
    this.cities = new Map();      // id -> CityData
    this.labels = new Map();      // id -> {x, y, name, nameRu, pop}
    this.ready = false;
    this.currentLang = options.language || 'en';

    // Стиль отрисовки
    this.style = {
      // Радиус точки города в зависимости от населения (в мировых пикселях)
      minRadius: options.minRadius || 1.0,       // Уменьшили для обычных городов
      maxRadius: options.maxRadius || 6,         // Уменьшили макс. размер
      // Население для min/max радиуса
      popMin: options.popMin || 50000,
      popMax: options.popMax || 10000000,
      // Цвета
      cityColor: options.cityColor || '#ffffff',
      cityStrokeColor: options.cityStrokeColor || '#000000',
      cityStrokeWidth: options.cityStrokeWidth || 0.5,
      capitalColor: options.capitalColor || '#ffd700',      // Золотой для столиц
      capitalStrokeColor: options.capitalStrokeColor || '#000000',
      capitalStrokeWidth: options.capitalStrokeWidth || 1,
      // Размер звезды для столиц (в мировых пикселях)
      capitalStarRadius: options.capitalStarRadius || 5,
      // Подписи - показываем больше городов
      labelColor: options.labelColor || '#ffffff',
      labelFont: options.labelFont || '14px "Unbounded", "Georgia", "Times New Roman", serif',
      labelMinZoom: options.labelMinZoom || 0.3,     // Показывать подписи от 30% зума
      labelMaxZoom: options.labelMaxZoom || 1.5,     // Полностью видны от 150%
      labelFadeStartZoom: options.labelFadeStartZoom || 0.2, // Начинать появляться от 20%
      labelMinPop: options.labelMinPop || 100000,    // Минимум населения для подписи (снизили с 500k до 100k)
      labelOffsetY: options.labelOffsetY || -8,      // Смещение подписи вверх
      // Зумы для отрисовки точек
      dotMinZoom: options.dotMinZoom || 0.09,        // Точки видны с минимального зума
      dotMaxZoom: options.dotMaxZoom || 3,
      showLabels: options.showLabels !== false,
      showDots: options.showDots !== false,
      ...options.style
    };

    this._loadData(options.dataUrl || 'data/cities.geojson');
  }

  async _loadData(url) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const geojson = await response.json();
      this._processGeoJSON(geojson);
      this.ready = true;
      if (typeof this.onReady === 'function') this.onReady();
    } catch (e) {
      console.error('Ошибка загрузки данных городов:', e);
      this.ready = true;
      if (typeof this.onReady === 'function') this.onReady();
    }
  }

  _processGeoJSON(geojson) {
    this.cities.clear();
    this.labels.clear();

    if (geojson.type === 'FeatureCollection') {
      for (const feature of geojson.features) {
        this._addCity(feature);
      }
    } else if (geojson.type === 'Feature') {
      this._addCity(geojson);
    }
    console.log(`Загружено городов: ${this.cities.size}`);
  }

  _addCity(feature) {
    const props = feature.properties || {};
    const geometry = feature.geometry;
    
    if (!geometry || geometry.type !== 'Point') return;
    
    const coords = geometry.coordinates;
    const lon = coords[0];
    const lat = coords[1];
    
    // Проецируем в мировые координаты
    const x = this.map.lonToX(lon);
    const y = this.map.latToY(lat);
    
    const sourceCountry = props.adm0_a3 || '';
    const country = ['SRB', 'MNE', 'CS-KM'].includes(sourceCountry) ? 'YUG' : sourceCountry;
    const id = `${sourceCountry || 'UNK'}_${props.name || 'unknown'}_${lon}_${lat}`;
    
    const name = props.name || props.name_en || 'Unknown';
    const nameRu = props.name_ru || name;
    const popMax = props.pop_max || props.pop_min || 0;
    const isCapital = (props.adm0cap === 1 || props.featurecla === 'Admin-0 capital') && sourceCountry !== 'MNE' && sourceCountry !== 'CS-KM';
    const isAdminCapital = props.featurecla === 'Admin-1 capital';
    const scalerank = props.scalerank || 99;

    this.cities.set(id, {
      id,
      name,
      nameRu,
      x,
      y,
      lon,
      lat,
      population: popMax,
      country,
      countryIso3: country,
      countryName: country === 'YUG' ? 'Yugoslavia' : (props.adm0name || ''),
      region: props.adm1name || '',
      isCapital,
      wasCapital: isCapital,
      isAdminCapital,
      scalerank,
      featurecla: props.featurecla || '',
      worldcity: props.worldcity || 0,
      megacity: props.megacity || 0
    });

    // Подпись с обоими языками
    this.labels.set(id, { 
      x, y, 
      name, 
      nameRu,
      population: popMax,
      isCapital
    });
  }

  // Установка языка для подписей
  setLanguage(lang) {
    this.currentLang = lang;
    for (const [id, label] of this.labels) {
      const city = this.cities.get(id);
      if (city) {
        label.name = (lang === 'ru' && city.nameRu) ? city.nameRu : city.name;
        label.nameRu = city.nameRu;
      }
    }
  }

  // Снимает статус столицы у городов аннексированных или отрезанных территорий
  syncCapitals(countriesLayer) {
    if (!this.ready || !countriesLayer?.ready) return;
    for (const city of this.cities.values()) {
      if (!city.wasCapital) continue;
      const orig = countriesLayer.countries.get(city.country);
      const stillCapital = Boolean(
        orig &&
        orig.owner === city.country &&
        countriesLayer._pointInCountry(orig, city.x, city.y)
      );
      city.isCapital = stillCapital;
      const label = this.labels.get(city.id);
      if (label) label.isCapital = stillCapital;
    }
  }

  // Вычисление радиуса точки по населению (логарифмическая шкала)
  _getCityRadius(population, zoom) {
    const { minRadius, maxRadius, popMin, popMax } = this.style;
    
    if (population <= popMin) return minRadius / zoom;
    if (population >= popMax) return maxRadius / zoom;
    
    // Логарифмическая интерполяция
    const logPop = Math.log10(population);
    const logMin = Math.log10(popMin);
    const logMax = Math.log10(popMax);
    const t = (logPop - logMin) / (logMax - logMin);
    
    const radius = minRadius + t * (maxRadius - minRadius);
    return radius / zoom;
  }

  // Отрисовка
  draw(ctx) {
    if (!this.ready || !this.map.ready || this.cities.size === 0) return;

    const map = this.map;
    const zoom = map.zoom;

    // Проверяем, нужно ли рисовать точки на этом зуме
    if (zoom < this.style.dotMinZoom || zoom > this.style.dotMaxZoom) return;
    if (!this.style.showDots) return;

    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-map.camera.x, -map.camera.y);

    // Собираем города для отрисовки (фильтруем по экрану и зуму)
    const screenW = ctx.canvas.width / zoom;
    const screenH = ctx.canvas.height / zoom;
    const left = map.camera.x - screenW / 2;
    const top = map.camera.y - screenH / 2;
    const right = map.camera.x + screenW / 2;
    const bottom = map.camera.y + screenH / 2;

    const visibleCities = [];
    for (const [id, city] of this.cities) {
      // Проверка видимости на экране
      if (city.x < left || city.x > right || city.y < top || city.y > bottom) continue;
      
      // Фильтр по зуму: на дальнем зуме только столицы, потом по мере приближения появляются крупные города
      if (!this._isCityVisibleAtZoom(city, zoom)) continue;
      
      visibleCities.push(city);
    }

    // Сортируем: столицы и крупные города рисуем поверх
    visibleCities.sort((a, b) => {
      // Сначала не-столицы, потом столицы (столицы поверх)
      if (a.isCapital !== b.isCapital) return a.isCapital ? 1 : -1;
      // Потом по населению (крупнее поверх)
      return (a.population || 0) - (b.population || 0);
    });

    // Рисуем точки городов
    for (const city of visibleCities) {
      this._drawCityDot(ctx, city, zoom);
    }

    // Подписи (показывать при зуме > labelMinZoom)
    if (this.style.showLabels && zoom >= this.style.labelMinZoom) {
      this._drawLabels(ctx, zoom);
    }

    ctx.restore();
  }

  // Определяет, должен ли город быть виден на данном зуме
  _isCityVisibleAtZoom(city, zoom) {
    const pop = city.population || 0;
    const isCapital = city.isCapital;
    
    // Столицы всегда видны (на любом зуме, где рисуются точки)
    if (isCapital) return true;
    
    // Пороги населения для разных уровней зума
    // zoom ~0.09-0.2: только столицы (уже отфильтрованы выше)
    // zoom ~0.2-0.4: города > 5 млн
    // zoom ~0.4-0.6: города > 1 млн
    // zoom ~0.6-0.9: города > 500 тыс
    // zoom ~0.9-1.3: города > 100 тыс
    // zoom > 1.3: города > 50 тыс
    
    if (zoom < 0.25) return false; // Только столицы
    if (zoom < 0.4) return pop >= 5000000;
    if (zoom < 0.6) return pop >= 1000000;
    if (zoom < 0.9) return pop >= 500000;
    if (zoom < 1.3) return pop >= 100000;
    return pop >= 50000; // Близкий зум - все города >= 50к
  }

  // Определяет, должна ли подпись города быть видна на данном зуме
  // Подписи появляются позже точек (на более близком зуме)
  _isLabelVisibleAtZoom(city, zoom) {
    const pop = city.population || 0;
    const isCapital = city.isCapital;
    
    // Столицы подписываются раньше
    if (isCapital) {
      return zoom >= 0.15; // Столицы подписываются с очень раннего зума
    }
    
    // Подписи для обычных городов появляются позже точек
    if (zoom < 0.35) return false; // На дальнем зуме только столицы
    if (zoom < 0.5) return pop >= 5000000;    // Мегаполисы
    if (zoom < 0.7) return pop >= 1000000;    // Крупные города > 1 млн
    if (zoom < 1.0) return pop >= 500000;     // Города > 500 тыс
    if (zoom < 1.5) return pop >= 100000;     // Города > 100 тыс
    return pop >= 50000;                      // Остальные
  }

  _drawCityDot(ctx, city, zoom) {
    const radius = this._getCityRadius(city.population, zoom);
    if (radius < 0.5) return; // Слишком маленько

    const isCapital = city.isCapital;

    if (isCapital) {
      // Рисуем звезду для столиц
      this._drawStar(ctx, city.x, city.y, this.style.capitalStarRadius / zoom);
      ctx.fillStyle = this.style.capitalColor;
      ctx.strokeStyle = this.style.capitalStrokeColor;
      ctx.lineWidth = this.style.capitalStrokeWidth / zoom;
    } else {
      // Обычные города — круги
      ctx.beginPath();
      ctx.arc(city.x, city.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = this.style.cityColor;
      ctx.strokeStyle = this.style.cityStrokeColor;
      ctx.lineWidth = this.style.cityStrokeWidth / zoom;
      ctx.fill();
      ctx.stroke();
    }

    // Для столиц делаем fill и stroke после отрисовки звезды
    if (isCapital) {
      ctx.fill();
      ctx.stroke();
    }

    // Для очень крупных городов (мегаполисы) можно добавить кольцо
    if (city.megacity || city.worldcity || city.population > 5000000) {
      ctx.beginPath();
      const outerRadius = isCapital ? this.style.capitalStarRadius / zoom : radius + 1.5 / zoom;
      ctx.arc(city.x, city.y, outerRadius, 0, Math.PI * 2);
      ctx.strokeStyle = isCapital ? this.style.capitalColor : this.style.cityColor;
      ctx.lineWidth = 1 / zoom;
      ctx.globalAlpha = 0.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // Отрисовка 5-конечной звезды
  _drawStar(ctx, cx, cy, radius) {
    const spikes = 5;
    const step = Math.PI / spikes;
    const outerRadius = radius;
    const innerRadius = radius * 0.4; // Внутренний радиус для острых лучей

    ctx.beginPath();
    ctx.moveTo(cx, cy - outerRadius); // Верхняя точка
    
    for (let i = 0; i < spikes; i++) {
      // Внешняя точка луча
      const outerAngle = -Math.PI / 2 + i * 2 * step;
      const outerX = cx + Math.cos(outerAngle) * outerRadius;
      const outerY = cy + Math.sin(outerAngle) * outerRadius;
      
      // Внутренняя точка между лучами
      const innerAngle = -Math.PI / 2 + (i + 0.5) * 2 * step;
      const innerX = cx + Math.cos(innerAngle) * innerRadius;
      const innerY = cy + Math.sin(innerAngle) * innerRadius;
      
      ctx.lineTo(outerX, outerY);
      ctx.lineTo(innerX, innerY);
    }
    
    ctx.closePath();
  }

  _drawLabels(ctx, zoom) {
    if (!this.style.showLabels) return;

    // Вычисляем прозрачность подписей в зависимости от зума
    let labelOpacity = 1;
    const fadeStart = this.style.labelFadeStartZoom;
    const minZoom = this.style.labelMinZoom;
    
    if (zoom < minZoom) {
      const progress = Math.max(0, (zoom - fadeStart) / (minZoom - fadeStart));
      labelOpacity = progress * progress; // плавное появление
    }
    if (labelOpacity <= 0) return;

    const screenW = ctx.canvas.width / zoom;
    const screenH = ctx.canvas.height / zoom;
    const left = this.map.camera.x - screenW / 2;
    const top = this.map.camera.y - screenH / 2;
    const right = this.map.camera.x + screenW / 2;
    const bottom = this.map.camera.y + screenH / 2;

    // Кандидаты для подписей
    const candidates = [];
    for (const [id, label] of this.labels) {
      const city = this.cities.get(id);
      if (!city) continue;

      // Фильтр по зуму (те же пороги, что и для точек, но подписи появляются позже)
      if (!this._isLabelVisibleAtZoom(city, zoom)) continue;

      // Проверка видимости на экране
      if (label.x < left || label.x > right || label.y < top || label.y > bottom) continue;

      // Размер шрифта зависит от населения и зума
      let fontSize = 14;
      if (city.population > 5000000) fontSize = 18;
      else if (city.population > 1000000) fontSize = 16;
      else if (city.population > 500000) fontSize = 14;
      else fontSize = 12;

      // Столицы крупнее
      if (city.isCapital) fontSize += 2;

      candidates.push({ label, fontSize, city, population: city.population });
    }

    // Сортируем: столицы и крупные города получают приоритет
    candidates.sort((a, b) => {
      if (a.city.isCapital !== b.city.isCapital) return a.city.isCapital ? -1 : 1;
      return b.population - a.population;
    });

    ctx.fillStyle = this.style.labelColor;
    ctx.globalAlpha = labelOpacity;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';

    // Spatial hash keeps collision checks local. Comparing every label with
    // every previously placed label becomes quadratic in dense regions.
    const placed = new Map();
    const cellSize = 256;
    const pad = 4 / zoom;

    for (const c of candidates) {
      ctx.font = `${c.fontSize}px ${this.style.labelFont.replace(/^\d+px/, '').trim()}`;
      // Извлекаем семейство шрифта
      const fontFamily = this.style.labelFont.replace(/^\d+px\s+/, '');
      ctx.font = `${c.fontSize}px ${fontFamily}`;
      
      const displayName = (this.currentLang === 'ru' && c.label.nameRu) ? c.label.nameRu : c.label.name;
      const textWidth = ctx.measureText(displayName).width;
      const textHeight = c.fontSize;

      const x0 = c.label.x - textWidth / 2 - pad;
      const x1 = c.label.x + textWidth / 2 + pad;
      const y0 = c.label.y + this.style.labelOffsetY / zoom - textHeight - pad;
      const y1 = c.label.y + this.style.labelOffsetY / zoom + pad;

      // Проверка пересечения с уже размещёнными подписями
      let overlaps = false;
      const minCellX = Math.floor(x0 / cellSize);
      const maxCellX = Math.floor(x1 / cellSize);
      const minCellY = Math.floor(y0 / cellSize);
      const maxCellY = Math.floor(y1 / cellSize);
      const nearby = new Set();
      for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
          for (const r of placed.get(`${cellX},${cellY}`) || []) nearby.add(r);
        }
      }
      for (const r of nearby) {
        if (x0 < r.x1 && x1 > r.x0 && y0 < r.y1 && y1 > r.y0) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;

      const rect = { x0, x1, y0, y1 };
      for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
          const key = `${cellX},${cellY}`;
          let bucket = placed.get(key);
          if (!bucket) placed.set(key, bucket = []);
          bucket.push(rect);
        }
      }

      // Тень для читаемости
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 2 / zoom;
      ctx.shadowOffsetX = 1 / zoom;
      ctx.shadowOffsetY = 1 / zoom;
      ctx.fillText(displayName, c.label.x, c.label.y + this.style.labelOffsetY / zoom);
      ctx.restore();
    }

    ctx.globalAlpha = 1;
  }

  // Получить город под курсором (для ховера/тултипа)
  getCityAt(screenX, screenY) {
    if (!this.ready || !this.map.ready) return null;

    const map = this.map;
    const worldX = (screenX - this.canvas.width / 2) / map.zoom + map.camera.x;
    const worldY = (screenY - this.canvas.height / 2) / map.zoom + map.camera.y;

    // Ищем ближайший город в радиусе ~10 мировых пикселей
    let closest = null;
    let minDist = 10; // порог в мировых пикселях

    for (const [id, city] of this.cities) {
      const dx = city.x - worldX;
      const dy = city.y - worldY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < minDist) {
        minDist = dist;
        closest = city;
      }
    }

    return closest;
  }

  getCity(id) {
    return this.cities.get(id);
  }

  getAllCities() {
    return Array.from(this.cities.values());
  }

  getCitiesByCountry(countryCode) {
    const result = [];
    for (const [id, city] of this.cities) {
      if (city.country === countryCode) {
        result.push(city);
      }
    }
    return result.sort((a, b) => (b.population || 0) - (a.population || 0));
  }
}
