mod agent;
mod storage;

use storage::{BoardSummary, Snapshot, Store};
use tauri::ipc::{InvokeBody, Request, Response};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager, State};

fn header(req: &Request, k: &str) -> Result<String, String> {
    req.headers()
        .get(k)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
        .ok_or_else(|| format!("falta el encabezado {k}"))
}

// Todo lo que toca el disco va con `(async)`: corre en otro hilo. Sin eso Tauri lo ejecuta en el de la ventana, que mientras
// tanto no recibe el mouse ni muestra cuadros.
#[tauri::command(async)]
fn list_boards(store: State<Store>) -> Vec<BoardSummary> {
    store.list()
}

#[tauri::command(async)]
fn load_board(store: State<Store>, id: String) -> Result<Response, String> {
    store.load(&id).map(Response::new)
}

/// El cuerpo es binario (Uint8Array): el id viaja en el encabezado `tiza-id`.
#[tauri::command(async)]
fn save_board(store: State<Store>, request: Request) -> Result<(), String> {
    let id = header(&request, "tiza-id")?;
    match request.body() {
        InvokeBody::Raw(bytes) => store.save(&id, bytes, header(&request, "tiza-keep").is_ok()),
        _ => Err("se esperaba un cuerpo binario".into()),
    }
}

#[tauri::command(async)]
fn delete_board(store: State<Store>, id: String) -> Result<(), String> {
    store.delete(&id)
}

#[tauri::command(async)]
fn board_history(store: State<Store>, id: String) -> Vec<Snapshot> {
    store.history(&id)
}

#[tauri::command(async)]
fn load_snapshot(store: State<Store>, id: String, at: String) -> Result<Response, String> {
    let at: u128 = at.parse().map_err(|_| "fecha inválida".to_string())?;
    store.load_snapshot(&id, at).map(Response::new)
}

/// Escribe un archivo exportado en la ruta que eligió el usuario en el diálogo.
#[tauri::command(async)]
fn write_file(request: Request) -> Result<(), String> {
    let path = header(&request, "tiza-path")?;
    let path = percent_decode(&path);
    match request.body() {
        InvokeBody::Raw(bytes) => std::fs::write(path, bytes).map_err(|e| e.to_string()),
        _ => Err("se esperaba un cuerpo binario".into()),
    }
}

#[tauri::command(async)]
fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(path).map(Response::new).map_err(|e| e.to_string())
}

/// La interfaz contestó el aviso de cierre: está guardando y decide ella cuándo cerrar.
#[derive(Default)]
struct Closing(AtomicBool);

#[tauri::command(async)]
fn close_wait(closing: State<Closing>) {
    closing.0.store(true, Ordering::SeqCst);
}

/// La interfaz ya guardó: ahora sí se cierra la ventana.
#[tauri::command(async)]
fn close_ready(window: tauri::Window, store: State<Store>) {
    store.wait_idle();
    let _ = window.destroy();
}

/// Los encabezados HTTP no admiten tildes: la interfaz manda la ruta con encodeURIComponent.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            if let Err(e) = agent::install_bridge(&dir) {
                eprintln!("no se pudo copiar el puente MCP: {e}");
            }
            app.manage(Store::new(dir));
            app.manage(agent::Asks::default());
            app.manage(Closing::default());
            Ok(())
        })
        // Al cerrar se le avisa a la interfaz para que guarde lo último; si no contesta en 3 s, se cierra igual.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                window.state::<Closing>().0.store(false, Ordering::SeqCst);
                let _ = window.emit("tiza-cerrar", ());
                let window = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    if window.state::<Closing>().0.load(Ordering::SeqCst) {
                        return;
                    }
                    window.state::<Store>().wait_idle();
                    let _ = window.destroy();
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_boards,
            load_board,
            save_board,
            delete_board,
            board_history,
            load_snapshot,
            write_file,
            read_file,
            close_wait,
            close_ready,
            agent::list_agents,
            agent::agent_available,
            agent::agent_ask,
            agent::agent_stop
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Tiza");
}

#[cfg(test)]
mod tests {
    #[test]
    fn decodifica_rutas_con_tildes() {
        assert_eq!(super::percent_decode("%2Fhome%2Fs%C3%A1nti%2Fa.png"), "/home/sánti/a.png");
        assert_eq!(super::percent_decode("abc%"), "abc%");
    }
}
