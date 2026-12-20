//! Shared geographic borders used by diplomatic actions.
use crate::world::{Country, Point};
use std::collections::{BTreeSet, HashMap};

pub struct Borders {
    neighbors: Vec<BTreeSet<usize>>,
}

impl Borders {
    pub fn new(countries: &[Country]) -> Self {
        type Vertex = (i32, i32);
        let vertex =
            |p: Point| -> Vertex { ((p.x * 1000.).round() as i32, (p.y * 1000.).round() as i32) };
        let mut edges: HashMap<(Vertex, Vertex), usize> = HashMap::new();
        let mut neighbors = vec![BTreeSet::new(); countries.len()];
        for (i, country) in countries.iter().enumerate() {
            for ring in country.polygons.iter().flatten() {
                if ring.len() < 2 {
                    continue;
                }
                for (&a, &b) in ring
                    .iter()
                    .zip(ring.iter().cycle().skip(1))
                    .take(ring.len())
                {
                    let (a, b) = (vertex(a), vertex(b));
                    if a == b {
                        continue;
                    }
                    let edge = if a < b { (a, b) } else { (b, a) };
                    if let Some(&other) = edges.get(&edge) {
                        if other != i {
                            neighbors[i].insert(other);
                            neighbors[other].insert(i);
                        }
                    } else {
                        edges.insert(edge, i);
                    }
                }
            }
        }
        Self { neighbors }
    }
    pub fn adjacent(&self, a: usize, b: usize) -> bool {
        self.neighbors.get(a).is_some_and(|n| n.contains(&b))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_world_land_borders_are_available() {
        let (countries, _) = crate::world::load_world();
        let index = |id: &str| countries.iter().position(|c| c.id == id).unwrap();
        let borders = Borders::new(&countries);
        assert!(borders.adjacent(index("FRA"), index("DEU")));
        assert!(!borders.adjacent(index("FRA"), index("JPN")));
    }
    #[test]
    fn shared_edges_are_symmetric() {
        let point = |x, y| Point { x, y };
        let countries: Vec<_> = (0..3)
            .map(|i| {
                let x = i as f32 * 10.;
                Country {
                    id: format!("C{i}"),
                    name: String::new(),
                    name_ru: String::new(),
                    bounds: [x, 0., x + 10., 10.],
                    label: point(x + 5., 5.),
                    polygons: vec![vec![vec![
                        point(x, 0.),
                        point(x + 10., 0.),
                        point(x + 10., 10.),
                        point(x, 10.),
                    ]]],
                }
            })
            .collect();
        let b = Borders::new(&countries);
        assert!(b.adjacent(0, 1) && b.adjacent(1, 0) && b.adjacent(1, 2));
        assert!(!b.adjacent(0, 2) && !b.adjacent(3, 0));
    }
}
