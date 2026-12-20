use std::{
    io::{Cursor, Read},
    sync::OnceLock,
};

const WORLD_BYTES: &[u8] = include_bytes!("../assets/world.bin");
const ID_BYTES: &[u8] = include_bytes!("../assets/world_ids.bin");

#[derive(Debug)]
pub struct CityIdentity {
    /// The same identifier used by the web version's Cities module.
    pub id: String,
    /// Original source country, with the web version's Yugoslavia mapping.
    pub country: String,
}

pub fn city_metadata() -> &'static [CityIdentity] {
    static IDS: OnceLock<Vec<CityIdentity>> = OnceLock::new();
    IDS.get_or_init(|| {
        let mut r = Cursor::new(ID_BYTES);
        let mut magic = [0; 4];
        r.read_exact(&mut magic).expect("invalid city metadata");
        assert_eq!(&magic, b"SVI1");
        let mut seen = std::collections::HashSet::new();
        let mut ids = Vec::new();
        for _ in 0..number(&mut r) {
            let id = string(&mut r);
            assert!(seen.insert(id.clone()), "duplicate city ID");
            ids.push(CityIdentity {
                id,
                country: string(&mut r),
            });
        }
        assert_eq!(r.position() as usize, ID_BYTES.len());
        ids
    })
}

pub fn city_index_by_id(id: &str) -> Option<usize> {
    city_metadata().iter().position(|c| c.id == id)
}

/// Identifies the exact ordered world dataset used by index-based save records.
pub fn dataset_fingerprint() -> u64 {
    static HASH: OnceLock<u64> = OnceLock::new();
    *HASH.get_or_init(|| {
        WORLD_BYTES
            .iter()
            .chain(ID_BYTES)
            .fold(0xcbf29ce484222325u64, |hash, &byte| {
                (hash ^ byte as u64).wrapping_mul(0x100000001b3)
            })
    })
}

#[derive(Clone, Copy, Debug)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

#[derive(Debug)]
pub struct Country {
    pub id: String,
    pub name: String,
    pub name_ru: String,
    pub polygons: Vec<Vec<Vec<Point>>>,
    pub bounds: [f32; 4],
    pub label: Point,
}
#[derive(Debug)]
pub struct City {
    pub name: String,
    pub name_en: String,
    pub point: Point,
    pub population: u32,
}

fn number(r: &mut Cursor<&[u8]>) -> u32 {
    let mut b = [0; 4];
    r.read_exact(&mut b).expect("invalid map data");
    u32::from_le_bytes(b)
}
fn float(r: &mut Cursor<&[u8]>) -> f32 {
    f32::from_bits(number(r))
}
fn string(r: &mut Cursor<&[u8]>) -> String {
    let n = number(r) as usize;
    let mut b = vec![0; n];
    r.read_exact(&mut b).expect("invalid map string");
    String::from_utf8(b).expect("invalid map encoding")
}
fn ring_contains(ring: &[Point], p: Point) -> bool {
    if ring.len() < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[j]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
            inside = !inside;
        }
        j = i;
    }
    inside
}
impl Country {
    pub fn contains(&self, p: Point) -> bool {
        if p.x < self.bounds[0]
            || p.y < self.bounds[1]
            || p.x > self.bounds[2]
            || p.y > self.bounds[3]
        {
            return false;
        }
        self.polygons.iter().any(|poly| {
            !poly.is_empty()
                && ring_contains(&poly[0], p)
                && !poly[1..].iter().any(|hole| ring_contains(hole, p))
        })
    }

    // Concave polygons and islands can put the centroid in water.
    fn place_label(&mut self) {
        if self.contains(self.label) {
            return;
        }
        let mut best = 0.0f32;
        for polygon in &self.polygons {
            if polygon.is_empty() || polygon[0].len() < 3 {
                continue;
            }
            let min_y = polygon[0].iter().map(|p| p.y).fold(f32::INFINITY, f32::min);
            let max_y = polygon[0]
                .iter()
                .map(|p| p.y)
                .fold(f32::NEG_INFINITY, f32::max);
            for step in 1..16 {
                let y = min_y + (max_y - min_y) * step as f32 / 16.;
                let mut cuts = Vec::new();
                for ring in polygon {
                    if ring.is_empty() {
                        continue;
                    }
                    for i in 0..ring.len() {
                        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                        if (a.y > y) != (b.y > y) {
                            cuts.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
                        }
                    }
                }
                cuts.sort_by(|a, b| a.total_cmp(b));
                for pair in cuts.windows(2) {
                    let width = pair[1] - pair[0];
                    let p = Point {
                        x: (pair[0] + pair[1]) / 2.,
                        y,
                    };
                    if width > best && self.contains(p) {
                        best = width;
                        self.label = p;
                    }
                }
            }
        }
    }
}

/// Coarse 2° grid of country bounding boxes for fast point ownership queries.
/// Buckets preserve original country order, so overlapping source geometries
/// resolve exactly as in a linear scan.
#[derive(Debug)]
pub struct CountryIndex {
    cells: Vec<Vec<usize>>,
}

impl CountryIndex {
    const WIDTH: usize = 180;
    const HEIGHT: usize = 90;

    pub fn new(countries: &[Country]) -> Self {
        let mut cells = vec![Vec::new(); Self::WIDTH * Self::HEIGHT];
        let cell = |value: f32, limit: usize| {
            ((value / 2.).floor() as isize).clamp(0, limit as isize - 1) as usize
        };
        for (index, country) in countries.iter().enumerate() {
            let x0 = cell(country.bounds[0], Self::WIDTH);
            let x1 = cell(country.bounds[2], Self::WIDTH);
            let y0 = cell(country.bounds[1], Self::HEIGHT);
            let y1 = cell(country.bounds[3], Self::HEIGHT);
            for y in y0..=y1 {
                for x in x0..=x1 {
                    cells[y * Self::WIDTH + x].push(index);
                }
            }
        }
        Self { cells }
    }

    pub fn country_at(&self, countries: &[Country], point: Point) -> Option<usize> {
        if !point.x.is_finite() || !point.y.is_finite() || point.x < 0. || point.y < 0. {
            return None;
        }
        let x = ((point.x / 2.).floor() as usize).min(Self::WIDTH - 1);
        let y = ((point.y / 2.).floor() as usize).min(Self::HEIGHT - 1);
        self.cells[y * Self::WIDTH + x]
            .iter()
            .copied()
            .find(|&index| countries[index].contains(point))
    }
}
pub fn load_world() -> (Vec<Country>, Vec<City>) {
    let mut r = Cursor::new(WORLD_BYTES);
    let mut magic = [0; 4];
    r.read_exact(&mut magic).unwrap();
    assert_eq!(&magic, b"SVW2");
    let mut countries = Vec::new();
    for _ in 0..number(&mut r) {
        let (id, name, name_ru) = (string(&mut r), string(&mut r), string(&mut r));
        let mut bounds = [
            f32::INFINITY,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NEG_INFINITY,
        ];
        let mut polygons = Vec::new();
        let mut label = Point { x: 180., y: 90. };
        let mut largest = 0f64;
        for _ in 0..number(&mut r) {
            let mut poly = Vec::new();
            for ring_index in 0..number(&mut r) {
                let mut ring = Vec::new();
                for _ in 0..number(&mut r) {
                    let p = Point {
                        x: float(&mut r),
                        y: float(&mut r),
                    };
                    bounds[0] = bounds[0].min(p.x);
                    bounds[1] = bounds[1].min(p.y);
                    bounds[2] = bounds[2].max(p.x);
                    bounds[3] = bounds[3].max(p.y);
                    ring.push(p);
                }
                if ring_index == 0 && ring.len() > 2 {
                    let (mut area, mut x, mut y) = (0f64, 0f64, 0f64);
                    for i in 0..ring.len() {
                        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                        let cross = a.x as f64 * b.y as f64 - b.x as f64 * a.y as f64;
                        area += cross;
                        x += (a.x as f64 + b.x as f64) * cross;
                        y += (a.y as f64 + b.y as f64) * cross;
                    }
                    if area.abs() > largest {
                        largest = area.abs();
                        label = Point {
                            x: (x / (3. * area)) as f32,
                            y: (y / (3. * area)) as f32,
                        };
                    }
                }
                poly.push(ring);
            }
            polygons.push(poly);
        }
        let mut country = Country {
            id,
            name,
            name_ru,
            polygons,
            bounds,
            label,
        };
        country.place_label();
        countries.push(country);
    }
    let mut cities = Vec::new();
    for _ in 0..number(&mut r) {
        cities.push(City {
            name: string(&mut r),
            name_en: string(&mut r),
            point: Point {
                x: float(&mut r),
                y: float(&mut r),
            },
            population: number(&mut r),
        });
    }
    assert_eq!(
        cities.len(),
        city_metadata().len(),
        "city metadata mismatch"
    );
    (countries, cities)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn map_and_selection() {
        let (countries, cities) = load_world();
        assert!(countries.len() > 170 && cities.len() > 100);
        let france = countries.iter().find(|c| c.id == "FRA").unwrap();
        assert!(france.contains(Point { x: 182.3, y: 41.1 }));
        assert!(!france.contains(Point { x: 80., y: 90. }));
    }
    #[test]
    fn metadata_preserves_unique_web_ids_and_country_mapping() {
        let (_, cities) = load_world();
        let ids = city_metadata();
        assert_eq!(ids.len(), cities.len());
        let unique: std::collections::HashSet<_> = ids.iter().map(|c| &c.id).collect();
        assert_eq!(unique.len(), ids.len());
        assert_eq!(city_index_by_id(&ids[0].id), Some(0));
        assert_eq!(ids[0].country, "URY");
        assert!(ids.iter().any(|c| c.country == "YUG"));
        assert!(city_index_by_id("missing city").is_none());
        assert_ne!(dataset_fingerprint(), 0);
    }
}
