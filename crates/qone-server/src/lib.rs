pub mod auth;
pub mod backup;
pub mod config;
pub mod db;
pub mod keychain;
pub mod part_rbac;
pub mod project_store;
pub mod rpc;
pub mod webui;
pub mod ws;

use axum::extract::DefaultBodyLimit;
use axum::http::{header, Method};
use axum::routing::{get, post};
use axum::Router;
use rpc::{handshake_handler, rpc_handler, ServerState};
use std::sync::Arc;
use tower_http::cors::{Any, CorsLayer};
use ws::ws_handler;

pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");

pub fn build_router(state: Arc<ServerState>) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE]);

    Router::new()
        .route(
            "/api/v1/health",
            get(|| async { axum::Json(serde_json::json!({ "ok": true })) }),
        )
        .route("/api/v1/handshake", post(handshake_handler))
        .route("/api/v1/rpc", post(rpc_handler))
        .route("/api/v1/ws", get(ws_handler))
        .fallback(webui::webui_fallback)
        .layer(cors)
        .layer(DefaultBodyLimit::max(1024 * 1024 * 1024))
        .with_state(state)
}
