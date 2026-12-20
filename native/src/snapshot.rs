use crate::{
    civic::{self, Civic},
    crisis::CrisisManager,
    diplomacy::Diplomacy,
    objectives::Objectives,
    placements::Placements,
    politics::Politics,
    sim::{self, State},
    territory::Territory,
    world::{City, Country},
};

pub fn encode_profile(
    d: &Diplomacy,
    p: &[Politics],
    placements: &Placements,
    states: &[State],
    territory: &Territory,
    crises: &CrisisManager,
    objectives: &Objectives,
    civic: &[Civic],
    archived: &[Objectives],
) -> Vec<u8> {
    let inner = encode_session(
        d, p, placements, states, territory, crises, objectives, civic,
    );
    let mut out = b"SVX9".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&(archived.len() as u32).to_le_bytes());
    for goal in archived {
        let bytes = goal.encode();
        out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&bytes);
    }
    // The inner format stores country and city indices. Reject a different
    // ordered dataset before interpreting those indices.
    let mut tagged = b"SV10".to_vec();
    tagged.extend_from_slice(&crate::world::dataset_fingerprint().to_le_bytes());
    tagged.extend_from_slice(&out);
    tagged
}

pub fn decode_profile(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
) -> Option<(
    Diplomacy,
    Vec<Politics>,
    Placements,
    Territory,
    CrisisManager,
    Option<Objectives>,
    Option<Vec<Civic>>,
    Vec<Objectives>,
)> {
    fn part<'a>(bytes: &mut &'a [u8]) -> Option<&'a [u8]> {
        let n = u32::from_le_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        let part = bytes.get(4..end)?;
        *bytes = bytes.get(end..)?;
        Some(part)
    }
    let b = if let Some(tagged) = b.strip_prefix(b"SV10") {
        let fingerprint = u64::from_le_bytes(tagged.get(..8)?.try_into().ok()?);
        if fingerprint != crate::world::dataset_fingerprint() {
            return None;
        }
        tagged.get(8..)?
    } else {
        // Earlier saves lack a dataset fingerprint and retain their legacy
        // index-based interpretation.
        b
    };
    let Some(mut rest) = b.strip_prefix(b"SVX9") else {
        let (d, p, l, t, c, o, v) = decode_session(b, countries, cities, states)?;
        return Some((d, p, l, t, c, o, v, Vec::new()));
    };
    let inner = part(&mut rest)?;
    let count = u32::from_le_bytes(rest.get(..4)?.try_into().ok()?) as usize;
    rest = &rest[4..];
    if count > countries.len() {
        return None;
    }
    let mut archived = Vec::with_capacity(count);
    let mut ids = std::collections::BTreeSet::new();
    for _ in 0..count {
        let goal = Objectives::decode(part(&mut rest)?)?;
        if !countries.iter().any(|c| c.id == goal.country())
            || !ids.insert(goal.country().to_owned())
        {
            return None;
        }
        archived.push(goal);
    }
    if !rest.is_empty() {
        return None;
    }
    let (d, p, l, t, c, o, v) = decode_session(inner, countries, cities, states)?;
    if o.as_ref().is_some_and(|g| ids.contains(g.country())) {
        return None;
    }
    Some((d, p, l, t, c, o, v, archived))
}

pub fn encode_session(
    d: &Diplomacy,
    p: &[Politics],
    placements: &Placements,
    states: &[State],
    territory: &Territory,
    crises: &CrisisManager,
    objectives: &Objectives,
    civic: &[Civic],
) -> Vec<u8> {
    let inner = encode_campaign(d, p, placements, states, territory, crises, objectives);
    let mut out = b"SVX8".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&civic::encode(civic));
    out
}

pub fn decode_session(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
) -> Option<(
    Diplomacy,
    Vec<Politics>,
    Placements,
    Territory,
    CrisisManager,
    Option<Objectives>,
    Option<Vec<Civic>>,
)> {
    let (inner, civic) = if let Some(b) = b.strip_prefix(b"SVX8") {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        (
            b.get(4..end)?,
            Some(civic::decode(b.get(end..)?, countries.len())?),
        )
    } else {
        (b, None)
    };
    let (d, p, places, territory, crises, objectives) =
        decode_campaign(inner, countries, cities, states)?;
    Some((d, p, places, territory, crises, objectives, civic))
}

pub fn encode_campaign(
    d: &Diplomacy,
    p: &[Politics],
    placements: &Placements,
    states: &[State],
    territory: &Territory,
    crises: &CrisisManager,
    objectives: &Objectives,
) -> Vec<u8> {
    let inner = encode_with_crises(d, p, placements, states, territory, crises);
    let mut out = b"SVX7".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&objectives.encode());
    out
}

pub fn decode_campaign(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
) -> Option<(
    Diplomacy,
    Vec<Politics>,
    Placements,
    Territory,
    CrisisManager,
    Option<Objectives>,
)> {
    let (inner, objectives) = if let Some(b) = b.strip_prefix(b"SVX7") {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        (b.get(4..end)?, Some(Objectives::decode(b.get(end..)?)?))
    } else {
        (b, None)
    };
    let (d, p, places, territory, crises) = decode_with_crises(inner, countries, cities, states)?;
    Some((d, p, places, territory, crises, objectives))
}

pub fn encode_with_crises(
    d: &Diplomacy,
    p: &[Politics],
    placements: &Placements,
    states: &[State],
    territory: &Territory,
    crises: &CrisisManager,
) -> Vec<u8> {
    let inner = encode(d, p, placements, states, territory);
    let mut out = b"SVX6".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&crises.encode());
    out
}
pub fn decode_with_crises(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
) -> Option<(
    Diplomacy,
    Vec<Politics>,
    Placements,
    Territory,
    CrisisManager,
)> {
    let (inner, crises) = if let Some(b) = b.strip_prefix(b"SVX6") {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        (b.get(4..end)?, CrisisManager::decode(b.get(end..)?)?)
    } else {
        (b, CrisisManager::default())
    };
    let (d, p, places, t) = decode(inner, countries, cities, states)?;
    Some((d, p, places, t, crises))
}

fn encode_core(diplomacy: &Diplomacy, politics: &[Politics]) -> Vec<u8> {
    fn part(out: &mut Vec<u8>, data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(data);
    }
    let mut out = b"SVX2".to_vec();
    part(&mut out, &diplomacy.encode());
    out.extend_from_slice(&(politics.len() as u32).to_le_bytes());
    for p in politics {
        part(&mut out, &p.encode());
    }
    out
}

fn decode_core(mut b: &[u8], count: usize) -> Option<(Diplomacy, Vec<Politics>)> {
    fn part<'a>(b: &mut &'a [u8]) -> Option<&'a [u8]> {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        let data = b.get(4..end)?;
        *b = b.get(end..)?;
        Some(data)
    }
    b = b.strip_prefix(b"SVX2")?;
    let d = Diplomacy::decode(part(&mut b)?)?;
    let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
    b = &b[4..];
    if n != count || n > 1000 {
        return None;
    }
    let mut p = Vec::with_capacity(n);
    for _ in 0..n {
        p.push(Politics::decode(part(&mut b)?)?);
    }
    if !b.is_empty() {
        return None;
    }
    Some((d, p))
}

fn encode_v3(d: &Diplomacy, p: &[Politics], placements: &Placements) -> Vec<u8> {
    let core = encode_core(d, p);
    let mut out = b"SVX3".to_vec();
    out.extend_from_slice(&(core.len() as u32).to_le_bytes());
    out.extend_from_slice(&core);
    out.extend_from_slice(&placements.encode());
    out
}
fn decode_v3(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    territory: &Territory,
) -> Option<(Diplomacy, Vec<Politics>, Placements)> {
    if b.starts_with(b"SVX2") {
        let (d, p) = decode_core(b, countries.len())?;
        return Some((d, p, Placements::default()));
    }
    let b = b.strip_prefix(b"SVX3")?;
    let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
    let end = 4usize.checked_add(n)?;
    let (d, p) = decode_core(b.get(4..end)?, countries.len())?;
    let placements = Placements::decode(b.get(end..)?, countries, cities, territory)?;
    Some((d, p, placements))
}

pub fn encode(
    d: &Diplomacy,
    p: &[Politics],
    placements: &Placements,
    states: &[State],
    territory: &Territory,
) -> Vec<u8> {
    let inner = encode_v4(d, p, placements, states);
    let mut out = b"SVX5".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&territory.encode());
    out
}

fn encode_v4(d: &Diplomacy, p: &[Politics], placements: &Placements, states: &[State]) -> Vec<u8> {
    let inner = encode_v3(d, p, placements);
    let mut out = b"SVX4".to_vec();
    out.extend_from_slice(&(inner.len() as u32).to_le_bytes());
    out.extend_from_slice(&inner);
    out.extend_from_slice(&sim::encode_policies(states));
    out
}
fn decode_v4(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
    territory: &Territory,
) -> Option<(Diplomacy, Vec<Politics>, Placements)> {
    if let Some(b) = b.strip_prefix(b"SVX4") {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        let data = decode_v3(b.get(4..end)?, countries, cities, territory)?;
        sim::decode_policies(b.get(end..)?, states)?;
        Some(data)
    } else {
        decode_v3(b, countries, cities, territory)
    }
}

pub fn decode(
    b: &[u8],
    countries: &[Country],
    cities: &[City],
    states: &mut [State],
) -> Option<(Diplomacy, Vec<Politics>, Placements, Territory)> {
    let (inner, territory) = if let Some(b) = b.strip_prefix(b"SVX5") {
        let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?) as usize;
        let end = 4usize.checked_add(n)?;
        (b.get(4..end)?, Territory::decode(b.get(end..)?, countries)?)
    } else {
        (b, Territory::default())
    };
    let (d, p, placements) = decode_v4(inner, countries, cities, states, &territory)?;
    Some((d, p, placements, territory))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn roundtrip_and_truncation() {
        let mut d = Diplomacy::default();
        d.change("FRA", "DEU", 20.);
        let p = vec![Politics::new("FRA", 0), Politics::new("DEU", 0)];
        let bytes = encode_core(&d, &p);
        let (loaded, parties) = decode_core(&bytes, 2).unwrap();
        assert_eq!(loaded.relation("DEU", "FRA"), 20.);
        assert_eq!(parties.len(), 2);
        assert!(decode_core(&bytes[..bytes.len() - 1], 2).is_none());
        assert!(decode_core(&bytes, 3).is_none());
    }
    #[test]
    fn profile_roundtrip_preserves_services_and_other_countries_goals() {
        use crate::civic::Budget;
        let (countries, cities) = crate::world::load_world();
        let mut states: Vec<_> = countries.iter().map(|c| State::new(&c.id)).collect();
        let parties: Vec<_> = countries.iter().map(|c| Politics::new(&c.id, 0)).collect();
        let current = Objectives::new(&countries[0].id, &states[0]);
        let mut archived = Objectives::new(&countries[1].id, &states[1]);
        states[1].economy_tier = 2;
        archived.update(&mut states[1], 0);
        let mut civic = vec![Civic::new(1_000_000); countries.len()];
        civic[0].set_budget(Budget::Expanded);
        let bytes = encode_profile(
            &Diplomacy::default(),
            &parties,
            &Placements::default(),
            &states,
            &Territory::default(),
            &CrisisManager::default(),
            &current,
            &civic,
            &[archived],
        );
        assert_eq!(&bytes[..4], b"SV10");
        let mut wrong_world = bytes.clone();
        wrong_world[4] ^= 1;
        assert!(decode_profile(&wrong_world, &countries, &cities, &mut states).is_none());
        // A pre-fingerprint profile remains readable.
        assert!(decode_profile(&bytes[12..], &countries, &cities, &mut states).is_some());
        let (_, _, _, _, _, goals, services, history) =
            decode_profile(&bytes, &countries, &cities, &mut states).unwrap();
        assert_eq!(goals.unwrap().country(), countries[0].id);
        assert_eq!(services.unwrap()[0].budget(), Budget::Expanded);
        assert_eq!(history.len(), 1);
        assert!(history[0].rows(&states[1], 0)[4].complete);
        assert!(
            decode_profile(&bytes[..bytes.len() - 1], &countries, &cities, &mut states).is_none()
        );
        let legacy = encode_campaign(
            &Diplomacy::default(),
            &parties,
            &Placements::default(),
            &states,
            &Territory::default(),
            &CrisisManager::default(),
            &current,
        );
        let (_, _, _, _, _, goals, services, history) =
            decode_profile(&legacy, &countries, &cities, &mut states).unwrap();
        assert!(goals.is_some() && services.is_none() && history.is_empty());
    }
    #[test]
    fn campaign_snapshot_preserves_goals_and_pending_negotiations() {
        use crate::crisis::Demand;
        let (countries, cities) = crate::world::load_world();
        let mut states: Vec<_> = countries.iter().map(|c| State::new(&c.id)).collect();
        let parties: Vec<_> = countries.iter().map(|c| Politics::new(&c.id, 0)).collect();
        let mut goals = Objectives::new(&countries[0].id, &states[0]);
        states[0].economy_tier = 2;
        assert!(goals.update(&mut states[0], 0).contains(&4));
        let mut crises = CrisisManager::default();
        let id = crises
            .open(
                &countries[0].id,
                &countries[1].id,
                Demand::TradeAgreement,
                8,
                72,
            )
            .unwrap();
        let data = encode_campaign(
            &Diplomacy::default(),
            &parties,
            &Placements::default(),
            &states,
            &Territory::default(),
            &crises,
            &goals,
        );
        let mut restored: Vec<_> = countries.iter().map(|c| State::new(&c.id)).collect();
        let (_, _, _, _, pending, saved_goals) =
            decode_campaign(&data, &countries, &cities, &mut restored).unwrap();
        assert!(pending.get(id).is_some());
        let mut saved_goals = saved_goals.unwrap();
        assert!(saved_goals.rows(&restored[0], 0)[4].complete);
        assert!(saved_goals.update(&mut restored[0], 0).is_empty());
        assert!(
            decode_campaign(&data[..data.len() - 1], &countries, &cities, &mut restored).is_none()
        );
    }
    #[test]
    fn complete_snapshot_preserves_policies() {
        let (countries, cities) = crate::world::load_world();
        let mut states: Vec<_> = countries.iter().map(|c| State::new(&c.id)).collect();
        states[0].points = 1000.;
        assert!(states[0].enact_manpower(2));
        states[0].manpower = 123.;
        let parties: Vec<_> = countries.iter().map(|c| Politics::new(&c.id, 0)).collect();
        let bytes = encode(
            &Diplomacy::default(),
            &parties,
            &Placements::default(),
            &states,
            &Territory::default(),
        );
        let mut restored: Vec<_> = countries.iter().map(|c| State::new(&c.id)).collect();
        assert!(decode(&bytes, &countries, &cities, &mut restored).is_some());
        assert_eq!(restored[0].manpower_tier, 2);
        assert_eq!(restored[0].manpower, 123.);
        let end = bytes.len() - 1;
        assert!(decode(&bytes[..end], &countries, &cities, &mut restored).is_none());
    }
    #[test]
    fn transferred_city_and_building_survive_snapshot() {
        use crate::world::Point;
        let point = |x, y| Point { x, y };
        let square = |lo, hi| vec![point(lo, lo), point(hi, lo), point(hi, hi), point(lo, hi)];
        let countries: Vec<_> = (0..2)
            .map(|i| Country {
                id: format!("C{i}"),
                name: String::new(),
                name_ru: String::new(),
                polygons: vec![vec![square(i as f32 * 110., i as f32 * 110. + 100.)]],
                bounds: [
                    i as f32 * 110.,
                    i as f32 * 110.,
                    i as f32 * 110. + 100.,
                    i as f32 * 110. + 100.,
                ],
                label: point(50., 50.),
            })
            .collect();
        let cities = vec![City {
            name: "City".into(),
            name_en: "City".into(),
            point: point(20., 20.),
            population: 100,
        }];
        let mut territory = Territory::default();
        let mut states = vec![State::new("C0"), State::new("C1")];
        states[0].treasury = 20_000_000.;
        states[1].treasury = 20_000_000.;
        let mut placements = Placements::default();
        assert!(placements.build(0, 0, 0, &countries, &cities, &territory, &mut states[0]));
        territory
            .transfer(&countries, 0, 0, 1, square(10., 30.))
            .unwrap();
        states[1].buildings[0] = 10;
        assert!(!placements.reconcile(&countries, &cities, &territory, &mut states));
        assert_eq!(placements.records()[0].country, 0);
        assert_eq!(states[0].buildings[0], 1);
        states[1].buildings[0] = 0;
        assert!(placements.reconcile(&countries, &cities, &territory, &mut states));
        assert_eq!(states[0].buildings[0], 0);
        assert_eq!(states[1].buildings[0], 1);
        assert!(!placements.build(0, 0, 0, &countries, &cities, &territory, &mut states[0]));
        assert!(placements.build(1, 0, 0, &countries, &cities, &territory, &mut states[1]));
        let parties = vec![Politics::new("C0", 0), Politics::new("C1", 0)];
        let bytes = encode(
            &Diplomacy::default(),
            &parties,
            &placements,
            &states,
            &territory,
        );
        let (_, _, loaded, restored) = decode(&bytes, &countries, &cities, &mut states).unwrap();
        assert_eq!(loaded.records()[0].country, 1);
        assert_eq!(restored.owner_at(&countries, point(20., 20.)), Some(1));
        let old = encode_v4(
            &Diplomacy::default(),
            &parties,
            &Placements::default(),
            &states,
        );
        let (_, _, _, legacy) = decode(&old, &countries, &cities, &mut states).unwrap();
        assert!(legacy.claims().is_empty());
        assert!(decode(&bytes[..bytes.len() - 1], &countries, &cities, &mut states).is_none());
    }
}
