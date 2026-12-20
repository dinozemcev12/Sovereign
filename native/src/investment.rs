//! City population totals used by the economy map and country overview.
#[cfg(test)]
use crate::{placements::Placements, sim::State};
use crate::{
    territory::Territory,
    world::{City, Country, CountryIndex},
};

/// Cached original country for each city. Construct once after loading the world.
#[derive(Debug)]
pub struct InvestmentSites {
    by_base: Vec<Vec<usize>>,
}

impl InvestmentSites {
    #[cfg(test)]
    pub fn new(countries: &[Country], cities: &[City]) -> Self {
        let mut by_base = vec![Vec::new(); countries.len()];
        for (city, place) in cities.iter().enumerate() {
            if let Some(base) = countries.iter().position(|c| c.contains(place.point)) {
                by_base[base].push(city);
            }
        }
        Self { by_base }
    }
    pub fn new_indexed(countries: &[Country], cities: &[City], index: &CountryIndex) -> Self {
        let mut by_base = vec![Vec::new(); countries.len()];
        for (city, place) in cities.iter().enumerate() {
            if let Some(base) = index.country_at(countries, place.point) {
                by_base[base].push(city);
            }
        }
        Self { by_base }
    }
    /// Population of mapped cities, accounting for current territorial ownership.
    #[cfg(test)]
    pub fn populations(
        &self,
        countries: &[Country],
        cities: &[City],
        territory: &Territory,
    ) -> Vec<u64> {
        self.ownership_and_populations(countries, cities, territory)
            .1
    }

    /// Build city-to-owner lookup and aggregate population in one geometry pass.
    pub fn ownership_and_populations(
        &self,
        cities: &[City],
        territory: &Territory,
    ) -> (Vec<Option<usize>>, Vec<u64>) {
        let mut owners = vec![None; cities.len()];
        let mut populations = vec![0u64; self.by_base.len()];
        let mut claimed = vec![false; self.by_base.len()];
        for claim in territory.claims() {
            if let Some(has_claim) = claimed.get_mut(claim.base) {
                *has_claim = true;
            }
        }
        for (base, indices) in self.by_base.iter().enumerate() {
            let whole_country_owner = territory.country_owner(base);
            for &index in indices {
                if let Some(city) = cities.get(index) {
                    let owner = if claimed[base] {
                        territory.owner_in_known_base(base, city.point)
                    } else {
                        Some(whole_country_owner)
                    };
                    if let Some(owner) = owner {
                        owners[index] = Some(owner);
                        populations[owner] =
                            populations[owner].saturating_add(city.population as u64);
                    }
                }
            }
        }
        (owners, populations)
    }
}

/// Legacy monthly investment policy retained for migration fixtures.
#[cfg(test)]
pub fn invest_month(
    month: u64,
    player: Option<usize>,
    states: &mut [State],
    placements: &mut Placements,
    countries: &[Country],
    cities: &[City],
    territory: &Territory,
    sites: &InvestmentSites,
) -> Vec<usize> {
    if states.len() != countries.len() || sites.by_base.len() != countries.len() {
        return Vec::new();
    }
    // Only cities in countries with territorial claims need a geometry lookup.
    let mut changed = vec![false; countries.len()];
    for claim in territory.claims() {
        if let Some(flag) = changed.get_mut(claim.base) {
            *flag = true;
        }
    }
    let mut owned = vec![Vec::new(); countries.len()];
    for (base, city_indices) in sites.by_base.iter().enumerate() {
        if changed[base] {
            for &city in city_indices {
                if let Some(place) = cities.get(city) {
                    if let Some(owner) = territory.owner_in(countries, base, place.point) {
                        owned[owner].push(city);
                    }
                }
            }
        } else {
            owned[base].extend_from_slice(city_indices);
        }
    }
    let mut built = Vec::new();
    for (country, state) in states.iter_mut().enumerate() {
        if player == Some(country) || owned[country].is_empty() {
            continue;
        }
        let first_kind = ((month % 5) as usize + (country % 5) * 3) % 5;
        let kind = (0..5).map(|n| (first_kind + n) % 5).find(|&kind| {
            let mut projected = state.clone();
            projected.build(kind)
                && projected.treasury >= (projected.income_with_modifier(0.) * 15.).max(10_000_000.)
        });
        let Some(kind) = kind else { continue };
        let choices = &owned[country];
        let first_city =
            ((month % choices.len() as u64) as usize + country % choices.len()) % choices.len();
        let city = choices[first_city];
        if placements.build(country, city, kind, countries, cities, territory, state) {
            built.push(country);
        }
    }
    built
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::Point;

    fn world() -> (Vec<Country>, Vec<City>) {
        let p = |x, y| Point { x, y };
        let countries = (0..2)
            .map(|i| {
                let x = i as f32 * 20.;
                Country {
                    id: format!("C{i}"),
                    name: String::new(),
                    name_ru: String::new(),
                    polygons: vec![vec![vec![
                        p(x, 0.),
                        p(x + 10., 0.),
                        p(x + 10., 10.),
                        p(x, 10.),
                    ]]],
                    bounds: [x, 0., x + 10., 10.],
                    label: p(x + 5., 5.),
                }
            })
            .collect();
        let cities = vec![City {
            name: "City".into(),
            name_en: "City".into(),
            point: p(5., 5.),
            population: 1000,
        }];
        (countries, cities)
    }

    #[test]
    fn builds_only_for_ai_with_reserves_and_respects_transfers() {
        let (countries, cities) = world();
        let sites = InvestmentSites::new(&countries, &cities);
        let mut states = vec![State::new("C0"), State::new("C1")];
        for state in &mut states {
            state.treasury = 200_000_000.;
        }
        let mut placements = Placements::default();
        let mut territory = Territory::default();
        assert!(invest_month(
            1,
            Some(0),
            &mut states,
            &mut placements,
            &countries,
            &cities,
            &territory,
            &sites
        )
        .is_empty());
        let p = |x, y| Point { x, y };
        territory
            .transfer(
                &countries,
                0,
                0,
                1,
                vec![p(4., 4.), p(6., 4.), p(6., 6.), p(4., 6.)],
            )
            .unwrap();
        assert_eq!(
            invest_month(
                2,
                Some(0),
                &mut states,
                &mut placements,
                &countries,
                &cities,
                &territory,
                &sites
            ),
            vec![1]
        );
        assert_eq!(placements.records()[0].country, 1);
        states[1].treasury = 1.;
        assert!(invest_month(
            3,
            Some(0),
            &mut states,
            &mut placements,
            &countries,
            &cities,
            &territory,
            &sites
        )
        .is_empty());
    }

    #[test]
    fn rotates_choices_and_preserves_reserve() {
        let (countries, cities) = world();
        let sites = InvestmentSites::new(&countries, &cities);
        let mut states = vec![State::new("C0"), State::new("C1")];
        states[0].treasury = 100_000_000.;
        let mut placements = Placements::default();
        let territory = Territory::default();
        for month in 1..=2 {
            assert_eq!(
                invest_month(
                    month,
                    None,
                    &mut states,
                    &mut placements,
                    &countries,
                    &cities,
                    &territory,
                    &sites
                ),
                vec![0]
            );
        }
        assert_ne!(placements.records()[0].kind, placements.records()[1].kind);
        assert!(states[0].treasury >= (states[0].income_with_modifier(0.) * 15.).max(10_000_000.));
    }
}
