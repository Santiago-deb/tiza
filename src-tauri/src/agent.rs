//! Asistente: agentes MCP conectados y el chat que lanza Claude Code con el puente de Tiza.
//!
//! - `tiza-mcp.mjs` (incluido en el binario) se copia a la carpeta de datos al arrancar.
//! - Cada agente conectado (Claude, Codex, …) se anota en `agentes/<pid>.json` con su puerto y token;
//!   la interfaz los lista con `list_agents` y se conecta a cada uno por HTTP local.
//! - `agent_ask` lanza `claude -p` con ese puente como único servidor MCP y sin herramientas propias:
//!   solo puede leer y dibujar en el tablero. Cada línea de su salida (stream-json) llega a la interfaz
//!   como evento `agent-stream`, y el final como `agent-done`.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

pub const MCP_SCRIPT: &str = include_str!("../../mcp/tiza-mcp.mjs");

#[derive(Default)]
pub struct Asks(pub Arc<Mutex<Option<Child>>>);

pub fn data_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap_or_else(|_| PathBuf::from("."))
}

/// Copia el puente a la carpeta de datos (si cambió) para que Claude/Codex lo puedan lanzar.
pub fn install_bridge(dir: &Path) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join("tiza-mcp.mjs");
    if std::fs::read_to_string(&path).ok().as_deref() != Some(MCP_SCRIPT) {
        std::fs::write(&path, MCP_SCRIPT)?;
    }
    Ok(path)
}

fn alive(pid: u64) -> bool {
    #[cfg(target_os = "linux")]
    {
        Path::new(&format!("/proc/{pid}")).exists()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = pid;
        true
    }
}

#[tauri::command]
pub fn list_agents(app: AppHandle) -> Vec<Value> {
    let dir = data_dir(&app).join("agentes");
    let mut out = vec![];
    let Ok(rd) = std::fs::read_dir(&dir) else { return out };
    for e in rd.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("json") {
            continue;
        }
        let Some(v) = std::fs::read_to_string(&p).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { continue };
        let pid = v.get("pid").and_then(Value::as_u64).unwrap_or(0);
        if pid == 0 || !alive(pid) {
            let _ = std::fs::remove_file(&p); // agente que se cerró sin avisar
            continue;
        }
        out.push(v);
    }
    out
}

/// Carpetas donde suelen estar `claude`, `codex` y `node` aunque el lanzador del escritorio no las tenga en PATH.
fn search_path() -> String {
    let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_default();
    let mut dirs: Vec<String> = [".local/bin", ".npm-global/bin", ".claude/local", ".bun/bin", ".volta/bin"]
        .iter()
        .map(|d| format!("{home}/{d}"))
        .collect();
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(format!("{appdata}\\npm"));
    }
    let sep = if cfg!(windows) { ";" } else { ":" };
    let mut path = std::env::var("PATH").unwrap_or_default();
    for d in dirs {
        if !path.split(sep).any(|p| p == d) {
            path = format!("{path}{sep}{d}");
        }
    }
    path
}

fn which(bin: &str, path: &str) -> Option<PathBuf> {
    let sep = if cfg!(windows) { ';' } else { ':' };
    let exts: &[&str] = if cfg!(windows) { &[".cmd", ".exe", ""] } else { &[""] };
    for d in path.split(sep) {
        for ext in exts {
            let p = Path::new(d).join(format!("{bin}{ext}"));
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

#[tauri::command]
pub fn agent_available(app: AppHandle) -> Value {
    let path = search_path();
    let bridge = data_dir(&app).join("tiza-mcp.mjs");
    json!({ "claude": which("claude", &path).is_some(), "codex": which("codex", &path).is_some(), "node": which("node", &path).is_some(), "bridge": bridge.to_string_lossy() })
}

const SYSTEM: &str = "Sos el asistente de Tiza, una pizarra infinita. El usuario te escribe desde el cuadro del asistente \
y ve tu cursor en su tablero. Trabajá SOLO con las herramientas mcp__tiza__*: mirá el tablero (board_overview, find, screenshot), \
respondé dibujando (create, update) cuando sirva, señalá cosas con point_at, y usá say para respuestas cortas. \
Tu respuesta final en texto aparece en el chat: que sea breve. Respondé en el idioma del usuario.";

#[tauri::command]
pub fn agent_ask(app: AppHandle, asks: State<Asks>, prompt: String, session: Option<String>) -> Result<(), String> {
    let path = search_path();
    let claude = which("claude", &path).ok_or("No encontré Claude Code (el comando `claude`). Instalalo y volvé a probar.")?;
    let dir = data_dir(&app);
    let bridge = install_bridge(&dir).map_err(|e| e.to_string())?;
    let cwd = dir.join("asistente");
    let _ = std::fs::create_dir_all(&cwd);
    let mcp = json!({ "mcpServers": { "tiza": { "command": "node", "args": [bridge.to_string_lossy(), "--name", "Claude"], "env": { "TIZA_DIR": dir.to_string_lossy() } } } });

    if let Some(mut old) = asks.0.lock().unwrap().take() {
        let _ = old.kill();
    }
    let mut cmd = Command::new(&claude);
    cmd.current_dir(&cwd)
        .env("PATH", &path)
        .args(["-p", &prompt, "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--mcp-config", &mcp.to_string(), "--strict-mcp-config"])
        .args(["--tools", "", "--allowedTools", "mcp__tiza"])
        .args(["--append-system-prompt", SYSTEM]);
    if let Some(s) = session.filter(|s| !s.is_empty()) {
        cmd.args(["--resume", &s]);
    }
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let slot = asks.0.clone();
    *slot.lock().unwrap() = Some(child);

    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let _ = app.emit("agent-stream", line);
        }
        let mut err = String::new();
        let _ = stderr.read_to_string(&mut err);
        let code = slot.lock().unwrap().take().and_then(|mut c| c.wait().ok()).and_then(|s| s.code());
        let _ = app.emit("agent-done", json!({ "code": code, "stderr": err.chars().rev().take(2000).collect::<String>().chars().rev().collect::<String>() }));
    });
    Ok(())
}

#[tauri::command]
pub fn agent_stop(asks: State<Asks>) {
    if let Some(mut c) = asks.0.lock().unwrap().take() {
        let _ = c.kill();
    }
}
