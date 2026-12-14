pub mod auth;
pub mod config;
pub mod db;
pub mod keychain;
pub mod project_store;
pub mod rpc;
pub mod webui;
pub mod ws;

use axum::extract::DefaultBodyLimit;
use axum::routing::{get, post};
use axum::Router;
use rpc::{handshake_handler, rpc_handler, ServerState};
use std::sync::Arc;
use ws::ws_handler;

pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn build_router(state: Arc<ServerState>) -> Router {
    Router::new()
        .route("/api/v1/handshake", post(handshake_handler))
        .route("/api/v1/rpc", post(rpc_handler))
        .route("/api/v1/ws", get(ws_handler))
        .fallback(webui::webui_fallback)
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .with_state(state)
}
