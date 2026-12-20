//! Legacy civilian save fields retained for backwards compatibility.
#[cfg(test)]
use crate::sim::State;

const MAX_POPULATION: f64 = 1_000_000_000_000.;
const MAX_COUNTRIES: usize = 2048;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Budget {
    Low,
    Standard,
    Expanded,
}

impl Budget {
    fn code(self) -> u8 {
        match self {
            Self::Low => 0,
            Self::Standard => 1,
            Self::Expanded => 2,
        }
    }

    fn from_code(code: u8) -> Option<Self> {
        match code {
            0 => Some(Self::Low),
            1 => Some(Self::Standard),
            2 => Some(Self::Expanded),
            _ => None,
        }
    }

    #[cfg(test)]
    fn cost_share(self) -> f64 {
        match self {
            Self::Low => 0.,
            Self::Standard => 0.05,
            Self::Expanded => 0.12,
        }
    }

    #[cfg(test)]
    fn growth_rate(self) -> f64 {
        match self {
            Self::Low => 0.000_005,
            Self::Standard => 0.000_020,
            Self::Expanded => 0.000_030,
        }
    }

    #[cfg(test)]
    fn stability_change(self) -> f64 {
        match self {
            Self::Low => -0.025,
            Self::Standard => 0.01,
            Self::Expanded => 0.035,
        }
    }
}

#[derive(Clone, Debug)]
pub struct Civic {
    // Stored so native saves from earlier builds remain readable.
    population: f64,
    baseline_population: f64,
    budget: Budget,
}

#[derive(Clone, Copy, Debug)]
#[cfg(test)]
pub struct DailyReport {
    pub spent: f64,
    pub population_change: f64,
    pub budget_reduced: bool,
}

impl Civic {
    pub fn new(population: u64) -> Self {
        let population = (population as f64).clamp(1., MAX_POPULATION);
        Self {
            population,
            baseline_population: population,
            budget: Budget::Standard,
        }
    }

    #[cfg(test)]
    pub fn population(&self) -> u64 {
        self.population.round() as u64
    }

    /// Domestic income bonus in percentage points from population growth.
    #[cfg(test)]
    pub fn income_bonus(&self) -> f64 {
        ((self.population / self.baseline_population - 1.) * 100.).clamp(0., 25.)
    }

    /// Move estimated residents with a transferred city. Move their share of
    /// baseline population too, keeping the growth calculation consistent.
    pub fn transfer_to(&mut self, recipient: &mut Self, requested: f64) {
        if !requested.is_finite() || requested <= 0. {
            return;
        }
        let ratio = self.population / self.baseline_population;
        let amount = requested
            .min((self.population - ratio).max(0.))
            .min((MAX_POPULATION - recipient.population).max(0.));
        let baseline = amount / ratio;
        self.population -= amount;
        self.baseline_population = (self.baseline_population - baseline).max(1.);
        recipient.population += amount;
        recipient.baseline_population += baseline;
    }

    #[cfg(test)]
    pub fn budget(&self) -> Budget {
        self.budget
    }

    /// A new budget applies at the next daily update.
    #[cfg(test)]
    pub fn set_budget(&mut self, budget: Budget) {
        self.budget = budget;
    }

    /// Estimated daily spending based on domestic income before foreign modifiers.
    #[cfg(test)]
    pub fn daily_cost(&self, state: &State) -> f64 {
        (state.income_with_modifier(0.) * self.budget.cost_share()).round()
    }

    /// Charge the treasury and advance population and stability once per day.
    /// An unaffordable budget falls back to low spending for this and future days.
    #[cfg(test)]
    pub fn day(&mut self, state: &mut State) -> DailyReport {
        let mut spent = self.daily_cost(state);
        let budget_reduced = spent > state.treasury;
        if budget_reduced {
            self.budget = Budget::Low;
            spent = 0.;
        }
        state.treasury = (state.treasury - spent).max(0.);
        let stability = state.stability.clamp(0., 100.);
        let growth = self.budget.growth_rate() * (0.75 + stability / 200.);
        let old_population = self.population;
        self.population = (self.population * (1. + growth)).min(MAX_POPULATION);
        state.stability = (stability + self.budget.stability_change()).clamp(0., 100.);
        DailyReport {
            spent,
            population_change: self.population - old_population,
            budget_reduced,
        }
    }
}

/// Encode in the same order as the game country list.
pub fn encode(countries: &[Civic]) -> Vec<u8> {
    let mut out = b"CIV2".to_vec();
    out.extend_from_slice(&(countries.len() as u32).to_le_bytes());
    for civic in countries {
        out.extend_from_slice(&civic.population.to_le_bytes());
        out.extend_from_slice(&civic.baseline_population.to_le_bytes());
        out.push(civic.budget.code());
    }
    out
}

pub fn decode(bytes: &[u8], count: usize) -> Option<Vec<Civic>> {
    let (bytes, legacy) = if let Some(bytes) = bytes.strip_prefix(b"CIV2") {
        (bytes, false)
    } else {
        (bytes.strip_prefix(b"CIV1")?, true)
    };
    let n = u32::from_le_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
    let record_size = if legacy { 9 } else { 17 };
    if n != count || n > MAX_COUNTRIES || bytes.len() != 4 + n * record_size {
        return None;
    }
    let mut countries = Vec::with_capacity(n);
    for chunk in bytes[4..].chunks_exact(record_size) {
        let population = f64::from_le_bytes(chunk[..8].try_into().ok()?);
        let baseline_population = if legacy {
            population
        } else {
            f64::from_le_bytes(chunk[8..16].try_into().ok()?)
        };
        if !population.is_finite()
            || !(1. ..=MAX_POPULATION).contains(&population)
            || !baseline_population.is_finite()
            || !(1. ..=MAX_POPULATION).contains(&baseline_population)
            || baseline_population > population
        {
            return None;
        }
        countries.push(Civic {
            population,
            baseline_population,
            budget: Budget::from_code(chunk[record_size - 1])?,
        });
    }
    Some(countries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transfer_conserves_population_and_growth_ratio() {
        let mut state = State::new("FRA");
        let mut from = Civic::new(1_000_000);
        let mut to = Civic::new(2_000_000);
        for _ in 0..100 {
            from.day(&mut state);
        }
        let bonus = from.income_bonus();
        let total = from.population + to.population;
        from.transfer_to(&mut to, 100_000.);
        assert!((from.population + to.population - total).abs() < 1e-7);
        assert!((from.income_bonus() - bonus).abs() < 1e-8);
        assert!(decode(&encode(&[from.clone(), to.clone()]), 2).is_some());
        from.transfer_to(&mut to, f64::INFINITY);
        assert!(from.population >= 1.);
    }

    #[test]
    fn services_charge_and_affect_population_and_stability() {
        let mut state = State::new("FRA");
        state.treasury = 100_000_000.;
        let mut civic = Civic::new(1_000_000);
        civic.set_budget(Budget::Expanded);
        let cost = civic.daily_cost(&state);
        let stability = state.stability;
        let report = civic.day(&mut state);
        assert_eq!(report.spent, cost);
        assert_eq!(state.treasury, 100_000_000. - cost);
        assert!(report.population_change > 0.);
        assert!(state.stability > stability);
        assert!(!report.budget_reduced);
    }

    #[test]
    fn unaffordable_budget_falls_back_without_debt() {
        let mut state = State::new("FRA");
        state.treasury = 0.;
        let mut civic = Civic::new(1000);
        let stability = state.stability;
        let report = civic.day(&mut state);
        assert!(report.budget_reduced);
        assert_eq!(report.spent, 0.);
        assert_eq!(state.treasury, 0.);
        assert_eq!(civic.budget(), Budget::Low);
        assert!(state.stability < stability);
    }

    #[test]
    fn roundtrip_preserves_fractional_population_and_rejects_corruption() {
        let mut state = State::new("FRA");
        let mut civic = Civic::new(1000);
        civic.day(&mut state);
        civic.set_budget(Budget::Expanded);
        let bytes = encode(&[civic.clone()]);
        let restored = decode(&bytes, 1).unwrap();
        assert_eq!(restored[0].population, civic.population);
        assert_eq!(restored[0].budget(), Budget::Expanded);
        assert_eq!(restored[0].income_bonus(), civic.income_bonus());
        assert!(decode(&bytes, 2).is_none());
        for n in 0..bytes.len() {
            assert!(decode(&bytes[..n], 1).is_none());
        }
        let mut bad = bytes.clone();
        bad[8..16].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(decode(&bad, 1).is_none());
        let mut bad = bytes;
        bad[24] = 3;
        assert!(decode(&bad, 1).is_none());
    }

    #[test]
    fn population_growth_bonus_is_capped_and_legacy_starts_at_zero() {
        let mut civic = Civic::new(1000);
        civic.population = 1010.;
        assert!((civic.income_bonus() - 1.).abs() < 1e-9);
        civic.population = 1400.;
        assert_eq!(civic.income_bonus(), 25.);

        let mut legacy = b"CIV1".to_vec();
        legacy.extend_from_slice(&1u32.to_le_bytes());
        legacy.extend_from_slice(&civic.population.to_le_bytes());
        legacy.push(Budget::Expanded.code());
        let restored = decode(&legacy, 1).unwrap();
        assert_eq!(restored[0].income_bonus(), 0.);
        assert_eq!(restored[0].budget(), Budget::Expanded);

        let mut bad = encode(&[civic]);
        bad[16..24].copy_from_slice(&2000f64.to_le_bytes());
        assert!(decode(&bad, 1).is_none());
    }
}
