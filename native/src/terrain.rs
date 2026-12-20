//! Coarse terrain classes and geographic belts for the visual map layer.
//! Coordinates in BELTS are longitude and latitude in degrees.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Terrain {
    Plains,
    Hills,
    Mountains,
}

#[derive(Clone, Copy, Debug)]
pub struct Belt {
    pub name: &'static str,
    pub kind: Terrain,
    pub points: &'static [(f32, f32)],
}
use Terrain::{Hills as H, Mountains as M, Plains as P};
pub const BELTS: &[Belt] = &[
    Belt {
        name: "Andes",
        kind: M,
        points: &[
            (-72., -55.),
            (-70., -35.),
            (-71., -15.),
            (-76., 0.),
            (-77., 10.),
        ],
    },
    Belt {
        name: "Rockies",
        kind: M,
        points: &[(-112., 30.), (-112., 40.), (-110., 50.), (-115., 60.)],
    },
    Belt {
        name: "Sierra Madre",
        kind: H,
        points: &[(-106., 18.), (-103., 25.), (-105., 32.)],
    },
    Belt {
        name: "Appalachians",
        kind: H,
        points: &[(-82., 32.), (-79., 38.), (-74., 45.)],
    },
    Belt {
        name: "Alps",
        kind: M,
        points: &[(-5., 44.), (5., 46.), (12., 47.), (19., 46.)],
    },
    Belt {
        name: "Pyrenees",
        kind: M,
        points: &[(-2., 43.), (3., 42.)],
    },
    Belt {
        name: "Carpathians",
        kind: M,
        points: &[(17., 47.), (23., 48.), (27., 46.)],
    },
    Belt {
        name: "Caucasus",
        kind: M,
        points: &[(39., 43.), (46., 42.)],
    },
    Belt {
        name: "Urals",
        kind: M,
        points: &[(58., 52.), (60., 58.), (61., 65.)],
    },
    Belt {
        name: "Himalaya",
        kind: M,
        points: &[(69., 35.), (78., 31.), (88., 28.), (98., 28.)],
    },
    Belt {
        name: "Hindu Kush",
        kind: M,
        points: &[(63., 36.), (70., 35.), (75., 37.)],
    },
    Belt {
        name: "Tian Shan",
        kind: M,
        points: &[(70., 42.), (80., 43.), (88., 41.)],
    },
    Belt {
        name: "Kunlun",
        kind: M,
        points: &[(77., 36.), (88., 35.), (98., 36.)],
    },
    Belt {
        name: "Zagros",
        kind: M,
        points: &[(44., 36.), (49., 32.), (54., 29.)],
    },
    Belt {
        name: "Atlas",
        kind: M,
        points: &[(-10., 32.), (-2., 33.), (7., 35.)],
    },
    Belt {
        name: "Ethiopian Highlands",
        kind: H,
        points: &[(35., 7.), (39., 11.), (43., 12.)],
    },
    Belt {
        name: "Drakensberg",
        kind: M,
        points: &[(27., -29.), (30., -31.), (30., -34.)],
    },
    Belt {
        name: "Great Dividing Range",
        kind: H,
        points: &[(146., -17.), (150., -25.), (149., -33.), (146., -38.)],
    },
    Belt {
        name: "Japan Alps",
        kind: M,
        points: &[(136., 35.), (138., 37.), (140., 39.)],
    },
    Belt {
        name: "New Zealand Alps",
        kind: M,
        points: &[(169., -44.), (171., -42.), (173., -40.)],
    },
];

/// Project geographic coordinates to the world's 360 × 180 map coordinates.
pub fn project((lon, lat): (f32, f32)) -> (f32, f32) {
    (lon + 180., 90. - lat)
}

/// Stroke widths in map degrees and opacity used by the web map.
pub fn strokes(kind: Terrain) -> &'static [(Terrain, f32, f32)] {
    match kind {
        M => &[(H, 5., 0.38), (M, 2.2, 0.58)],
        H => &[(H, 3.2, 0.38)],
        P => &[],
    }
}
fn distance(lon: f32, lat: f32, a: (f32, f32), b: (f32, f32)) -> f32 {
    let cos = lat.to_radians().cos();
    let (dx, dy) = ((b.0 - a.0) * cos, b.1 - a.1);
    let (px, py) = ((lon - a.0) * cos, lat - a.1);
    let t = ((px * dx + py * dy) / (dx * dx + dy * dy).max(f32::EPSILON)).clamp(0., 1.);
    (px - t * dx).hypot(py - t * dy)
}
/// Classify a geographic point. The caller clips drawing to land polygons.
pub fn classify(lon: f32, lat: f32) -> Terrain {
    if !lon.is_finite() || !lat.is_finite() {
        return P;
    }
    let mut result = P;
    for belt in BELTS {
        let d = belt
            .points
            .windows(2)
            .map(|w| distance(lon, lat, w[0], w[1]))
            .fold(f32::INFINITY, f32::min);
        if belt.kind == M && d <= 1.05 {
            return M;
        }
        let threshold = if belt.kind == M { 1.05 * 2.7 } else { 1.5 };
        if d <= threshold {
            result = H;
        }
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn geographic_classes() {
        assert_eq!(classify(5., 46.), M);
        assert_eq!(classify(-103., 25.), H);
        assert_eq!(classify(0., 0.), P);
        assert_eq!(classify(f32::NAN, 0.), P);
        assert_eq!(project((30., 50.)), (210., 40.));
        assert_eq!(strokes(M).len(), 2);
    }
}
