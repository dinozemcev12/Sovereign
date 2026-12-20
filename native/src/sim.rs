use std::{fs, io::Read, path::Path};

// Match hashString and mulberry32 in js/state.js for reproducible country seeds.
pub(crate) fn country_rng(id: &str, seed: u32) -> impl FnMut() -> f64 {
    let mut hash = 0i32;
    for c in format!("{id}:{seed}").encode_utf16() {
        hash = hash.wrapping_mul(31).wrapping_add(c as i32);
    }
    let mut a = hash.unsigned_abs();
    move || {
        a = a.wrapping_add(0x6D2B79F5);
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as f64) / 4_294_967_296.
    }
}

#[derive(Clone, Debug)]
pub struct State {
    pub points: f64,
    pub treasury: f64,
    pub stability: f64,
    pub support: f64,
    pub base_income: f64,
    pub economy_tier: u8,
    pub manpower_tier: u8,
    pub manpower: f64,
    pub buildings: [u8; 5],
    pub resources: [u16; 3],
}
impl State {
    pub fn enact_economy(&mut self, tier: u8) -> bool {
        if !(1..=5).contains(&tier) || self.economy_tier.abs_diff(tier) != 1 {
            return false;
        }
        let cost = 150. * tier as f64;
        if self.points < cost {
            return false;
        }
        self.points -= cost;
        self.economy_tier = tier;
        let stability = [4., 2., 1., -4., -8.][tier as usize - 1];
        let support = [2., 3., 1., 3., -6.][tier as usize - 1];
        self.stability = (self.stability + stability).clamp(0., 100.);
        self.support = (self.support + support).clamp(0., 100.);
        true
    }
    pub fn enact_manpower(&mut self, tier: u8) -> bool {
        if !(1..=5).contains(&tier) || self.manpower_tier.abs_diff(tier) != 1 {
            return false;
        }
        let cost = 150. * tier as f64;
        if self.points < cost {
            return false;
        }
        self.points -= cost;
        self.manpower_tier = tier;
        let stability = [3., 0., -3., -6., -12.][tier as usize - 1];
        let support = [2., -1., -3., -6., -10.][tier as usize - 1];
        self.stability = (self.stability + stability).clamp(0., 100.);
        self.support = (self.support + support).clamp(0., 100.);
        true
    }
    pub fn manpower_rate(&self) -> f64 {
        let economy = if self.economy_tier == 5 { 1.5 } else { 0. };
        let policy = [0.5, 1.5, 3., 4.5, 6.5]
            .get(self.manpower_tier.saturating_sub(1) as usize)
            .copied()
            .unwrap_or(0.);
        economy + policy
    }
    pub fn point_rate(&self) -> f64 {
        let economy: f64 = match self.economy_tier {
            1 => 0.1,
            3 => 0.05,
            4 => -0.05,
            5 => -0.1,
            _ => 0.,
        };
        let policy = match self.manpower_tier {
            3 | 4 => 0.05,
            5 => -0.1,
            _ => 0.,
        };
        (1. + economy + policy).max(0.)
    }
    pub fn new(id: &str) -> Self {
        Self::with_seed(id, 0)
    }
    pub fn with_seed(id: &str, seed: u32) -> Self {
        let mut rng = country_rng(id, seed);
        let stability = 45. + (rng() * 45.).floor();
        let support = 30. + (rng() * 50.).floor();
        let manpower = 40. + (rng() * 80.).floor();
        let base_income = ((400. + rng() * 1600.) * 1000.).round();
        let treasury = ((10. + rng() * 90.) * 1_000_000.).round();
        let points = (50. + rng() * 50.).round();
        for _ in 0..crate::profiles::party_count(id, seed) {
            rng();
        }
        let resources = [
            (10. + rng() * 40.).round() as u16,
            (rng() * 35.).round() as u16,
            (5. + rng() * 35.).round() as u16,
        ];
        Self {
            points,
            treasury,
            // Starting laws apply their instant effects once.
            stability: (stability + 7.).min(100.),
            support: (support + 4.).min(100.),
            base_income,
            economy_tier: 1,
            manpower_tier: 1,
            manpower,
            buildings: [0; 5],
            resources,
        }
    }
    pub fn resource_totals(&self) -> [u16; 3] {
        [
            self.resources[0] + self.buildings[0] as u16 * 5 + self.buildings[2] as u16 * 3,
            self.resources[1],
            self.resources[2],
        ]
    }
    #[cfg(test)]
    pub fn income(&self) -> f64 {
        self.income_with_modifier(0.)
    }
    /// Additional percentage points from the ruling party and diplomacy are additive.
    pub fn income_with_modifier(&self, extra_percent: f64) -> f64 {
        self.income_with_city_bonus(extra_percent, 0.)
    }
    pub fn income_with_city_bonus(&self, extra_percent: f64, city_bonus: f64) -> f64 {
        let bonus = [200_000., 120_000., 160_000., 100_000., 0.];
        let extra: f64 = self
            .buildings
            .iter()
            .zip(bonus)
            .map(|(&n, b)| n as f64 * b)
            .sum();
        let modifier = match self.economy_tier {
            1 => 0.25,
            2 => 0.10,
            3 => 0.05,
            4 => -0.15,
            5 => -0.30,
            _ => 0.,
        };
        let policy = [0., -0.05, -0.10, -0.15, -0.20]
            .get(self.manpower_tier.saturating_sub(1) as usize)
            .copied()
            .unwrap_or(0.);
        ((self.base_income + extra + city_bonus.max(0.))
            * (1.
                + modifier
                + policy
                + self.buildings[3] as f64 * 0.02
                + self.buildings[4] as f64 * 0.08
                + extra_percent / 100.))
            .max(0.)
            .round()
    }
    pub fn hour(&mut self) {
        self.points = (self.points + self.point_rate()).max(0.);
        self.manpower = (self.manpower + self.manpower_rate()).max(0.);
    }
    pub fn build(&mut self, kind: usize) -> bool {
        let costs = [
            15_000_000.,
            9_000_000.,
            12_000_000.,
            14_000_000.,
            18_000_000.,
        ];
        if kind >= 5 || self.buildings[kind] >= 10 || self.treasury < costs[kind] {
            return false;
        }
        self.treasury -= costs[kind];
        self.buildings[kind] += 1;
        true
    }
}
pub fn save(path: &Path, hours: u64, selected: usize, states: &[State]) -> std::io::Result<()> {
    let mut b = Vec::new();
    b.extend_from_slice(b"SVS1");
    b.extend_from_slice(&hours.to_le_bytes());
    b.extend_from_slice(&(selected as u32).to_le_bytes());
    b.extend_from_slice(&(states.len() as u32).to_le_bytes());
    for s in states {
        for n in [s.points, s.treasury, s.stability, s.support, s.base_income] {
            b.extend_from_slice(&n.to_le_bytes());
        }
        b.push(s.economy_tier);
        b.extend_from_slice(&s.buildings);
    }
    fs::write(path, b)
}
pub fn load(path: &Path, count: usize) -> Option<(u64, usize, Vec<State>)> {
    // The caller may append a separate diplomacy payload after the state records.
    const MAX_SAVE_BYTES: u64 = 16 * 1024 * 1024;
    let needed = count.checked_mul(46)?.checked_add(20)?;
    if needed as u64 > MAX_SAVE_BYTES {
        return None;
    }
    let mut b = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(MAX_SAVE_BYTES + 1)
        .read_to_end(&mut b)
        .ok()?;
    if b.len() < needed || b.len() as u64 > MAX_SAVE_BYTES || &b[..4] != b"SVS1" {
        return None;
    }
    let hours = u64::from_le_bytes(b[4..12].try_into().ok()?);
    // 2000 through 9999 inclusive, including Gregorian leap days.
    if hours >= 2_921_940 * 24 {
        return None;
    }
    let selected = u32::from_le_bytes(b[12..16].try_into().ok()?) as usize;
    if u32::from_le_bytes(b[16..20].try_into().ok()?) as usize != count || selected >= count {
        return None;
    }
    let mut states = Vec::new();
    for c in b[20..needed].chunks_exact(46) {
        let n = |i| f64::from_le_bytes(c[i..i + 8].try_into().unwrap());
        if !(0..5).all(|i| n(i * 8).is_finite() && (0.0..=1e18).contains(&n(i * 8)))
            || n(16) > 100.
            || n(24) > 100.
            || !(1..=5).contains(&c[40])
            || c[41..46].iter().any(|&v| v > 10)
        {
            return None;
        }
        states.push(State {
            points: n(0),
            treasury: n(8),
            stability: n(16),
            support: n(24),
            base_income: n(32),
            economy_tier: c[40],
            // Older saves have no policy extension.
            manpower_tier: 1,
            manpower: 80.,
            buildings: c[41..46].try_into().ok()?,
            resources: [20, 10, 15],
        });
    }
    Some((hours, selected, states))
}

/// Serialize policy values separately to preserve the 46-byte SVS1 records.
pub fn encode_policies(states: &[State]) -> Vec<u8> {
    let mut bytes = b"SVL2".to_vec();
    bytes.extend_from_slice(&(states.len() as u32).to_le_bytes());
    for s in states {
        bytes.push(s.manpower_tier);
        bytes.extend_from_slice(&s.manpower.to_le_bytes());
        for resource in s.resources {
            bytes.extend_from_slice(&resource.to_le_bytes());
        }
    }
    bytes
}

/// Apply the extension only after validating every record.
pub fn decode_policies(bytes: &[u8], states: &mut [State]) -> Option<()> {
    let legacy = bytes.starts_with(b"SVL1");
    if !legacy && !bytes.starts_with(b"SVL2") {
        return None;
    }
    let size = if legacy { 9 } else { 15 };
    if bytes.len() != 8usize.checked_add(states.len().checked_mul(size)?)?
        || u32::from_le_bytes(bytes.get(4..8)?.try_into().ok()?) as usize != states.len()
    {
        return None;
    }
    let mut decoded = Vec::with_capacity(states.len());
    for c in bytes[8..].chunks_exact(size) {
        let amount = f64::from_le_bytes(c[1..9].try_into().ok()?);
        if !(1..=5).contains(&c[0]) || !amount.is_finite() || !(0. ..=1e18).contains(&amount) {
            return None;
        }
        let mut resources = [20, 10, 15];
        if !legacy {
            for (j, r) in resources.iter_mut().enumerate() {
                *r = u16::from_le_bytes(c[9 + j * 2..11 + j * 2].try_into().ok()?);
                if *r > 1000 {
                    return None;
                }
            }
        }
        decoded.push((c[0], amount, resources));
    }
    for (s, (tier, amount, resources)) in states.iter_mut().zip(decoded) {
        s.manpower_tier = tier;
        s.manpower = amount;
        s.resources = resources;
    }
    Some(())
}
pub fn date(hours: u64) -> String {
    let mut days = hours / 24;
    let mut year = 2000u64;
    let leap = |y: u64| y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    while days >= if leap(year) { 366 } else { 365 } {
        days -= if leap(year) { 366 } else { 365 };
        year += 1;
        if year > 9999 {
            return "Дата вне диапазона".into();
        }
    }
    let months = [
        31,
        if leap(year) { 29 } else { 28 },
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
    ];
    let mut month = 0;
    while days >= months[month] {
        days -= months[month];
        month += 1;
    }
    format!(
        "{:02}.{:02}.{}  {:02}:00",
        days + 1,
        month + 1,
        year,
        hours % 24
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT_FILE: AtomicUsize = AtomicUsize::new(0);
    struct TempFile(std::path::PathBuf);
    impl TempFile {
        fn new() -> Self {
            let n = NEXT_FILE.fetch_add(1, Ordering::Relaxed);
            Self(std::env::temp_dir().join(format!("sovereign-sim-{}-{n}.sav", std::process::id())))
        }
    }
    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
        }
    }
    #[test]
    fn save_roundtrip_preserves_records_and_allows_appended_payload() {
        let file = TempFile::new();
        let mut states = vec![State::new("FRA"), State::new("DEU")];
        states[1].points = 600.;
        assert!(states[1].enact_economy(2));
        assert!(states[1].build(1));
        save(&file.0, 12345, 1, &states).unwrap();
        let mut bytes = fs::read(&file.0).unwrap();
        assert_eq!(bytes.len(), 20 + 46 * 2);
        bytes.extend_from_slice(b"separate payload");
        fs::write(&file.0, bytes).unwrap();
        let (hours, selected, restored) = load(&file.0, 2).unwrap();
        assert_eq!((hours, selected), (12345, 1));
        for (a, b) in states.iter().zip(restored.iter()) {
            assert_eq!(
                (a.points, a.treasury, a.stability, a.support, a.base_income),
                (b.points, b.treasury, b.stability, b.support, b.base_income)
            );
            assert_eq!((a.economy_tier, a.buildings), (b.economy_tier, b.buildings));
        }
    }
    #[test]
    fn load_rejects_malformed_records() {
        let file = TempFile::new();
        save(&file.0, 0, 0, &[State::new("FRA")]).unwrap();
        let original = fs::read(&file.0).unwrap();
        for n in 0..original.len() {
            fs::write(&file.0, &original[..n]).unwrap();
            assert!(load(&file.0, 1).is_none(), "accepted truncated length {n}");
        }
        let mut cases = Vec::new();
        let mut b = original.clone();
        b[0] = 0;
        cases.push(b);
        let mut b = original.clone();
        b[12..16].copy_from_slice(&1u32.to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[16..20].copy_from_slice(&2u32.to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[4..12].copy_from_slice(&u64::MAX.to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[20..28].copy_from_slice(&f64::NAN.to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[28..36].copy_from_slice(&(-1f64).to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[36..44].copy_from_slice(&101f64.to_le_bytes());
        cases.push(b);
        let mut b = original.clone();
        b[60] = 0;
        cases.push(b);
        let mut b = original.clone();
        b[61] = 11;
        cases.push(b);
        for b in cases {
            fs::write(&file.0, b).unwrap();
            assert!(load(&file.0, 1).is_none());
        }
        assert!(load(&file.0, usize::MAX).is_none());
    }
    #[test]
    fn economy_laws_require_adjacent_tiers_and_points() {
        let mut s = State::new("RUS");
        assert!(!s.enact_economy(3));
        assert!(!s.enact_economy(2));
        s.points = 300.;
        let stability = s.stability;
        assert!(s.enact_economy(2));
        assert_eq!(s.points, 0.);
        assert_eq!(s.economy_tier, 2);
        assert_eq!(s.stability, (stability + 2.).min(100.));
        assert!((s.point_rate() - 1.).abs() < 0.0001);
        assert!(!s.enact_economy(5));
    }
    #[test]
    fn calendar() {
        assert!(date(0).starts_with("01.01.2000"));
        assert!(date(60 * 24).starts_with("01.03.2000"));
    }
    #[test]
    fn building() {
        let mut s = State::new("RUS");
        s.treasury = 10_000_000.;
        assert!(!s.build(0));
        assert!(s.build(1));
        assert_eq!(s.buildings[1], 1);
    }
    #[test]
    fn seeded_initialization_is_reproducible() {
        let a = State::with_seed("RUS", 123);
        let b = State::with_seed("RUS", 123);
        let c = State::with_seed("RUS", 124);
        assert_eq!(
            (a.points, a.treasury, a.stability, a.support, a.base_income),
            (b.points, b.treasury, b.stability, b.support, b.base_income)
        );
        assert_ne!(a.base_income, c.base_income);
        assert!((50. ..=100.).contains(&a.points));
        assert!((10_000_000. ..=100_000_000.).contains(&a.treasury));
    }
    #[test]
    fn initial_values_match_web_rng() {
        let s = State::new("RUS");
        assert_eq!((s.stability, s.support), (52., 79.));
        assert_eq!(
            (s.base_income, s.treasury, s.points),
            (1_685_837., 93_171_236., 68.)
        );
    }
    #[test]
    fn income_modifiers_are_additive_and_rounded() {
        let mut s = State::new("RUS");
        s.base_income = 1000.;
        assert_eq!(s.income(), 1250.);
        assert_eq!(s.income_with_modifier(10.), 1350.);
        s.buildings[4] = 1;
        assert_eq!(s.income_with_modifier(-5.), 1280.);
    }
    #[test]
    fn policy_tiers_apply_effects_and_hourly_rates() {
        let mut s = State::new("RUS");
        s.points = 10_000.;
        s.stability = 70.;
        s.support = 60.;
        assert!(!s.enact_manpower(3));
        for tier in 2..=5 {
            assert!(s.enact_economy(tier));
            assert!(s.enact_manpower(tier));
        }
        assert_eq!((s.economy_tier, s.manpower_tier), (5, 5));
        assert!((s.point_rate() - 0.8).abs() < 1e-9);
        assert_eq!(s.manpower_rate(), 8.);
        let before = s.manpower;
        s.hour();
        assert_eq!(s.manpower, before + 8.);
        s.base_income = 1000.;
        assert_eq!(s.income(), 500.);
    }
    #[test]
    fn policy_extension_is_atomic_and_roundtrips() {
        let mut states = vec![State::new("RUS"), State::new("FRA")];
        states[0].manpower_tier = 4;
        states[0].manpower = 123.5;
        let bytes = encode_policies(&states);
        let mut restored = vec![State::new("RUS"), State::new("FRA")];
        assert!(decode_policies(&bytes, &mut restored).is_some());
        assert_eq!(
            (restored[0].manpower_tier, restored[0].manpower),
            (4, 123.5)
        );
        let mut invalid = bytes;
        invalid[23] = 0; // Second record's tier.
        restored[0].manpower = 42.;
        assert!(decode_policies(&invalid, &mut restored).is_none());
        assert_eq!(restored[0].manpower, 42.);
    }
}
