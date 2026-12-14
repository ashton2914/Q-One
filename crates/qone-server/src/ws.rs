use crate::rpc::ServerState;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Query, State, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use futures_util::{SinkExt, StreamExt};
use qone_core::sync::{WsClientEvent, WsServerEvent};
use qone_core::transport::{open_ws_frame, seal_ws_frame};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsQuery {
    pub session_id: String,
}

#[derive(Default)]
pub struct WsHub {
    clients: RwLock<HashMap<String, Vec<(String, [u8; 32], mpsc::UnboundedSender<Vec<u8>>, Arc<std::sync::atomic::AtomicU64>)>>>,
}

impl WsHub {
    pub async fn subscribe(
        &self,
        project_id: &str,
        conn_id: String,
        s2c_ws_key: [u8; 32],
        tx: mpsc::UnboundedSender<Vec<u8>>,
        s2c_seq: Arc<std::sync::atomic::AtomicU64>,
    ) {
        let mut guard = self.clients.write().await;
        let list = guard.entry(project_id.to_string()).or_default();
        if list.iter().any(|(id, _, _, _)| id == &conn_id) {
            return;
        }
        list.push((conn_id, s2c_ws_key, tx, s2c_seq));
    }

    pub async fn unsubscribe_all(&self, conn_id: &str) {
        let mut guard = self.clients.write().await;
        for list in guard.values_mut() {
            list.retain(|(id, _, _, _)| id != conn_id);
        }
    }

    pub async fn broadcast(&self, project_id: &str, event: &WsServerEvent) {
        let Ok(payload) = serde_json::to_vec(event) else {
            return;
        };
        let guard = self.clients.read().await;
        let Some(list) = guard.get(project_id) else {
            return;
        };
        for (_, key, tx, seq_counter) in list {
            let seq = seq_counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            if seq == u64::MAX {
                continue;
            }
            if let Ok(frame) = seal_ws_frame(key, seq, &payload) {
                let _ = tx.send(frame);
            }
        }
    }
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Query(query): Query<WsQuery>,
    State(state): State<Arc<ServerState>>,
) -> impl IntoResponse {
    let Some(keys) = state.get_session_keys(&query.session_id).await else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    ws.on_upgrade(move |socket| handle_ws_socket(socket, state, keys.c2s_ws, keys.s2c_ws))
}

async fn handle_ws_socket(
    socket: WebSocket,
    state: Arc<ServerState>,
    c2s_ws_key: [u8; 32],
    s2c_ws_key: [u8; 32],
) {
    let conn_id = Uuid::new_v4().to_string();
    let s2c_seq = Arc::new(std::sync::atomic::AtomicU64::new(1));
    let (mut sender, mut receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();

    let send_task = tokio::spawn(async move {
        while let Some(frame) = rx.recv().await {
            if sender.send(Message::Binary(frame.into())).await.is_err() {
                break;
            }
        }
    });

    let mut authed_user: Option<crate::auth::AuthenticatedUser> = None;
    let mut min_c2s_seq: u64 = 1;
    while let Some(Ok(msg)) = receiver.next().await {
        let Message::Binary(bytes) = msg else {
            continue;
        };
        let Ok((seq, plain)) = open_ws_frame(&c2s_ws_key, min_c2s_seq, &bytes) else {
            break;
        };
        let Some(next_seq) = seq.checked_add(1) else {
            break;
        };
        min_c2s_seq = next_seq;
        let Ok(ev) = serde_json::from_slice::<WsClientEvent>(&plain) else {
            continue;
        };
        match ev {
            WsClientEvent::Authenticate { token } => {
                let Ok(user) =
                    crate::auth::verify_session_token(&state.db, &state.keychain, &token)
                else {
                    break;
                };
                if user.must_change_password {
                    break;
                }
                authed_user = Some(user);
            }
            WsClientEvent::SubscribeProject { project_id } => {
                let Some(ref user) = authed_user else {
                    break;
                };
                if let Ok(ctx) = crate::project_store::load_permission_context(
                    &state.db,
                    &project_id,
                    &user.user_id,
                    None,
                    None,
                    false,
                ) {
                    if ctx.is_member {
                        state
                            .ws_hub
                            .subscribe(
                                &project_id,
                                conn_id.clone(),
                                s2c_ws_key,
                                tx.clone(),
                                s2c_seq.clone(),
                            )
                            .await;
                    }
                }
            }
            WsClientEvent::PresenceUpdate {
                project_id,
                active_unit_key,
            } => {
                let Some(ref user) = authed_user else {
                    break;
                };
                if let Ok(ctx) = crate::project_store::load_permission_context(
                    &state.db,
                    &project_id,
                    &user.user_id,
                    None,
                    None,
                    false,
                ) {
                    if ctx.is_member {
                        state
                            .ws_hub
                            .broadcast(
                                &project_id,
                                &WsServerEvent::Presence {
                                    project_id: project_id.clone(),
                                    user_id: user.user_id.clone(),
                                    username: user.username.clone(),
                                    active_unit_key,
                                },
                            )
                            .await;
                    }
                }
            }
        }
    }

    state.ws_hub.unsubscribe_all(&conn_id).await;
    send_task.abort();
}
