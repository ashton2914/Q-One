use axum::body::Body;
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Redirect, Response};
use rust_embed::RustEmbed;

#[derive(RustEmbed)]
#[folder = "../../webui/dist"]
struct WebUiAssets;

pub async fn webui_fallback(uri: Uri) -> Response {
    let raw_path = uri.path();
    if raw_path == "/" || raw_path == "/web" {
        return Redirect::temporary("/web/").into_response();
    }
    if raw_path.starts_with("/api/") {
        return StatusCode::NOT_FOUND.into_response();
    }

    let Some(rel) = raw_path.strip_prefix("/web/") else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let target = if rel.is_empty() { "index.html" } else { rel };

    if let Some(asset) = WebUiAssets::get(target) {
        let mime = mime_guess::from_path(target).first_or_octet_stream();
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime.as_ref())
            .body(Body::from(asset.data.into_owned()))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    // SPA fallback for client routes (e.g. /users, /projects)
    if let Some(index) = WebUiAssets::get("index.html") {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(Body::from(index.data.into_owned()))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    (
        StatusCode::NOT_FOUND,
        "Q-One Server Web UI bundle not found (build webui/dist first).",
    )
        .into_response()
}
