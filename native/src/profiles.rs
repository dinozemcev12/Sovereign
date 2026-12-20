//! Country-specific leader names and portraits, matching the source catalog.
use crate::profile_data::{CULTURES, PORTRAITS};

const IDS: [&str; 6] = [
    "national_revival",
    "social_democratic_union",
    "liberal_front",
    "people_labour",
    "order_and_law",
    "green_alternative",
];

pub const IDEOLOGIES: [&str; 6] = [
    "Национал-консерватизм",
    "Социал-демократия",
    "Либерализм",
    "Левый популизм",
    "Консерватизм",
    "Экологизм",
];
pub const AXES: [[i32; 4]; 6] = [
    [-30, 40, -55, 65],
    [30, -45, 35, -25],
    [55, 65, 45, -50],
    [20, -70, 20, -15],
    [-45, 20, -30, 20],
    [40, -20, 60, -40],
];

fn hash(s: &str) -> u32 {
    s.encode_utf16()
        .fold(2166136261, |h, c| (h ^ c as u32).wrapping_mul(16777619))
}

pub fn party_count(country: &str, seed: u32) -> usize {
    3 + (hash(&format!("{country}:{seed}")) % 2) as usize
}

pub struct Leader {
    pub name: String,
    pub portrait: Option<usize>,
    pub role: &'static str,
    pub loyalty_bonus: i32,
}

pub fn leader(country: &str, game_seed: u32, party: usize) -> Option<Leader> {
    let id = *IDS.get(party)?;
    let (culture, _, men, women, surnames) = CULTURES
        .iter()
        .find(|(_, countries, _, _, _)| countries.contains(&country))
        .unwrap_or(&CULTURES[0]);
    let seed = hash(&format!("{country}:party:{id}:{game_seed}")) as usize;
    let female = matches!(party, 1 | 3 | 5);
    let firsts = if female { women } else { men };
    let first = firsts[seed % firsts.len()];
    let last = surnames[(seed / firsts.len()) % surnames.len()];
    let father = men[(seed / 101) % men.len()];
    let name = if *culture == "russian" || *culture == "ukrainian" {
        let soft = father.ends_with('й') || father.ends_with('ь');
        let stem = if *culture == "ukrainian" {
            father.strip_suffix('ь').unwrap_or(father).to_owned()
        } else if let Some(s) = father.strip_suffix("ий") {
            format!("{s}и")
        } else if let Some(s) = father.strip_suffix('й') {
            format!("{s}е")
        } else {
            father.strip_suffix('ь').unwrap_or(father).to_owned()
        };
        let suffix = if *culture == "ukrainian" {
            if father.ends_with('й') {
                if female {
                    "ївна"
                } else {
                    "йович"
                }
            } else if female {
                "івна"
            } else {
                "ович"
            }
        } else if soft {
            if female {
                "евна"
            } else {
                "евич"
            }
        } else if female {
            "овна"
        } else {
            "ович"
        };
        let last = if female && *culture == "russian" {
            if let Some(s) = last.strip_suffix("ов") {
                format!("{s}ова")
            } else if let Some(s) = last.strip_suffix("ев") {
                format!("{s}ева")
            } else if let Some(s) = last.strip_suffix("ин") {
                format!("{s}ина")
            } else {
                last.to_owned()
            }
        } else {
            last.to_owned()
        };
        format!("{first} {stem}{suffix} {last}")
    } else if female {
        format!("{first} {last}")
    } else {
        format!("{first} {father} {last}")
    };
    let pool = PORTRAITS.get(party)?;
    let pseed = hash(&format!("{country}:{game_seed}:{id}")) as usize;
    Some(Leader {
        name,
        portrait: (!pool.is_empty()).then(|| pool[pseed % pool.len()]),
        role: "Председатель партии",
        loyalty_bonus: [4, 2, 0, 3, 5, 1][party],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn leaders_are_stable_and_country_specific() {
        let a = leader("RUS", 42, 1).unwrap();
        let b = leader("RUS", 42, 1).unwrap();
        assert_eq!(a.name, b.name);
        assert_eq!(a.portrait, b.portrait);
        assert_ne!(a.name, leader("FRA", 42, 1).unwrap().name);
        assert!(a.portrait.is_some());
        assert!(leader("RUS", 0, 6).is_none());
    }
    #[test]
    fn matches_source_catalog_fixtures() {
        for (country, seed, party, name, portrait) in [
            ("FRA", 0, 1, "Sophie Robert", 57),
            ("RUS", 42, 3, "Ирина Андрееевна Иванова", 114),
            ("RUS", 42, 2, "Иван Иванович Попов", 80),
            ("JPN", 123, 4, "Haruto Yuto Tanaka", 126),
        ] {
            let actual = leader(country, seed, party).unwrap();
            assert_eq!(actual.name, name);
            assert_eq!(actual.portrait, Some(portrait));
        }
    }
}
