/** Turn based-by-hour warfare and territory control. */
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export class Warfare {
  constructor(countryLayer, getCountryState) {
    this.countryLayer = countryLayer;
    this.getCountryState = getCountryState;
    this.wars = new Map();
    this.fronts = new Map();
    this.conferences = [];
    this.territorialClaims = [];
    this.vassals = new Map();
    this.neighbors = null;
    this.logisticsProvider = null;
  }

  _key(a, b) { return [a, b].sort().join(':'); }

  _buildNeighbors() {
    const neighbors = new Map();
    const edgeOwners = new Map();
    const point = ([x, y]) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    for (const [iso3, feature] of this.countryLayer.boundaries) {
      const geometry = feature.geometry;
      const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates]
        : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
      for (const polygon of polygons) for (const ring of polygon) {
        for (let i = 1; i < ring.length; i++) {
          const a = point(ring[i - 1]), b = point(ring[i]);
          if (a === b) continue;
          const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
          if (!edgeOwners.has(edge)) edgeOwners.set(edge, new Set());
          edgeOwners.get(edge).add(iso3);
        }
      }
    }
    for (const owners of edgeOwners.values()) if (owners.size > 1) {
      for (const a of owners) {
        if (!neighbors.has(a)) neighbors.set(a, new Set());
        for (const b of owners) if (a !== b) neighbors.get(a).add(b);
      }
    }
    this.neighbors = neighbors;
    return neighbors;
  }

  areAdjacent(a, b) { return (this.neighbors || this._buildNeighbors()).get(a)?.has(b) || false; }

  canAttack(ownerIso3, targetIso3) {
    if (this.countryLayer.countries.get(targetIso3)?.owner === ownerIso3) return false;
    const neighbors = this.neighbors || this._buildNeighbors();
    return [...(neighbors.get(targetIso3) || [])].some((iso3) => this.countryLayer.countries.get(iso3)?.owner === ownerIso3);
  }

  getSupplyRatio(ownerIso3, targetIso3) {
    const countries = this.countryLayer.countries;
    const neighbors = this.neighbors || this._buildNeighbors();
    const targetNeighbors = [...(neighbors.get(targetIso3) || [])];
    const home = countries.get(ownerIso3)?.owner === ownerIso3
      ? ownerIso3
      : [...countries.values()].find((country) => country.owner === ownerIso3)?.iso3;
    if (!home) return 0.25;
    const distance = new Map([[home, 0]]);
    const queue = [home];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const current = queue[cursor];
      for (const next of neighbors.get(current) || []) {
        if (countries.get(next)?.owner !== ownerIso3 || distance.has(next)) continue;
        distance.set(next, distance.get(current) + 1);
        queue.push(next);
      }
    }
    const nearest = targetNeighbors.reduce((best, iso3) => {
      const steps = distance.get(iso3);
      return steps !== undefined ? Math.min(best, steps) : best;
    }, Infinity);
    const base = Number.isFinite(nearest) ? clamp(1 - nearest * 0.12, 0.3, 1) : 0.25;
    const network = this.logisticsProvider?.(ownerIso3, targetIso3);
    return Number.isFinite(network) ? clamp(base * (0.55 + 0.45 * network), 0.12, 1) : base;
  }
  getWar(a, b) { return this.wars.get(this._key(a, b)) || null; }
  getFront(a, b) { return this.fronts.get(this._key(a, b)) || null; }
  getPendingConference() { return this.conferences[0] || null; }

  selectConferenceTerritory(conferenceId, territoryIso3, selected) {
    const conference = this.conferences.find((item) => item.id === conferenceId);
    if (!conference || !conference.territories.includes(territoryIso3)) return false;
    const selection = new Set(conference.selectedTerritories || []);
    if (selected) selection.add(territoryIso3);
    else selection.delete(territoryIso3);
    conference.selectedTerritories = [...selection];
    return true;
  }

  settleSelectedTerritories(conferenceId, mode, recipient) {
    const conference = this.conferences.find((item) => item.id === conferenceId);
    if (!conference || !['transfer', 'independence', 'vassal'].includes(mode)) return false;
    if (mode !== 'independence' && !this.countryLayer.countries.has(recipient)) return false;
    if (!conference.fullSettlements) conference.fullSettlements = [];
    for (const territory of conference.selectedTerritories || []) {
      conference.fullSettlements = conference.fullSettlements.filter((item) => item.territory !== territory);
      conference.fullSettlements.push({ territory, mode, recipient: recipient || null });
    }
    conference.selectedTerritories = [];
    return true;
  }

  settleDrawnArea(conferenceId, polygon, recipient) {
    const conference = this.conferences.find((item) => item.id === conferenceId);
    if (!conference || !this.countryLayer.countries.has(recipient) || !Array.isArray(polygon) || polygon.length < 3) return false;
    const affected = [];
    for (const iso3 of conference.territories) {
      if (this.countryLayer.transferPolygonArea?.(iso3, recipient, polygon)) {
        affected.push(iso3);
      }
    }
    if (!affected.length) return false;
    conference.hasAreaChanges = true;
    this.neighbors = null;
    return affected;
  }

  completeConference(conferenceId) {
    const index = this.conferences.findIndex((item) => item.id === conferenceId);
    if (index < 0) return false;
    const conference = this.conferences[index];
    for (const territory of conference.territories) {
      const country = this.countryLayer.countries.get(territory);
      if (country) {
        this.countryLayer.setOwner(territory, conference.defeated);
        country.garrison = 0;
        this.vassals.delete(territory);
      }
    }
    for (const settlement of conference.fullSettlements || []) {
      const country = this.countryLayer.countries.get(settlement.territory);
      if (!country) continue;
      if (settlement.mode === 'transfer') {
        this.countryLayer.mergeCountryInto?.(settlement.territory, settlement.recipient);
        this.countryLayer.setOwner(settlement.territory, settlement.recipient);
      } else if (settlement.mode === 'vassal') {
        this.countryLayer.setOwner(settlement.territory, country.originalOwner);
        this.vassals.set(settlement.territory, settlement.recipient);
      } else {
        this.countryLayer.setOwner(settlement.territory, country.originalOwner);
        this.vassals.delete(settlement.territory);
      }
    }
    this.neighbors = null;
    this.conferences.splice(index, 1);
    return true;
  }

  reset() {
    this.wars.clear();
    this.fronts.clear();
    this.conferences = [];
    this.territorialClaims = [];
    this.vassals.clear();
    this.neighbors = null;
    this.countryLayer.claimPathCache?.clear();
    this.countryLayer.resetGeometries?.();
    for (const country of this.countryLayer.countries.values()) {
      country.owner = country.originalOwner;
      country.disputed = false;
      country.conflictIntensity = 0;
      country.captureFront = null;
      country.captureFlashUntil = 0;
      country.garrison = 0;
    }
    this.countryLayer._invalidatePathCache();
  }

  deployBrigade(attacker, defender) {
    const front = this.getFront(attacker, defender);
    if (!front) return { ok: false, reason: 'no-front' };
    if (!Array.isArray(front.brigades)) front.brigades = [];
    const state = this.getCountryState(attacker);
    if (state.manpower < 8) return { ok: false, reason: 'low-manpower' };
    const men = Math.max(8, Math.floor(state.manpower / (6 - front.brigades.length)));
    state.manpower = Math.max(0, state.manpower - men);
    front.brigades.push({ men, organization: 100, experience: 0 });
    return { ok: true, brigade: front.brigades.at(-1) };
  }

  declareWar(attacker, defender) {
    const a = this.countryLayer.countries.get(attacker);
    const d = this.countryLayer.countries.get(defender);
    if (!a || !d || a.owner === d.owner) return { ok: false, reason: 'same-owner' };
    if (!this.canAttack(a.owner, defender)) return { ok: false, reason: 'not-neighbors' };
    const key = this._key(attacker, defender);
    if (this.wars.has(key)) return { ok: false, reason: 'already-at-war' };
    const war = { attacker, defender };
    this.wars.set(key, war);
    this.fronts.set(key, { ...war, progress: 0, attacking: false, status: 'mobilizing' });
    this.countryLayer.setDisputed(defender, true, 0.2);
    this.countryLayer.setCaptureProgress(defender, 0, attacker);
    return { ok: true, war };
  }

  setAttack(attacker, defender, attacking) {
    const front = this.getFront(attacker, defender);
    if (!front) return false;
    front.attacking = Boolean(attacking);
    front.status = front.attacking ? 'advancing' : 'paused';
    return true;
  }

  endWar(attacker, defender) {
    const key = this._key(attacker, defender);
    const front = this.fronts.get(key);
    if (!front) return false;
    const survivingMen = (front.brigades || []).reduce((sum, brigade) => sum + brigade.men, 0);
    this.getCountryState(attacker).manpower += survivingMen;
    this.wars.delete(key);
    this.fronts.delete(key);
    this.countryLayer.setCaptureProgress(defender, null);
    if (![...this.fronts.values()].some((item) => item.defender === defender)) this.countryLayer.setDisputed(defender, false, 0);
    return true;
  }

  advanceHour() {
    for (const [key, front] of this.fronts) {
      if (!front.attacking) continue;
      const a = this.getCountryState(front.attacker);
      const d = this.getCountryState(front.defender);
      const brigades = front.brigades || [];
      if (!brigades.length) { front.attacking = false; front.status = 'paused'; continue; }
      const deployedStrength = brigades.reduce((sum, brigade) => sum + brigade.men * (brigade.organization / 100) * (0.75 + brigade.experience / 100), 0);
      const attackPower = Math.max(1, deployedStrength * (0.55 + a.support / 200) * (0.6 + a.stability / 250));
      const defensePower = Math.max(1, d.manpower * (0.65 + d.support / 180) * (0.6 + d.stability / 250));
      const attackSupply = this.getSupplyRatio(front.attacker, front.defender) * clamp(0.7 + a.stability / 300, 0.7, 1);
      const defenseSupply = this.getSupplyRatio(this.countryLayer.countries.get(front.defender).owner, front.defender) * clamp(0.7 + d.stability / 300, 0.7, 1);
      front.supply = attackSupply;
      const ratio = attackPower * attackSupply / (defensePower * defenseSupply);
      front.progress = clamp(front.progress + clamp(0.18 + (ratio - 1) * 0.24, 0.04, 1.15), 0, 100);
      this.countryLayer.setCaptureProgress(front.defender, front.progress, front.attacker);
      for (const brigade of brigades) {
        brigade.organization = clamp(brigade.organization - clamp(0.025 / Math.max(ratio, 0.2), 0.025, 0.12), 0, 100);
        brigade.experience = clamp(brigade.experience + 0.005, 0, 100);
      }
      this.countryLayer.setDisputed(front.defender, true, clamp(0.2 + front.progress / 125, 0.2, 1));
      if (front.progress >= 100) {
        const captured = this.countryLayer.countries.get(front.defender);
        const defeated = captured.owner;
        captured.garrison = brigades.reduce((sum, brigade) => sum + brigade.men, 0);
        this.countryLayer.setOwner(front.defender, front.attacker);
        this.countryLayer.setCaptureProgress(front.defender, null);
        captured.captureFlashUntil = Date.now() + 1400;
        this.countryLayer.setDisputed(front.defender, false, 0);
        this.wars.delete(key);
        this.fronts.delete(key);
        if ([...this.fronts.values()].some((item) => item.defender === front.defender)) this.countryLayer.setDisputed(front.defender, true, 0.3);
        if (defeated !== front.attacker) {
          this.conferences.push({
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
    }
  }

  exportState() {
    return {
      wars: [...this.wars.entries()],
      fronts: [...this.fronts.entries()],
      owners: [...this.countryLayer.countries.values()].filter((c) => c.owner !== c.originalOwner).map((c) => [c.iso3, c.owner]),
      garrisons: [...this.countryLayer.countries.values()].filter((c) => c.garrison > 0).map((c) => [c.iso3, c.garrison]),
      conferences: this.conferences,
      territorialClaims: this.territorialClaims,
      vassals: [...this.vassals.entries()],
      geometries: this.countryLayer.exportGeometries?.() || {},
    };
  }

  importState(saved) {
    this.wars.clear(); this.fronts.clear();
    this.conferences = Array.isArray(saved?.conferences) ? saved.conferences : [];
    this.territorialClaims = Array.isArray(saved?.territorialClaims) ? saved.territorialClaims : [];
    this.vassals = new Map(Array.isArray(saved?.vassals) ? saved.vassals : []);
    this.neighbors = null;
    this.countryLayer.claimPathCache?.clear();
    this.countryLayer.importGeometries?.(saved?.geometries);
    for (const country of this.countryLayer.countries.values()) {
      country.owner = country.originalOwner;
      country.garrison = 0;
      country.disputed = false;
      country.conflictIntensity = 0;
      country.captureFront = null;
      country.captureFlashUntil = 0;
    }
    for (const [iso3, owner] of saved?.owners || []) if (this.countryLayer.countries.has(iso3) && this.countryLayer.countries.has(owner)) this.countryLayer.setOwner(iso3, owner);
    for (const [iso3, garrison] of saved?.garrisons || []) if (this.countryLayer.countries.has(iso3) && Number.isFinite(garrison)) this.countryLayer.countries.get(iso3).garrison = Math.max(0, garrison);
    for (const [key, war] of saved?.wars || []) if (this.countryLayer.countries.has(war?.attacker) && this.countryLayer.countries.has(war?.defender)) this.wars.set(key, war);
    for (const [key, front] of saved?.fronts || []) {
      if (!this.countryLayer.countries.has(front?.attacker) || !this.countryLayer.countries.has(front?.defender)) continue;
      front.progress = clamp(Number(front.progress) || 0, 0, 100);
      front.brigades = Array.isArray(front.brigades) ? front.brigades.filter((brigade) => Number.isFinite(brigade.men) && brigade.men > 0) : [];
      this.fronts.set(key, front);
      this.countryLayer.setDisputed(front.defender, true, clamp(0.2 + front.progress / 125, 0.2, 1));
      this.countryLayer.setCaptureProgress(front.defender, front.progress, front.attacker);
    }
    this.countryLayer._invalidatePathCache();
  }
}
