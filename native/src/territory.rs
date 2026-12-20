use crate::world::{Country, Point};

/// A polygon in the map's 360 by 180 coordinate space. The underlying
/// country remains the base geometry; claims are applied in insertion order.
#[derive(Clone, Debug)]
pub struct Claim {
    pub base: usize,
    pub from: usize,
    pub to: usize,
    pub polygon: Vec<Point>,
}
#[derive(Default, Debug, Clone)]
pub struct Territory {
    owners: Vec<(usize, usize)>,
    claims: Vec<Claim>,
}
#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    InvalidCountry,
    InvalidPolygon,
    OutsideBase,
    WrongOwner,
    BoundaryCrossing,
}
fn cross(a: Point, b: Point, c: Point) -> f64 {
    (b.x as f64 - a.x as f64) * (c.y as f64 - a.y as f64)
        - (b.y as f64 - a.y as f64) * (c.x as f64 - a.x as f64)
}
fn on_segment(a: Point, b: Point, p: Point) -> bool {
    cross(a, b, p).abs() < 1e-8
        && p.x >= a.x.min(b.x)
        && p.x <= a.x.max(b.x)
        && p.y >= a.y.min(b.y)
        && p.y <= a.y.max(b.y)
}
fn intersect(a: Point, b: Point, c: Point, d: Point) -> bool {
    let (x, y, z, w) = (
        cross(a, b, c),
        cross(a, b, d),
        cross(c, d, a),
        cross(c, d, b),
    );
    ((x > 0. && y < 0.) || (x < 0. && y > 0.)) && ((z > 0. && w < 0.) || (z < 0. && w > 0.))
        || on_segment(a, b, c)
        || on_segment(a, b, d)
        || on_segment(c, d, a)
        || on_segment(c, d, b)
}
fn edges(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    ring.iter()
        .copied()
        .zip(ring.iter().copied().cycle().skip(1))
        .take(ring.len())
}
fn contains(ring: &[Point], p: Point) -> bool {
    if ring.len() < 3 {
        return false;
    }
    let mut inside = false;
    for (a, b) in edges(ring) {
        if on_segment(a, b, p) {
            return true;
        }
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
            inside = !inside;
        }
    }
    inside
}
fn simple(ring: &[Point]) -> bool {
    if ring.len() < 3
        || ring.len() > 2048
        || ring.iter().any(|p| {
            !p.x.is_finite()
                || !p.y.is_finite()
                || !(0. ..=360.).contains(&p.x)
                || !(0. ..=180.).contains(&p.y)
        })
    {
        return false;
    }
    let mut area = 0f64;
    for (i, (a, b)) in edges(ring).enumerate() {
        if a.x == b.x && a.y == b.y {
            return false;
        }
        area += a.x as f64 * b.y as f64 - b.x as f64 * a.y as f64;
        for (j, (c, d)) in edges(ring).enumerate().skip(i + 1) {
            if j == i + 1 || (i == 0 && j == ring.len() - 1) {
                continue;
            }
            if intersect(a, b, c, d) {
                return false;
            }
        }
    }
    area.abs() > 1e-8
}
fn same_ring(a: &[Point], b: &[Point]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let eq = |p: Point, q: Point| p.x == q.x && p.y == q.y;
    (0..b.len()).any(|start| {
        (0..a.len()).all(|i| eq(a[i], b[(start + i) % b.len()]))
            || (0..a.len()).all(|i| eq(a[i], b[(start + b.len() - i) % b.len()]))
    })
}
impl Territory {
    /// Replace the owner of an entire source country without changing its
    /// geometry. Ownership is resolved separately from the static map data.
    pub fn set_owner(
        &mut self,
        base: usize,
        owner: usize,
        countries: &[Country],
    ) -> Result<(), Error> {
        if base >= countries.len() || owner >= countries.len() {
            return Err(Error::InvalidCountry);
        }
        self.owners.retain(|(source, _)| *source != base);
        if base != owner {
            self.owners.push((base, owner));
        }
        Ok(())
    }
    fn base_owner(&self, base: usize) -> usize {
        self.owners
            .iter()
            .find(|(source, _)| *source == base)
            .map_or(base, |(_, owner)| *owner)
    }
    pub fn country_owner(&self, base: usize) -> usize {
        self.base_owner(base)
    }
    pub fn claims(&self) -> &[Claim] {
        &self.claims
    }
    /// Resolve ownership inside an original country. Points outside the base
    /// geometry are never affected by claims.
    pub fn owner_in(&self, countries: &[Country], base: usize, p: Point) -> Option<usize> {
        if !countries.get(base)?.contains(p) {
            return None;
        }
        self.owner_in_known_base(base, p)
    }
    /// Resolve ownership after the caller has already verified the base geometry.
    pub fn owner_in_known_base(&self, base: usize, p: Point) -> Option<usize> {
        let mut owner = self.base_owner(base);
        for c in &self.claims {
            if c.base == base && c.from == owner && contains(&c.polygon, p) {
                owner = c.to
            }
        }
        Some(owner)
    }
    /// Returns the visible owner at a map point, using world country order
    /// to resolve overlapping source geometries.
    pub fn owner_at(&self, countries: &[Country], p: Point) -> Option<usize> {
        let base = countries.iter().position(|c| c.contains(p))?;
        self.owner_in(countries, base, p)
    }
    /// Transfer a simple polygon wholly inside one original country and
    /// currently owned by `from`. Rings are open (no repeated final point).
    /// Crossing existing boundaries is rejected to keep claims unambiguous.
    pub fn transfer(
        &mut self,
        countries: &[Country],
        base: usize,
        from: usize,
        to: usize,
        polygon: Vec<Point>,
    ) -> Result<(), Error> {
        if base >= countries.len() || from >= countries.len() || to >= countries.len() || from == to
        {
            return Err(Error::InvalidCountry);
        }
        if !simple(&polygon) {
            return Err(Error::InvalidPolygon);
        }
        let c = &countries[base];
        if polygon.iter().any(|&p| !c.contains(p)) {
            return Err(Error::OutsideBase);
        }
        // Exclude edges crossing coastline or holes, including a hole wholly
        // enclosed by the new polygon.
        for poly in &c.polygons {
            for ring in poly {
                if edges(&polygon).any(|(a, b)| edges(ring).any(|(u, v)| intersect(a, b, u, v))) {
                    return Err(Error::BoundaryCrossing);
                }
            }
            for hole in poly.iter().skip(1) {
                if hole.first().is_some_and(|&p| contains(&polygon, p)) {
                    return Err(Error::BoundaryCrossing);
                }
            }
        }
        for claim in self.claims.iter().filter(|r| r.base == base) {
            if same_ring(&polygon, &claim.polygon) {
                continue;
            }
            if edges(&polygon)
                .any(|(a, b)| edges(&claim.polygon).any(|(u, v)| intersect(a, b, u, v)))
                || claim
                    .polygon
                    .first()
                    .is_some_and(|&p| contains(&polygon, p))
            {
                return Err(Error::BoundaryCrossing);
            }
        }
        if polygon
            .iter()
            .any(|&p| self.owner_in(countries, base, p) != Some(from))
        {
            return Err(Error::WrongOwner);
        }
        self.claims.push(Claim {
            base,
            from,
            to,
            polygon,
        });
        Ok(())
    }
    pub fn encode(&self) -> Vec<u8> {
        let mut out = b"SVT2".to_vec();
        let mut owners = self.owners.clone();
        owners.sort_unstable_by_key(|&(base, _)| base);
        out.extend_from_slice(&(owners.len() as u32).to_le_bytes());
        for (base, owner) in owners {
            out.extend_from_slice(&(base as u32).to_le_bytes());
            out.extend_from_slice(&(owner as u32).to_le_bytes());
        }
        out.extend_from_slice(&(self.claims.len() as u32).to_le_bytes());
        for c in &self.claims {
            for n in [c.base, c.from, c.to, c.polygon.len()] {
                out.extend_from_slice(&(n as u32).to_le_bytes());
            }
            for p in &c.polygon {
                out.extend_from_slice(&p.x.to_le_bytes());
                out.extend_from_slice(&p.y.to_le_bytes());
            }
        }
        out
    }
    pub fn decode(mut bytes: &[u8], countries: &[Country]) -> Option<Self> {
        fn read(b: &mut &[u8]) -> Option<u32> {
            let n = u32::from_le_bytes(b.get(..4)?.try_into().ok()?);
            *b = b.get(4..)?;
            Some(n)
        }
        let has_owners = if let Some(rest) = bytes.strip_prefix(b"SVT2") {
            bytes = rest;
            true
        } else {
            bytes = bytes.strip_prefix(b"SVT1")?;
            false
        };
        let mut result = Self::default();
        if has_owners {
            let count = read(&mut bytes)? as usize;
            if count > countries.len() {
                return None;
            }
            let mut seen = vec![false; countries.len()];
            for _ in 0..count {
                let base = read(&mut bytes)? as usize;
                let owner = read(&mut bytes)? as usize;
                if base >= countries.len()
                    || owner >= countries.len()
                    || base == owner
                    || seen[base]
                {
                    return None;
                }
                seen[base] = true;
                result.set_owner(base, owner, countries).ok()?;
            }
        }
        let n = read(&mut bytes)? as usize;
        if n > 10_000 {
            return None;
        }
        for _ in 0..n {
            let base = read(&mut bytes)? as usize;
            let from = read(&mut bytes)? as usize;
            let to = read(&mut bytes)? as usize;
            let count = read(&mut bytes)? as usize;
            if !(3..=2048).contains(&count) {
                return None;
            }
            let mut polygon = Vec::with_capacity(count);
            for _ in 0..count {
                polygon.push(Point {
                    x: f32::from_bits(read(&mut bytes)?),
                    y: f32::from_bits(read(&mut bytes)?),
                });
            }
            result.transfer(countries, base, from, to, polygon).ok()?;
        }
        bytes.is_empty().then_some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn p(x: f32, y: f32) -> Point {
        Point { x, y }
    }
    fn square(a: f32, b: f32) -> Vec<Point> {
        vec![p(a, a), p(b, a), p(b, b), p(a, b)]
    }
    fn countries() -> Vec<Country> {
        (0..3)
            .map(|i| Country {
                id: format!("C{i}"),
                name: String::new(),
                name_ru: String::new(),
                polygons: vec![vec![square(0., 100.)]],
                bounds: [0., 0., 100., 100.],
                label: p(50., 50.),
            })
            .collect()
    }
    #[test]
    fn nested_transfer_and_persistence() {
        let c = countries();
        let mut t = Territory::default();
        t.transfer(&c, 0, 0, 1, square(10., 80.)).unwrap();
        t.transfer(&c, 0, 1, 2, square(20., 30.)).unwrap();
        assert_eq!(t.owner_in(&c, 0, p(5., 5.)), Some(0));
        assert_eq!(t.owner_in(&c, 0, p(15., 15.)), Some(1));
        assert_eq!(t.owner_in(&c, 0, p(25., 25.)), Some(2));
        let bytes = t.encode();
        let loaded = Territory::decode(&bytes, &c).unwrap();
        assert_eq!(loaded.owner_in(&c, 0, p(25., 25.)), Some(2));
        assert!(Territory::decode(&bytes[..bytes.len() - 1], &c).is_none());
        t.transfer(&c, 0, 2, 0, square(20., 30.)).unwrap();
        assert_eq!(t.owner_in(&c, 0, p(25., 25.)), Some(0));
    }
    #[test]
    fn rejects_crossings_and_invalid_owners() {
        let c = countries();
        let mut t = Territory::default();
        t.transfer(&c, 0, 0, 1, square(10., 30.)).unwrap();
        assert_eq!(
            t.transfer(&c, 0, 0, 2, square(20., 40.)),
            Err(Error::BoundaryCrossing)
        );
        assert_eq!(
            t.transfer(&c, 0, 2, 1, square(40., 50.)),
            Err(Error::WrongOwner)
        );
        assert_eq!(
            t.transfer(&c, 0, 0, 1, square(110., 120.)),
            Err(Error::OutsideBase)
        );
        assert_eq!(
            t.transfer(
                &c,
                0,
                0,
                1,
                vec![p(1., 1.), p(3., 3.), p(1., 3.), p(3., 1.)]
            ),
            Err(Error::InvalidPolygon)
        );
    }
}
