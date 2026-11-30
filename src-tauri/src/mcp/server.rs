use crate::mcp::protocol::{handle_jsonrpc_message, JsonRpcOutcome};
use crate::mcp::validation::McpCreatedReviewPayload;
use crate::project::ProjectData;
use crate::settings::McpSettings;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use axum::Router;
use serde::Serialize;
use serde_json::json;
use std::sync::{Arc, RwLock};
use tokio::net::TcpListener;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub enabled: bool,
    pub host: String,
    pub port: u16,
    pub url: String,
    pub auth_enabled: bool,
    pub last_error: Option<String>,
}

pub type ReviewCreatedHook = Arc<dyn Fn(McpCreatedReviewPayload) + Send + Sync>;

pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn is_allowed_origin(origin: &str) -> bool {
    let trimmed = origin.trim();
    let rest = if let Some(r) = trimmed.strip_prefix("http://") {
        r
    } else if let Some(r) = trimmed.strip_prefix("https://") {
        r
    } else {
        return false;
    };
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() {
        return false;
    }
    if let Some(after_bracket) = authority.strip_prefix("[::1]") {
        return after_bracket.is_empty()
            || after_bracket
                .strip_prefix(':')
                .is_some_and(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()));
    }
    let host = match authority.rsplit_once(':') {
        Some((h, port)) if !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) => h,
        _ => authority,
    };
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1"
}

pub fn format_endpoint_url(host: &str, port: u16) -> String {
    let h = host.trim();
    let effective = if h.is_empty() { "127.0.0.1" } else { h };
    if effective.contains(':') && !effective.starts_with('[') {
        format!("http://[{effective}]:{port}/mcp")
    } else {
        format!("http://{effective}:{port}/mcp")
    }
}

pub struct RunningMcpServer {
    pub local_addr: std::net::SocketAddr,
    pub shutdown_tx: Option<tokio::sync::oneshot::Sender<()>>,
    pub join_handle: Option<tokio::task::JoinHandle<()>>,
}

impl RunningMcpServer {
    pub async fn shutdown(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        if let Some(mut handle) = self.join_handle.take() {
            if tokio::time::timeout(std::time::Duration::from_secs(2), &mut handle)
                .await
                .is_err()
            {
                handle.abort();
                let _ = handle.await;
            }
        }
    }
}

#[derive(Clone)]
struct HttpHandlerState {
    project: Arc<RwLock<Option<ProjectData>>>,
    api_key: String,
    on_review_created: ReviewCreatedHook,
}

fn check_origin(headers: &HeaderMap) -> Result<Option<String>, Response> {
    let Some(raw_origin) = headers.get(header::ORIGIN) else {
        return Ok(None);
    };
    let Ok(origin_str) = raw_origin.to_str() else {
        return Err((
            StatusCode::FORBIDDEN,
            axum::Json(json!({ "error": "Forbidden: invalid Origin header" })),
        )
            .into_response());
    };
    if !is_allowed_origin(origin_str) {
        return Err((
            StatusCode::FORBIDDEN,
            axum::Json(json!({
                "error": "Forbidden: only loopback Origin headers are permitted"
            })),
        )
            .into_response());
    }
    Ok(Some(origin_str.to_string()))
}

fn attach_cors_headers(resp: &mut Response, origin: Option<&str>) {
    if let Some(orig) = origin {
        if let Ok(val) = HeaderValue::from_str(orig) {
            resp.headers_mut()
                .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, val);
            resp.headers_mut().insert(
                header::ACCESS_CONTROL_ALLOW_METHODS,
                HeaderValue::from_static("POST, DELETE, OPTIONS"),
            );
            resp.headers_mut().insert(
                header::ACCESS_CONTROL_ALLOW_HEADERS,
                HeaderValue::from_static(
                    "Content-Type, Accept, Authorization, X-API-Key, Mcp-Session-Id, Mcp-Protocol-Version",
                ),
            );
            resp.headers_mut()
                .insert(header::VARY, HeaderValue::from_static("Origin"));
        }
    }
}

fn check_auth(headers: &HeaderMap, expected_key: &str) -> Result<(), Response> {
    if expected_key.is_empty() {
        return Ok(());
    }
    let bearer_token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer ").or_else(|| s.strip_prefix("bearer ")))
        .map(str::trim);

    let api_key_header = headers
        .get("x-api-key")
        .and_then(|v| v.to_str().ok())
        .map(str::trim);

    let provided = bearer_token.or(api_key_header);
    match provided {
        Some(tok) if ct_eq(tok.as_bytes(), expected_key.as_bytes()) => Ok(()),
        _ => Err((
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer realm=\"q-one-mcp\"")],
            axum::Json(json!({ "error": "Unauthorized: valid API key required" })),
        )
            .into_response()),
    }
}

async fn handle_post_mcp(
    State(state): State<HttpHandlerState>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }

    let (outcome, created_payload) = {
        let mut guard = match state.project.write() {
            Ok(g) => g,
            Err(_) => {
                let mut resp = (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    axum::Json(json!({ "error": "Internal state lock poisoned" })),
                )
                    .into_response();
                attach_cors_headers(&mut resp, origin.as_deref());
                return resp;
            }
        };
        handle_jsonrpc_message(&mut guard, &body)
    };

    if let Some(payload) = created_payload {
        (state.on_review_created)(payload);
    }

    let mut resp = match outcome {
        JsonRpcOutcome::AcceptedNotification => StatusCode::ACCEPTED.into_response(),
        JsonRpcOutcome::Response(val) => (StatusCode::OK, axum::Json(val)).into_response(),
    };
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_get_mcp(State(state): State<HttpHandlerState>, headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }
    let mut resp = (
        StatusCode::METHOD_NOT_ALLOWED,
        [(header::ALLOW, "POST, DELETE, OPTIONS")],
        axum::Json(json!({ "error": "Method Not Allowed: use POST /mcp" })),
    )
        .into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_delete_mcp(State(state): State<HttpHandlerState>, headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    if let Err(mut resp) = check_auth(&headers, &state.api_key) {
        attach_cors_headers(&mut resp, origin.as_deref());
        return resp;
    }
    let mut resp = StatusCode::NO_CONTENT.into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

async fn handle_options_mcp(headers: HeaderMap) -> Response {
    let origin = match check_origin(&headers) {
        Ok(o) => o,
        Err(resp) => return resp,
    };
    let mut resp = StatusCode::NO_CONTENT.into_response();
    attach_cors_headers(&mut resp, origin.as_deref());
    resp
}

pub async fn start_mcp_http_server(
    settings: &McpSettings,
    project: Arc<RwLock<Option<ProjectData>>>,
    on_review_created: ReviewCreatedHook,
) -> Result<RunningMcpServer, String> {
    let host = settings.host.trim();
    let effective_host = if host.is_empty() { "127.0.0.1" } else { host };
    let bind_addr = if effective_host.contains(':') && !effective_host.starts_with('[') {
        format!("[{effective_host}]:{}", settings.port)
    } else {
        format!("{effective_host}:{}", settings.port)
    };

    let listener = TcpListener::bind(&bind_addr)
        .await
        .map_err(|e| format!("Failed to bind MCP server to {bind_addr}: {e}"))?;
    let local_addr = listener
        .local_addr()
        .map_err(|e| format!("Failed to read MCP bound address: {e}"))?;

    let handler_state = HttpHandlerState {
        project,
        api_key: settings.api_key.clone(),
        on_review_created,
    };

    let app = Router::new()
        .route(
            "/mcp",
            post(handle_post_mcp)
                .get(handle_get_mcp)
                .delete(handle_delete_mcp)
                .options(handle_options_mcp),
        )
        .with_state(handler_state);

    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let join_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    Ok(RunningMcpServer {
        local_addr,
        shutdown_tx: Some(shutdown_tx),
        join_handle: Some(join_handle),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{AnnotationRevision, DrawingEntry, CURRENT_SCHEMA_VERSION};
    use serde_json::json;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::{TcpListener, TcpStream};

    async fn raw_http(
        addr: std::net::SocketAddr,
        method: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> (u16, String) {
        let mut stream = TcpStream::connect(addr).await.unwrap();
        let mut req = format!(
            "{method} /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Length: {}\r\n",
            body.len()
        );
        for (k, v) in headers {
            req.push_str(&format!("{k}: {v}\r\n"));
        }
        req.push_str("\r\n");
        req.push_str(body);
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        let text = String::from_utf8_lossy(&buf).to_string();
        let status = text
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|c| c.parse::<u16>().ok())
            .unwrap_or(0);
        let body_part = text
            .split_once("\r\n\r\n")
            .map(|(_, b)| b.to_string())
            .unwrap_or_default();
        (status, body_part)
    }

    #[test]
    fn origin_validation_allows_loopback_and_rejects_remote_origins() {
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("http://127.0.0.1:47891"));
        assert!(is_allowed_origin("http://[::1]:3000"));
        assert!(is_allowed_origin("https://localhost"));
        assert!(!is_allowed_origin("https://evil.example"));
        assert!(!is_allowed_origin("http://localhost.evil.com"));
        assert!(!is_allowed_origin("null"));
    }

    #[test]
    fn constant_time_eq_compares_bytes_accurately() {
        assert!(ct_eq(b"secret123", b"secret123"));
        assert!(!ct_eq(b"secret123", b"secret124"));
        assert!(!ct_eq(b"secret123", b"secret12"));
    }

    #[tokio::test]
    async fn live_http_server_enforces_auth_origin_and_creates_review() {
        let project = ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-http".to_string(),
            name: "HTTP Test".to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![],
            drawings: vec![DrawingEntry {
                id: "drw-1".to_string(),
                version: "Rev A".to_string(),
                filename: "test.pdf".to_string(),
                archive_path: "drawings/drw-1.pdf".to_string(),
                page_count: 2,
                annotation_revisions: vec![AnnotationRevision {
                    id: "rev-1".to_string(),
                    name: "Review 1".to_string(),
                    created_at: "2026-11-30T00:00:00Z".to_string(),
                    updated_at: None,
                    review_results: HashMap::new(),
                }],
                latest_annotation_revision_id: Some("rev-1".to_string()),
            }],
            dimensions: vec![],
            point_groups: vec![],
            workspace_state: None,
        };
        let shared = Arc::new(RwLock::new(Some(project)));
        let callback_hits = Arc::new(AtomicUsize::new(0));
        let cb_clone = callback_hits.clone();
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: "top-secret".to_string(),
        };

        let mut server = start_mcp_http_server(
            &settings,
            shared.clone(),
            Arc::new(move |_| {
                cb_clone.fetch_add(1, Ordering::SeqCst);
            }),
        )
        .await
        .unwrap();
        let addr = server.local_addr;

        // 1. Remote Origin rejected with 403
        let (st, _) = raw_http(
            addr,
            "POST",
            &[
                ("Origin", "https://evil.example"),
                ("Authorization", "Bearer top-secret"),
                ("Content-Type", "application/json"),
            ],
            "{}",
        )
        .await;
        assert_eq!(st, 403);

        // 2. Missing auth rejected with 401
        let (st, _) = raw_http(addr, "POST", &[("Content-Type", "application/json")], "{}").await;
        assert_eq!(st, 401);

        // 3. GET returns 405
        let (st, _) = raw_http(
            addr,
            "GET",
            &[("Authorization", "Bearer top-secret")],
            "",
        )
        .await;
        assert_eq!(st, 405);

        // 4. OPTIONS from loopback origin succeeds with 204
        let (st, _) = raw_http(addr, "OPTIONS", &[("Origin", "http://localhost:5173")], "").await;
        assert_eq!(st, 204);

        // 5. create_review via X-API-Key succeeds and fires hook
        let create_body = json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": "create_review",
                "arguments": {
                    "drawingId": "drw-1",
                    "title": "HTTP Pass",
                    "dimensions": [
                        { "kind": "datum", "name": "A" }
                    ]
                }
            }
        })
        .to_string();
        let (st, resp_body) = raw_http(
            addr,
            "POST",
            &[
                ("X-API-Key", "top-secret"),
                ("Content-Type", "application/json"),
            ],
            &create_body,
        )
        .await;
        assert_eq!(st, 200);
        let parsed: serde_json::Value = serde_json::from_str(&resp_body).unwrap();
        assert_eq!(parsed["result"]["isError"], false);
        assert_eq!(callback_hits.load(Ordering::SeqCst), 1);

        server.shutdown().await;
    }

    #[tokio::test]
    async fn port_conflict_returns_err_instead_of_panicking() {
        let occupied = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let busy_port = occupied.local_addr().unwrap().port();
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: busy_port,
            api_key: String::new(),
        };
        let res = start_mcp_http_server(
            &settings,
            Arc::new(RwLock::new(None)),
            Arc::new(|_| {}),
        )
        .await;
        assert!(res.is_err());
        drop(occupied);
    }

    #[tokio::test]
    async fn hot_restart_on_same_port_succeeds_with_updated_api_key() {
        let shared = Arc::new(RwLock::new(None));
        let initial = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: "key-v1".to_string(),
        };
        let mut s1 = start_mcp_http_server(&initial, shared.clone(), Arc::new(|_| {}))
            .await
            .unwrap();
        let port = s1.local_addr.port();

        s1.shutdown().await;

        let restarted = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port,
            api_key: "key-v2".to_string(),
        };
        let mut s2 = start_mcp_http_server(&restarted, shared, Arc::new(|_| {}))
            .await
            .expect("rebind on same port after shutdown must succeed");

        let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}).to_string();
        let (st_old, _) = raw_http(
            s2.local_addr,
            "POST",
            &[("Authorization", "Bearer key-v1"), ("Content-Type", "application/json")],
            &ping,
        )
        .await;
        assert_eq!(st_old, 401);

        let (st_new, _) = raw_http(
            s2.local_addr,
            "POST",
            &[("Authorization", "Bearer key-v2"), ("Content-Type", "application/json")],
            &ping,
        )
        .await;
        assert_eq!(st_new, 200);

        s2.shutdown().await;
    }

    #[tokio::test]
    async fn cors_preflight_allows_mcp_protocol_version_and_accept_headers() {
        let settings = McpSettings {
            enabled: true,
            host: "127.0.0.1".to_string(),
            port: 0,
            api_key: String::new(),
        };
        let mut server = start_mcp_http_server(&settings, Arc::new(RwLock::new(None)), Arc::new(|_| {}))
            .await
            .unwrap();
        let mut stream = TcpStream::connect(server.local_addr).await.unwrap();
        stream
            .write_all(
                b"OPTIONS /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: http://localhost:5173\r\nConnection: close\r\n\r\n",
            )
            .await
            .unwrap();
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.unwrap();
        let raw_resp = String::from_utf8_lossy(&buf).to_lowercase();
        assert!(raw_resp.contains("mcp-protocol-version"));
        assert!(raw_resp.contains("accept"));
        server.shutdown().await;
    }
}
