//! Núcleo de Tiza.

pub mod recognize;

#[cfg(feature = "doc")]
pub mod board;

pub use recognize::{recognize, Shape};
