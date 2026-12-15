//! Tableros guardados en disco, sin conexión.
//!
//! Carpeta de datos (Linux `~/.local/share/ar.tiza.app`, Windows `%APPDATA%\ar.tiza.app`):
//! - `tableros/<id>.tiza`             estado actual
//! - `historial/<id>/<unix_ms>.tiza`  versiones anteriores (una cada 10 min de edición, hasta 60)

use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};
use tiza_core::board::Board;

const SNAPSHOT_EVERY_MS: u128 = 10 * 60 * 1000;
const MAX_SNAPSHOTS: usize = 60;

/// Título y cantidad de un tablero, válidos mientras el archivo no cambie (fecha y tamaño).
struct Known {
    modified: u128,
    bytes: u64,
    title: String,
    elements: usize,
}

/// Los comandos corren en varios hilos: guardar, borrar y listar se turnan con el candado.
pub struct Store {
    root: PathBuf,
    known: Mutex<HashMap<String, Known>>,
}

#[derive(Serialize, Clone)]
pub struct BoardSummary {
    pub id: String,
    pub title: String,
    pub modified: u128,
    pub elements: usize,
}

#[derive(Serialize)]
pub struct Snapshot {
    pub at: u128,
    pub bytes: u64,
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn mtime_ms(p: &Path) -> u128 {
    fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// Solo letras, números, guiones: evita que un id salga de la carpeta.
pub fn valid_id(id: &str) -> Result<(), String> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        Ok(())
    } else {
        Err(format!("id de tablero inválido: {id:?}"))
    }
}

/// Escritura atómica: primero a un temporal y después se renombra.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(tmp, path)
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        let _ = fs::create_dir_all(root.join("tableros"));
        Store { root, known: Mutex::default() }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, Known>> {
        self.known.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Espera a que termine lo que se esté escribiendo.
    pub fn wait_idle(&self) {
        drop(self.lock());
    }

    fn board_path(&self, id: &str) -> PathBuf {
        self.root.join("tableros").join(format!("{id}.tiza"))
    }

    fn history_dir(&self, id: &str) -> PathBuf {
        self.root.join("historial").join(id)
    }

    /// Ruta libre para una versión nueva (dos en el mismo milisegundo no se pisan).
    fn new_snapshot_path(&self, id: &str) -> PathBuf {
        let dir = self.history_dir(id);
        let mut at = now_ms();
        while dir.join(format!("{at}.tiza")).exists() {
            at += 1;
        }
        dir.join(format!("{at}.tiza"))
    }

    pub fn list(&self) -> Vec<BoardSummary> {
        let mut known = self.lock();
        let mut out = vec![];
        let Ok(rd) = fs::read_dir(self.root.join("tableros")) else { return out };
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|s| s.to_str()) != Some("tiza") {
                continue;
            }
            let id = p.file_stem().and_then(|s| s.to_str()).unwrap_or_default().to_string();
            let modified = mtime_ms(&p);
            let bytes = e.metadata().map(|m| m.len()).unwrap_or(0);
            // abrir un tablero grande cuesta: solo si cambió desde la última vez
            if !known.get(&id).is_some_and(|k| k.modified == modified && k.bytes == bytes) {
                let (title, elements) = match fs::read(&p).ok().and_then(|b| Board::from_bytes(&b).ok()) {
                    Some(b) => (b.title(), b.len()),
                    None => ("(archivo dañado)".into(), 0),
                };
                known.insert(id.clone(), Known { modified, bytes, title, elements });
            }
            let k = &known[&id];
            out.push(BoardSummary { title: k.title.clone(), modified, elements: k.elements, id });
        }
        out.sort_by(|a, b| b.modified.cmp(&a.modified));
        out
    }

    pub fn load(&self, id: &str) -> Result<Vec<u8>, String> {
        valid_id(id)?;
        match fs::read(self.board_path(id)) {
            Ok(b) => Ok(b),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
            Err(e) => Err(e.to_string()),
        }
    }

    /// `keep`: guardar sí o sí la versión anterior en el historial (la primera vez que se guarda un tablero compactado).
    pub fn save(&self, id: &str, bytes: &[u8], keep: bool) -> Result<(), String> {
        valid_id(id)?;
        // El candado va antes de validar: así borrar espera a un guardado en curso (si no, el tablero borrado reaparecía).
        let mut known = self.lock();
        // Se valida antes de pisar nada: nunca se guarda un archivo que no abre.
        let board = Board::from_bytes(bytes).map_err(|e| e.to_string())?;
        let file = tiza_core::board::encode_file(tiza_core::board::decode_file(bytes));
        let path = self.board_path(id);
        // Versión anterior al historial si la última es vieja.
        if path.exists() {
            let hist = self.history_dir(id);
            let last = self.history(id).first().map(|s| s.at).unwrap_or(0);
            if keep || now_ms().saturating_sub(last) >= SNAPSHOT_EVERY_MS {
                let copied = fs::create_dir_all(&hist).and_then(|_| fs::copy(&path, self.new_snapshot_path(id)));
                if keep {
                    copied.map_err(|e| format!("no se pudo respaldar la versión anterior: {e}"))?;
                }
                self.prune(id);
            }
        }
        write_atomic(&path, &file).map_err(|e| e.to_string())?;
        known.insert(
            id.to_string(),
            Known { modified: mtime_ms(&path), bytes: file.len() as u64, title: board.title(), elements: board.len() },
        );
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        valid_id(id)?;
        let mut known = self.lock();
        known.remove(id);
        // El tablero borrado pasa al historial: se puede recuperar.
        let p = self.board_path(id);
        if p.exists() {
            let hist = self.history_dir(id);
            fs::create_dir_all(&hist).map_err(|e| e.to_string())?;
            fs::rename(&p, self.new_snapshot_path(id)).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn history(&self, id: &str) -> Vec<Snapshot> {
        let mut v: Vec<Snapshot> = fs::read_dir(self.history_dir(id))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let at = e.path().file_stem()?.to_str()?.parse().ok()?;
                Some(Snapshot { at, bytes: e.metadata().ok()?.len() })
            })
            .collect();
        v.sort_by(|a, b| b.at.cmp(&a.at));
        v
    }

    pub fn load_snapshot(&self, id: &str, at: u128) -> Result<Vec<u8>, String> {
        valid_id(id)?;
        fs::read(self.history_dir(id).join(format!("{at}.tiza"))).map_err(|e| e.to_string())
    }

    fn prune(&self, id: &str) {
        for s in self.history(id).into_iter().skip(MAX_SNAPSHOTS) {
            let _ = fs::remove_file(self.history_dir(id).join(format!("{}.tiza", s.at)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> PathBuf {
        static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0); // las pruebas corren a la vez
        let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let d = std::env::temp_dir().join(format!("tiza-test-{}-{n}", now_ms()));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn guarda_lista_y_borra_al_historial() {
        let dir = tmp();
        let s = Store::new(dir.clone());
        let b = Board::new();
        b.set_title("Prueba");
        s.save("abc", &b.to_file(), false).unwrap();
        assert_eq!(s.list()[0].title, "Prueba");
        s.save("abc", &b.to_file(), false).unwrap();
        assert_eq!(s.history("abc").len(), 1, "la versión anterior quedó en el historial");
        s.delete("abc").unwrap();
        assert!(s.list().is_empty());
        assert_eq!(s.history("abc").len(), 2);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rechaza_ids_peligrosos_y_archivos_rotos() {
        let s = Store::new(tmp());
        assert!(s.save("../x", b"", false).is_err());
        assert!(s.save("ok", b"TIZA\x01\xff\xff\xff", false).is_err());
    }

    #[test]
    fn respaldo_obligatorio_y_lista_al_dia() {
        let s = Store::new(tmp());
        let b = Board::new();
        b.set_title("Uno");
        s.save("abc", &b.to_file(), false).unwrap();
        s.save("abc", &b.to_file(), false).unwrap();
        s.save("abc", &b.to_file(), false).unwrap();
        assert_eq!(s.history("abc").len(), 1, "hay una reciente: no se repite");
        b.set_title("Dos");
        s.save("abc", &b.to_file(), true).unwrap();
        assert_eq!(s.history("abc").len(), 2, "con keep se respalda igual");
        assert_eq!(s.list()[0].title, "Dos");
        // un archivo cambiado por fuera también se ve
        b.set_title("Tres, por fuera");
        fs::write(s.board_path("abc"), b.to_file()).unwrap();
        assert_eq!(s.list()[0].title, "Tres, por fuera");
    }
}
