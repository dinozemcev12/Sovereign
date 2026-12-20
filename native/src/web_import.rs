//! Allowlisted civilian data and whole-country ownership from a Sovereign web
//! save. Active army and warfare systems are excluded. Build a complete
//! candidate before replacing a live game.
use crate::{
    diplomacy::Diplomacy,
    placements::Placements,
    politics::Politics,
    sim::State,
    territory::Territory,
    world::{self, City, Country},
};
use serde_json::Value;

pub struct ImportedCivilian {
    pub hours: u64,
    pub player: usize,
    pub states: Vec<State>,
    pub politics: Vec<Politics>,
    pub diplomacy: Diplomacy,
    pub placements: Placements,
    pub territory: Territory,
    pub warnings: Vec<String>,
}

const PARTIES: [&str; 6] = [
    "national_revival",
    "social_democratic_union",
    "liberal_front",
    "people_labour",
    "order_and_law",
    "green_alternative",
];
const BUILDINGS: [&str; 5] = [
    "factories",
    "farms",
    "mines",
    "powerPlants",
    "infrastructure",
];
const ECONOMIES: [&str; 5] = [
    "laissez_faire",
    "regulated_market",
    "state_capitalism",
    "planned_economy",
    "war_economy",
];
const MANPOWER_LAWS: [&str; 5] = [
    "volunteer_only",
    "limited_conscription",
    "full_conscription",
    "extended_conscription",
    "total_mobilization",
];

fn number(v: &Value, max: f64) -> Result<f64, String> {
    let n = v.as_f64().ok_or("Expected a number")?;
    if !n.is_finite() || !(0.0..=max).contains(&n) {
        return Err("Number out of range".into());
    }
    Ok(n)
}
fn party_id(v: &Value) -> Option<usize> {
    PARTIES.iter().position(|&id| v.as_str() == Some(id))
}
fn date_hours(s: &str) -> Option<u64> {
    // JavaScript Date.toISOString() format, including optional milliseconds.
    let b = s.as_bytes();
    if !(b.len() == 20 || b.len() == 24)
        || b[4] != b'-'
        || b[7] != b'-'
        || b[10] != b'T'
        || b[13] != b':'
        || b[16] != b':'
        || *b.last()? != b'Z'
        || (b.len() == 24 && (b[19] != b'.' || !b[20..23].iter().all(u8::is_ascii_digit)))
    {
        return None;
    }
    let n = |a: usize, z: usize| -> Option<u64> {
        std::str::from_utf8(b.get(a..z)?).ok()?.parse().ok()
    };
    let (year, month, day, hour, minute, second) = (
        n(0, 4)?,
        n(5, 7)?,
        n(8, 10)?,
        n(11, 13)?,
        n(14, 16)?,
        n(17, 19)?,
    );
    let leap = |y: u64| y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let days_in = |y: u64| {
        [
            31,
            if leap(y) { 29 } else { 28 },
            31,
            30,
            31,
            30,
            31,
            31,
            30,
            31,
            30,
            31,
        ]
    };
    if !(2000..=9999).contains(&year)
        || !(1..=12).contains(&month)
        || day == 0
        || day > days_in(year)[month as usize - 1]
        || hour > 23
        || minute > 59
        || second > 59
    {
        return None;
    }
    let days: u64 = (2000..year).map(|y| if leap(y) { 366 } else { 365 }).sum();
    let days = days + days_in(year)[..month as usize - 1].iter().sum::<u64>() + day - 1;
    Some(days * 24 + hour)
}

/// Import versions 1–3. Unknown fields are ignored and never copied into the
/// result. Missing countries retain seeded defaults. Unsupported records are
/// reported in warnings.
pub fn import(
    bytes: &[u8],
    countries: &[Country],
    cities: &[City],
) -> Result<ImportedCivilian, String> {
    if bytes.len() > 16 * 1024 * 1024 {
        return Err("Save exceeds size limit".into());
    }
    let root: Value = serde_json::from_slice(bytes).map_err(|_| "Invalid JSON")?;
    let version = root["version"].as_u64().ok_or("Missing version")?;
    if !(1..=3).contains(&version) {
        return Err("Unsupported web save version".into());
    }
    let index = |id: &str| countries.iter().position(|c| c.id == id);
    let player = root["playerCountryIso3"]
        .as_str()
        .and_then(index)
        .ok_or("Unknown player country")?;
    let hours = root["date"]
        .as_str()
        .and_then(date_hours)
        .ok_or("Invalid game date")?;
    let seed = if version >= 3 {
        root["seed"]
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .ok_or("Invalid seed")?
    } else {
        0
    };
    let saved = root["states"].as_object().ok_or("Missing country states")?;
    if !saved.contains_key(&countries[player].id) {
        return Err("Missing player state".into());
    }
    let mut territory = Territory::default();
    if let Some(owners) = root
        .get("warfare")
        .and_then(|warfare| warfare.get("owners"))
    {
        let owners = owners.as_array().ok_or("Invalid country owners")?;
        if owners.len() > countries.len() {
            return Err("Too many country ownership records".into());
        }
        let mut seen = std::collections::BTreeSet::new();
        for pair in owners {
            let pair = pair
                .as_array()
                .filter(|pair| pair.len() == 2)
                .ok_or("Invalid country owner")?;
            let base = pair[0].as_str().ok_or("Invalid country owner")?;
            let owner = pair[1].as_str().ok_or("Invalid country owner")?;
            let (Some(base), Some(owner)) = (index(base), index(owner)) else {
                return Err("Unknown country owner".into());
            };
            if base == owner || !seen.insert(base) {
                return Err("Duplicate or invalid country owner".into());
            }
            territory
                .set_owner(base, owner, countries)
                .map_err(|_| "Invalid country owner")?;
        }
    }
    let mut states: Vec<_> = countries
        .iter()
        .map(|c| State::with_seed(&c.id, seed))
        .collect();
    let mut politics: Vec<_> = countries
        .iter()
        .map(|c| Politics::new(&c.id, seed))
        .collect();
    let mut warnings = Vec::new();
    let mut skipped_buildings = 0usize;
    let mut skipped_parties = 0usize;
    let mut records = Vec::<(usize, usize, usize)>::new();
    for (id, value) in saved {
        let Some(i) = index(id) else {
            return Err(format!("Unknown country: {id}"));
        };
        if value["iso3"].as_str() != Some(id.as_str()) {
            return Err(format!("Invalid country record: {id}"));
        }
        let s = &mut states[i];
        for (key, field, limit) in [
            ("politicalPoints", &mut s.points, 1e18),
            ("treasury", &mut s.treasury, 1e18),
            ("baseIncome", &mut s.base_income, 1e18),
            ("stability", &mut s.stability, 100.),
            ("support", &mut s.support, 100.),
            ("manpower", &mut s.manpower, 1e18),
        ] {
            if let Some(v) = value.get(key) {
                *field = number(v, limit)?;
            }
        }
        if let Some(law) = value["laws"].get("economy") {
            s.economy_tier = ECONOMIES
                .iter()
                .position(|&x| law.as_str() == Some(x))
                .ok_or("Unknown economy law")? as u8
                + 1;
        }
        if let Some(law) = value["laws"].get("manpower") {
            s.manpower_tier = MANPOWER_LAWS
                .iter()
                .position(|&x| law.as_str() == Some(x))
                .ok_or("Unknown manpower law")? as u8
                + 1;
        }
        if let Some(resources) = value.get("resources") {
            for (j, key) in ["industry", "oil", "steel"].iter().enumerate() {
                if let Some(v) = resources.get(key) {
                    let n = number(v, u16::MAX as f64)?;
                    if n.fract() != 0. {
                        return Err("Invalid resource count".into());
                    }
                    s.resources[j] = n as u16;
                }
            }
        }
        if let Some(parties) = value["parties"].as_array() {
            let mut seen = [false; 6];
            for p in parties {
                let Some(id) = party_id(&p["id"]) else {
                    skipped_parties += 1;
                    continue;
                };
                if seen[id] {
                    return Err("Duplicate party".into());
                }
                seen[id] = true;
                let support = number(&p["support"], 100.)?;
                if let Some(target) = politics[i].parties.iter_mut().find(|t| t.id == id) {
                    target.support = support;
                } else {
                    skipped_parties += 1;
                }
            }
            let sum: f64 = politics[i].parties.iter().map(|p| p.support).sum();
            if sum > 0. {
                for p in &mut politics[i].parties {
                    p.support *= 100. / sum;
                }
            }
        }
        if let Some(catalog) = value["partyCatalog"].as_array() {
            let mut seen = [false; 6];
            for entry in catalog {
                let Some(id) = party_id(&entry["id"]) else {
                    skipped_parties += 1;
                    continue;
                };
                if seen[id] {
                    return Err("Duplicate party catalog entry".into());
                }
                seen[id] = true;
                let name = entry["name"].as_str().ok_or("Invalid party name")?;
                if name.trim().is_empty() || name.len() > 96 || name.chars().any(char::is_control) {
                    return Err("Invalid party name".into());
                }
                if let Some(target) = politics[i].parties.iter_mut().find(|p| p.id == id) {
                    target.name = name.to_owned();
                    if let Some(leader) = entry["leader"].get("name") {
                        let leader = leader.as_str().ok_or("Invalid party leader name")?;
                        if leader.trim().is_empty()
                            || leader.len() > 96
                            || leader.chars().any(char::is_control)
                        {
                            return Err("Invalid party leader name".into());
                        }
                        target.leader_name = Some(leader.to_owned());
                    }
                } else {
                    skipped_parties += 1;
                }
            }
        }
        if let Some(id) = party_id(&value["rulingPartyId"]) {
            if politics[i].parties.iter().any(|p| p.id == id) {
                politics[i].ruling_id = id;
            } else {
                skipped_parties += 1;
            }
        }
        if let Some(leader) = value["leader"].get("name") {
            let leader = leader.as_str().ok_or("Invalid country leader name")?;
            if leader.trim().is_empty() || leader.len() > 96 || leader.chars().any(char::is_control)
            {
                return Err("Invalid country leader name".into());
            }
            let ruling_id = politics[i].ruling_id;
            if let Some(party) = politics[i]
                .parties
                .iter_mut()
                .find(|party| party.id == ruling_id)
            {
                party.leader_name = Some(leader.to_owned());
            }
        }
        if let Some(boosts) = value["boosts"].as_object() {
            for (party_name, entries) in boosts {
                let Some(party_id) = PARTIES.iter().position(|&id| id == party_name) else {
                    skipped_parties += 1;
                    continue;
                };
                let Some(party) = politics[i].parties.iter_mut().find(|p| p.id == party_id) else {
                    skipped_parties += 1;
                    continue;
                };
                let Some(entries) = entries.as_array() else {
                    return Err("Invalid party campaign".into());
                };
                for entry in entries {
                    let per_day = entry["perDay"].as_f64().ok_or("Invalid campaign rate")?;
                    let days = entry["remainingDays"]
                        .as_u64()
                        .ok_or("Invalid campaign duration")?;
                    if (per_day - 2.5).abs() > f64::EPSILON || !(1..=3).contains(&days) {
                        warnings
                            .push("Skipped a campaign with unsupported rate or duration".into());
                        continue;
                    }
                    if party.boosts.len() >= 3 {
                        return Err("Too many party campaigns".into());
                    }
                    party.boosts.push(days as u8);
                }
            }
        }
        if let Some(buildings) = value["buildings"].as_array() {
            for b in buildings {
                let kind = BUILDINGS
                    .iter()
                    .position(|&x| b["type"].as_str() == Some(x));
                let city = b["cityId"].as_str().and_then(world::city_index_by_id);
                let (Some(kind), Some(city)) = (kind, city) else {
                    skipped_buildings += 1;
                    continue;
                };
                if cities.get(city).is_none() {
                    return Err("Invalid city index".into());
                }
                let base =
                    index(&world::city_metadata()[city].country).ok_or("Unknown city country")?;
                if territory.owner_at(countries, cities[city].point) != Some(i)
                    || territory.owner_in(countries, base, cities[city].point) != Some(i)
                {
                    skipped_buildings += 1;
                    continue;
                }
                if s.buildings[kind] >= 10 {
                    return Err("Building limit exceeded".into());
                }
                s.buildings[kind] += 1;
                records.push((i, city, kind));
            }
        } else if let Some(buildings) = value["buildings"].as_object() {
            for (building, count) in buildings {
                let Some(kind) = BUILDINGS.iter().position(|&name| name == building) else {
                    continue;
                };
                let count = count.as_u64().ok_or("Invalid legacy building count")?;
                if count > 10 {
                    return Err("Building limit exceeded".into());
                }
                s.buildings[kind] = count as u8;
            }
            warnings.push("Legacy building counts have no saved city locations".into());
        }
    }
    if skipped_buildings > 0 {
        warnings.push(format!(
            "Skipped {skipped_buildings} buildings without a matching owned city or type"
        ));
    }
    if skipped_parties > 0 {
        warnings.push(format!("Skipped {skipped_parties} unmatched parties"));
    }
    let mut encoded = b"SVP1".to_vec();
    encoded.extend_from_slice(&(records.len() as u32).to_le_bytes());
    for (country, city, kind) in records {
        for n in [country, city, kind] {
            encoded.extend_from_slice(&(n as u32).to_le_bytes());
        }
    }
    let placements = Placements::decode(&encoded, countries, cities, &territory)
        .ok_or("Invalid building records")?;
    let mut diplomacy = Diplomacy::default();
    let mut relations = Vec::new();
    let d = &root["diplomacy"];
    if let Some(entries) = d["relations"].as_array() {
        for entry in entries {
            let pair = entry
                .get(0)
                .and_then(Value::as_str)
                .ok_or("Invalid relation")?;
            let (a, b) = pair.split_once(':').ok_or("Invalid relation pair")?;
            let n = entry
                .get(1)
                .and_then(Value::as_f64)
                .ok_or("Invalid relation value")?;
            if a == b
                || index(a).is_none()
                || index(b).is_none()
                || !n.is_finite()
                || !(-100. ..=100.).contains(&n)
            {
                return Err("Invalid relation".into());
            }
            relations.push((a.to_owned(), b.to_owned(), n));
        }
    }
    let pairs = |key: &str, directional: bool| -> Result<Vec<(String, String)>, String> {
        let mut out = Vec::new();
        let mut seen = std::collections::BTreeSet::new();
        if let Some(entries) = d[key].as_array() {
            for entry in entries {
                let (a, b) = entry
                    .as_str()
                    .and_then(|s| s.split_once(':'))
                    .ok_or("Invalid diplomatic pair")?;
                if a == b || index(a).is_none() || index(b).is_none() {
                    return Err("Unknown diplomatic country".into());
                }
                let canonical = if directional || a < b { (a, b) } else { (b, a) };
                if !seen.insert(canonical) {
                    return Err("Duplicate diplomatic pair".into());
                }
                out.push((a.into(), b.into()));
            }
        }
        Ok(out)
    };
    let mut points = 1e18;
    // Restore agreements first, then exact relation values.
    // Sanctions are directional in the web game; both countries may sanction
    // each other at the same time. Trade and alliance pairs are symmetric.
    for (a, b) in pairs("sanctions", true)? {
        diplomacy
            .toggle_sanctions(&a, &b, &mut points)
            .map_err(|_| "Invalid sanctions")?;
    }
    for (a, b) in pairs("trades", false)? {
        diplomacy.change(&a, &b, 100.);
        diplomacy
            .toggle_trade(&a, &b, &mut points)
            .map_err(|_| "Conflicting trade agreement")?;
    }
    for (a, b) in pairs("alliances", false)? {
        diplomacy.change(&a, &b, 100.);
        diplomacy
            .toggle_alliance(&a, &b, &mut points)
            .map_err(|_| "Conflicting alliance")?;
    }
    for (a, b, n) in relations {
        let delta = n - diplomacy.relation(&a, &b);
        diplomacy.change(&a, &b, delta);
    }
    if let Some(n) = d.get("worldTension") {
        diplomacy.change_world_tension(number(n, 100.)?);
    }
    warnings.push(
        "Active wars and army orders, area-shaped territorial changes and custom party leader portraits are not imported".into(),
    );
    Ok(ImportedCivilian {
        hours,
        player,
        states,
        politics,
        diplomacy,
        placements,
        territory,
        warnings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dates_validate_calendar() {
        assert_eq!(date_hours("2000-01-02T03:00:00.000Z"), Some(27));
        assert!(date_hours("2000-02-29T00:00:00Z").is_some());
        assert!(date_hours("2100-02-29T00:00:00Z").is_none());
    }
    #[test]
    fn imports_only_validated_civilian_fields() {
        let (countries, cities) = world::load_world();
        let city = world::city_metadata()
            .iter()
            .position(|city| city.country == "FRA")
            .unwrap();
        let party_id = Politics::new("FRA", 42).parties[0].id;
        let data = serde_json::json!({
            "version": 3,
            "playerCountryIso3": "FRA",
            "seed": 42,
            "date": "2000-01-02T03:00:00.000Z",
            "army": {"units": [{"anything": true}]},
            "warfare": {"anything": true},
            "states": {"FRA": {
                "iso3": "FRA", "treasury": 12345, "stability": 75,
                "manpower": 88.5,
                "laws": {"economy": "regulated_market", "manpower": "full_conscription"},
                "buildings": [{"id":"fr-test","type":"factories","cityId":world::city_metadata()[city].id}],
                "boosts": {(PARTIES[party_id]): [{"perDay":2.5,"remainingDays":2}]}
            }}
        }).to_string();
        let result = import(data.as_bytes(), &countries, &cities).unwrap();
        assert_eq!(result.hours, 27);
        assert_eq!(result.states[result.player].treasury, 12345.);
        assert_eq!(result.states[result.player].manpower, 88.5);
        assert_eq!(result.states[result.player].economy_tier, 2);
        assert_eq!(result.states[result.player].manpower_tier, 3);
        assert_eq!(result.states[result.player].buildings[0], 1);
        assert_eq!(result.placements.records().len(), 1);
        let leader = result.politics[result.player]
            .parties
            .iter()
            .find(|p| p.id == party_id)
            .unwrap();
        assert_eq!(leader.boosts, vec![2]);
        let bad = br#"{"version":3,"playerCountryIso3":"FRA","seed":42,"date":"2000-01-02T03:00:00Z","states":{"FRA":{"iso3":"FRA","stability":101}}}"#;
        assert!(import(bad, &countries, &cities).is_err());
    }
}
