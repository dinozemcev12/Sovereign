//! Persistent, one-time civilian development milestones for a player country.
use crate::sim::State;

const TITLES: [&str; 5] = [
    "Построить 3 объекта",
    "Увеличить внутренний доход на 15%",
    "Повысить стабильность на 5%",
    "Заключить торговое соглашение",
    "Принять экономический закон второго уровня",
];
const POINTS: [f64; 5] = [75., 100., 60., 50., 80.];
const TREASURY: [f64; 5] = [3_000_000., 5_000_000., 2_000_000., 2_000_000., 3_000_000.];

#[derive(Clone, Debug)]
pub struct Objectives {
    country: String,
    buildings: u16,
    income: f64,
    stability: f64,
    completed: u8,
}

#[derive(Clone, Debug)]
pub struct ObjectiveRow {
    pub title: &'static str,
    pub progress: f64,
    pub complete: bool,
    pub reward_points: f64,
    pub reward_treasury: f64,
}

impl Objectives {
    pub fn new(country: &str, state: &State) -> Self {
        Self::new_with_income(country, state, state.income_with_modifier(0.))
    }

    pub fn new_with_income(country: &str, state: &State, daily_income: f64) -> Self {
        Self {
            country: country.into(),
            buildings: state.buildings.iter().map(|&n| n as u16).sum(),
            income: daily_income.max(1.),
            stability: state.stability.clamp(0., 100.),
            completed: 0,
        }
    }

    pub fn country(&self) -> &str {
        &self.country
    }

    fn progress(&self, state: &State, trade_count: usize, daily_income: f64) -> [f64; 5] {
        let buildings: u16 = state.buildings.iter().map(|&n| n as u16).sum();
        let building_target = self.buildings.saturating_add(3).min(50);
        let building_delta = building_target.saturating_sub(self.buildings);
        let stability_target = (self.stability + 5.).min(100.);
        let stability_delta = stability_target - self.stability;
        let values = [
            if building_delta == 0 {
                1.
            } else {
                buildings.saturating_sub(self.buildings) as f64 / building_delta as f64
            },
            (daily_income - self.income) / (self.income * 0.15),
            if stability_delta <= 0. {
                1.
            } else {
                (state.stability - self.stability) / stability_delta
            },
            if trade_count > 0 { 1. } else { 0. },
            if state.economy_tier >= 2 { 1. } else { 0. },
        ];
        values.map(|n| if n.is_finite() { n.clamp(0., 1.) } else { 0. })
    }

    /// Award each milestone once, even if its condition later becomes false.
    /// Returns the indices newly completed on this update.
    pub fn update(&mut self, state: &mut State, trade_count: usize) -> Vec<usize> {
        let income = state.income_with_modifier(0.);
        self.update_with_income(state, trade_count, income)
    }

    pub fn update_with_income(
        &mut self,
        state: &mut State,
        trade_count: usize,
        daily_income: f64,
    ) -> Vec<usize> {
        let progress = self.progress(state, trade_count, daily_income);
        let mut finished = Vec::new();
        for (i, p) in progress.into_iter().enumerate() {
            if p >= 1. && self.completed & (1 << i) == 0 {
                self.completed |= 1 << i;
                state.points += POINTS[i];
                state.treasury += TREASURY[i];
                finished.push(i);
            }
        }
        finished
    }

    pub fn rows(&self, state: &State, trade_count: usize) -> Vec<ObjectiveRow> {
        self.rows_with_income(state, trade_count, state.income_with_modifier(0.))
    }

    pub fn rows_with_income(
        &self,
        state: &State,
        trade_count: usize,
        daily_income: f64,
    ) -> Vec<ObjectiveRow> {
        self.progress(state, trade_count, daily_income)
            .into_iter()
            .enumerate()
            .map(|(i, p)| {
                let complete = self.completed & (1 << i) != 0;
                ObjectiveRow {
                    title: TITLES[i],
                    progress: if complete { 1. } else { p },
                    complete,
                    reward_points: POINTS[i],
                    reward_treasury: TREASURY[i],
                }
            })
            .collect()
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut out = b"OBJ1".to_vec();
        out.push(self.country.len() as u8);
        out.extend_from_slice(self.country.as_bytes());
        out.extend_from_slice(&self.buildings.to_le_bytes());
        out.extend_from_slice(&self.income.to_le_bytes());
        out.extend_from_slice(&self.stability.to_le_bytes());
        out.push(self.completed);
        out
    }

    pub fn decode(bytes: &[u8]) -> Option<Self> {
        let bytes = bytes.strip_prefix(b"OBJ1")?;
        let (&n, bytes) = bytes.split_first()?;
        let n = n as usize;
        if n == 0 || n > 8 || bytes.len() != n + 19 {
            return None;
        }
        let country = std::str::from_utf8(&bytes[..n]).ok()?.to_owned();
        if !country
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return None;
        }
        let b = &bytes[n..];
        let buildings = u16::from_le_bytes(b[..2].try_into().ok()?);
        let income = f64::from_le_bytes(b[2..10].try_into().ok()?);
        let stability = f64::from_le_bytes(b[10..18].try_into().ok()?);
        let completed = b[18];
        if buildings > 50
            || !income.is_finite()
            || income < 1.
            || !stability.is_finite()
            || !(0. ..=100.).contains(&stability)
            || completed & !0b11111 != 0
        {
            return None;
        }
        Some(Self {
            country,
            buildings,
            income,
            stability,
            completed,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn income_goal_tracks_the_actual_simulated_income() {
        let mut state = State::new("FRA");
        let mut goals = Objectives::new_with_income("FRA", &state, 1_000_000.);
        assert_eq!(
            goals.rows_with_income(&state, 0, 1_075_000.)[1].progress,
            0.5
        );
        assert!(goals
            .update_with_income(&mut state, 0, 1_150_000.)
            .contains(&1));
        let restored = Objectives::decode(&goals.encode()).unwrap();
        assert!(restored.rows_with_income(&state, 0, 1_000_000.)[1].complete);
    }

    #[test]
    fn milestones_award_once_and_survive_reload() {
        let mut state = State::new("FRA");
        let mut goals = Objectives::new("FRA", &state);
        state.buildings[0] = 3;
        state.economy_tier = 2;
        let before = state.points;
        let finished = goals.update(&mut state, 1);
        assert!(finished.contains(&0) && finished.contains(&3) && finished.contains(&4));
        assert!(state.points > before);
        let restored = Objectives::decode(&goals.encode()).unwrap();
        assert_eq!(restored.country(), "FRA");
        goals = restored;
        let before = state.points;
        state.buildings[0] = 0;
        assert!(goals.update(&mut state, 0).is_empty());
        assert_eq!(state.points, before);
        assert!(goals.rows(&state, 0)[0].complete);
    }

    #[test]
    fn rejects_bad_or_truncated_data() {
        let goals = Objectives::new("FRA", &State::new("FRA"));
        let bytes = goals.encode();
        for n in 0..bytes.len() {
            assert!(Objectives::decode(&bytes[..n]).is_none());
        }
        let mut bad = bytes.clone();
        *bad.last_mut().unwrap() = 0xff;
        assert!(Objectives::decode(&bad).is_none());
        let mut bad = bytes;
        bad[10..18].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(Objectives::decode(&bad).is_none());
    }
}
