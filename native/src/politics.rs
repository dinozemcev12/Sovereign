const IDS: [&str; 6] = [
    "national_revival",
    "social_democratic_union",
    "liberal_front",
    "people_labour",
    "order_and_law",
    "green_alternative",
];
const LABELS: [[&str; 3]; 6] = [
    [
        "Национальная партия",
        "Партия национального развития",
        "Союз возрождения",
    ],
    [
        "Социал-демократическая партия",
        "Лейбористская партия",
        "Партия труда",
    ],
    [
        "Либеральная партия",
        "Демократический союз",
        "Партия свободы",
    ],
    [
        "Народная партия",
        "Союз трудящихся",
        "Партия справедливости",
    ],
    ["Консервативная партия", "Партия порядка", "Союз традиций"],
    [
        "Партия зелёных",
        "Экологическая партия",
        "Союз зелёного развития",
    ],
];
const BASE: [f64; 6] = [22., 20., 17., 16., 15., 10.];
const DRIFT: [f64; 6] = [0.1, 0.05, 0., 0.08, -0.05, 0.03];
fn hash(s: &str) -> u32 {
    s.encode_utf16()
        .fold(2166136261u32, |h, c| (h ^ c as u32).wrapping_mul(16777619))
}
#[derive(Clone, Debug)]
pub struct Party {
    pub id: usize,
    pub name: String,
    pub leader_name: Option<String>,
    pub support: f64,
    pub boosts: Vec<u8>,
}
#[derive(Clone, Debug)]
pub struct Politics {
    pub parties: Vec<Party>,
    pub ruling_id: usize,
    pub seed: u32,
}
pub struct RulerInfo {
    pub leader: crate::profiles::Leader,
    pub popularity: f64,
    pub loyalty: i32,
}
impl Politics {
    pub fn new(iso: &str, seed: u32) -> Self {
        let mut rng = crate::sim::country_rng(iso, seed);
        // Stability, support, manpower, income, treasury and points are drawn first.
        for _ in 0..6 {
            rng();
        }
        let n = crate::profiles::party_count(iso, seed);
        let mut ids: Vec<usize> = (0..6).collect();
        ids.sort_by_key(|&i| hash(&format!("{iso}:{seed}:{}", IDS[i])));
        ids.truncate(n);
        let mut parties: Vec<Party> = ids
            .into_iter()
            .map(|id| Party {
                id,
                name: LABELS[id][(hash(&format!("{iso}:{seed}:{}", IDS[id])) % 3) as usize].into(),
                leader_name: None,
                support: (BASE[id] + (rng() - 0.5) * 8.).max(1.),
                boosts: Vec::new(),
            })
            .collect();
        Self::normalize(&mut parties);
        let ruling_id = parties
            .iter()
            .max_by(|a, b| a.support.total_cmp(&b.support))
            .unwrap()
            .id;
        Self {
            parties,
            ruling_id,
            seed,
        }
    }
    pub fn party_leader(&self, country: &str, party_id: usize) -> Option<crate::profiles::Leader> {
        let mut leader = crate::profiles::leader(country, self.seed, party_id)?;
        if let Some(name) = self
            .parties
            .iter()
            .find(|party| party.id == party_id)
            .and_then(|party| party.leader_name.as_ref())
        {
            leader.name.clone_from(name);
        }
        Some(leader)
    }
    /// Values displayed in the country overview.
    pub fn ruler_info(&self, country: &str, stability: f64, support: f64) -> Option<RulerInfo> {
        let index = self.parties.iter().position(|p| p.id == self.ruling_id)?;
        let leader = self.party_leader(country, self.ruling_id)?;
        let mut displayed: Vec<f64> = self
            .parties
            .iter()
            .map(|p| (p.support * 10.).round() / 10.)
            .collect();
        let sum: f64 = displayed.iter().sum();
        let difference = ((100. - sum) * 10.).round() / 10.;
        if difference.abs() >= 0.05 {
            let mut highest = 0;
            for i in 1..displayed.len() {
                if displayed[i] > displayed[highest] {
                    highest = i;
                }
            }
            displayed[highest] = ((displayed[highest] + difference) * 10.).round().max(0.) / 10.;
        }
        let loyalty = (stability * 0.65 + support * 0.35 + leader.loyalty_bonus as f64)
            .round()
            .clamp(0., 100.) as i32;
        Some(RulerInfo {
            leader,
            popularity: displayed[index],
            loyalty,
        })
    }
    /// Index in the current catalog of the most popular party.
    pub fn leader(&self) -> Option<usize> {
        self.parties
            .iter()
            .enumerate()
            .max_by(|(_, a), (_, b)| a.support.total_cmp(&b.support))
            .map(|(i, _)| i)
    }
    pub fn referendum_available(&self) -> bool {
        self.leader()
            .map(|i| self.parties[i].support >= 50.)
            .unwrap_or(false)
    }
    /// Returns the new ruling party's catalog index on success.
    pub fn referendum(
        &mut self,
        points: &mut f64,
        stability: &mut f64,
        support: &mut f64,
    ) -> Option<usize> {
        if *points < 250. || !self.referendum_available() {
            return None;
        }
        let i = self.leader()?;
        let id = self.parties[i].id;
        *points -= 250.;
        // Referendum costs five stability, then the winning party's instant effects apply.
        *stability = (*stability - 5.).clamp(0., 100.);
        let stability_effect = [3., 2., -3., 3., 5., 2.][id];
        let support_effect = [-2., 4., -2., 5., -3., 3.][id];
        *stability = (*stability + stability_effect).clamp(0., 100.);
        *support = (*support + support_effect).clamp(0., 100.);
        self.ruling_id = id;
        Some(i)
    }
    /// Apply all instant effects of the winning party, including manpower.
    pub fn referendum_with_manpower(
        &mut self,
        points: &mut f64,
        stability: &mut f64,
        support: &mut f64,
        manpower: &mut f64,
    ) -> Option<usize> {
        let winner = self.referendum(points, stability, support)?;
        let effect = [8., -3., -5., -2., 10., -8.][self.ruling_id];
        *manpower = (*manpower + effect).max(0.);
        Some(winner)
    }
    pub fn income_modifier(&self) -> f64 {
        [10., -5., 18., -12., -6., 5.][self.ruling_id]
    }
    pub fn point_modifier(&self) -> f64 {
        [-0.02, 0.03, 0.04, -0.03, -0.02, -0.05][self.ruling_id]
    }
    fn normalize(parties: &mut [Party]) {
        let sum: f64 = parties.iter().map(|p| p.support.max(0.)).sum();
        let n = parties.len().max(1) as f64;
        for p in parties {
            p.support = if sum > 0. {
                p.support.max(0.) * 100. / sum
            } else {
                100. / n
            };
        }
    }
    pub fn boost(
        &mut self,
        index: usize,
        points: &mut f64,
        stability: &mut f64,
        support: &mut f64,
    ) -> bool {
        if index >= self.parties.len() || *points < 100. {
            return false;
        }
        *points -= 100.;
        *stability = (*stability - 1.).clamp(0., 100.);
        *support = (*support + 1.).clamp(0., 100.);
        let boosts = &mut self.parties[index].boosts;
        if boosts.len() >= 3 {
            boosts.remove(0);
        }
        boosts.push(3);
        true
    }
    /// Apply the source game's abstract political action to a selected party.
    pub fn conduct_raids(
        &mut self,
        index: usize,
        points: &mut f64,
        stability: &mut f64,
        support: &mut f64,
    ) -> bool {
        if index >= self.parties.len() || !points.is_finite() || *points < 80. {
            return false;
        }
        *points -= 80.;
        *stability = (*stability - 3.).clamp(0., 100.);
        *support = (*support - 2.).clamp(0., 100.);
        self.parties[index].support = (self.parties[index].support - 4.).max(0.);
        Self::normalize(&mut self.parties);
        true
    }
    pub fn day(&mut self) {
        for p in &mut self.parties {
            p.support = (p.support + DRIFT[p.id] + 2.5 * p.boosts.len() as f64).max(0.);
            for days in &mut p.boosts {
                *days = days.saturating_sub(1);
            }
            p.boosts.retain(|&d| d > 0);
        }
        Self::normalize(&mut self.parties);
    }
    pub fn encode(&self) -> Vec<u8> {
        let mut b = vec![self.parties.len() as u8];
        for p in &self.parties {
            b.push(p.id as u8);
            b.extend_from_slice(&p.support.to_le_bytes());
            let name = p.name.as_bytes();
            b.extend_from_slice(&(name.len() as u16).to_le_bytes());
            b.extend_from_slice(name);
            b.push(p.boosts.len() as u8);
            b.extend_from_slice(&p.boosts);
        }
        b.push(self.ruling_id as u8);
        b.extend_from_slice(b"PSE2");
        b.extend_from_slice(&self.seed.to_le_bytes());
        for party in &self.parties {
            let name = party.leader_name.as_deref().unwrap_or("").as_bytes();
            b.extend_from_slice(&(name.len() as u16).to_le_bytes());
            b.extend_from_slice(name);
        }
        b
    }
    pub fn decode(b: &[u8]) -> Option<Self> {
        fn take<'a>(b: &mut &'a [u8], n: usize) -> Option<&'a [u8]> {
            if b.len() < n {
                return None;
            }
            let (a, rest) = b.split_at(n);
            *b = rest;
            Some(a)
        }
        let mut b = b;
        let n = take(&mut b, 1)?[0];
        if !(3..=4).contains(&n) {
            return None;
        }
        let mut parties = Vec::new();
        for _ in 0..n {
            let id = take(&mut b, 1)?[0] as usize;
            if id >= 6 || parties.iter().any(|p: &Party| p.id == id) {
                return None;
            }
            let support = f64::from_le_bytes(take(&mut b, 8)?.try_into().ok()?);
            if !support.is_finite() || !(0.0..=100.).contains(&support) {
                return None;
            }
            let len = u16::from_le_bytes(take(&mut b, 2)?.try_into().ok()?) as usize;
            let name = std::str::from_utf8(take(&mut b, len)?).ok()?.to_string();
            let k = take(&mut b, 1)?[0] as usize;
            if k > 3 {
                return None;
            }
            let boosts = take(&mut b, k)?.to_vec();
            if boosts.iter().any(|&d| d == 0 || d > 3) {
                return None;
            }
            parties.push(Party {
                id,
                name,
                leader_name: None,
                support,
                boosts,
            });
        }
        let ruling_id = if b.is_empty() {
            parties
                .iter()
                .max_by(|a, b| a.support.total_cmp(&b.support))?
                .id
        } else {
            let id = take(&mut b, 1)?[0] as usize;
            if !parties.iter().any(|p| p.id == id) {
                return None;
            }
            id
        };
        let seed = if b.is_empty() {
            0
        } else if let Some(rest) = b.strip_prefix(b"PSE1") {
            if rest.len() != 4 {
                return None;
            }
            u32::from_le_bytes(rest.try_into().ok()?)
        } else {
            let rest = b.strip_prefix(b"PSE2")?;
            let mut rest = rest;
            let seed = u32::from_le_bytes(take(&mut rest, 4)?.try_into().ok()?);
            for party in &mut parties {
                let len = u16::from_le_bytes(take(&mut rest, 2)?.try_into().ok()?) as usize;
                if len > 96 {
                    return None;
                }
                let name = std::str::from_utf8(take(&mut rest, len)?).ok()?;
                if !name.is_empty() {
                    if name.trim().is_empty() || name.chars().any(char::is_control) {
                        return None;
                    }
                    party.leader_name = Some(name.to_owned());
                }
            }
            if !rest.is_empty() {
                return None;
            }
            seed
        };
        Some(Self {
            parties,
            ruling_id,
            seed,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ruler_info_uses_ruling_party_and_clamps_loyalty() {
        let p = Politics::new("FRA", 42);
        let info = p.ruler_info("FRA", 80., 60.).unwrap();
        assert_eq!(info.leader.role, "Председатель партии");
        assert_eq!(
            info.loyalty,
            (73. + info.leader.loyalty_bonus as f64).round() as i32
        );
        assert!((0. ..=100.).contains(&info.popularity));
        assert_eq!(p.ruler_info("FRA", 100., 100.).unwrap().loyalty, 100);
    }
    #[test]
    fn political_action_validates_and_normalizes() {
        let mut p = Politics::new("FRA", 42);
        let (mut points, mut stability, mut support) = (80., 70., 50.);
        assert!(!p.conduct_raids(99, &mut points, &mut stability, &mut support));
        assert!(p.conduct_raids(0, &mut points, &mut stability, &mut support));
        assert_eq!((points, stability, support), (0., 67., 48.));
        assert!((p.parties.iter().map(|party| party.support).sum::<f64>() - 100.).abs() < 1e-8);
        assert!(!p.conduct_raids(0, &mut points, &mut stability, &mut support));
    }
    #[test]
    fn referendum_requires_support_and_persists_winner() {
        let mut p = Politics::new("RUS", 0);
        let (mut points, mut stability, mut support) = (250., 70., 50.);
        assert!(p
            .referendum(&mut points, &mut stability, &mut support)
            .is_none());
        for party in &mut p.parties {
            party.support = 0.;
        }
        p.parties[1].support = 100.;
        let id = p.parties[1].id;
        assert_eq!(
            p.referendum(&mut points, &mut stability, &mut support),
            Some(1)
        );
        assert_eq!(points, 0.);
        assert_eq!(Politics::decode(&p.encode()).unwrap().ruling_id, id);
    }
    #[test]
    fn campaign_and_roundtrip() {
        let mut p = Politics::new("RUS", 0);
        let (mut points, mut stability, mut support) = (100., 70., 50.);
        assert!(p.boost(0, &mut points, &mut stability, &mut support));
        assert!(!p.boost(0, &mut points, &mut stability, &mut support));
        assert_eq!(points, 0.);
        assert_eq!(stability, 69.);
        let q = Politics::decode(&p.encode()).unwrap();
        assert_eq!(q.parties[0].boosts, vec![3]);
        for _ in 0..3 {
            p.day();
        }
        assert!(p.parties[0].boosts.is_empty());
        assert!((p.parties.iter().map(|x| x.support).sum::<f64>() - 100.).abs() < 1e-8);
        assert!(Politics::decode(&[4, 0]).is_none());
    }
    #[test]
    fn seeded_party_support_is_normalized_and_varies() {
        let a = Politics::new("RUS", 0);
        let b = Politics::new("RUS", 1);
        assert!((a.parties.iter().map(|p| p.support).sum::<f64>() - 100.).abs() < 1e-8);
        assert_ne!(a.parties[0].support, b.parties[0].support);
    }
}
