//! Documento del tablero (CRDT yrs, compatible con Yjs de la interfaz).
//!
//! Estructura del documento:
//! - mapa raíz `meta`: `title`, `bg`, `grid`…
//! - mapa raíz `elements`: id → mapa con `type`, `x`, `y`, `w`, `h`, `z`, `text`, estilos…
//! - mapa raíz `assets`: id → bytes (imágenes y PDF pegados)
//!
//! Archivo `.tiza`: cabecera `TIZA\x01` + actualización v1 de Yjs con el estado completo.

use std::collections::HashMap;
use yrs::any::Number;
use yrs::types::ToJson;
use yrs::updates::decoder::Decode;
use yrs::{Any, Doc, Map, MapPrelim, MapRef, Out, ReadTxn, StateVector, Transact, Update};

pub const MAGIC: &[u8; 5] = b"TIZA\x01";

#[derive(Debug)]
pub struct Error(pub String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Error {}

/// Envuelve una actualización Yjs en el formato de archivo `.tiza`.
pub fn encode_file(update: &[u8]) -> Vec<u8> {
    let mut v = Vec::with_capacity(update.len() + MAGIC.len());
    v.extend_from_slice(MAGIC);
    v.extend_from_slice(update);
    v
}

/// Saca la actualización Yjs de un archivo `.tiza` (acepta también la actualización cruda).
pub fn decode_file(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(MAGIC.as_slice()).unwrap_or(bytes)
}

/// Resumen liviano de un elemento, para listar o para el puente de IA.
#[derive(Debug, Clone, PartialEq)]
pub struct ElementInfo {
    pub id: String,
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub text: String,
}

pub struct Board {
    pub doc: Doc,
    meta: MapRef,
    elements: MapRef,
}

impl Default for Board {
    fn default() -> Self {
        Self::new()
    }
}

fn num(m: &MapRef, txn: &impl ReadTxn, k: &str) -> f64 {
    match m.get(txn, k) {
        Some(Out::Any(Any::Number(Number::Float(n)))) => n,
        Some(Out::Any(Any::Number(Number::Int(n)))) => n as f64,
        _ => 0.0,
    }
}

fn text(m: &MapRef, txn: &impl ReadTxn, k: &str) -> String {
    match m.get(txn, k) {
        Some(Out::Any(Any::String(s))) => s.to_string(),
        _ => String::new(),
    }
}

impl Board {
    pub fn new() -> Self {
        let doc = Doc::new();
        let meta = doc.get_or_insert_map("meta");
        let elements = doc.get_or_insert_map("elements");
        doc.get_or_insert_map("assets");
        Board { doc, meta, elements }
    }

    /// Abre un tablero desde los bytes de un archivo `.tiza` o una actualización Yjs.
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Error> {
        let b = Board::new();
        b.apply(bytes)?;
        Ok(b)
    }

    /// Aplica (fusiona) una actualización: así se combinan copias editadas sin conexión.
    pub fn apply(&self, bytes: &[u8]) -> Result<(), Error> {
        let raw = decode_file(bytes);
        if raw.is_empty() {
            return Ok(());
        }
        let u = Update::decode_v1(raw).map_err(|e| Error(format!("archivo dañado: {e}")))?;
        self.doc
            .transact_mut()
            .apply_update(u)
            .map_err(|e| Error(format!("no se pudo aplicar: {e}")))
    }

    /// Estado completo como actualización Yjs.
    pub fn to_update(&self) -> Vec<u8> {
        self.doc.transact().encode_state_as_update_v1(&StateVector::default())
    }

    /// Estado completo en formato de archivo `.tiza`.
    pub fn to_file(&self) -> Vec<u8> {
        encode_file(&self.to_update())
    }

    pub fn title(&self) -> String {
        let t = text(&self.meta, &self.doc.transact(), "title");
        if t.is_empty() { "Sin título".into() } else { t }
    }

    pub fn set_title(&self, title: &str) {
        let mut txn = self.doc.transact_mut();
        self.meta.insert(&mut txn, "title", title);
    }

    pub fn len(&self) -> usize {
        self.elements.len(&self.doc.transact()) as usize
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn elements(&self) -> Vec<ElementInfo> {
        let txn = self.doc.transact();
        let mut v: Vec<(f64, ElementInfo)> = self
            .elements
            .iter(&txn)
            .filter_map(|(id, out)| match out {
                Out::YMap(m) => Some((
                    num(&m, &txn, "z"),
                    ElementInfo {
                        id: id.to_string(),
                        kind: text(&m, &txn, "type"),
                        x: num(&m, &txn, "x"),
                        y: num(&m, &txn, "y"),
                        w: num(&m, &txn, "w"),
                        h: num(&m, &txn, "h"),
                        text: text(&m, &txn, "text"),
                    },
                )),
                _ => None,
            })
            .collect();
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        v.into_iter().map(|x| x.1).collect()
    }

    /// Todas las propiedades de un elemento como JSON.
    pub fn element_json(&self, id: &str) -> Option<String> {
        let txn = self.doc.transact();
        match self.elements.get(&txn, id) {
            Some(Out::YMap(m)) => {
                let mut s = String::new();
                m.to_json(&txn).to_json(&mut s);
                Some(s)
            }
            _ => None,
        }
    }

    fn max_z(&self) -> f64 {
        let txn = self.doc.transact();
        self.elements
            .iter(&txn)
            .filter_map(|(_, o)| if let Out::YMap(m) = o { Some(num(&m, &txn, "z")) } else { None })
            .fold(0.0, f64::max)
    }

    /// Crea un elemento con las propiedades dadas (números o textos) y lo pone arriba de todo.
    pub fn add(&self, id: &str, kind: &str, props: HashMap<String, Any>) {
        let z = self.max_z() + 1.0;
        let mut txn = self.doc.transact_mut();
        let mut p: HashMap<String, Any> = props;
        p.insert("type".into(), Any::from(kind));
        p.insert("z".into(), Any::from(z));
        self.elements.insert(&mut txn, id, MapPrelim::from_iter(p));
    }

    /// Cambia propiedades de un elemento existente. Devuelve `false` si no existe.
    pub fn update(&self, id: &str, props: HashMap<String, Any>) -> bool {
        let mut txn = self.doc.transact_mut();
        match self.elements.get(&txn, id) {
            Some(Out::YMap(m)) => {
                for (k, v) in props {
                    m.insert(&mut txn, k, v);
                }
                true
            }
            _ => false,
        }
    }

    pub fn remove(&self, id: &str) -> bool {
        let mut txn = self.doc.transact_mut();
        self.elements.remove(&mut txn, id).is_some()
    }

    /// Texto plano del tablero en Markdown (notas, textos y formas con texto).
    pub fn to_markdown(&self) -> String {
        let mut out = format!("# {}\n\n", self.title());
        for e in self.elements() {
            if e.text.trim().is_empty() {
                continue;
            }
            match e.kind.as_str() {
                "frame" => out.push_str(&format!("\n## {}\n\n", e.text.trim())),
                _ => {
                    for (i, line) in e.text.trim().lines().enumerate() {
                        out.push_str(if i == 0 { "- " } else { "  " });
                        out.push_str(line);
                        out.push('\n');
                    }
                }
            }
        }
        out
    }
}

/// Fusiona dos archivos `.tiza` (por ejemplo la copia local y la de Drive).
pub fn merge(a: &[u8], b: &[u8]) -> Result<Vec<u8>, Error> {
    let board = Board::from_bytes(a)?;
    board.apply(b)?;
    Ok(board.to_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn props(pairs: &[(&str, Any)]) -> HashMap<String, Any> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    }

    #[test]
    fn guardar_y_abrir_ida_y_vuelta() {
        let b = Board::new();
        b.set_title("Ideas");
        b.add("a", "sticky", props(&[("x", Any::from(10.0)), ("text", Any::from("hola"))]));
        let file = b.to_file();
        assert!(file.starts_with(MAGIC));
        let c = Board::from_bytes(&file).unwrap();
        assert_eq!(c.title(), "Ideas");
        assert_eq!(c.elements()[0].text, "hola");
        assert_eq!(c.elements()[0].x, 10.0);
    }

    #[test]
    fn dos_copias_sin_conexion_se_fusionan() {
        let base = Board::new();
        base.add("a", "sticky", props(&[("text", Any::from("común"))]));
        let file = base.to_file();

        // Dos copias (PC y Drive) editadas por separado sin internet.
        let pc = Board::from_bytes(&file).unwrap();
        let drive = Board::from_bytes(&file).unwrap();
        pc.add("b", "text", props(&[("text", Any::from("desde la PC"))]));
        pc.update("a", props(&[("x", Any::from(50.0))]));
        drive.add("c", "shape", props(&[("text", Any::from("desde otra PC"))]));
        drive.remove("a");

        let merged = Board::from_bytes(&merge(&pc.to_file(), &drive.to_file()).unwrap()).unwrap();
        let ids: Vec<_> = merged.elements().into_iter().map(|e| e.id).collect();
        assert!(ids.contains(&"b".to_string()));
        assert!(ids.contains(&"c".to_string()));
        assert!(!ids.contains(&"a".to_string()), "el borrado también se propaga");

        // Fusionar en el otro orden da lo mismo.
        let other = Board::from_bytes(&merge(&drive.to_file(), &pc.to_file()).unwrap()).unwrap();
        assert_eq!(merged.elements(), other.elements());
    }

    #[test]
    fn archivo_danado_da_error_y_no_panic() {
        assert!(Board::from_bytes(b"TIZA\x01\xff\xff\xff\xff").is_err());
        assert!(Board::from_bytes(b"").unwrap().is_empty());
    }

    #[test]
    fn markdown_con_marcos_y_notas() {
        let b = Board::new();
        b.set_title("Plan");
        b.add("f", "frame", props(&[("text", Any::from("Semana 1"))]));
        b.add("n", "sticky", props(&[("text", Any::from("comprar tiza\notra línea"))]));
        let md = b.to_markdown();
        assert!(md.starts_with("# Plan"));
        assert!(md.contains("## Semana 1"));
        assert!(md.contains("- comprar tiza\n  otra línea"));
    }
}
