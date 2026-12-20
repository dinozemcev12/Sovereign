//! Presentation data for the civilian economy panel.
//! The simulation remains the authority for totals and construction.
use crate::{diplomacy::Diplomacy, politics::Politics, sim::State};

pub struct EconomyView<'a> {
    state: &'a State,
    politics: &'a Politics,
    diplomacy: &'a Diplomacy,
    country: &'a str,
    population_bonus: f64,
    services_cost: f64,
    city_bonus: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct BuildingOption {
    pub kind: usize,
    pub name: &'static str,
    pub cost: f64,
    pub count: u8,
    pub affordable: bool,
    pub at_limit: bool,
}

impl<'a> EconomyView<'a> {
    pub fn new(
        state: &'a State,
        politics: &'a Politics,
        diplomacy: &'a Diplomacy,
        country: &'a str,
        population_bonus: f64,
        services_cost: f64,
        city_bonus: f64,
    ) -> Self {
        Self {
            state,
            politics,
            diplomacy,
            country,
            population_bonus,
            services_cost,
            city_bonus,
        }
    }

    /// Daily income including the same additive modifiers used by the simulation.
    pub fn daily_income(&self) -> f64 {
        self.state.income_with_city_bonus(
            self.politics.income_modifier()
                + self.diplomacy.income_modifier(self.country) as f64
                + self.population_bonus,
            self.city_bonus,
        )
    }

    /// Ordered labels and values, suitable for a two-column panel.
    pub fn rows(&self, english: bool) -> Vec<(String, String)> {
        let label = |ru: &'static str, en: &'static str| if english { en } else { ru };
        let money = |n: f64| {
            if english {
                format!("{:.2} M", n / 1_000_000.)
            } else {
                format!("{:.2} млн", n / 1_000_000.)
            }
        };
        let pct = |n: f64| format!("{n:+.1}%");
        let s = self.state;
        let building_income = s
            .buildings
            .iter()
            .zip([200_000., 120_000., 160_000., 100_000., 0.])
            .map(|(&count, amount)| count as f64 * amount)
            .sum::<f64>();
        let economy = [0., 25., 10., 5., -15., -30.]
            .get(s.economy_tier as usize)
            .copied()
            .unwrap_or(0.);
        let policy = [0., 0., -5., -10., -15., -20.]
            .get(s.manpower_tier as usize)
            .copied()
            .unwrap_or(0.);
        vec![
            (label("Казна", "Treasury").into(), money(s.treasury)),
            (
                label("Доход в день", "Daily income").into(),
                money(self.daily_income()),
            ),
            (
                label("Расходы на услуги", "Services cost").into(),
                money(self.services_cost),
            ),
            (
                label("Итог в день", "Daily balance").into(),
                money(self.daily_income() - self.services_cost),
            ),
            (
                label("Базовый доход", "Base income").into(),
                money(s.base_income),
            ),
            (
                label("Доход построек", "Building income").into(),
                money(building_income),
            ),
            (
                label("Доход городов", "City income").into(),
                money(self.city_bonus),
            ),
            (
                label("Экономический закон", "Economic law").into(),
                pct(economy),
            ),
            (
                label("Людские ресурсы", "Manpower policy").into(),
                pct(policy),
            ),
            (
                label("Правящая партия", "Ruling party").into(),
                pct(self.politics.income_modifier()),
            ),
            (
                label("Дипломатия", "Diplomacy").into(),
                pct(self.diplomacy.income_modifier(self.country) as f64),
            ),
            (
                label("Население", "Population").into(),
                pct(self.population_bonus),
            ),
            (
                label("Бонус построек", "Building bonus").into(),
                pct(s.buildings[4] as f64 * 8. + s.buildings[3] as f64 * 2.),
            ),
            (
                label("Полит. очки в час", "Political points/hour").into(),
                format!("{:.2}", s.point_rate() + self.politics.point_modifier()),
            ),
        ]
    }

    pub fn building_options(&self, english: bool) -> Vec<BuildingOption> {
        let names = if english {
            ["Factory", "Farm", "Mine", "Power plant", "Infrastructure"]
        } else {
            [
                "Завод",
                "Агрокомплекс",
                "Шахта",
                "Электростанция",
                "Инфраструктура",
            ]
        };
        let costs = [
            15_000_000.,
            9_000_000.,
            12_000_000.,
            14_000_000.,
            18_000_000.,
        ];
        (0..5)
            .map(|kind| BuildingOption {
                kind,
                name: names[kind],
                cost: costs[kind],
                count: self.state.buildings[kind],
                affordable: self.state.treasury >= costs[kind],
                at_limit: self.state.buildings[kind] >= 10,
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn totals_follow_simulation_and_building_limits() {
        let mut s = State::new("FRA");
        s.treasury = 10_000_000.;
        s.buildings[1] = 10;
        let p = Politics::new("FRA", 0);
        let mut d = Diplomacy::default();
        d.change("FRA", "DEU", 40.);
        let mut points = 100.;
        d.toggle_trade("FRA", "DEU", &mut points).unwrap();
        let v = EconomyView::new(&s, &p, &d, "FRA", 0., 100., 0.);
        assert_eq!(
            v.daily_income(),
            s.income_with_modifier(p.income_modifier() + 10.)
        );
        let options = v.building_options(true);
        assert!(!options[0].affordable);
        assert!(options[1].affordable && options[1].at_limit);
        assert_eq!(options[1].name, "Farm");
        assert_eq!(v.rows(true)[1].0, "Daily income");
        assert_eq!(v.rows(false)[1].0, "Доход в день");
    }
}
