/**
 * Оперативная армия и система приказов на карте (вдохновлено Tuman: Command).
 *
 * Подразделения (бригады) существуют в мировых координатах карты, получают
 * приказы (марш, атака, оборона, отступление) — в том числе на паузе —
 * ведут бои, захватывают города и снабжаются от своих городов.
 */

import { drawTerrain, getTerrainAt } from './terrain.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const UNIT_TYPES = {
  infantry: {
    id: 'infantry',
    nameRu: 'Пехотная бригада',
    nameEn: 'Infantry Brigade',
    shortRu: 'Пех.',
    shortEn: 'Inf.',
    manpowerCost: 12,
    treasuryCost: 15_000_000,
    upkeepPerDay: 25_000,
    speed: 18,
    supplyUse: 1,
    attack: 1.0,
    defense: 1.35,
    range: 26,
  },
  mechanized: {
    id: 'mechanized',
    nameRu: 'Мех. бригада',
    nameEn: 'Mech. Brigade',
    shortRu: 'Мех.',
    shortEn: 'Mech.',
    manpowerCost: 16,
    treasuryCost: 32_000_000,
    upkeepPerDay: 65_000,
    speed: 32,
    supplyUse: 1.75,
    attack: 1.45,
    defense: 1.1,
    range: 28,
  },
  artillery: {
    id: 'artillery',
    nameRu: 'Арт. бригада',
    nameEn: 'Artillery Brigade',
    shortRu: 'Арт.',
    shortEn: 'Art.',
    manpowerCost: 10,
    treasuryCost: 28_000_000,
    upkeepPerDay: 55_000,
    speed: 14,
    supplyUse: 1.5,
    attack: 1.6,
    defense: 0.75,
    range: 56,
  },
};

const CELL_SIZE = 24;
const OCC_CELL = 10;
const COMBAT_CELL_SIZE = 64;
export const FORTIFICATION_COST = 30_000_000;
export const SUPPLY_DEPOT_COST = 12_000_000;
const SUPPLY_LINE_COST_PER_100 = 250_000;
const FORTIFICATION_DEFENSE_BONUS = 0.25;

export class ArmyManager {
  constructor(map, countries, cities, warfare, getCountryState) {
    this.map = map;
    this.countries = countries;
    this.cities = cities;
    this.warfare = warfare;
    this.getCountryState = getCountryState;

    this.units = [];
    this.selectedIds = new Set();
    this.activeBattles = [];
    this.groupPlans = [];
    this.commandDraft = null;
    this.fortifications = [];
    this.supplyDepots = [];
    this.supplyLines = [];
    this.nextSupplyDepotId = 1;
    this.nextSupplyLineId = 1;
    this.mapMode = 'political';
    this._supplyRouteCache = new Map();
    this._operationalSupplyLineIds = new Map();
    this.nextFortificationId = 1;
    this.nextId = 1;
    this.cityControl = new Map(); // cityId -> ownerIso3
    this.occupiedCells = new Map(); // "gx,gy" -> { owner, targetIso3 }
    this._occPathCache = new Map(); // "targetIso3:owner" -> Path2D
    this._occDirty = true;
    this._occupationUpdateTimer = 0;
    this._landCache = new Map(); // "gx,gy" -> boolean
    this._landCountryCache = new Map(); // "gx,gy" -> country ISO for path access checks
    this._fogCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this._visionSprite = this._createVisionSprite();
    this._playerCitiesCache = { iso3: null, cities: [], version: -1 };
    this._citySpatialIndex = null;
    this._citySpatialCellSize = 128;
    this._cityControlVersion = 0;
    this._lastDrawTime = performance.now();
    this._aiCooldown = new Map(); // iso3 -> hours until next recruit
    this.onNotify = null;
  }

  reset() {
    this.units = [];
    this.selectedIds.clear();
    this.activeBattles = [];
    this.groupPlans = [];
    this.commandDraft = null;
    this.fortifications = [];
    this.supplyDepots = [];
    this.supplyLines = [];
    this.nextSupplyDepotId = 1;
    this.nextSupplyLineId = 1;
    this._supplyRouteCache.clear();
    this._operationalSupplyLineIds.clear();
    this.nextFortificationId = 1;
    this.nextId = 1;
    this.cityControl.clear();
    this._cityControlVersion++;
    this._playerCitiesCache = { iso3: null, cities: [], version: -1 };
    this._citySpatialIndex = null;
    this.occupiedCells.clear();
    this._occPathCache.clear();
    this._occDirty = true;
    this._aiCooldown.clear();
  }

  getCityOwner(city) {
    if (!city) return null;
    if (this.cityControl.has(city.id)) return this.cityControl.get(city.id);
    const country = this.countries.countries.get(city.country);
    return country?.owner || city.country;
  }

  buildSupplyDepot(ownerIso3, x, y, motorization = 0) {
    const country = this._countryAtWorld(x, y);
    if (!country || (country.owner || country.iso3) !== ownerIso3) return { ok: false, reason: 'not-own-territory' };
    if (this.supplyDepots.some((depot) => Math.hypot(depot.x - x, depot.y - y) < 90)) return { ok: false, reason: 'too-close' };
    const state = this.getCountryState(ownerIso3);
    const motorizationLevel = clamp(Math.floor(Number(motorization) || 0), 0, 2);
    const cost = SUPPLY_DEPOT_COST + motorizationLevel * 8_000_000;
    if (!state || state.treasury < cost) return { ok: false, reason: 'no-treasury', cost };
    state.treasury -= cost;
    const depot = { id: `sd${this.nextSupplyDepotId++}`, owner: ownerIso3, x, y,
      stock: 140, maxStock: 240, motorization: motorizationLevel, routeCapacity: 0 };
    this.supplyDepots.push(depot);
    this._supplyRouteCache.clear();
    return { ok: true, depot, cost };
  }

  _getSupplyNode(ownerIso3, id) {
    if (String(id).startsWith('city:')) {
      const city = this.cities?.cities.get(String(id).slice(5));
      return city && this.getCityOwner(city) === ownerIso3
        ? { id, owner: ownerIso3, x: city.x, y: city.y, city } : null;
    }
    const depot = this.supplyDepots.find((item) => item.id === id && item.owner === ownerIso3);
    if (!depot) return null;
    const country = this._countryAtWorld(depot.x, depot.y);
    return country && (country.owner || country.iso3) === ownerIso3 ? depot : null;
  }

  _isSupplyLineOperational(ownerIso3, line) {
    const from = this._getSupplyNode(ownerIso3, line.fromId);
    const to = this._getSupplyNode(ownerIso3, line.toId);
    if (!from || !to) return false;
    const distance = Math.hypot(from.x - to.x, from.y - to.y);
    const samples = Math.ceil(distance / 160);
    for (let step = 1; step < samples; step++) {
      const t = step / samples;
      const country = this._countryAtWorld(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
      if (!country || (country.owner || country.iso3) !== ownerIso3) return false;
    }
    return true;
  }

  getSupplyNodeAt(ownerIso3, x, y, radius = 180) {
    let best = null;
    let bestDistance = radius;
    for (const city of this._getPlayerCitiesFast(ownerIso3)) {
      const distance = Math.hypot(city.x - x, city.y - y);
      if (distance < bestDistance) { best = { id: `city:${city.id}`, x: city.x, y: city.y }; bestDistance = distance; }
    }
    for (const depot of this.supplyDepots) {
      if (depot.owner !== ownerIso3) continue;
      const distance = Math.hypot(depot.x - x, depot.y - y);
      if (distance < bestDistance && this._getSupplyNode(ownerIso3, depot.id)) { best = depot; bestDistance = distance; }
    }
    return best;
  }

  createSupplyLine(ownerIso3, fromId, toId, level = 1) {
    if (!fromId || !toId || fromId === toId) return { ok: false, reason: 'invalid-endpoints' };
    const from = this._getSupplyNode(ownerIso3, fromId);
    const to = this._getSupplyNode(ownerIso3, toId);
    if (!from || !to) return { ok: false, reason: 'invalid-endpoints' };
    const distance = Math.hypot(from.x - to.x, from.y - to.y);
    if (distance > 3200) return { ok: false, reason: 'too-far' };
    const samples = Math.ceil(distance / 80);
    for (let step = 1; step < samples; step++) {
      const t = step / samples;
      const country = this._countryAtWorld(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
      if (!country || (country.owner || country.iso3) !== ownerIso3) return { ok: false, reason: 'blocked-route' };
    }
    const exists = this.supplyLines.some((line) => line.owner === ownerIso3 &&
      ((line.fromId === fromId && line.toId === toId) || (line.fromId === toId && line.toId === fromId)));
    if (exists) return { ok: false, reason: 'already-connected' };
    const railLevel = clamp(Math.floor(Number(level) || 1), 1, 3);
    const cost = Math.ceil(distance / 100) * SUPPLY_LINE_COST_PER_100 * railLevel;
    const state = this.getCountryState(ownerIso3);
    if (!state || state.treasury < cost) return { ok: false, reason: 'no-treasury', cost };
    state.treasury -= cost;
    const line = { id: `sl${this.nextSupplyLineId++}`, owner: ownerIso3, fromId, toId,
      level: railLevel, capacity: 30 * railLevel };
    this.supplyLines.push(line);
    this._supplyRouteCache.clear();
    return { ok: true, line, cost };
  }

  _getDepotRoutes(ownerIso3) {
    if (this._supplyRouteCache.has(ownerIso3)) return this._supplyRouteCache.get(ownerIso3);
    const graph = new Map();
    const operationalLineIds = new Set();
    const addEdge = (from, to, distance, capacity) => {
      if (!graph.has(from)) graph.set(from, []);
      graph.get(from).push({ to, distance, capacity });
    };
    for (const line of this.supplyLines) {
      if (line.owner !== ownerIso3 || !this._isSupplyLineOperational(ownerIso3, line)) continue;
      operationalLineIds.add(line.id);
      const from = this._getSupplyNode(ownerIso3, line.fromId);
      const to = this._getSupplyNode(ownerIso3, line.toId);
      if (!from || !to) continue;
      const distance = Math.hypot(from.x - to.x, from.y - to.y);
      const baseCapacity = Number.isFinite(line.capacity) ? line.capacity : 30 * clamp(line.level || 1, 1, 3);
      const samples = Math.max(1, Math.ceil(distance / 160));
      let terrainCapacity = 1;
      for (let sample = 0; sample <= samples; sample++) {
        const t = sample / samples;
        terrainCapacity = Math.min(terrainCapacity,
          getTerrainAt(this.map, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t).supply);
      }
      const capacity = baseCapacity * terrainCapacity;
      addEdge(line.fromId, line.toId, distance, capacity);
      addEdge(line.toId, line.fromId, distance, capacity);
    }

    const routes = new Map();
    const queue = [];
    for (const city of this._getPlayerCitiesFast(ownerIso3)) {
      const id = `city:${city.id}`;
      if (!graph.has(id)) continue;
      const cityCapacity = clamp(20 + Math.log10((city.population || 0) / 50_000 + 1) * 25, 20, 80);
      routes.set(id, { distance: 0, capacity: cityCapacity });
      queue.push({ id, distance: 0, capacity: cityCapacity });
    }
    while (queue.length) {
      queue.sort((a, b) => a.distance - b.distance);
      const current = queue.shift();
      const known = routes.get(current.id);
      if (!known || current.distance !== known.distance || current.capacity !== known.capacity) continue;
      for (const edge of graph.get(current.id) || []) {
        const distance = current.distance + edge.distance;
        const capacity = Math.min(current.capacity, edge.capacity);
        const previous = routes.get(edge.to);
        if (previous && (distance > previous.distance || distance === previous.distance && capacity <= previous.capacity)) continue;
        routes.set(edge.to, { distance, capacity });
        queue.push({ id: edge.to, distance, capacity });
      }
    }
    const depotRoutes = new Map([...routes].filter(([id]) => !String(id).startsWith('city:')));
    this._operationalSupplyLineIds.set(ownerIso3, operationalLineIds);
    this._supplyRouteCache.set(ownerIso3, depotRoutes);
    return depotRoutes;
  }

  _getUnitSupplyDepot(unit) {
    const routes = this._getDepotRoutes(unit.owner);
    let best = null;
    let bestDistance = Infinity;
    for (const depot of this.supplyDepots) {
      const route = routes.get(depot.id);
      if (depot.owner !== unit.owner || !route || depot.stock <= 0) continue;
      const distance = Math.hypot(depot.x - unit.x, depot.y - unit.y);
      const radius = 280 + clamp(depot.motorization || 0, 0, 2) * 150;
      if (distance <= radius && distance < bestDistance) {
        best = { depot, route, distance, radius };
        bestDistance = distance;
      }
    }
    return best;
  }

  _tickSupplyNetwork() {
    const owners = new Set(this.supplyDepots.map((depot) => depot.owner));
    for (const owner of owners) {
      const routes = this._getDepotRoutes(owner);
      for (const depot of this.supplyDepots) {
        if (depot.owner !== owner) continue;
        const route = routes.get(depot.id);
        depot.routeCapacity = route?.capacity || 0;
        if (!route) continue;
        const distanceFactor = 1 / (1 + route.distance / 4500);
        const delivery = Math.min(route.capacity, 80) * distanceFactor;
        depot.stock = Math.min(depot.maxStock || 240, (depot.stock || 0) + delivery);
      }
    }
  }

  _getCitySupplyTarget(unit) {
    const nearestCity = this._getNearestFriendlyCity(unit, 260);
    return nearestCity
      ? (nearestCity.dist < 130 ? 65 : nearestCity.dist < 260 ? 35 : 0)
      : 0;
  }

  _getDepotSupplyTarget(source) {
    if (!source) return 0;
    const stockRatio = clamp(source.depot.stock / (source.depot.maxStock || 240), 0, 1);
    const routeFactor = clamp(0.65 + source.route.capacity / 200, 0.72, 1.05);
    const distanceFactor = 0.55 + 0.45 * (1 - source.distance / source.radius);
    return Math.round((25 + stockRatio * 75) * routeFactor * distanceFactor);
  }

  getUnitSupplyTarget(unit) {
    return Math.max(this._getCitySupplyTarget(unit), this._getDepotSupplyTarget(this._getUnitSupplyDepot(unit)));
  }

  getLogisticsSupplyRatio(ownerIso3, targetIso3) {
    const routes = this._getDepotRoutes(ownerIso3);
    if (!routes.size) return null;
    const target = this.countries.countries.get(targetIso3);
    if (!target?.centroid) return null;
    let bestSupply = -1;
    for (const depot of this.supplyDepots) {
      const route = routes.get(depot.id);
      if (depot.owner !== ownerIso3 || !route) continue;
      const distance = Math.hypot(depot.x - target.centroid.x, depot.y - target.centroid.y);
      const supply = clamp(depot.stock / (depot.maxStock || 240), 0, 1)
        * clamp(route.capacity / 90, 0.25, 1) * clamp(1 - distance / 4200, 0.15, 1);
      bestSupply = Math.max(bestSupply, supply);
    }
    return bestSupply >= 0 ? bestSupply : null;
  }

  invalidateSupplyNetwork() {
    this._supplyRouteCache.clear();
    this._operationalSupplyLineIds.clear();
  }

  _drawSupplyNetwork(ctx, ownerIso3) {
    if (!ownerIso3) return;
    const routes = this._getDepotRoutes(ownerIso3);
    const resolve = (id) => {
      if (String(id).startsWith('city:')) {
        const city = this.cities?.cities.get(String(id).slice(5));
        return city && this.getCityOwner(city) === ownerIso3 ? city : null;
      }
      return this._getSupplyNode(ownerIso3, id);
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const line of this.supplyLines) {
      if (line.owner !== ownerIso3) continue;
      const from = resolve(line.fromId), to = resolve(line.toId);
      if (!from || !to) continue;
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y);
      const level = clamp(line.level || 1, 1, 3);
      const active = this._operationalSupplyLineIds.get(ownerIso3)?.has(line.id) &&
        (String(line.fromId).startsWith('city:') || String(line.toId).startsWith('city:')
          || routes.has(line.fromId) || routes.has(line.toId));
      ctx.strokeStyle = active ? `rgba(56, 189, 248, ${0.55 + level * 0.12})` : 'rgba(248, 113, 113, 0.7)';
      ctx.lineWidth = (1.5 + level) / this.map.zoom;
      ctx.setLineDash([12 / this.map.zoom, (4 + (3 - level) * 3) / this.map.zoom]); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const depot of this.supplyDepots) {
      if (depot.owner !== ownerIso3) continue;
      const radius = 280 + clamp(depot.motorization || 0, 0, 2) * 150;
      const route = routes.get(depot.id);
      const stockRatio = clamp((depot.stock || 0) / (depot.maxStock || 240), 0, 1);
      ctx.beginPath(); ctx.arc(depot.x, depot.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = route ? `rgba(34, 197, 94, ${0.035 + stockRatio * 0.07})` : 'rgba(248, 113, 113, 0.035)';
      ctx.fill();
      ctx.beginPath(); ctx.arc(depot.x, depot.y, 8 / this.map.zoom, 0, Math.PI * 2);
      ctx.fillStyle = !route ? '#ef4444' : stockRatio > 0.4 ? '#fbbf24' : '#ef4444';
      ctx.strokeStyle = '#fff7ed'; ctx.lineWidth = 2 / this.map.zoom;
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#422006'; ctx.font = `${10 / this.map.zoom}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('С', depot.x, depot.y);
      ctx.fillStyle = '#f8fafc'; ctx.font = `600 ${9 / this.map.zoom}px sans-serif`;
      ctx.textBaseline = 'top'; ctx.fillText(`${Math.round(depot.stock || 0)}/${depot.maxStock || 240}`, depot.x, depot.y + 11 / this.map.zoom);
    }
    ctx.restore();
  }

  getCountryCities(iso3) {
    const result = [];
    if (!this.cities?.ready) return result;
    for (const city of this.cities.cities.values()) {
      if (this.getCityOwner(city) === iso3) result.push(city);
    }
    result.sort((a, b) => (b.isCapital ? 1 : 0) - (a.isCapital ? 1 : 0) || (b.population || 0) - (a.population || 0));
    return result;
  }

  _getSpawnPoint(iso3, preferredCityId = null) {
    const ownedCities = this.getCountryCities(iso3);
    let city = preferredCityId ? ownedCities.find((c) => c.id === preferredCityId) : null;
    if (!city) city = ownedCities[0] || null;
    if (city) {
      const sameSpotCount = this.units.filter((u) => Math.hypot(u.x - city.x, u.y - city.y) < 35).length;
      const angle = sameSpotCount * 1.15;
      const radius = sameSpotCount === 0 ? 0 : 12 + Math.min(sameSpotCount, 6) * 4;
      return {
        x: city.x + Math.cos(angle) * radius,
        y: city.y + Math.sin(angle) * radius,
        city,
      };
    }
    const label = this.countries.labels.get(iso3);
    if (label) return { x: label.x, y: label.y, city: null };
    return null;
  }

  recruitUnit(iso3, type = 'infantry', preferredCityId = null) {
    const spec = UNIT_TYPES[type] || UNIT_TYPES.infantry;
    const state = this.getCountryState(iso3);
    if (!state) return { ok: false, reason: 'no-country' };
    if (state.manpower < spec.manpowerCost) return { ok: false, reason: 'low-manpower' };
    if (state.treasury < spec.treasuryCost) return { ok: false, reason: 'low-treasury' };

    const spawn = this._getSpawnPoint(iso3, preferredCityId);
    if (!spawn) return { ok: false, reason: 'no-spawn' };

    state.manpower = Math.max(0, state.manpower - spec.manpowerCost);
    state.treasury = Math.max(0, state.treasury - spec.treasuryCost);

    const ownCount = this.units.filter((u) => u.owner === iso3).length + 1;
    const unit = {
      id: `u${this.nextId++}`,
      owner: iso3,
      type: spec.id,
      name: `${ownCount}-я ${spec.shortRu}`,
      x: spawn.x,
      y: spawn.y,
      renderX: spawn.x,
      renderY: spawn.y,
      men: spec.manpowerCost,
      maxMen: spec.manpowerCost,
      organization: 100,
      experience: 0,
      supply: 100,
      entrench: 0,
      order: 'hold',
      target: null,
      inCombat: false,
    };
    this.units.push(unit);
    return { ok: true, unit };
  }

  seedStartingArmies(seed = 1) {
    this.reset();
    if (!this.countries?.ready) return;

    const hashStr = (str) => {
      let h = (seed >>> 0) || 1;
      for (let i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 2654435761);
      }
      return h >>> 0;
    };

    const nextRand = (s) => {
      let a = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a >>> 0];
    };

    const typePool = ['infantry', 'infantry', 'mechanized', 'artillery'];

    for (const iso3 of this.countries.countries.keys()) {
      const state = this.getCountryState(iso3);
      const cities = this.getCountryCities(iso3);
      let rngState = hashStr(iso3);
      let r1;
      [r1, rngState] = nextRand(rngState);

      const cityFactor = Math.min(3, Math.floor(cities.length / 4));
      const mpFactor = state && state.manpower > 85 ? 1 : 0;
      const count = clamp(1 + cityFactor + mpFactor + (r1 > 0.6 ? 1 : 0), 1, 6);

      for (let i = 0; i < count; i++) {
        let rType;
        [rType, rngState] = nextRand(rngState);
        const typeKey = i === 0 ? 'infantry' : typePool[Math.floor(rType * typePool.length) % typePool.length];
        const spec = UNIT_TYPES[typeKey] || UNIT_TYPES.infantry;
        const preferredCity = cities.length ? cities[i % cities.length].id : null;
        const spawn = this._getSpawnPoint(iso3, preferredCity);
        if (!spawn) continue;

        this.units.push({
          id: `u${this.nextId++}`,
          owner: iso3,
          type: spec.id,
          name: `${i + 1}-я ${spec.shortRu}`,
          x: spawn.x,
          y: spawn.y,
          renderX: spawn.x,
          renderY: spawn.y,
          men: spec.manpowerCost,
          maxMen: spec.manpowerCost,
          organization: 100,
          experience: 0,
          supply: 100,
          entrench: 20,
          order: 'hold',
          target: null,
          waypoints: null,
          inCombat: false,
        });
      }
    }
  }

  getUnitAtScreen(screenX, screenY, canvas, ownerFilter = null) {
    const worldX = (screenX - canvas.width / 2) / this.map.zoom + this.map.camera.x;
    const worldY = (screenY - canvas.height / 2) / this.map.zoom + this.map.camera.y;
    const hitRadius = 18 / Math.max(this.map.zoom, 0.08);
    let best = null;
    let bestDist = hitRadius;
    for (const unit of this.units) {
      if (ownerFilter && unit.owner !== ownerFilter) continue;
      const ux = unit.renderX ?? unit.x;
      const uy = unit.renderY ?? unit.y;
      const dist = Math.hypot(ux - worldX, uy - worldY);
      if (dist <= bestDist) {
        bestDist = dist;
        best = unit;
      }
    }
    return best;
  }

  getEnemyUnitAtScreen(screenX, screenY, canvas, playerIso3) {
    const worldX = (screenX - canvas.width / 2) / this.map.zoom + this.map.camera.x;
    const worldY = (screenY - canvas.height / 2) / this.map.zoom + this.map.camera.y;
    const hitRadius = 20 / Math.max(this.map.zoom, 0.08);
    let best = null;
    let bestDist = hitRadius;
    for (const unit of this.units) {
      if (unit.owner === playerIso3 || !this.areAtWar(playerIso3, unit.owner)) continue;
      if (!this.isPointVisibleToPlayer(unit.x, unit.y, playerIso3)) continue;
      const ux = unit.renderX ?? unit.x;
      const uy = unit.renderY ?? unit.y;
      const dist = Math.hypot(ux - worldX, uy - worldY);
      if (dist <= bestDist) {
        bestDist = dist;
        best = unit;
      }
    }
    return best;
  }

  selectUnit(unitId, additive = false) {
    if (!additive) this.selectedIds.clear();
    if (unitId) this.selectedIds.add(unitId);
  }

  clearSelection() {
    this.selectedIds.clear();
  }

  selectInWorldRect(x1, y1, x2, y2, playerIso3) {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    this.selectedIds.clear();
    for (const unit of this.units) {
      if (unit.owner !== playerIso3) continue;
      if (unit.x >= minX && unit.x <= maxX && unit.y >= minY && unit.y <= maxY) {
        this.selectedIds.add(unit.id);
      }
    }
    return this.selectedIds.size;
  }

  getSelectedUnits(playerIso3 = null) {
    return this.units.filter((u) => this.selectedIds.has(u.id) && (!playerIso3 || u.owner === playerIso3));
  }

  areAtWar(a, b) {
    if (!a || !b || a === b) return false;
    return Boolean(this.warfare.getWar(a, b));
  }

  issueOrderToSelected(order, target = null, playerIso3 = null) {
    const selected = this.getSelectedUnits(playerIso3);
    if (!selected.length) return { ok: false, reason: 'none-selected' };

    const count = selected.length;
    let ordered = 0;
    let blocked = 0;

    selected.forEach((unit, idx) => {
      if (order === 'hold') {
        unit.order = 'hold';
        unit.target = null;
        unit.waypoints = null;
        ordered++;
        return;
      }
      if (order === 'retreat') {
        const cities = this.getCountryCities(unit.owner);
        const nearest = cities.reduce((best, city) => {
          const d = Math.hypot(city.x - unit.x, city.y - unit.y);
          return !best || d < best.d ? { city, d } : best;
        }, null);
        if (nearest) {
          const path = this._computePath(unit.x, unit.y, nearest.city.x, nearest.city.y, unit.owner);
          if (path) {
            unit.order = 'retreat';
            unit.target = { x: nearest.city.x, y: nearest.city.y };
            unit.waypoints = path;
            unit.entrench = 0;
            ordered++;
            return;
          }
        }
        unit.order = 'hold';
        unit.target = null;
        unit.waypoints = null;
        blocked++;
        return;
      }
      if (target) {
        let destX = target.x;
        let destY = target.y;
        if (!target.targetUnitId) {
          const spread = target.groupTarget ? 0 : count > 1 ? 14 : 0;
          const angle = (idx / count) * Math.PI * 2;
          const sx = clamp(target.x + Math.cos(angle) * spread, 0, this.map.width);
          const sy = clamp(target.y + Math.sin(angle) * spread, 0, this.map.height);
          if (this._isLandWorld(sx, sy)) {
            destX = sx;
            destY = sy;
          }
        }
        const path = this._computePath(unit.x, unit.y, destX, destY, unit.owner);
        if (!path) {
          blocked++;
          return;
        }
        unit.order = order;
        unit.entrench = 0;
        unit.target = target.targetUnitId
          ? { x: destX, y: destY, targetUnitId: target.targetUnitId }
          : { x: destX, y: destY };
        unit.waypoints = path;
        ordered++;
      }
    });
    if (ordered) {
      const unitIds = new Set(selected.map((unit) => unit.id));
      this.groupPlans = this.groupPlans.filter((plan) => !plan.unitIds?.some((id) => unitIds.has(id)));
    }
    return { ok: ordered > 0, ordered, blocked, reason: blocked > 0 && ordered === 0 ? 'water-blocked' : null };
  }

  _setGroupPlan(plan) {
    const unitIds = new Set(plan.unitIds || []);
    this.groupPlans = this.groupPlans.filter((existing) => !existing.unitIds?.some((id) => unitIds.has(id)));
    this.groupPlans.push(plan);
  }

  orderGroupDefend(rect, playerIso3) {
    const selected = this.getSelectedUnits(playerIso3);
    if (!selected.length) return { ok: false, reason: 'select-more' };
    const left = Math.min(rect.x1, rect.x2);
    const right = Math.max(rect.x1, rect.x2);
    const top = Math.min(rect.y1, rect.y2);
    const bottom = Math.max(rect.y1, rect.y2);
    const cols = Math.max(1, Math.ceil(Math.sqrt(selected.length * Math.max(right - left, 1) / Math.max(bottom - top, 1))));
    const rows = Math.ceil(selected.length / cols);
    let ordered = 0;
    selected.forEach((unit, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const target = {
        x: left + (right - left) * (col + 0.5) / cols,
        y: top + (bottom - top) * (row + 0.5) / rows,
      };
      const path = this._computePath(unit.x, unit.y, target.x, target.y, unit.owner);
      if (!path) return;
      unit.order = 'defend';
      unit.target = target;
      unit.waypoints = path;
      unit.entrench = 0;
      ordered++;
    });
    if (ordered) this._setGroupPlan({ type: 'defend', owner: playerIso3, unitIds: selected.map((u) => u.id), points: [
      { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom },
    ] });
    return { ok: ordered > 0, ordered, blocked: selected.length - ordered, reason: ordered ? null : 'water-blocked' };
  }

  orderGroupAttack(start, destination, playerIso3) {
    const selected = this.getSelectedUnits(playerIso3);
    if (!selected.length) return { ok: false, reason: 'select-more' };
    const targetCountry = this._countryAtWorld(destination.x, destination.y);
    const order = targetCountry && this.areAtWar(playerIso3, targetCountry.owner) ? 'attack' : 'move';
    const result = this.issueOrderToSelected(order, { ...destination, groupTarget: true }, playerIso3);
    if (!result.ok) return result;
    this._setGroupPlan({ type: 'attack', owner: playerIso3, unitIds: selected.map((u) => u.id), points: [start, destination] });
    return result;
  }

  orderGroupBorder(targetIso3, playerIso3) {
    const selected = this.getSelectedUnits(playerIso3);
    const target = this.countries.countries.get(targetIso3);
    if (!selected.length || !target?.geometry || (target.owner || target.iso3) === playerIso3) {
      return { ok: false, reason: 'invalid-target' };
    }
    const geometry = target.geometry;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    const candidates = [];
    const sampleSpacing = 24;
    const sideOffsets = [10, 16, 22, 28, 36, 44];

    // Take positions only where the target's border actually meets friendly land.
    // Stand off from the shared edge so a unit does not stop on an ambiguous map pixel.
    for (const polygon of polygons) {
      const ring = this.countries._projectCoords(polygon[0] || []);
      let distanceToNextSample = sampleSpacing / 2;
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1], b = ring[i];
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        while (length > 0 && distanceToNextSample <= length) {
          const t = distanceToNextSample / length;
          const x = a[0] + (b[0] - a[0]) * t;
          const y = a[1] + (b[1] - a[1]) * t;
          const nx = -(b[1] - a[1]) / length;
          const ny = (b[0] - a[0]) / length;
          let homePoint = null;
          for (const offset of sideOffsets) {
            for (const sign of [-1, 1]) {
              const ownX = x + nx * offset * sign;
              const ownY = y + ny * offset * sign;
              const otherX = x - nx * offset * sign;
              const otherY = y - ny * offset * sign;
              const ownCountry = this._countryAtWorld(ownX, ownY);
              const otherCountry = this._countryAtWorld(otherX, otherY);
              if (ownCountry?.owner !== playerIso3) continue;
              if (otherCountry?.iso3 !== targetIso3 && otherCountry?.owner !== target.owner) continue;

              // Prefer a deeper point on our side while staying inside thin border regions.
              let standOff = offset;
              for (const deeperOffset of [28, 24, 20, 16, 12]) {
                const px = x + nx * deeperOffset * sign;
                const py = y + ny * deeperOffset * sign;
                if (this._countryAtWorld(px, py)?.owner === playerIso3 && this._canUnitEnterWorld(playerIso3, px, py)) {
                  standOff = deeperOffset;
                  break;
                }
              }
              const px = x + nx * standOff * sign;
              const py = y + ny * standOff * sign;
              if (this._canUnitEnterWorld(playerIso3, px, py)) {
                homePoint = { x: px, y: py };
                break;
              }
            }
            if (homePoint) break;
          }
          if (homePoint && (!candidates.length || Math.hypot(candidates.at(-1).x - homePoint.x, candidates.at(-1).y - homePoint.y) >= sampleSpacing * 0.7)) {
            candidates.push(homePoint);
          }
          distanceToNextSample += sampleSpacing;
        }
        distanceToNextSample -= length;
      }
    }
    if (!candidates.length) return { ok: false, reason: 'no-border' };

    let ordered = 0;
    const assignedPoints = [];
    const slotCount = selected.length;
    const slots = Array.from({ length: slotCount }, (_, index) =>
      candidates[Math.floor((index + 0.5) * candidates.length / slotCount)]);
    const unassigned = new Set(selected);

    // Evenly spread the slots along the shared border, then match the nearest
    // available brigade to each slot to reduce unnecessary crossovers.
    for (const point of slots) {
      const rankedUnits = [...unassigned].sort((a, b) =>
        Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y));
      let unit = null;
      let path = null;
      for (const candidateUnit of rankedUnits) {
        const candidatePath = this._computePath(candidateUnit.x, candidateUnit.y, point.x, point.y, candidateUnit.owner);
        if (candidatePath) {
          unit = candidateUnit;
          path = candidatePath;
          break;
        }
      }
      if (!unit || !path) continue;
      unit.order = 'move';
      unit.target = { ...point, borderOrder: true };
      unit.waypoints = path;
      unit.entrench = 0;
      assignedPoints.push(point);
      unassigned.delete(unit);
      ordered++;
    }
    if (ordered) this._setGroupPlan({ type: 'border', owner: playerIso3, targetIso3, unitIds: selected.map((u) => u.id), points: assignedPoints });
    return { ok: ordered > 0, ordered, blocked: selected.length - ordered, reason: ordered ? null : 'no-border' };
  }

  constructFortification(rect, ownerIso3) {
    const state = this.getCountryState(ownerIso3);
    if (!state) return { ok: false, reason: 'invalid-owner' };
    if (state.treasury < FORTIFICATION_COST) return { ok: false, reason: 'no-treasury' };
    const bounds = {
      left: clamp(Math.min(rect.x1, rect.x2), 0, this.map.width),
      top: clamp(Math.min(rect.y1, rect.y2), 0, this.map.height),
      right: clamp(Math.max(rect.x1, rect.x2), 0, this.map.width),
      bottom: clamp(Math.max(rect.y1, rect.y2), 0, this.map.height),
    };
    if (bounds.right - bounds.left < 36 || bounds.bottom - bounds.top < 36) return { ok: false, reason: 'area-too-small' };

    let ownLand = 0;
    const samples = 25;
    for (let index = 0; index < samples; index++) {
      const col = index % 5;
      const row = Math.floor(index / 5);
      const x = bounds.left + (bounds.right - bounds.left) * (col + 0.5) / 5;
      const y = bounds.top + (bounds.bottom - bounds.top) * (row + 0.5) / 5;
      if (this._countryAtWorld(x, y)?.owner === ownerIso3) ownLand++;
    }
    if (ownLand < Math.ceil(samples * 0.6)) return { ok: false, reason: 'not-own-territory' };

    const overlaps = this.fortifications.some((fort) => fort.owner === ownerIso3 &&
      bounds.left < fort.bounds.right && bounds.right > fort.bounds.left &&
      bounds.top < fort.bounds.bottom && bounds.bottom > fort.bounds.top);
    if (overlaps) return { ok: false, reason: 'overlap' };

    state.treasury -= FORTIFICATION_COST;
    const fortification = {
      id: this.nextFortificationId++,
      owner: ownerIso3,
      bounds,
      level: 1,
      defenseBonus: FORTIFICATION_DEFENSE_BONUS,
    };
    this.fortifications.push(fortification);
    return { ok: true, fortification, cost: FORTIFICATION_COST };
  }

  disbandSelected(playerIso3) {
    const selected = this.getSelectedUnits(playerIso3);
    if (!selected.length) return 0;
    const state = this.getCountryState(playerIso3);
    let returned = 0;
    for (const unit of selected) {
      returned += Math.floor(unit.men * 0.8);
      this.selectedIds.delete(unit.id);
    }
    if (state) state.manpower += returned;
    const ids = new Set(selected.map((u) => u.id));
    this.groupPlans = this.groupPlans.filter((plan) => !plan.unitIds?.some((id) => ids.has(id)));
    this.units = this.units.filter((u) => !ids.has(u.id));
    return selected.length;
  }

  _findUnit(id) {
    return this.units.find((u) => u.id === id) || null;
  }

  _getCitySpatialIndex() {
    if (!this.cities?.ready) return null;
    if (this._citySpatialIndex) return this._citySpatialIndex;
    const index = new Map();
    const cellSize = this._citySpatialCellSize;
    for (const city of this.cities.cities.values()) {
      const key = `${Math.floor(city.x / cellSize)},${Math.floor(city.y / cellSize)}`;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(city);
    }
    this._citySpatialIndex = index;
    return index;
  }

  _getCitiesNear(x, y, radius) {
    const index = this._getCitySpatialIndex();
    if (!index) return [];
    const cellSize = this._citySpatialCellSize;
    const gx = Math.floor(x / cellSize);
    const gy = Math.floor(y / cellSize);
    const range = Math.ceil(radius / cellSize);
    const radiusSq = radius * radius;
    const result = [];
    for (let dx = -range; dx <= range; dx++) {
      for (let dy = -range; dy <= range; dy++) {
        for (const city of index.get(`${gx + dx},${gy + dy}`) || []) {
          const cx = city.x - x;
          const cy = city.y - y;
          if (cx * cx + cy * cy <= radiusSq) result.push(city);
        }
      }
    }
    return result;
  }

  _getNearestFriendlyCity(unit, maxDistance = Infinity) {
    if (Number.isFinite(maxDistance)) {
      let best = null;
      let bestDist = maxDistance;
      for (const city of this._getCitiesNear(unit.x, unit.y, maxDistance)) {
        if (this.getCityOwner(city) !== unit.owner) continue;
        const d = Math.hypot(city.x - unit.x, city.y - unit.y);
        if (d < bestDist) { bestDist = d; best = { city, dist: d }; }
      }
      return best;
    }
    let best = null;
    let bestDist = Infinity;
    const cities = this._getPlayerCitiesFast(unit.owner);
    for (let i = 0; i < cities.length; i++) {
      const city = cities[i];
      const d = Math.hypot(city.x - unit.x, city.y - unit.y);
      if (d < bestDist) {
        bestDist = d;
        best = { city, dist: d };
      }
    }
    return best;
  }

  updateFrame(hoursPerSecond = 1, isPaused = false) {
    const now = performance.now();
    const dt = Math.min((now - (this._lastDrawTime || now)) / 1000, 0.1);
    this._lastDrawTime = now;
    this.update(dt, hoursPerSecond, isPaused);
  }

  update(dt, hoursPerSecond = 1, isPaused = false) {
    if (isPaused || !dt || hoursPerSecond <= 0) return;
    const hoursDelta = Math.min(dt, 0.1) * hoursPerSecond;

    // Обновляем оккупацию чаще, чем раз в игровой час, чтобы граница
    // следовала за движущимися бригадами плавно.
    this._occupationUpdateTimer += Math.min(dt, 0.1);
    if (this._occupationUpdateTimer >= 0.25) {
      this._occupationUpdateTimer %= 0.25;
      this._processOccupation();
    }

    for (const unit of this.units) {
      const spec = UNIT_TYPES[unit.type] || UNIT_TYPES.infantry;
      unit.targetRepathCooldown = Math.max(0, (unit.targetRepathCooldown || 0) - Math.min(dt, 0.1));
      if (unit.order === 'hold' || !unit.target) continue;

      if (unit.target.targetUnitId) {
        const enemy = this._findUnit(unit.target.targetUnitId);
        if (!enemy) {
          unit.order = 'hold';
          unit.target = null;
          unit.waypoints = null;
          continue;
        }
        if (Math.hypot(enemy.x - unit.target.x, enemy.y - unit.target.y) > CELL_SIZE && unit.targetRepathCooldown <= 0) {
          const path = this._computePath(unit.x, unit.y, enemy.x, enemy.y, unit.owner);
          unit.targetRepathCooldown = 0.8;
          if (path) {
            unit.target.x = enemy.x;
            unit.target.y = enemy.y;
            unit.waypoints = path;
          }
        }
      }

      const activeWp = Array.isArray(unit.waypoints) && unit.waypoints.length ? unit.waypoints[0] : unit.target;
      const dx = activeWp.x - unit.x;
      const dy = activeWp.y - unit.y;
      const dist = Math.hypot(dx, dy);

      const isFinalWp = !Array.isArray(unit.waypoints) || unit.waypoints.length <= 1;
      const stopDist = isFinalWp && unit.order === 'attack' && unit.target.targetUnitId ? spec.range * 0.8 : 4;
      if (dist <= stopDist) {
        if (!isFinalWp) {
          unit.waypoints.shift();
        } else if (unit.order === 'move' || unit.order === 'retreat' || unit.order === 'defend') {
          unit.order = 'hold';
          unit.target = null;
          unit.waypoints = null;
        }
        continue;
      }

      const terrain = getTerrainAt(this.map, unit.x, unit.y);
      const step = spec.speed * terrain.speed * (0.35 + 0.65 * (unit.supply / 100)) * hoursDelta;
      const moveLen = Math.min(step, dist);
      const nextX = clamp(unit.x + (dx / dist) * moveLen, 0, this.map.width);
      const nextY = clamp(unit.y + (dy / dist) * moveLen, 0, this.map.height);

      // Упор на линии контакта: ближний бой останавливает прохождение сквозь врага
      if (unit.order !== 'retreat' && unit.type !== 'artillery' && unit.inCombat) {
        const blockedByEnemy = this.units.some((other) => {
          if (other.men <= 0 || !this.areAtWar(unit.owner, other.owner)) return false;
          const curD = Math.hypot(other.x - unit.x, other.y - unit.y);
          const nextD = Math.hypot(other.x - nextX, other.y - nextY);
          return curD <= 20 && nextD < curD;
        });
        if (blockedByEnemy) continue;
      }

      if (this._canUnitEnterWorld(unit.owner, nextX, nextY)) {
        unit.x = nextX;
        unit.y = nextY;
      } else if (this._canUnitEnterWorld(unit.owner, nextX, unit.y)) {
        unit.x = nextX;
      } else if (this._canUnitEnterWorld(unit.owner, unit.x, nextY)) {
        unit.y = nextY;
      } else {
        // Border positions sit close to narrow terrain edges. Rebuild the route
        // from the unit's current location instead of cancelling its order on
        // a single blocked movement step.
        if (unit.target?.borderOrder) {
          if (unit.targetRepathCooldown <= 0) {
            const path = this._computePath(unit.x, unit.y, unit.target.x, unit.target.y, unit.owner);
            unit.targetRepathCooldown = 0.75;
            if (path) unit.waypoints = path;
          }
          continue;
        }
        unit.order = 'hold';
        unit.target = null;
        unit.waypoints = null;
      }
      unit.renderX = unit.x;
      unit.renderY = unit.y;
    }
  }

  advanceHour() {
    this._supplyRouteCache.clear();
    this._tickSupplyNetwork();
    for (const unit of this.units) {
      unit.inCombat = false;
    }

    // 1. Базовый ИИ для воюющих стран (кроме игрока — игрок управляет сам)
    this._runWarAI();

    // 2. Окапывание для стоящих в обороне
    for (const unit of this.units) {
      if (unit.order === 'hold' || !unit.target) {
        unit.entrench = clamp(unit.entrench + 8, 0, 100);
      }
    }

    // 3. Бои между враждебными бригадами
    this.activeBattles = [];
    const casualties = new Map();
    const orgLoss = new Map();
    const pairs = [];
    const engagedCount = new Map();

    const combatGrid = new Map();
    for (let index = 0; index < this.units.length; index++) {
      const unit = this.units[index];
      if (unit.men <= 0) continue;
      const gx = Math.floor(unit.x / COMBAT_CELL_SIZE);
      const gy = Math.floor(unit.y / COMBAT_CELL_SIZE);
      const key = `${gx},${gy}`;
      if (!combatGrid.has(key)) combatGrid.set(key, []);
      combatGrid.get(key).push({ unit, index });
    }

    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.men <= 0) continue;
      const gx = Math.floor(a.x / COMBAT_CELL_SIZE);
      const gy = Math.floor(a.y / COMBAT_CELL_SIZE);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (const candidate of combatGrid.get(`${gx + ox},${gy + oy}`) || []) {
            if (candidate.index <= i) continue;
            const b = candidate.unit;
            if (!this.areAtWar(a.owner, b.owner)) continue;
            const specA = UNIT_TYPES[a.type] || UNIT_TYPES.infantry;
            const specB = UNIT_TYPES[b.type] || UNIT_TYPES.infantry;
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const engageRange = Math.max(specA.range, specB.range);
            if (dist > engageRange) continue;

            a.inCombat = true;
            b.inCombat = true;
            engagedCount.set(a.id, (engagedCount.get(a.id) || 0) + 1);
            engagedCount.set(b.id, (engagedCount.get(b.id) || 0) + 1);
            pairs.push({ a, b, specA, specB, dist });
          }
        }
      }
    }

    for (const { a, b, specA, specB, dist } of pairs) {
      const stateA = this.getCountryState(a.owner);
      const stateB = this.getCountryState(b.owner);
      const flankA = engagedCount.get(a.id) || 1;
      const flankB = engagedCount.get(b.id) || 1;

      const powerA = this._calcCombatPower(a, b, specA, stateA, dist <= specA.range, dist, flankA);
      const powerB = this._calcCombatPower(b, a, specB, stateB, dist <= specB.range, dist, flankB);

      const dmgToB = clamp((powerA / Math.max(1, powerB)) * 0.65, 0.15, 1.8);
      const dmgToA = clamp((powerB / Math.max(1, powerA)) * 0.65, 0.15, 1.8);

      casualties.set(b.id, (casualties.get(b.id) || 0) + dmgToB);
      casualties.set(a.id, (casualties.get(a.id) || 0) + dmgToA);
      orgLoss.set(b.id, (orgLoss.get(b.id) || 0) + dmgToB * 4.5);
      orgLoss.set(a.id, (orgLoss.get(a.id) || 0) + dmgToA * 4.5);

      a.experience = clamp(a.experience + 0.45, 0, 100);
      b.experience = clamp(b.experience + 0.45, 0, 100);

      this.activeBattles.push({
        ax: a.x, ay: a.y, bx: b.x, by: b.y,
        aOwner: a.owner, bOwner: b.owner,
        aType: a.type, bType: b.type,
        ratio: powerA / Math.max(0.1, powerA + powerB),
        startedAt: Date.now(),
      });
    }

    for (const unit of this.units) {
      if (casualties.has(unit.id)) {
        const encMult = unit.encircled ? 1.5 : 1;
        unit.men = Math.max(0, unit.men - casualties.get(unit.id) * encMult);
        unit.organization = clamp(unit.organization - orgLoss.get(unit.id) * encMult, 0, 100);
        if (unit.organization < 15 && unit.men > 0 && unit.order !== 'retreat') {
          const nearest = this._getNearestFriendlyCity(unit);
          const retreatPath = nearest ? this._computePath(unit.x, unit.y, nearest.city.x, nearest.city.y, unit.owner) : null;
          if (retreatPath) {
            unit.order = 'retreat';
            unit.target = { x: nearest.city.x, y: nearest.city.y };
            unit.waypoints = retreatPath;
            unit.entrench = 0;
            unit.encircled = false;
          } else {
            unit.encircled = true;
          }
        }
      } else {
        unit.encircled = false;
      }
    }

    // Удаляем уничтоженные бригады
    const alive = [];
    for (const unit of this.units) {
      if (unit.men > 0.25) {
        alive.push(unit);
      } else {
        this.selectedIds.delete(unit.id);
      }
    }
    this.units = alive;

    // 4. Снабжение и пополнение
    for (const unit of this.units) {
      const citySupply = this._getCitySupplyTarget(unit);
      const source = this._getUnitSupplyDepot(unit);
      const depotSupply = this._getDepotSupplyTarget(source);
      const targetSupply = Math.round(Math.max(citySupply, depotSupply) * getTerrainAt(this.map, unit.x, unit.y).supply);
      unit.supply = clamp(unit.supply + Math.sign(targetSupply - unit.supply) * 10, 0, 100);
      if (unit.supply < 20) unit.men = Math.max(0, unit.men - 0.08);
      if (source && depotSupply > citySupply) {
        const spec = UNIT_TYPES[unit.type] || UNIT_TYPES.infantry;
        const demand = spec.supplyUse * (unit.men / Math.max(1, unit.maxMen)) * (unit.inCombat ? 1.8 : 1);
        source.depot.stock = Math.max(0, source.depot.stock - demand);
      }

      if (!unit.inCombat) {
        const orgRegen = unit.order === 'hold' ? 6 : 3;
        unit.organization = clamp(unit.organization + orgRegen * (unit.supply / 100), 0, 100);
        if (unit.men < unit.maxMen && unit.supply >= 65) {
          const state = this.getCountryState(unit.owner);
          if (state && state.manpower >= 1) {
            const add = Math.min(0.6, unit.maxMen - unit.men, state.manpower);
            unit.men += add;
            state.manpower -= add;
          }
        }
      }
    }

    // 5. Захват вражеской территории (сетка) и городов
    this._processCityCaptures();
  }

  _calcCombatPower(unit, enemy, spec, state, inRange, dist, flankCount = 1) {
    if (!inRange) return 0.1;
    const isDefending = unit.order === 'hold';
    let baseRole = isDefending ? spec.defense * (1 + (unit.entrench / 100) * 0.45) : spec.attack;

    // Тактический баланс родов войск
    if (unit.type === 'mechanized' && enemy.type === 'infantry' && !isDefending) {
      baseRole *= 1.25;
    }
    if (enemy.type === 'artillery' && dist <= 26 && unit.type !== 'artillery') {
      baseRole *= 1.5;
    }

    const orgFactor = 0.35 + 0.65 * (unit.organization / 100);
    const expFactor = 1 + (unit.experience / 100) * 0.35;
    const terrain = getTerrainAt(this.map, unit.x, unit.y);
    if (isDefending) baseRole *= terrain.defense;
    else baseRole *= Math.sqrt(terrain.speed);
    const combatSupplyFactor = 0.25 + 0.75 * (unit.supply / 100);
    const moraleFactor = state ? 0.75 + (state.support || 50) / 200 : 1;
    const fortification = isDefending && unit.owner
      ? this.fortifications.find((fort) => fort.owner === unit.owner &&
        unit.x >= fort.bounds.left && unit.x <= fort.bounds.right &&
        unit.y >= fort.bounds.top && unit.y <= fort.bounds.bottom)
      : null;
    const fortFactor = fortification ? 1 + fortification.defenseBonus * fortification.level : 1;
    const deficitFactor = state && state.treasury <= 0 ? 0.8 : 1;
    const flankPenalty = 1 / (1 + Math.max(0, flankCount - 1) * 0.25);
    return Math.max(0.5, unit.men * baseRole * orgFactor * expFactor * combatSupplyFactor * moraleFactor * fortFactor * deficitFactor * flankPenalty);
  }

  _createVisionSprite() {
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const gctx = c.getContext('2d');
    const grad = gctx.createRadialGradient(32, 32, 16, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 64, 64);
    return c;
  }

  _getPlayerCitiesFast(playerIso3) {
    if (!this.cities?.ready || !playerIso3) return [];
    if (this._allCitiesByOwnerVersion !== this._cityControlVersion || !this._allCitiesByOwner) {
      this._allCitiesByOwner = new Map();
      for (const city of this.cities.cities.values()) {
        const owner = this.getCityOwner(city);
        if (!owner) continue;
        let arr = this._allCitiesByOwner.get(owner);
        if (!arr) {
          arr = [];
          this._allCitiesByOwner.set(owner, arr);
        }
        arr.push(city);
      }
      this._allCitiesByOwnerVersion = this._cityControlVersion;
    }
    return this._allCitiesByOwner.get(playerIso3) || [];
  }

  _getBaseCitiesOfCountry(iso3) {
    if (!this.cities?.ready || !iso3) return [];
    if (!this._baseCitiesByCountry) {
      this._baseCitiesByCountry = new Map();
      for (const city of this.cities.cities.values()) {
        const key = city.country;
        if (!key) continue;
        let arr = this._baseCitiesByCountry.get(key);
        if (!arr) {
          arr = [];
          this._baseCitiesByCountry.set(key, arr);
        }
        arr.push(city);
      }
    }
    return this._baseCitiesByCountry.get(iso3) || [];
  }

  _getCityWeight(city) {
    if (city.isCapital) return 5;
    const pop = city.population || 0;
    return 1 + Math.min(3, pop / 1000000);
  }

  _updateCapitulationProgress() {
    for (const front of [...this.warfare.fronts.values()]) {
      const defIso = front.defender;
      const atkIso = front.attacker;
      const baseCities = this._getBaseCitiesOfCountry(defIso);
      if (!baseCities.length) continue;

      let totalWeight = 0;
      let capturedWeight = 0;
      let capturedCities = 0;
      for (let i = 0; i < baseCities.length; i++) {
        const city = baseCities[i];
        const w = this._getCityWeight(city);
        totalWeight += w;
        if (this.getCityOwner(city) === atkIso) {
          capturedWeight += w;
          capturedCities++;
        }
      }

      const dState = this.getCountryState(defIso);
      const surrenderLimit = baseCities.length <= 1
        ? 100
        : clamp(80 + ((dState?.stability ?? 50) - 50) * 0.2, 70, 95);
      const rawPct = totalWeight > 0 ? (capturedWeight / totalWeight) * 100 : 0;
      const pct = Math.min(100, Math.round((rawPct / surrenderLimit) * 100));

      front.progress = pct;
      front.capturedCities = capturedCities;
      front.totalCities = baseCities.length;
      this.countries.setCaptureProgress(defIso, front.progress, atkIso);

      if (front.progress >= 100) {
        this._completeFrontCapture(front);
      }
    }
  }

  _processCityCaptures() {
    if (!this.cities?.ready || !this.warfare.wars.size) return;
    const belligerents = new Set();
    for (const war of this.warfare.wars.values()) {
      belligerents.add(war.attacker);
      belligerents.add(war.defender);
    }
    let changed = false;
    for (const unit of this.units) {
      if (unit.inCombat || !belligerents.has(unit.owner)) continue;
      for (const city of this._getCitiesNear(unit.x, unit.y, 20)) {
        const cityOwner = this.getCityOwner(city);
        if (!cityOwner || cityOwner === unit.owner || !this.areAtWar(unit.owner, cityOwner)) continue;
        if (Math.hypot(city.x - unit.x, city.y - unit.y) > 20) continue;

        const defended = this.units.some(
          (other) => other.owner === cityOwner && Math.hypot(other.x - city.x, other.y - city.y) <= 28
        );
        if (defended) continue;

        this.cityControl.set(city.id, unit.owner);
        this._cityControlVersion++;
        changed = true;
      }
    }
    if (changed) {
      this._updateCapitulationProgress();
    }
  }

  _completeFrontCapture(front) {
    const key = this.warfare._key(front.attacker, front.defender);
    const captured = this.countries.countries.get(front.defender);
    if (!captured) return;
    const defeated = captured.owner;
    this.countries.setOwner(front.defender, front.attacker);
    this.countries.setCaptureProgress(front.defender, null);
    captured.captureFlashUntil = Date.now() + 1400;
    this.countries.setDisputed(front.defender, false, 0);
    this.warfare.wars.delete(key);
    this.warfare.fronts.delete(key);
    for (const [cellKey, cell] of this.occupiedCells) {
      if (cell.targetIso3 === front.defender) this.occupiedCells.delete(cellKey);
    }
    this._occDirty = true;
    if (defeated !== front.attacker) {
      this.warfare.conferences.push({
        id: `peace-${Date.now()}-${front.defender}`,
        aggressor: front.attacker,
        defeated,
        territories: [front.defender],
        selectedTerritories: [],
        fullSettlements: [],
        areaSettlements: [],
      });
    }
  }

  _runWarAI() {
    const activeBelligerents = new Set();
    for (const war of this.warfare.wars.values()) {
      activeBelligerents.add(war.attacker);
      activeBelligerents.add(war.defender);
    }

    for (const iso3 of activeBelligerents) {
      if (iso3 === this.playerIso3) continue;
      const cd = (this._aiCooldown.get(iso3) || 0) - 1;
      this._aiCooldown.set(iso3, Math.max(0, cd));

      const ownUnits = this.units.filter((u) => u.owner === iso3);
      const aiState = this.getCountryState?.(iso3);
      if (cd <= 0 && (!aiState || aiState.treasury >= 20_000_000)) {
        const types = ['infantry', 'mechanized', 'artillery'];
        const chosen = types[ownUnits.length % types.length];
        const res = this.recruitUnit(iso3, chosen);
        if (res.ok) this._aiCooldown.set(iso3, 10);
      }

      // Направляем свободные бригады к вражеским юнитам или городам
      const enemies = this.units.filter((e) => this.areAtWar(iso3, e.owner));
      const enemyCities = [];
      if (!enemies.length && this.cities?.ready) {
        for (const city of this._getPlayerCitiesFast(iso3)) {
          const cOwner = this.getCityOwner(city);
          if (cOwner && this.areAtWar(iso3, cOwner)) enemyCities.push(city);
        }
      }

      for (const unit of ownUnits) {
        if (unit.order !== 'hold' || unit.inCombat || unit.organization < 45) continue;
        if (unit.aiPathRetryHours > 0) {
          unit.aiPathRetryHours--;
          continue;
        }
        const targets = enemies.length ? enemies : enemyCities;
        if (targets.length) {
          let nearest = targets[0];
          let bestDist = Math.hypot(nearest.x - unit.x, nearest.y - unit.y);
          for (const t of targets) {
            const d = Math.hypot(t.x - unit.x, t.y - unit.y);
            if (d < bestDist) {
              bestDist = d;
              nearest = t;
            }
          }
          const path = this._computePath(unit.x, unit.y, nearest.x, nearest.y, unit.owner);
          if (path) {
            unit.order = 'attack';
            unit.aiPathRetryHours = 0;
            unit.target = nearest.id && enemies.length
              ? { x: nearest.x, y: nearest.y, targetUnitId: nearest.id }
              : { x: nearest.x, y: nearest.y };
            unit.waypoints = path;
            unit.entrench = 0;
          } else {
            unit.aiPathRetryHours = 12;
          }
        }
      }
    }
  }

  _countryAtWorld(wx, wy, candidateCountries = null) {
    const list = candidateCountries || this.countries.countries.values();
    for (const country of list) {
      if (this.countries._pointInCountry(country, wx, wy)) return country;
    }
    return null;
  }

  _isLandWorld(wx, wy) {
    if (wx < 0 || wy < 0 || wx >= this.map.width || wy >= this.map.height) return false;
    return this._isLandCell(Math.floor(wx / CELL_SIZE), Math.floor(wy / CELL_SIZE));
  }

  _isLandCell(gx, gy) {
    if (gx < 0 || gy < 0 || gx * CELL_SIZE >= this.map.width || gy * CELL_SIZE >= this.map.height) return false;
    const key = `${gx},${gy}`;
    if (this._landCache.has(key)) return this._landCache.get(key);
    const wx = (gx + 0.5) * CELL_SIZE;
    const wy = (gy + 0.5) * CELL_SIZE;
    const country = this._countryAtWorld(wx, wy);
    const isLand = Boolean(country);
    this._landCache.set(key, isLand);
    this._landCountryCache.set(key, country?.iso3 || null);
    return isLand;
  }

  _canUnitEnterWorld(ownerIso3, wx, wy) {
    if (wx < 0 || wy < 0 || wx >= this.map.width || wy >= this.map.height) return false;
    const country = this._countryAtWorld(wx, wy);
    if (!country) return false;
    if (!ownerIso3) return true;
    const owner = country.owner || country.iso3;
    if (owner === ownerIso3) return true;
    if (this.warfare.vassals.get(country.iso3) === ownerIso3) return true;
    return this.areAtWar(ownerIso3, owner);
  }

  _canUnitEnterCell(ownerIso3, gx, gy) {
    if (gx < 0 || gy < 0 || gx * CELL_SIZE >= this.map.width || gy * CELL_SIZE >= this.map.height) return false;
    if (!this._isLandCell(gx, gy)) return false;
    if (!ownerIso3) return true;
    const key = `${gx},${gy}`;
    const iso3 = this._landCountryCache.get(key);
    const country = iso3 ? this.countries.countries.get(iso3) : null;
    const owner = country?.owner || iso3;
    return owner === ownerIso3 || this.warfare.vassals.get(iso3) === ownerIso3 || this.areAtWar(ownerIso3, owner);
  }

  _computePath(startX, startY, endX, endY, ownerIso3 = null) {
    if (!this._canUnitEnterWorld(ownerIso3, endX, endY)) return null;

    const sx = Math.floor(startX / CELL_SIZE);
    const sy = Math.floor(startY / CELL_SIZE);
    const ex = Math.floor(endX / CELL_SIZE);
    const ey = Math.floor(endY / CELL_SIZE);
    if (Math.hypot(ex - sx, ey - sy) <= 1) return [{ x: endX, y: endY }];

    // Быстрая проверка прямой с шагом пол-клетки: если вся прямая по допустимой суше — путь прямой
    const steps = Math.ceil(Math.hypot(ex - sx, ey - sy) * 2);
    let straightClear = true;
    for (let s = 1; s < steps; s++) {
      const px = startX + ((endX - startX) * s) / steps;
      const py = startY + ((endY - startY) * s) / steps;
      if (!this._canUnitEnterWorld(ownerIso3, px, py) || getTerrainAt(this.map, px, py).speed < 0.8) {
        straightClear = false;
        break;
      }
    }
    if (straightClear) return [{ x: endX, y: endY }];

    // A* по сетке суши (обход морей, озёр и крупных водоёмов)
    const startKey = `${sx},${sy}`;
    const goalKey = `${ex},${ey}`;
    const gScore = new Map([[startKey, 0]]);
    const cameFrom = new Map();
    const closed = new Set();
    const open = [];
    const pushOpen = (node) => {
      let index = open.length;
      open.push(node);
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (open[parent].f <= node.f) break;
        open[index] = open[parent];
        index = parent;
      }
      open[index] = node;
    };
    const popOpen = () => {
      const first = open[0];
      const last = open.pop();
      if (open.length) {
        let index = 0;
        while (true) {
          const left = index * 2 + 1;
          const right = left + 1;
          if (left >= open.length) break;
          const child = right < open.length && open[right].f < open[left].f ? right : left;
          if (open[child].f >= last.f) break;
          open[index] = open[child];
          index = child;
        }
        open[index] = last;
      }
      return first;
    };
    const entryCache = new Map();
    const canEnterCell = (gx, gy) => {
      const key = `${gx},${gy}`;
      if (!entryCache.has(key)) entryCache.set(key, this._canUnitEnterCell(ownerIso3, gx, gy));
      return entryCache.get(key);
    };

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414],
    ];

    let iterations = 0;
    const maxIterations = 120000;
    pushOpen({ gx: sx, gy: sy, key: startKey, g: 0, f: Math.hypot(ex - sx, ey - sy) });

    while (open.length && iterations++ < maxIterations) {
      const current = popOpen();
      if (current.g !== gScore.get(current.key) || closed.has(current.key)) continue;
      if (current.key === goalKey) {
        const raw = [];
        let curKey = goalKey;
        while (cameFrom.has(curKey)) {
          const [cx, cy] = curKey.split(',').map(Number);
          raw.push({ x: (cx + 0.5) * CELL_SIZE, y: (cy + 0.5) * CELL_SIZE });
          curKey = cameFrom.get(curKey);
        }
        raw.reverse();
        if (raw.length) raw[raw.length - 1] = { x: endX, y: endY };
        else raw.push({ x: endX, y: endY });
        return raw;
      }

      closed.add(current.key);
      const curG = gScore.get(current.key);

      for (const [dx, dy, cost] of dirs) {
        const nx = current.gx + dx;
        const ny = current.gy + dy;
        const nKey = `${nx},${ny}`;
        if (closed.has(nKey)) continue;

        const isGoal = nx === ex && ny === ey;
        if (!isGoal && !canEnterCell(nx, ny)) continue;
        // Do not cut diagonally between two blocked cells; the movement
        // simulator checks the actual land point and would stop at that corner.
        if (dx !== 0 && dy !== 0 &&
            (!canEnterCell(current.gx + dx, current.gy) || !canEnterCell(current.gx, current.gy + dy))) continue;

        const terrain = getTerrainAt(this.map, (nx + 0.5) * CELL_SIZE, (ny + 0.5) * CELL_SIZE);
        const tentativeG = curG + cost / terrain.speed;
        if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
          cameFrom.set(nKey, current.key);
          gScore.set(nKey, tentativeG);
          const f = tentativeG + Math.hypot(ex - nx, ey - ny);
          pushOpen({ gx: nx, gy: ny, key: nKey, g: tentativeG, f });
        }
      }
    }

    return null;
  }

  _processOccupation() {
    if (!this.warfare.wars.size) return;
    for (const unit of this.units) {
      const warPartners = [];
      for (const war of this.warfare.wars.values()) {
        if (war.attacker === unit.owner) {
          const c = this.countries.countries.get(war.defender);
          if (c) warPartners.push(c);
        } else if (war.defender === unit.owner) {
          const c = this.countries.countries.get(war.attacker);
          if (c) warPartners.push(c);
        }
      }
      if (!warPartners.length) continue;

      const ownCountry = this.countries.countries.get(unit.owner);
      const underUnit = this._countryAtWorld(unit.x, unit.y, warPartners);
      const unitOnEnemySoil = Boolean(underUnit && this.areAtWar(unit.owner, underUnit.owner));
      const unitOnOwnSoil = Boolean(ownCountry && this.countries._pointInCountry(ownCountry, unit.x, unit.y));
      if (!unitOnEnemySoil && !unitOnOwnSoil) continue;

      const cx = Math.floor(unit.x / OCC_CELL);
      const cy = Math.floor(unit.y / OCC_CELL);
      const rad = unit.type === 'mechanized' ? 2.6 : 2.0;
      const rInt = Math.ceil(rad);

      for (let gx = cx - rInt; gx <= cx + rInt; gx++) {
        for (let gy = cy - rInt; gy <= cy + rInt; gy++) {
          if (Math.hypot(gx - cx, gy - cy) > rad) continue;
          const wx = (gx + 0.5) * OCC_CELL;
          const wy = (gy + 0.5) * OCC_CELL;
          const key = `${gx},${gy}`;

          // Освобождение своей территории (только если бригада реально зашла на свою землю)
          const existing = this.occupiedCells.get(key);
          if (unitOnOwnSoil && existing && existing.targetIso3 === unit.owner && ownCountry && this.countries._pointInCountry(ownCountry, wx, wy)) {
            this.occupiedCells.delete(key);
            this._occDirty = true;
            continue;
          }

          // Захват вражеской территории (только если бригада реально пересекла границу врага)
          if (!unitOnEnemySoil) continue;
          const target = this._countryAtWorld(wx, wy, warPartners);
          if (!target || !this.areAtWar(unit.owner, target.owner)) continue;
          const defended = this.units.some(
            (other) => other.owner === target.owner && Math.hypot(other.x - wx, other.y - wy) <= 28
          );
          if (defended) continue;

          if (!existing || existing.owner !== unit.owner) {
            this.occupiedCells.set(key, { owner: unit.owner, targetIso3: target.iso3 });
            this._occDirty = true;
            if (!this._getBaseCitiesOfCountry(target.iso3).length) {
              const front = this.warfare.getFront(unit.owner, target.iso3);
              if (front) {
                front.progress = clamp((front.progress || 0) + 1.5, 0, 100);
                this.countries.setCaptureProgress(front.defender, front.progress, front.attacker);
                if (front.progress >= 100) this._completeFrontCapture(front);
              }
            }
          }
        }
      }
    }
  }

  isPointVisibleToPlayer(wx, wy, playerIso3) {
    if (!playerIso3) return true;
    const ownCountry = this.countries.countries.get(playerIso3);
    if (ownCountry && this.countries._pointInCountry(ownCountry, wx, wy)) return true;

    for (const unit of this.units) {
      if (unit.owner === playerIso3 && Math.hypot(unit.x - wx, unit.y - wy) <= 115) return true;
    }
    if (this.cities?.ready) {
      for (const city of this.cities.cities.values()) {
        if (this.getCityOwner(city) === playerIso3 && Math.hypot(city.x - wx, city.y - wy) <= 130) return true;
      }
    }
    const gx = Math.floor(wx / OCC_CELL);
    const gy = Math.floor(wy / OCC_CELL);
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = -4; dy <= 4; dy++) {
        const cell = this.occupiedCells.get(`${gx + dx},${gy + dy}`);
        if (cell && cell.owner === playerIso3) return true;
      }
    }
    return false;
  }

  clearWarOccupation(a, b) {
    if (!a || !b) return;
    let removed = false;
    for (const [key, cell] of this.occupiedCells) {
      if ((cell.owner === a && cell.targetIso3 === b) || (cell.owner === b && cell.targetIso3 === a)) {
        this.occupiedCells.delete(key);
        removed = true;
      }
    }
    if (removed) this._occDirty = true;
  }

  clearPeaceOccupation(aggressor, defeated, territories = []) {
    const belligerents = new Set([aggressor, defeated].filter(Boolean));
    const peaceTerritories = new Set([...territories, defeated].filter(Boolean));
    let removed = false;
    for (const [key, cell] of this.occupiedCells) {
      const belongsToPeace = peaceTerritories.has(cell.targetIso3) ||
        (belligerents.has(cell.owner) && belligerents.has(cell.targetIso3));
      if (belongsToPeace) {
        this.occupiedCells.delete(key);
        removed = true;
      }
    }
    if (removed) {
      this._occDirty = true;
      this._occPathCache.clear();
    }
  }

  clearPeaceOrders(aggressor, defeated, territories = []) {
    const belligerents = new Set([aggressor, defeated].filter(Boolean));
    const peaceTerritories = new Set([...territories, defeated].filter(Boolean));
    const clearedUnitIds = new Set();
    for (const unit of this.units) {
      if (!belligerents.has(unit.owner) || !unit.target) continue;
      const targetUnit = unit.target.targetUnitId ? this._findUnit(unit.target.targetUnitId) : null;
      const targetCountry = this._countryAtWorld(unit.target.x, unit.target.y);
      const targetsPeace = targetUnit
        ? belligerents.has(targetUnit.owner) && targetUnit.owner !== unit.owner
        : peaceTerritories.has(targetCountry?.iso3) || peaceTerritories.has(targetCountry?.owner);
      if (!targetsPeace) continue;
      unit.order = 'hold';
      unit.target = null;
      unit.waypoints = null;
      clearedUnitIds.add(unit.id);
    }
    if (clearedUnitIds.size) {
      this.groupPlans = this.groupPlans.filter((plan) => !plan.unitIds?.some((id) => clearedUnitIds.has(id)));
    }
    return clearedUnitIds.size;
  }

  _rebuildOccupationPaths() {
    this._occPathCache.clear();
    this._occDirty = false;
    if (!this.occupiedCells.size || !this.warfare.wars.size) return;

    // Группируем по (targetIso3, owner), отфильтровывая мирные
    const groups = new Map();
    for (const [key, cell] of this.occupiedCells) {
      if (!this.areAtWar(cell.owner, cell.targetIso3)) {
        this.occupiedCells.delete(key);
        continue;
      }
      const gKey = `${cell.targetIso3}:${cell.owner}`;
      let group = groups.get(gKey);
      if (!group) {
        group = {
          targetIso3: cell.targetIso3,
          owner: cell.owner,
          cells: new Set(),
          minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity,
        };
        groups.set(gKey, group);
      }
      const [gx, gy] = key.split(',').map(Number);
      group.cells.add(key);
      if (gx < group.minX) group.minX = gx;
      if (gx > group.maxX) group.maxX = gx;
      if (gy < group.minY) group.minY = gy;
      if (gy > group.maxY) group.maxY = gy;
    }

    const segTable = {
      1: [[0, 1, 1, 2]],
      2: [[1, 2, 2, 1]],
      3: [[0, 1, 2, 1]],
      4: [[2, 1, 1, 0]],
      5: [[0, 1, 1, 0], [2, 1, 1, 2]],
      6: [[1, 2, 1, 0]],
      7: [[0, 1, 1, 0]],
      8: [[1, 0, 0, 1]],
      9: [[1, 0, 1, 2]],
      10: [[1, 0, 2, 1], [1, 2, 0, 1]],
      11: [[1, 0, 2, 1]],
      12: [[2, 1, 0, 1]],
      13: [[2, 1, 1, 2]],
      14: [[1, 2, 0, 1]],
    };

    for (const [gKey, group] of groups) {
      const nextMap = new Map();
      const has = (x, y) => group.cells.has(`${x},${y}`);

      for (let y = group.minY - 1; y <= group.maxY; y++) {
        for (let x = group.minX - 1; x <= group.maxX; x++) {
          const tl = has(x, y);
          const tr = has(x + 1, y);
          const br = has(x + 1, y + 1);
          const bl = has(x, y + 1);
          const mask = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
          const segs = segTable[mask];
          if (!segs) continue;
          for (const [ax, ay, bx, by] of segs) {
            const p1 = `${2 * x + ax},${2 * y + ay}`;
            const p2 = `${2 * x + bx},${2 * y + by}`;
            if (!nextMap.has(p1)) nextMap.set(p1, []);
            nextMap.get(p1).push(p2);
          }
        }
      }

      const path = new Path2D();
      for (const [startKey, outs] of nextMap) {
        while (outs.length) {
          const loop = [startKey];
          let cur = outs.pop();
          let guard = 0;
          while (cur && cur !== startKey && guard++ < 5000) {
            loop.push(cur);
            const nextList = nextMap.get(cur);
            if (!nextList || !nextList.length) break;
            cur = nextList.pop();
          }
          if (loop.length < 3) continue;

          const pts = loop.map((k) => {
            const [hx, hy] = k.split(',').map(Number);
            return { x: (hx * 0.5 + 0.5) * OCC_CELL, y: (hy * 0.5 + 0.5) * OCC_CELL };
          });

          const last = pts[pts.length - 1];
          const first = pts[0];
          path.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5);
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const n = pts[(i + 1) % pts.length];
            path.quadraticCurveTo(p.x, p.y, (p.x + n.x) * 0.5, (p.y + n.y) * 0.5);
          }
          path.closePath();
        }
      }

      this._occPathCache.set(gKey, { targetIso3: group.targetIso3, owner: group.owner, path });
    }
  }

  _drawOccupation(ctx, playerIso3, scale) {
    if (!this.occupiedCells.size || !this.warfare.wars.size) return;
    if (this._occDirty) this._rebuildOccupationPaths();

    for (const entry of this._occPathCache.values()) {
      const clipPath = this.countries._getOrCreatePath(entry.targetIso3);
      const isPlayer = entry.owner === playerIso3;

      ctx.save();
      if (clipPath) ctx.clip(clipPath);
      ctx.fillStyle = isPlayer ? 'rgba(37, 99, 235, 0.42)' : 'rgba(220, 38, 38, 0.42)';
      ctx.strokeStyle = isPlayer ? '#60a5fa' : '#f87171';
      ctx.lineWidth = 2.6 * scale;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.fill(entry.path, 'evenodd');
      ctx.stroke(entry.path);
      ctx.restore();
    }
  }

  _drawFogOfWar(ctx, playerIso3, view) {
    if (!playerIso3 || !this._fogCanvas) return;
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    if (cw <= 0 || ch <= 0) return;

    const fogScale = 0.2;
    const fw = Math.max(1, Math.floor(cw * fogScale));
    const fh = Math.max(1, Math.floor(ch * fogScale));
    if (this._fogCanvas.width !== fw || this._fogCanvas.height !== fh) {
      this._fogCanvas.width = fw;
      this._fogCanvas.height = fh;
    }

    const fctx = this._fogCanvas.getContext('2d');
    const zoom = Math.max(this.map.zoom, 0.05);

    fctx.save();
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fw, fh);
    fctx.fillStyle = 'rgba(6, 10, 20, 0.48)';
    fctx.fillRect(0, 0, fw, fh);

    fctx.globalCompositeOperation = 'destination-out';
    fctx.translate(fw / 2, fh / 2);
    fctx.scale(zoom * fogScale, zoom * fogScale);
    fctx.translate(-this.map.camera.x, -this.map.camera.y);

    // Открываем все территории, принадлежащие игроку
    fctx.fillStyle = '#000000';
    for (const country of this.countries.countries.values()) {
      if (country.owner === playerIso3) {
        const path = this.countries._getOrCreatePath(country.iso3);
        if (path) fctx.fill(path);
      }
    }

    const sprite = this._visionSprite;
    const punchCircle = (wx, wy, r) => {
      if (wx + r < view.left || wx - r > view.right || wy + r < view.top || wy - r > view.bottom) return;
      if (sprite) {
        fctx.drawImage(sprite, wx - r, wy - r, r * 2, r * 2);
      } else {
        fctx.beginPath();
        fctx.arc(wx, wy, r, 0, Math.PI * 2);
        fctx.fill();
      }
    };

    for (const unit of this.units) {
      if (unit.owner === playerIso3) punchCircle(unit.x, unit.y, 120);
    }
    for (const city of this._getPlayerCitiesFast(playerIso3)) {
      punchCircle(city.x, city.y, 135);
    }
    for (const [key, cell] of this.occupiedCells) {
      if (cell.owner === playerIso3) {
        const [gx, gy] = key.split(',').map(Number);
        punchCircle((gx + 0.5) * OCC_CELL, (gy + 0.5) * OCC_CELL, 45);
      }
    }

    fctx.restore();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this._fogCanvas, 0, 0, cw, ch);
    ctx.restore();
  }

  draw(ctx, playerIso3, boxSelect = null) {
    if (!this.map.ready) return;
    const zoom = Math.max(this.map.zoom, 0.05);
    const scale = 1 / zoom;
    const halfW = (ctx.canvas.width / 2) / zoom;
    const halfH = (ctx.canvas.height / 2) / zoom;
    const margin = 160;
    const view = {
      left: this.map.camera.x - halfW - margin,
      right: this.map.camera.x + halfW + margin,
      top: this.map.camera.y - halfH - margin,
      bottom: this.map.camera.y + halfH + margin,
    };

    // Быстрый предрасчёт источников обзора игрока (один раз на кадр)
    const playerUnits = [];
    if (playerIso3) {
      for (const u of this.units) {
        if (u.owner === playerIso3) playerUnits.push(u);
      }
    }
    const playerCities = playerIso3 ? this._getPlayerCitiesFast(playerIso3) : [];
    const ownCountry = playerIso3 ? this.countries.countries.get(playerIso3) : null;

    const isVisibleFast = (ux, uy) => {
      if (!playerIso3) return true;
      for (let i = 0; i < playerUnits.length; i++) {
        if (Math.hypot(playerUnits[i].x - ux, playerUnits[i].y - uy) <= 120) return true;
      }
      for (let i = 0; i < playerCities.length; i++) {
        if (Math.hypot(playerCities[i].x - ux, playerCities[i].y - uy) <= 135) return true;
      }
      const gx = Math.floor(ux / OCC_CELL);
      const gy = Math.floor(uy / OCC_CELL);
      for (let dx = -3; dx <= 3; dx++) {
        for (let dy = -3; dy <= 3; dy++) {
          const cell = this.occupiedCells.get(`${gx + dx},${gy + dy}`);
          if (cell && cell.owner === playerIso3) return true;
        }
      }
      if (ownCountry && this.countries._pointInCountry(ownCountry, ux, uy)) return true;
      return false;
    };

    ctx.save();
    ctx.translate(ctx.canvas.width / 2, ctx.canvas.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.map.camera.x, -this.map.camera.y);

    // 0. Эффект захвата территории (сетка оккупации и линия фронта)
    this._drawOccupation(ctx, playerIso3, scale);
    if (this.mapMode === 'supply') this._drawSupplyNetwork(ctx, playerIso3);

    // 0.25. Укреплённые зоны дают бонус стоящим в них обороняющимся дивизиям.
    for (const fort of this.fortifications) {
      const centerX = (fort.bounds.left + fort.bounds.right) * 0.5;
      const centerY = (fort.bounds.top + fort.bounds.bottom) * 0.5;
      if (playerIso3 && fort.owner !== playerIso3 && !isVisibleFast(centerX, centerY)) continue;
      const ownFort = fort.owner === playerIso3;
      ctx.save();
      ctx.fillStyle = ownFort ? 'rgba(245, 158, 11, 0.12)' : 'rgba(248, 113, 113, 0.1)';
      ctx.strokeStyle = ownFort ? 'rgba(251, 191, 36, 0.95)' : 'rgba(248, 113, 113, 0.9)';
      ctx.lineWidth = 2.2 * scale;
      ctx.setLineDash([8 * scale, 4 * scale]);
      const width = fort.bounds.right - fort.bounds.left;
      const height = fort.bounds.bottom - fort.bounds.top;
      ctx.fillRect(fort.bounds.left, fort.bounds.top, width, height);
      ctx.strokeRect(fort.bounds.left, fort.bounds.top, width, height);
      ctx.setLineDash([]);
      if (zoom >= 0.18) {
        ctx.font = `700 ${9 * scale}px "Unbounded", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = ownFort ? '#fcd34d' : '#fca5a5';
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.lineWidth = 3 * scale;
        const label = `УКРЕПЛЕНИЕ +${Math.round(fort.defenseBonus * fort.level * 100)}%`;
        ctx.strokeText(label, centerX, centerY);
        ctx.fillText(label, centerX, centerY);
      }
      ctx.restore();
    }

    // 0.5. Задания групп: оборонительный рубеж, позиции на границе и стрелки наступления.
    const drawPlan = (plan, draft = false) => {
      const points = plan.points || [];
      if (!points.length) return;
      ctx.save();
      ctx.lineWidth = 2 * scale;
      ctx.setLineDash(draft ? [6 * scale, 4 * scale] : []);
      if (plan.type === 'defend' || plan.type === 'fortification') {
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
        ctx.closePath();
        const fortArea = plan.type === 'fortification';
        ctx.fillStyle = fortArea ? 'rgba(245, 158, 11, 0.12)' : draft ? 'rgba(59, 130, 246, 0.1)' : 'rgba(59, 130, 246, 0.08)';
        ctx.strokeStyle = fortArea ? 'rgba(251, 191, 36, 0.95)' : 'rgba(96, 165, 250, 0.9)';
        ctx.fill(); ctx.stroke();
      } else if (plan.type === 'border') {
        ctx.fillStyle = '#34d399';
        for (const point of points) {
          ctx.beginPath(); ctx.arc(point.x, point.y, 4 * scale, 0, Math.PI * 2); ctx.fill();
        }
      } else if (points.length >= 2) {
        const start = points[0], end = points[points.length - 1];
        ctx.beginPath(); ctx.moveTo(start.x, start.y);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.95)';
        ctx.lineWidth = 2.8 * scale;
        ctx.stroke();
        const angle = Math.atan2(end.y - points[points.length - 2].y, end.x - points[points.length - 2].x);
        const head = 13 * scale;
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(end.x, end.y);
        ctx.lineTo(end.x - Math.cos(angle - Math.PI / 6) * head, end.y - Math.sin(angle - Math.PI / 6) * head);
        ctx.lineTo(end.x - Math.cos(angle + Math.PI / 6) * head, end.y - Math.sin(angle + Math.PI / 6) * head);
        ctx.closePath(); ctx.fillStyle = 'rgba(248, 113, 113, 0.95)'; ctx.fill();
      }
      ctx.restore();
    };
    for (const plan of this.groupPlans) if (!playerIso3 || plan.owner === playerIso3) drawPlan(plan);
    if (this.commandDraft) drawPlan(this.commandDraft, true);

    // 1. Линии приказов
    for (const unit of this.units) {
      if (!unit.target || unit.order === 'hold') continue;
      const isSelected = this.selectedIds.has(unit.id);
      if (unit.owner !== playerIso3 && !isSelected) continue;

      const ux = unit.renderX ?? unit.x;
      const uy = unit.renderY ?? unit.y;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(ux, uy);
      if (Array.isArray(unit.waypoints) && unit.waypoints.length) {
        for (const wp of unit.waypoints) ctx.lineTo(wp.x, wp.y);
      } else {
        ctx.lineTo(unit.target.x, unit.target.y);
      }
      ctx.setLineDash([7 * scale, 5 * scale]);
      ctx.lineWidth = (isSelected ? 2.4 : 1.5) * scale;
      ctx.strokeStyle =
        unit.order === 'attack' ? 'rgba(239, 68, 68, 0.88)' :
        unit.order === 'retreat' ? 'rgba(245, 158, 11, 0.88)' :
        'rgba(96, 165, 250, 0.88)';
      ctx.stroke();

      // Стрелка-маркер цели
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(unit.target.x, unit.target.y, 3.5 * scale, 0, Math.PI * 2);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
      ctx.restore();
    }

    // 1.5. Визуализация активных боёв (линии огня и маркер перевеса)
    if (this.activeBattles?.length) {
      const now = Date.now();
      for (const b of this.activeBattles) {
        const mx = (b.ax + b.bx) * 0.5;
        const my = (b.ay + b.by) * 0.5;
        if (mx < view.left || mx > view.right || my < view.top || my > view.bottom) continue;
        if (playerIso3 && !isVisibleFast(mx, my)) continue;

        ctx.save();
        // Короткие светящиеся трассеры летят между позициями бойцов.
        const dx = b.bx - b.ax;
        const dy = b.by - b.ay;
        const distance = Math.hypot(dx, dy);
        const ux = distance ? dx / distance : 1;
        const uy = distance ? dy / distance : 0;
        const cycle = ((now - (b.startedAt || now)) % 720) / 720;
        const tracerLength = Math.min(17, distance * 0.32);
        const aIsPlayer = b.aOwner === playerIso3;
        const bIsPlayer = b.bOwner === playerIso3;
        const aTracerRgb = aIsPlayer ? '96, 165, 250' : bIsPlayer ? '248, 113, 113' : '251, 191, 36';
        const bTracerRgb = bIsPlayer ? '96, 165, 250' : aIsPlayer ? '248, 113, 113' : '192, 132, 252';
        for (let shot = 0; shot < 2; shot++) {
          const progress = (cycle + shot * 0.5) % 1;
          const start = progress * distance;
          const end = Math.min(distance, start + tracerLength);
          if (end <= start) continue;
          const fromA = shot === 0;
          const tracerRgb = fromA ? aTracerRgb : bTracerRgb;
          const sx = fromA ? b.ax + ux * start : b.bx - ux * start;
          const sy = fromA ? b.ay + uy * start : b.by - uy * start;
          const ex = fromA ? b.ax + ux * end : b.bx - ux * end;
          const ey = fromA ? b.ay + uy * end : b.by - uy * end;
          const gradient = ctx.createLinearGradient(sx, sy, ex, ey);
          gradient.addColorStop(0, `rgba(${tracerRgb}, 0)`);
          gradient.addColorStop(0.58, `rgba(${tracerRgb}, 0.95)`);
          gradient.addColorStop(1, 'rgba(255, 255, 255, 1)');
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.strokeStyle = gradient;
          ctx.lineWidth = 2.8 * scale;
          ctx.lineCap = 'round';
          ctx.stroke();

          // Короткая вспышка показывает, в какую дивизию пришёл этот выстрел.
          const impactAt = distance ? (distance - tracerLength) / distance : 1;
          if (progress >= impactAt && distance > 0) {
            const alpha = clamp(1 - (progress - impactAt) / 0.12, 0, 1);
            const tx = fromA ? b.bx : b.ax;
            const ty = fromA ? b.by : b.ay;
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = `rgba(${tracerRgb}, 1)`;
            ctx.lineWidth = 1.8 * scale;
            ctx.beginPath();
            ctx.moveTo(tx - 5 * scale, ty - 5 * scale);
            ctx.lineTo(tx + 5 * scale, ty + 5 * scale);
            ctx.moveTo(tx + 5 * scale, ty - 5 * scale);
            ctx.lineTo(tx - 5 * scale, ty + 5 * scale);
            ctx.stroke();
            ctx.restore();
          }
        }
        // Индикатор перевеса сил в центре боя
        const bw = 20 * scale;
        const bh = 4 * scale;
        const leftColor = aIsPlayer ? '#3b82f6' : bIsPlayer ? '#ef4444' : '#f59e0b';
        const rightColor = bIsPlayer ? '#3b82f6' : aIsPlayer ? '#ef4444' : '#94a3b8';

        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(mx - bw / 2 - 1 * scale, my - bh / 2 - 1 * scale, bw + 2 * scale, bh + 2 * scale);
        ctx.fillStyle = leftColor;
        ctx.fillRect(mx - bw / 2, my - bh / 2, bw * b.ratio, bh);
        ctx.fillStyle = rightColor;
        ctx.fillRect(mx - bw / 2 + bw * b.ratio, my - bh / 2, bw * (1 - b.ratio), bh);
        ctx.restore();
      }
    }

    // 2. Значки подразделений (упрощённые тактические маркеры НАТО)
    // На обзорном масштабе маркеры уменьшаются вместе с картой, но не
    // становятся мельче примерно 10 экранных пикселей.
    const unitScale = scale * clamp(zoom / 0.5, 0.4, 1);
    const w = 24 * unitScale;
    const h = w * 0.68;

    for (const unit of this.units) {
      const ux = unit.renderX ?? unit.x;
      const uy = unit.renderY ?? unit.y;
      if (ux < view.left || ux > view.right || uy < view.top || uy > view.bottom) continue;

      const isPlayer = unit.owner === playerIso3;
      const isEnemy = !isPlayer && this.areAtWar(playerIso3, unit.owner);
      if (!isPlayer && playerIso3 && !isVisibleFast(ux, uy)) continue;
      const isSelected = this.selectedIds.has(unit.id);

      const x = ux - w / 2;
      const y = uy - h / 2;

      ctx.save();
      // Подсветка выделения
      if (isSelected) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.6 * unitScale;
        ctx.strokeRect(x - 3 * unitScale, y - 3 * unitScale, w + 6 * unitScale, h + 6 * unitScale);
      }

      // Фон карточки
      ctx.fillStyle = isPlayer ? '#1d4ed8' : isEnemy ? '#b91c1c' : '#475569';
      ctx.strokeStyle = unit.inCombat ? '#fbbf24' : '#0f172a';
      ctx.lineWidth = (unit.inCombat ? 2.2 : 1.4) * unitScale;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
      if (this.mapMode === 'supply') {
        const supplyHue = Math.round(clamp(unit.supply, 0, 100) * 1.2);
        ctx.beginPath();
        ctx.arc(ux, uy, w * 0.78, 0, Math.PI * 2);
        ctx.strokeStyle = `hsl(${supplyHue}, 85%, 55%)`;
        ctx.lineWidth = 3.5 * unitScale;
        ctx.stroke();
      }

      // Знак рода войск
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 1.2 * unitScale;
      if (unit.type === 'infantry' || unit.type === 'mechanized') {
        ctx.beginPath();
        ctx.moveTo(x + 2 * unitScale, y + 2 * unitScale);
        ctx.lineTo(x + w - 2 * unitScale, y + h - 2 * unitScale);
        ctx.moveTo(x + w - 2 * unitScale, y + 2 * unitScale);
        ctx.lineTo(x + 2 * unitScale, y + h - 2 * unitScale);
        ctx.stroke();
        if (unit.type === 'mechanized') {
          ctx.beginPath();
          ctx.ellipse(ux, uy, w * 0.28, h * 0.26, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (unit.type === 'artillery') {
        ctx.beginPath();
        ctx.arc(ux, uy, Math.min(w, h) * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }

      // Полоска численности (зелёная) и организации (голубая)
      const menRatio = clamp(unit.men / Math.max(1, unit.maxMen), 0, 1);
      const orgRatio = clamp(unit.organization / 100, 0, 1);
      const barH = 2.6 * unitScale;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(x, y + h + 1.5 * unitScale, w, barH * 2 + 1 * unitScale);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(x, y + h + 1.5 * unitScale, w * menRatio, barH);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x, y + h + 2.5 * unitScale + barH, w * orgRatio, barH);

      // Подпись численности при приближении
      if (zoom >= 0.5) {
        ctx.font = `600 ${10 * unitScale}px "Unbounded", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 2.5 * unitScale;
        const label = `${Math.round(unit.men)}`;
        ctx.strokeText(label, ux, y - 2 * unitScale);
        ctx.fillText(label, ux, y - 2 * unitScale);
      }
      ctx.restore();
    }

    // 3. Рамка выделения
    if (boxSelect) {
      ctx.save();
      const bx = Math.min(boxSelect.x1, boxSelect.x2);
      const by = Math.min(boxSelect.y1, boxSelect.y2);
      const bw = Math.abs(boxSelect.x2 - boxSelect.x1);
      const bh = Math.abs(boxSelect.y2 - boxSelect.y1);
      ctx.fillStyle = 'rgba(59, 130, 246, 0.18)';
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.5 * scale;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.restore();
    }

    ctx.restore();

    // 4. Туман войны
    if (playerIso3) this._drawFogOfWar(ctx, playerIso3, view);
  }

  getUpkeepPerDay(iso3) {
    let total = 0;
    for (const unit of this.units) {
      if (unit.owner !== iso3) continue;
      total += UNIT_TYPES[unit.type]?.upkeepPerDay || 0;
    }
    return total;
  }

  exportState() {
    return {
      nextId: this.nextId,
      units: this.units.map((u) => ({ ...u, target: u.target ? { ...u.target } : null })),
      groupPlans: this.groupPlans,
      cityControl: [...this.cityControl.entries()],
      occupiedCells: [...this.occupiedCells.entries()],
      fortifications: this.fortifications,
      nextFortificationId: this.nextFortificationId,
      supplyDepots: this.supplyDepots,
      supplyLines: this.supplyLines,
      nextSupplyDepotId: this.nextSupplyDepotId,
      nextSupplyLineId: this.nextSupplyLineId,
    };
  }

  importState(saved) {
    this.reset();
    if (!saved || typeof saved !== 'object') return;
    if (Number.isFinite(saved.nextId)) this.nextId = saved.nextId;
    this.groupPlans = Array.isArray(saved.groupPlans) ? saved.groupPlans : [];
    this.fortifications = Array.isArray(saved.fortifications)
      ? saved.fortifications
        .filter((fort) => fort && fort.owner && fort.bounds && ['left', 'top', 'right', 'bottom'].every((key) => Number.isFinite(fort.bounds[key])))
        .map((fort) => ({
          ...fort,
          level: Number.isFinite(fort.level) ? Math.max(1, Math.floor(fort.level)) : 1,
          defenseBonus: Number.isFinite(fort.defenseBonus) ? Math.max(0, fort.defenseBonus) : FORTIFICATION_DEFENSE_BONUS,
        }))
      : [];
    this.nextFortificationId = Number.isFinite(saved.nextFortificationId)
      ? saved.nextFortificationId
      : this.fortifications.reduce((next, fort) => Math.max(next, (fort.id || 0) + 1), 1);
    this.supplyDepots = Array.isArray(saved.supplyDepots)
      ? saved.supplyDepots
        .filter((depot) => depot && typeof depot.id === 'string' && depot.owner && Number.isFinite(depot.x) && Number.isFinite(depot.y))
        .map((depot) => ({ ...depot,
          stock: clamp(Number.isFinite(depot.stock) ? depot.stock : 140, 0, 1000),
          maxStock: clamp(Number.isFinite(depot.maxStock) ? depot.maxStock : 240, 100, 1000),
          motorization: clamp(Math.floor(Number.isFinite(depot.motorization) ? depot.motorization : 0), 0, 2),
          routeCapacity: Math.max(0, depot.routeCapacity || 0),
        }))
      : [];
    this.supplyLines = Array.isArray(saved.supplyLines)
      ? saved.supplyLines
        .filter((line) => line && typeof line.id === 'string' && line.owner && line.fromId && line.toId)
        .map((line) => {
          const level = clamp(Math.floor(Number.isFinite(line.level) ? line.level : 1), 1, 3);
          return { ...line, level, capacity: Number.isFinite(line.capacity) ? clamp(line.capacity, 30, 90) : 30 * level };
        })
      : [];
    this.nextSupplyDepotId = Number.isFinite(saved.nextSupplyDepotId) ? saved.nextSupplyDepotId : this.supplyDepots.length + 1;
    this.nextSupplyLineId = Number.isFinite(saved.nextSupplyLineId) ? saved.nextSupplyLineId : this.supplyLines.length + 1;
    if (Array.isArray(saved.cityControl)) {
      this.cityControl = new Map(saved.cityControl);
    }
    if (Array.isArray(saved.occupiedCells)) {
      this.occupiedCells = new Map(saved.occupiedCells);
      this._occDirty = true;
    }
    if (Array.isArray(saved.units)) {
      this.units = saved.units
        .filter((u) => u && u.id && u.owner && Number.isFinite(u.x) && Number.isFinite(u.y) && u.men > 0)
        .map((u) => ({ ...u, renderX: u.x, renderY: u.y }));
    }
  }
}
