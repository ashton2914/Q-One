pub mod auth;
pub mod config;
pub mod db;
pub mod keychain;

pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
