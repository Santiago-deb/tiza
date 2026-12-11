//! Reconocimiento de trazos para la interfaz, como WebAssembly sin dependencias.
//!
//! Uso desde JS: `ptr = alloc(n)`, copiar `n` f32 (x0,y0,x1,y1…) en la memoria,
//! `recognize(ptr, n)` devuelve un puntero a 7 f32: [código, p0..p5].
//! Códigos: 0 nada, 1 línea, 2 elipse, 3 rectángulo, 4 rombo, 5 triángulo.

use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<[f32; 7]> = const { RefCell::new([0.0; 7]) };
}

#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut f32 {
    INPUT.with(|v| {
        let mut v = v.borrow_mut();
        v.clear();
        v.resize(n, 0.0);
        v.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn recognize(_ptr: *const f32, n: usize) -> *const f32 {
    let shape = INPUT.with(|v| {
        let v = v.borrow();
        tiza_core::recognize(&v[..n.min(v.len())])
    });
    OUTPUT.with(|o| {
        let mut o = o.borrow_mut();
        o[0] = shape.code() as f32;
        o[1..].copy_from_slice(&shape.params());
        o.as_ptr()
    })
}
