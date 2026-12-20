use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, Default)]
pub struct Diplomacy {
    relations: BTreeMap<(String, String), f64>,
    trades: BTreeSet<(String, String)>,
    sanctions: BTreeSet<(String, String)>,
    alliances: BTreeSet<(String, String)>,
    conflicts: BTreeSet<(String, String)>,
    world_tension: f64,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidCountries,
    NoPoints,
    LowRelations,
    Sanctioned,
    NotAdjacent,
    Conflict,
}

fn pair(a: &str, b: &str) -> (String, String) {
    if a < b {
        (a.into(), b.into())
    } else {
        (b.into(), a.into())
    }
}
fn valid(a: &str, b: &str) -> bool {
    !a.is_empty() && !b.is_empty() && a.len() <= 8 && b.len() <= 8 && a != b
}

impl Diplomacy {
    pub fn has_conflict(&self, a: &str, b: &str) -> bool {
        valid(a, b) && self.conflicts.contains(&pair(a, b))
    }
    /// Record an interstate conflict at the diplomatic level.
    pub fn declare_conflict(&mut self, a: &str, b: &str, adjacent: bool) -> Result<(), Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        if !adjacent {
            return Err(Error::NotAdjacent);
        }
        let key = pair(a, b);
        if !self.conflicts.insert(key.clone()) {
            return Err(Error::Conflict);
        }
        self.trades.remove(&key);
        self.alliances.remove(&key);
        self.relations.insert(key, -85.);
        self.change_world_tension(8.);
        Ok(())
    }
    pub fn ceasefire(&mut self, a: &str, b: &str) -> bool {
        valid(a, b) && self.conflicts.remove(&pair(a, b))
    }
    pub fn relation(&self, a: &str, b: &str) -> f64 {
        if !valid(a, b) {
            return 100.;
        }
        *self.relations.get(&pair(a, b)).unwrap_or(&0.)
    }
    pub fn change(&mut self, a: &str, b: &str, delta: f64) {
        if !valid(a, b) || !delta.is_finite() {
            return;
        }
        let key = pair(a, b);
        let next = (self.relation(a, b) + delta).clamp(-100., 100.);
        self.relations.insert(key, next);
    }
    pub fn improve(&mut self, a: &str, b: &str, points: &mut f64) -> Result<(), Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        if !points.is_finite() || *points < 15. {
            return Err(Error::NoPoints);
        }
        *points -= 15.;
        self.change(a, b, 20.);
        Ok(())
    }
    pub fn worsen(&mut self, a: &str, b: &str, points: &mut f64) -> Result<(), Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        if !points.is_finite() || *points < 10. {
            return Err(Error::NoPoints);
        }
        *points -= 10.;
        self.change(a, b, -25.);
        if self.relation(a, b).round() < 10. {
            self.alliances.remove(&pair(a, b));
        }
        Ok(())
    }
    pub fn has_trade(&self, a: &str, b: &str) -> bool {
        self.trades.contains(&pair(a, b))
    }
    pub fn trade_count(&self, country: &str) -> usize {
        self.trades
            .iter()
            .filter(|(a, b)| a == country || b == country)
            .count()
    }
    pub fn is_allied(&self, a: &str, b: &str) -> bool {
        valid(a, b) && self.alliances.contains(&pair(a, b))
    }
    pub fn toggle_alliance(&mut self, a: &str, b: &str, points: &mut f64) -> Result<bool, Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        if self.has_conflict(a, b) {
            return Err(Error::Conflict);
        }
        let key = pair(a, b);
        if self.alliances.remove(&key) {
            self.change(a, b, -15.);
            return Ok(false);
        }
        if !points.is_finite() || *points < 25. {
            return Err(Error::NoPoints);
        }
        if self.relation(a, b).round() < 35. {
            return Err(Error::LowRelations);
        }
        *points -= 25.;
        self.alliances.insert(key);
        self.change(a, b, 10.);
        Ok(true)
    }
    pub fn world_tension(&self) -> f64 {
        self.world_tension
    }
    pub fn change_world_tension(&mut self, delta: f64) {
        if delta.is_finite() {
            self.world_tension = (self.world_tension + delta).clamp(0., 100.);
        }
    }
    pub fn has_sanctions(&self, a: &str, b: &str) -> bool {
        self.sanctions.contains(&(a.into(), b.into()))
    }
    pub fn toggle_trade(&mut self, a: &str, b: &str, points: &mut f64) -> Result<bool, Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        if self.has_conflict(a, b) {
            return Err(Error::Conflict);
        }
        let key = pair(a, b);
        if self.trades.remove(&key) {
            return Ok(false);
        }
        if !points.is_finite() || *points < 15. {
            return Err(Error::NoPoints);
        }
        if self.relation(a, b) < 0. {
            return Err(Error::LowRelations);
        }
        if self.has_sanctions(a, b) || self.has_sanctions(b, a) {
            return Err(Error::Sanctioned);
        }
        *points -= 15.;
        self.trades.insert(key);
        self.change(a, b, 8.);
        Ok(true)
    }
    pub fn toggle_sanctions(&mut self, a: &str, b: &str, points: &mut f64) -> Result<bool, Error> {
        if !valid(a, b) {
            return Err(Error::InvalidCountries);
        }
        let key = (a.into(), b.into());
        if self.sanctions.remove(&key) {
            return Ok(false);
        }
        if !points.is_finite() || *points < 15. {
            return Err(Error::NoPoints);
        }
        *points -= 15.;
        self.sanctions.insert(key);
        self.trades.remove(&pair(a, b));
        self.alliances.remove(&pair(a, b));
        self.change(a, b, -25.);
        Ok(true)
    }
    pub fn income_modifier(&self, id: &str) -> i32 {
        let trades = self
            .trades
            .iter()
            .filter(|(a, b)| a == id || b == id)
            .count();
        let sanctions = self.sanctions.iter().filter(|(_, b)| b == id).count();
        (trades * 10).min(40) as i32 - (sanctions * 8).min(40) as i32
    }
    pub fn day(&mut self) {
        self.relations.retain(|_, v| {
            if v.abs() < 0.25 {
                return false;
            }
            *v -= v.signum() * 0.15;
            true
        });
    }
}

impl Diplomacy {
    pub fn encode(&self) -> Vec<u8> {
        fn put(b: &mut Vec<u8>, s: &str) {
            let n = s.len().min(255);
            b.push(n as u8);
            b.extend_from_slice(&s.as_bytes()[..n]);
        }
        let mut b = Vec::new();
        b.extend_from_slice(&(self.relations.len() as u32).to_le_bytes());
        for ((a, c), v) in &self.relations {
            put(&mut b, a);
            put(&mut b, c);
            b.extend_from_slice(&v.to_le_bytes());
        }
        for set in [&self.trades, &self.sanctions] {
            b.extend_from_slice(&(set.len() as u32).to_le_bytes());
            for (a, c) in set {
                put(&mut b, a);
                put(&mut b, c);
            }
        }
        // Optional extension. Older saves end immediately after sanctions.
        b.extend_from_slice(b"DPE3");
        b.extend_from_slice(&(self.alliances.len() as u32).to_le_bytes());
        for (a, c) in &self.alliances {
            put(&mut b, a);
            put(&mut b, c);
        }
        b.extend_from_slice(&self.world_tension.to_le_bytes());
        b.extend_from_slice(&(self.conflicts.len() as u32).to_le_bytes());
        for (a, c) in &self.conflicts {
            put(&mut b, a);
            put(&mut b, c);
        }
        b
    }
    pub fn decode(bytes: &[u8]) -> Option<Self> {
        fn take<'a>(b: &mut &'a [u8], n: usize) -> Option<&'a [u8]> {
            if b.len() < n {
                return None;
            }
            let (a, rest) = b.split_at(n);
            *b = rest;
            Some(a)
        }
        fn count(b: &mut &[u8]) -> Option<usize> {
            let n = u32::from_le_bytes(take(b, 4)?.try_into().ok()?) as usize;
            (n <= 100_000).then_some(n)
        }
        fn string(b: &mut &[u8]) -> Option<String> {
            let n = take(b, 1)?[0] as usize;
            let s = std::str::from_utf8(take(b, n)?).ok()?;
            if s.is_empty() || s.len() > 8 {
                return None;
            }
            Some(s.into())
        }
        let mut b = bytes;
        let mut d = Self::default();
        for _ in 0..count(&mut b)? {
            let (a, c) = (string(&mut b)?, string(&mut b)?);
            let v = f64::from_le_bytes(take(&mut b, 8)?.try_into().ok()?);
            if !v.is_finite() || !(-100.0..=100.0).contains(&v) || !valid(&a, &c) {
                return None;
            }
            if d.relations.insert(pair(&a, &c), v).is_some() {
                return None;
            }
        }
        for which in 0..2 {
            for _ in 0..count(&mut b)? {
                let (a, c) = (string(&mut b)?, string(&mut b)?);
                if !valid(&a, &c) {
                    return None;
                }
                let inserted = if which == 0 {
                    d.trades.insert(pair(&a, &c))
                } else {
                    d.sanctions.insert((a, c))
                };
                if !inserted {
                    return None;
                }
            }
        }
        if !b.is_empty() {
            let version = take(&mut b, 4)?;
            if version != b"DPE2" && version != b"DPE3" {
                return None;
            }
            for _ in 0..count(&mut b)? {
                let (a, c) = (string(&mut b)?, string(&mut b)?);
                if !valid(&a, &c) || !d.alliances.insert(pair(&a, &c)) {
                    return None;
                }
            }
            d.world_tension = f64::from_le_bytes(take(&mut b, 8)?.try_into().ok()?);
            if !d.world_tension.is_finite() || !(0. ..=100.).contains(&d.world_tension) {
                return None;
            }
            if version == b"DPE3" {
                for _ in 0..count(&mut b)? {
                    let (a, c) = (string(&mut b)?, string(&mut b)?);
                    if !valid(&a, &c) || !d.conflicts.insert(pair(&a, &c)) {
                        return None;
                    }
                }
            }
            if !b.is_empty() {
                return None;
            }
        }
        Some(d)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conflict_blocks_agreements_and_survives_save() {
        let mut d = Diplomacy::default();
        let mut points = 100.;
        d.change("FRA", "DEU", 50.);
        d.toggle_trade("FRA", "DEU", &mut points).unwrap();
        d.toggle_alliance("FRA", "DEU", &mut points).unwrap();
        assert_eq!(
            d.declare_conflict("FRA", "DEU", false),
            Err(Error::NotAdjacent)
        );
        assert_eq!(d.declare_conflict("FRA", "DEU", true), Ok(()));
        assert!(!d.has_trade("FRA", "DEU") && !d.is_allied("FRA", "DEU"));
        assert_eq!(
            d.toggle_trade("FRA", "DEU", &mut points),
            Err(Error::Conflict)
        );
        assert_eq!(
            d.toggle_alliance("FRA", "DEU", &mut points),
            Err(Error::Conflict)
        );
        let mut restored = Diplomacy::decode(&d.encode()).unwrap();
        assert!(restored.has_conflict("DEU", "FRA"));
        assert!(restored.ceasefire("DEU", "FRA"));
        assert!(!restored.has_conflict("FRA", "DEU"));
    }
    #[test]
    fn previous_diplomacy_extension_loads() {
        let mut d = Diplomacy::default();
        d.change_world_tension(12.);
        let mut bytes = d.encode();
        let i = bytes.windows(4).rposition(|w| w == b"DPE3").unwrap();
        bytes[i..i + 4].copy_from_slice(b"DPE2");
        bytes.truncate(bytes.len() - 4);
        assert_eq!(Diplomacy::decode(&bytes).unwrap().world_tension(), 12.);
    }
    #[test]
    fn serialization_roundtrip_and_rejects_corruption() {
        let mut d = Diplomacy::default();
        let mut points = 100.;
        d.toggle_trade("FRA", "DEU", &mut points).unwrap();
        d.toggle_sanctions("FRA", "ITA", &mut points).unwrap();
        d.change("FRA", "ESP", 40.);
        d.toggle_alliance("FRA", "ESP", &mut points).unwrap();
        d.change_world_tension(17.);
        d.day();
        let bytes = d.encode();
        let restored = Diplomacy::decode(&bytes).unwrap();
        assert_eq!(restored.encode(), bytes);
        assert_eq!(restored.income_modifier("ITA"), -8);
        let legacy_end = bytes.windows(4).rposition(|w| w == b"DPE3").unwrap();
        let legacy = Diplomacy::decode(&bytes[..legacy_end]).unwrap();
        assert_eq!(legacy.world_tension(), 0.);
        assert!(!legacy.is_allied("FRA", "ESP"));
        assert!(restored.is_allied("ESP", "FRA"));
        assert_eq!(restored.world_tension(), 17.);
        for n in 0..bytes.len() {
            if n != legacy_end {
                assert!(Diplomacy::decode(&bytes[..n]).is_none());
            }
        }
        let mut trailing = bytes.clone();
        trailing.push(0);
        assert!(Diplomacy::decode(&trailing).is_none());
        assert!(Diplomacy::decode(&u32::MAX.to_le_bytes()).is_none());
        let mut nan = Diplomacy::default();
        nan.change("A", "B", 1.);
        let mut corrupt = nan.encode();
        corrupt[8..16].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(Diplomacy::decode(&corrupt).is_none());
    }
    #[test]
    fn trade_and_sanctions() {
        let mut d = Diplomacy::default();
        let mut p = 100.;
        assert_eq!(d.toggle_trade("FRA", "DEU", &mut p), Ok(true));
        assert_eq!(d.income_modifier("DEU"), 10);
        assert_eq!(d.toggle_sanctions("FRA", "DEU", &mut p), Ok(true));
        assert!(!d.has_trade("DEU", "FRA"));
        assert_eq!(d.income_modifier("DEU"), -8);
        assert_eq!(
            d.toggle_trade("DEU", "FRA", &mut p),
            Err(Error::LowRelations)
        );
        assert_eq!(p, 70.);
    }
    #[test]
    fn relations_are_symmetric_and_bounded() {
        let mut d = Diplomacy::default();
        d.change("A", "B", 200.);
        assert_eq!(d.relation("B", "A"), 100.);
        d.day();
        assert!(d.relation("A", "B") < 100.);
        let mut p = 0.;
        assert_eq!(d.improve("A", "B", &mut p), Err(Error::NoPoints));
    }
    #[test]
    fn alliance_breaks_on_sanctions_and_tension_is_bounded() {
        let mut d = Diplomacy::default();
        let mut p = 100.;
        assert_eq!(
            d.toggle_alliance("A", "B", &mut p),
            Err(Error::LowRelations)
        );
        d.change("A", "B", 35.);
        assert_eq!(d.toggle_alliance("A", "B", &mut p), Ok(true));
        d.toggle_sanctions("A", "B", &mut p).unwrap();
        assert!(!d.is_allied("A", "B"));
        d.change_world_tension(200.);
        assert_eq!(d.world_tension(), 100.);
        d.change_world_tension(-200.);
        assert_eq!(d.world_tension(), 0.);
    }
}
