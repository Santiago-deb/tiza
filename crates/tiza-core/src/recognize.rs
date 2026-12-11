//! Reconocimiento de trazos a mano alzada ("dibujo inteligente").
//!
//! Recibe los puntos de un trazo y decide si se parece a una línea recta,
//! una elipse/círculo, un triángulo, un rectángulo o un rombo. Si no se
//! parece a nada con suficiente confianza devuelve `Shape::None` y el trazo
//! queda como dibujo libre.

#[derive(Debug, Clone, PartialEq)]
pub enum Shape {
    None,
    Line { x1: f32, y1: f32, x2: f32, y2: f32 },
    Ellipse { cx: f32, cy: f32, rx: f32, ry: f32 },
    Rect { x: f32, y: f32, w: f32, h: f32 },
    Diamond { x: f32, y: f32, w: f32, h: f32 },
    Triangle { pts: [(f32, f32); 3] },
}

impl Shape {
    /// Código numérico usado por la interfaz WebAssembly.
    pub fn code(&self) -> u32 {
        match self {
            Shape::None => 0,
            Shape::Line { .. } => 1,
            Shape::Ellipse { .. } => 2,
            Shape::Rect { .. } => 3,
            Shape::Diamond { .. } => 4,
            Shape::Triangle { .. } => 5,
        }
    }

    /// Parámetros planos (hasta 6 valores) para la interfaz WebAssembly.
    pub fn params(&self) -> [f32; 6] {
        match *self {
            Shape::None => [0.0; 6],
            Shape::Line { x1, y1, x2, y2 } => [x1, y1, x2, y2, 0.0, 0.0],
            Shape::Ellipse { cx, cy, rx, ry } => [cx, cy, rx, ry, 0.0, 0.0],
            Shape::Rect { x, y, w, h } | Shape::Diamond { x, y, w, h } => [x, y, w, h, 0.0, 0.0],
            Shape::Triangle { pts } => [pts[0].0, pts[0].1, pts[1].0, pts[1].1, pts[2].0, pts[2].1],
        }
    }
}

type P = (f32, f32);

fn dist(a: P, b: P) -> f32 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

fn path_len(p: &[P]) -> f32 {
    p.windows(2).map(|w| dist(w[0], w[1])).sum()
}

fn seg_dist(p: P, a: P, b: P) -> f32 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let l2 = dx * dx + dy * dy;
    if l2 == 0.0 {
        return dist(p, a);
    }
    let t = (((p.0 - a.0) * dx + (p.1 - a.1) * dy) / l2).clamp(0.0, 1.0);
    dist(p, (a.0 + t * dx, a.1 + t * dy))
}

/// Ramer–Douglas–Peucker: simplifica la polilínea conservando las esquinas.
fn rdp(p: &[P], eps: f32) -> Vec<P> {
    if p.len() < 3 {
        return p.to_vec();
    }
    let (a, b) = (p[0], p[p.len() - 1]);
    let (mut imax, mut dmax) = (0, 0.0);
    for (i, q) in p.iter().enumerate().take(p.len() - 1).skip(1) {
        let d = seg_dist(*q, a, b);
        if d > dmax {
            dmax = d;
            imax = i;
        }
    }
    if dmax > eps {
        let mut left = rdp(&p[..=imax], eps);
        let right = rdp(&p[imax..], eps);
        left.pop();
        left.extend(right);
        left
    } else {
        vec![a, b]
    }
}

fn bbox(p: &[P]) -> (f32, f32, f32, f32) {
    let mut b = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for q in p {
        b.0 = b.0.min(q.0);
        b.1 = b.1.min(q.1);
        b.2 = b.2.max(q.0);
        b.3 = b.3.max(q.1);
    }
    b
}

fn polygon_area(p: &[P]) -> f32 {
    let n = p.len();
    let mut s = 0.0;
    for i in 0..n {
        let (a, b) = (p[i], p[(i + 1) % n]);
        s += a.0 * b.1 - b.0 * a.1;
    }
    (s / 2.0).abs()
}

/// Esquinas de un trazo cerrado: se simplifica empezando desde el punto
/// más alejado del inicio para que el cierre no esconda una esquina.
fn corners(p: &[P], eps: f32) -> Vec<P> {
    let far = p
        .iter()
        .enumerate()
        .max_by(|a, b| dist(*a.1, p[0]).total_cmp(&dist(*b.1, p[0])))
        .map(|x| x.0)
        .unwrap_or(0);
    let mut ring: Vec<P> = p[far..].iter().chain(p[..=far].iter()).copied().collect();
    if ring.len() > 1 && dist(ring[0], *ring.last().unwrap()) > 0.0 {
        ring.push(ring[0]);
    }
    let mut c = rdp(&ring, eps);
    c.pop(); // el último repite el primero
    // fusiona vértices casi alineados (ángulo cercano a 180°)
    loop {
        let n = c.len();
        if n < 4 {
            break;
        }
        let mut removed = false;
        for i in 0..n {
            let (a, b, d) = (c[(i + n - 1) % n], c[i], c[(i + 1) % n]);
            let v1 = (b.0 - a.0, b.1 - a.1);
            let v2 = (d.0 - b.0, d.1 - b.1);
            let cos = (v1.0 * v2.0 + v1.1 * v2.1)
                / ((v1.0.hypot(v1.1) * v2.0.hypot(v2.1)).max(1e-6));
            if cos > 0.94 {
                c.remove(i);
                removed = true;
                break;
            }
        }
        if !removed {
            break;
        }
    }
    c
}

/// Reconoce la forma de un trazo dado como `[x0, y0, x1, y1, ...]`.
pub fn recognize(flat: &[f32]) -> Shape {
    let pts: Vec<P> = flat.chunks_exact(2).map(|c| (c[0], c[1])).collect();
    if pts.len() < 4 {
        return Shape::None;
    }
    let len = path_len(&pts);
    let (x0, y0, x1, y1) = bbox(&pts);
    let (w, h) = (x1 - x0, y1 - y0);
    let diag = w.hypot(h);
    if diag < 8.0 || len < 8.0 {
        return Shape::None;
    }
    let (start, end) = (pts[0], *pts.last().unwrap());
    let gap = dist(start, end);

    // Trazo abierto: ¿es una línea recta?
    if gap > 0.28 * diag {
        let straight = gap / len;
        let max_dev = pts.iter().map(|q| seg_dist(*q, start, end)).fold(0.0, f32::max);
        if straight > 0.9 && max_dev < 0.08 * gap.max(20.0) {
            return Shape::Line { x1: start.0, y1: start.1, x2: end.0, y2: end.1 };
        }
        return Shape::None;
    }

    // Trazo cerrado.
    let (cx, cy, rx, ry) = (x0 + w / 2.0, y0 + h / 2.0, (w / 2.0).max(1.0), (h / 2.0).max(1.0));
    let radial_err: f32 = pts
        .iter()
        .map(|q| ((((q.0 - cx) / rx).powi(2) + ((q.1 - cy) / ry).powi(2)).sqrt() - 1.0).abs())
        .sum::<f32>()
        / pts.len() as f32;
    let c = corners(&pts, 0.07 * diag);
    let fill = polygon_area(&pts) / (w * h).max(1.0);

    if c.len() == 3 {
        let tri = [c[0], c[1], c[2]];
        if polygon_area(&tri) > 0.25 * w * h {
            return Shape::Triangle { pts: tri };
        }
    }
    if c.len() == 4 {
        // Rectángulo: los lados casi paralelos a los ejes llenan la caja.
        if fill > 0.82 {
            return Shape::Rect { x: x0, y: y0, w, h };
        }
        if (0.38..0.65).contains(&fill) {
            return Shape::Diamond { x: x0, y: y0, w, h };
        }
    }
    if radial_err < 0.11 && (0.65..0.88).contains(&fill) {
        return Shape::Ellipse { cx, cy, rx, ry };
    }
    if c.len() >= 5 && radial_err < 0.16 && fill > 0.6 {
        return Shape::Ellipse { cx, cy, rx, ry };
    }
    Shape::None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ruido determinista (sin depender de rand).
    fn noise(i: usize, amp: f32) -> f32 {
        let x = ((i as f32) * 12.9898).sin() * 43758.547;
        (x - x.floor() - 0.5) * 2.0 * amp
    }

    fn polyline(vertices: &[P], per_side: usize, amp: f32) -> Vec<f32> {
        let mut out = vec![];
        let mut k = 0;
        for s in 0..vertices.len() - 1 {
            let (a, b) = (vertices[s], vertices[s + 1]);
            for i in 0..per_side {
                let t = i as f32 / per_side as f32;
                out.push(a.0 + (b.0 - a.0) * t + noise(k, amp));
                out.push(a.1 + (b.1 - a.1) * t + noise(k + 7, amp));
                k += 1;
            }
        }
        let l = *vertices.last().unwrap();
        out.extend([l.0, l.1]);
        out
    }

    #[test]
    fn linea_recta_con_temblor() {
        let s = recognize(&polyline(&[(0.0, 0.0), (300.0, 40.0)], 60, 3.0));
        assert_eq!(s.code(), 1, "{s:?}");
    }

    #[test]
    fn curva_abierta_no_es_linea() {
        let mut v = vec![];
        for i in 0..60 {
            let t = i as f32 / 59.0 * std::f32::consts::PI;
            v.extend([t * 100.0, t.sin() * 80.0]);
        }
        assert_eq!(recognize(&v), Shape::None);
    }

    #[test]
    fn circulo_a_mano() {
        let mut v = vec![];
        for i in 0..=80 {
            let t = i as f32 / 80.0 * std::f32::consts::TAU * 1.02;
            v.extend([200.0 + t.cos() * (100.0 + noise(i, 4.0)), 200.0 + t.sin() * (100.0 + noise(i + 3, 4.0))]);
        }
        let s = recognize(&v);
        assert_eq!(s.code(), 2, "{s:?}");
    }

    #[test]
    fn elipse_ancha() {
        let mut v = vec![];
        for i in 0..=80 {
            let t = i as f32 / 80.0 * std::f32::consts::TAU;
            v.extend([t.cos() * 160.0, t.sin() * 60.0]);
        }
        assert_eq!(recognize(&v).code(), 2);
    }

    #[test]
    fn rectangulo_a_mano() {
        let r = [(0.0, 0.0), (200.0, 0.0), (200.0, 120.0), (0.0, 120.0), (0.0, 3.0)];
        let s = recognize(&polyline(&r, 30, 2.5));
        assert_eq!(s.code(), 3, "{s:?}");
    }

    #[test]
    fn triangulo_a_mano() {
        let t = [(100.0, 0.0), (200.0, 170.0), (0.0, 170.0), (98.0, 4.0)];
        let s = recognize(&polyline(&t, 30, 2.0));
        assert_eq!(s.code(), 5, "{s:?}");
    }

    #[test]
    fn rombo_a_mano() {
        let d = [(100.0, 0.0), (200.0, 100.0), (100.0, 200.0), (0.0, 100.0), (97.0, 3.0)];
        let s = recognize(&polyline(&d, 30, 2.0));
        assert_eq!(s.code(), 4, "{s:?}");
    }

    #[test]
    fn garabato_queda_libre() {
        let mut v = vec![];
        for i in 0..120 {
            let t = i as f32 / 10.0;
            v.extend([t * 30.0 + (t * 3.0).sin() * 40.0, (t * 2.3).cos() * 70.0 + t * 5.0]);
        }
        assert_eq!(recognize(&v), Shape::None);
    }
}
