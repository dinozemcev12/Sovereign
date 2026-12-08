/**
 * Дипломатическая система Sovereign:
 * отношения (-100..+100), торговые соглашения, союзы, санкции и мировая напряжённость.
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export class DiplomacyManager {
  constructor() {
    this.relations = new Map();
    this.alliances = new Set();
    this.trades = new Set();
    this.sanctions = new Set(); // `${from}:${to}`
    this.worldTension = 0;
  }

  _pairKey(a, b) {
    return a < b ? `${a}:${b}` : `${b}:${a}`;
  }

  reset() {
    this.relations.clear();
    this.alliances.clear();
    this.trades.clear();
    this.sanctions.clear();
    this.worldTension = 0;
  }

  getRelation(a, b) {
    if (!a || !b || a === b) return 100;
    return Math.round(this.relations.get(this._pairKey(a, b)) || 0);
  }

  changeRelation(a, b, delta) {
    if (!a || !b || a === b) return 0;
    const key = this._pairKey(a, b);
    const next = clamp((this.relations.get(key) || 0) + delta, -100, 100);
    this.relations.set(key, next);
    return Math.round(next);
  }

  isAllied(a, b) {
    return Boolean(a && b && a !== b && this.alliances.has(this._pairKey(a, b)));
  }

  hasTrade(a, b) {
    return Boolean(a && b && a !== b && this.trades.has(this._pairKey(a, b)));
  }

  hasSanctions(from, to) {
    return Boolean(from && to && from !== to && this.sanctions.has(`${from}:${to}`));
  }

  improveRelations(actor, target, actorState) {
    const cost = 15;
    if (!actorState || actorState.politicalPoints < cost) return { ok: false, reason: 'no-pp' };
    actorState.politicalPoints -= cost;
    const relation = this.changeRelation(actor, target, 20);
    return { ok: true, relation };
  }

  worsenRelations(actor, target, actorState) {
    const cost = 10;
    if (!actorState || actorState.politicalPoints < cost) return { ok: false, reason: 'no-pp' };
    actorState.politicalPoints -= cost;
    const relation = this.changeRelation(actor, target, -25);
    if (relation < 10) this.alliances.delete(this._pairKey(actor, target));
    return { ok: true, relation };
  }

  toggleAlliance(actor, target, actorState) {
    const key = this._pairKey(actor, target);
    if (this.alliances.has(key)) {
      this.alliances.delete(key);
      this.changeRelation(actor, target, -15);
      return { ok: true, active: false };
    }
    const cost = 25;
    if (!actorState || actorState.politicalPoints < cost) return { ok: false, reason: 'no-pp' };
    if (this.getRelation(actor, target) < 35) return { ok: false, reason: 'low-relations' };
    actorState.politicalPoints -= cost;
    this.alliances.add(key);
    this.changeRelation(actor, target, 10);
    return { ok: true, active: true };
  }

  toggleTrade(actor, target, actorState) {
    const key = this._pairKey(actor, target);
    if (this.trades.has(key)) {
      this.trades.delete(key);
      return { ok: true, active: false };
    }
    const cost = 15;
    if (!actorState || actorState.politicalPoints < cost) return { ok: false, reason: 'no-pp' };
    if (this.getRelation(actor, target) < 0) return { ok: false, reason: 'low-relations' };
    if (this.hasSanctions(actor, target) || this.hasSanctions(target, actor)) {
      return { ok: false, reason: 'sanctioned' };
    }
    actorState.politicalPoints -= cost;
    this.trades.add(key);
    this.changeRelation(actor, target, 8);
    return { ok: true, active: true };
  }

  toggleSanctions(actor, target, actorState) {
    const dirKey = `${actor}:${target}`;
    if (this.sanctions.has(dirKey)) {
      this.sanctions.delete(dirKey);
      return { ok: true, active: false };
    }
    const cost = 15;
    if (!actorState || actorState.politicalPoints < cost) return { ok: false, reason: 'no-pp' };
    actorState.politicalPoints -= cost;
    this.sanctions.add(dirKey);
    const pairKey = this._pairKey(actor, target);
    this.trades.delete(pairKey);
    this.alliances.delete(pairKey);
    this.changeRelation(actor, target, -25);
    return { ok: true, active: true };
  }

  onWarDeclared(a, b) {
    const key = this._pairKey(a, b);
    this.alliances.delete(key);
    this.trades.delete(key);
    this.relations.set(key, -85);
    this.worldTension = clamp(this.worldTension + 8, 0, 100);
  }

  getIncomeModifier(iso3) {
    let tradeCount = 0;
    for (const key of this.trades) {
      const [a, b] = key.split(':');
      if (a === iso3 || b === iso3) tradeCount++;
    }
    let sanctionCount = 0;
    for (const key of this.sanctions) {
      const [, to] = key.split(':');
      if (to === iso3) sanctionCount++;
    }
    const tradeBonus = Math.min(40, tradeCount * 10);
    const sanctionPenalty = Math.min(40, sanctionCount * 8);
    return tradeBonus - sanctionPenalty;
  }

  runDailyCycle() {
    for (const [key, val] of this.relations.entries()) {
      if (Math.abs(val) < 0.25) {
        this.relations.delete(key);
      } else {
        this.relations.set(key, val > 0 ? val - 0.15 : val + 0.15);
      }
    }
  }

  exportState() {
    return {
      relations: [...this.relations.entries()],
      alliances: [...this.alliances],
      trades: [...this.trades],
      sanctions: [...this.sanctions],
      worldTension: this.worldTension,
    };
  }

  importState(saved) {
    this.reset();
    if (!saved || typeof saved !== 'object') return;
    if (Array.isArray(saved.relations)) this.relations = new Map(saved.relations);
    if (Array.isArray(saved.alliances)) this.alliances = new Set(saved.alliances);
    if (Array.isArray(saved.trades)) this.trades = new Set(saved.trades);
    if (Array.isArray(saved.sanctions)) this.sanctions = new Set(saved.sanctions);
    if (Number.isFinite(saved.worldTension)) this.worldTension = clamp(saved.worldTension, 0, 100);
  }
}
