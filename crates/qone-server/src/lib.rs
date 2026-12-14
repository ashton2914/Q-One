pub mod auth;
pub mod config;
pub mod db;
pub mod keychain;
pub mod project_store;

pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
