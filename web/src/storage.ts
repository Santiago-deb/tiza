// Guardado local: en escritorio va al disco por Rust (src-tauri/src/storage.rs);
// en el navegador (versión web) va a IndexedDB con la misma interfaz.

export interface BoardSummary { id: string; title: string; modified: number; elements: number }
export interface Snapshot { at: number; bytes: number }

export interface Storage {
  list(): Promise<BoardSummary[]>;
  load(id: string): Promise<Uint8Array>;
  /** `keep`: respaldar sí o sí la versión anterior en el historial. */
  save(id: string, bytes: Uint8Array, title: string, count: number, keep?: boolean): Promise<void>;
  remove(id: string): Promise<void>;
  history(id: string): Promise<Snapshot[]>;
  snapshot(id: string, at: number): Promise<Uint8Array>;
}

export const isTauri = '__TAURI_INTERNALS__' in window;

async function tauriInvoke<T>(cmd: string, args?: unknown, opts?: { headers: Record<string, string> }): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args as Record<string, unknown>, opts);
}

class TauriStorage implements Storage {
  list() { return tauriInvoke<BoardSummary[]>('list_boards'); }
  async load(id: string) { return new Uint8Array(await tauriInvoke<ArrayBuffer>('load_board', { id })); }
  save(id: string, bytes: Uint8Array, _title: string, _count: number, keep = false) {
    return tauriInvoke<void>('save_board', bytes, { headers: { 'tiza-id': id, ...(keep && { 'tiza-keep': '1' }) } });
  }
  remove(id: string) { return tauriInvoke<void>('delete_board', { id }); }
  history(id: string) { return tauriInvoke<Snapshot[]>('board_history', { id }); }
  async snapshot(id: string, at: number) { return new Uint8Array(await tauriInvoke<ArrayBuffer>('load_snapshot', { id, at: String(at) })); }
}

const SNAP_MS = 10 * 60 * 1000;

class IdbStorage implements Storage {
  private db: Promise<IDBDatabase>;
  constructor() {
    this.db = new Promise((ok, err) => {
      const r = indexedDB.open('tiza', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('boards');
        r.result.createObjectStore('meta');
        r.result.createObjectStore('history');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => err(r.error);
    });
  }
  private async tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db;
    return new Promise((ok, err) => {
      const r = fn(db.transaction(store, mode).objectStore(store));
      r.onsuccess = () => ok(r.result);
      r.onerror = () => err(r.error);
    });
  }
  async list() {
    const all = (await this.tx('meta', 'readonly', (s) => s.getAll())) as BoardSummary[];
    return all.sort((a, b) => b.modified - a.modified);
  }
  async load(id: string) {
    return ((await this.tx('boards', 'readonly', (s) => s.get(id))) as Uint8Array) ?? new Uint8Array();
  }
  async save(id: string, bytes: Uint8Array, title: string, count: number, keep = false) {
    const prev = (await this.tx('meta', 'readonly', (s) => s.get(id))) as BoardSummary | undefined;
    const hist = await this.history(id);
    if (prev && (keep || Date.now() - (hist[0]?.at ?? 0) > SNAP_MS)) {
      const old = await this.load(id);
      await this.tx('history', 'readwrite', (s) => s.put(old, `${id}/${Date.now()}`));
    }
    await this.tx('boards', 'readwrite', (s) => s.put(bytes, id));
    await this.tx('meta', 'readwrite', (s) => s.put({ id, title, modified: Date.now(), elements: count }, id));
  }
  async remove(id: string) {
    const old = await this.load(id);
    await this.tx('history', 'readwrite', (s) => s.put(old, `${id}/${Date.now()}`));
    await this.tx('boards', 'readwrite', (s) => s.delete(id));
    await this.tx('meta', 'readwrite', (s) => s.delete(id));
  }
  async history(id: string) {
    const keys = (await this.tx('history', 'readonly', (s) => s.getAllKeys())) as string[];
    return keys
      .filter((k) => k.startsWith(id + '/'))
      .map((k) => ({ at: Number(k.split('/')[1]), bytes: 0 }))
      .sort((a, b) => b.at - a.at);
  }
  async snapshot(id: string, at: number) {
    return (await this.tx('history', 'readonly', (s) => s.get(`${id}/${at}`))) as Uint8Array;
  }
}

export const storage: Storage = isTauri ? new TauriStorage() : new IdbStorage();

/** Guarda un archivo exportado: diálogo nativo en escritorio, descarga en el navegador. */
export async function saveAs(name: string, bytes: Uint8Array | string, ext: string, label: string) {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  if (isTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: name, filters: [{ name: label, extensions: [ext] }] });
    if (!path) return false;
    await tauriInvoke('write_file', data, { headers: { 'tiza-path': encodeURIComponent(path) } });
    return true;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data as BlobPart]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}

/** Abre un archivo elegido por el usuario. */
export async function openFile(exts: string[], label: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ multiple: false, filters: [{ name: label, extensions: exts }] });
    if (!path || Array.isArray(path)) return null;
    const bytes = new Uint8Array(await tauriInvoke<ArrayBuffer>('read_file', { path }));
    return { name: String(path).split(/[\\/]/).pop() ?? 'archivo', bytes };
  }
  return new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = exts.map((e) => '.' + e).join(',');
    i.onchange = async () => {
      const f = i.files?.[0];
      ok(f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null);
    };
    i.click();
  });
}
