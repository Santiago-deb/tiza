// Reconocimiento de trazos: el algoritmo está en Rust (crates/tiza-core/src/recognize.rs)
// compilado a WebAssembly sin dependencias (public/tiza.wasm, ~20 KB).

export type Recognized =
  | { kind: 'none' }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'ellipse' | 'rect' | 'diamond'; x: number; y: number; w: number; h: number }
  | { kind: 'triangle'; pts: number[] };

interface Exports {
  memory: WebAssembly.Memory;
  alloc(n: number): number;
  recognize(ptr: number, n: number): number;
}

let wasm: Promise<Exports | null> | null = null;

function load(): Promise<Exports | null> {
  wasm ??= fetch('/tiza.wasm')
    .then((r) => r.arrayBuffer())
    .then((b) => WebAssembly.instantiate(b, {}))
    .then((m) => m.instance.exports as unknown as Exports)
    .catch(() => null);
  return wasm;
}
load();

export async function recognize(pts: number[]): Promise<Recognized> {
  const w = await load();
  if (!w) return { kind: 'none' };
  const ptr = w.alloc(pts.length);
  new Float32Array(w.memory.buffer, ptr, pts.length).set(pts);
  const out = new Float32Array(w.memory.buffer, w.recognize(ptr, pts.length), 7);
  const [code, a, b, c, d, e, f] = out;
  switch (code) {
    case 1: return { kind: 'line', x1: a, y1: b, x2: c, y2: d };
    case 2: return { kind: 'ellipse', x: a - c, y: b - d, w: c * 2, h: d * 2 };
    case 3: return { kind: 'rect', x: a, y: b, w: c, h: d };
    case 4: return { kind: 'diamond', x: a, y: b, w: c, h: d };
    case 5: return { kind: 'triangle', pts: [a, b, c, d, e, f] };
    default: return { kind: 'none' };
  }
}
