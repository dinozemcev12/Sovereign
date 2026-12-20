use crate::{
    sim::State,
    territory::Territory,
    world::{City, Country},
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    pub country: usize,
    pub city: usize,
    pub kind: usize,
}

#[derive(Default, Debug)]
pub struct Placements {
    records: Vec<Placement>,
}
impl Placements {
    pub fn records(&self) -> &[Placement] {
        &self.records
    }

    // Call this instead of State::build to keep spending and placement atomic.
    pub fn build(
        &mut self,
        country: usize,
        city: usize,
        kind: usize,
        countries: &[Country],
        cities: &[City],
        territory: &Territory,
        state: &mut State,
    ) -> bool {
        let Some(place) = cities.get(city) else {
            return false;
        };
        if territory.owner_at(countries, place.point) != Some(country) || !state.build(kind) {
            return false;
        }
        self.records.push(Placement {
            country,
            city,
            kind,
        });
        true
    }

    pub fn demolish(&mut self, index: usize, country: usize, state: &mut State) -> bool {
        let Some(r) = self.records.get(index).copied() else {
            return false;
        };
        let costs = [
            15_000_000.,
            9_000_000.,
            12_000_000.,
            14_000_000.,
            18_000_000.,
        ];
        if r.country != country || r.kind >= 5 || state.buildings[r.kind] == 0 {
            return false;
        }
        state.buildings[r.kind] -= 1;
        state.treasury += costs[r.kind] * 0.5;
        self.records.remove(index);
        true
    }

    /// Reassign existing buildings after a territorial transfer. Counts move
    /// with each city; treasury balances remain unchanged. If a destination
    /// would exceed the per-type limit, no records or states are modified.
    pub fn reconcile(
        &mut self,
        countries: &[Country],
        cities: &[City],
        territory: &Territory,
        states: &mut [State],
    ) -> bool {
        if countries.len() != states.len() {
            return false;
        }
        let mut counts: Vec<[i16; 5]> = states.iter().map(|s| s.buildings.map(i16::from)).collect();
        let mut records = self.records.clone();
        for r in &mut records {
            let Some(city) = cities.get(r.city) else {
                return false;
            };
            let Some(owner) = territory.owner_at(countries, city.point) else {
                return false;
            };
            if r.country >= counts.len() || r.kind >= 5 {
                return false;
            }
            if r.country != owner {
                counts[r.country][r.kind] -= 1;
                counts[owner][r.kind] += 1;
                r.country = owner;
            }
        }
        if counts.iter().flatten().any(|&n| !(0..=10).contains(&n)) {
            return false;
        }
        for (state, counts) in states.iter_mut().zip(counts) {
            state.buildings = counts.map(|n| n as u8);
        }
        self.records = records;
        true
    }

    // Payload can be appended to a save. Indices refer to the embedded world data.
    pub fn encode(&self) -> Vec<u8> {
        let mut out = b"SVP1".to_vec();
        out.extend_from_slice(&(self.records.len() as u32).to_le_bytes());
        for r in &self.records {
            for n in [r.country, r.city, r.kind] {
                out.extend_from_slice(&(n as u32).to_le_bytes());
            }
        }
        out
    }

    pub fn decode(
        bytes: &[u8],
        countries: &[Country],
        cities: &[City],
        territory: &Territory,
    ) -> Option<Self> {
        if bytes.len() < 8 || &bytes[..4] != b"SVP1" {
            return None;
        }
        let n = u32::from_le_bytes(bytes[4..8].try_into().ok()?) as usize;
        if bytes.len() != 8usize.checked_add(n.checked_mul(12)?)? {
            return None;
        }
        let mut records = Vec::with_capacity(n);
        let mut counts = vec![[0u8; 5]; countries.len()];
        for chunk in bytes[8..].chunks_exact(12) {
            let read = |i| u32::from_le_bytes(chunk[i..i + 4].try_into().unwrap()) as usize;
            let r = Placement {
                country: read(0),
                city: read(4),
                kind: read(8),
            };
            let city = cities.get(r.city)?;
            if r.kind >= 5 || territory.owner_at(countries, city.point) != Some(r.country) {
                return None;
            }
            counts[r.country][r.kind] = counts[r.country][r.kind].checked_add(1)?;
            if counts[r.country][r.kind] > 10 {
                return None;
            }
            records.push(r);
        }
        Some(Self { records })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn owned_city_build_and_roundtrip() {
        let (countries, cities) = crate::world::load_world();
        let (country, city) = cities
            .iter()
            .enumerate()
            .find_map(|(i, city)| {
                countries
                    .iter()
                    .position(|c| c.contains(city.point))
                    .map(|c| (c, i))
            })
            .unwrap();
        let mut state = State::new(&countries[country].id);
        state.treasury = 20_000_000.;
        let mut p = Placements::default();
        let territory = Territory::default();
        assert!(!p.build(
            country,
            cities.len(),
            0,
            &countries,
            &cities,
            &territory,
            &mut state
        ));
        assert!(p.build(country, city, 0, &countries, &cities, &territory, &mut state));
        assert_eq!(state.buildings[0], 1);
        let bytes = p.encode();
        let restored = Placements::decode(&bytes, &countries, &cities, &territory).unwrap();
        assert_eq!(p.records(), restored.records());
        assert!(
            Placements::decode(&bytes[..bytes.len() - 1], &countries, &cities, &territory)
                .is_none()
        );
    }
}
