use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use qone_core::archive::{read_qone_with_password, write_qone_atomic_with_password};
use qone_core::model::{Annotset, DrawingEntry, ProjectData, CURRENT_SCHEMA_VERSION};
use qone_core::sync::{WsClientEvent, WsServerEvent};
use qone_core::transport::{
    client_verify_handshake, open_envelope, open_ws_frame, seal_envelope, seal_ws_frame,
    EncryptedRpcEnvelope, HandshakeRequest, HandshakeResponse, SessionKeys, PROTOCOL_VERSION,
};
use qone_server::build_router;
use qone_server::config::{load_or_create_identity_key, load_or_init_config};
use qone_server::db::Db;
use qone_server::keychain::create_admin;
use qone_server::rpc::ServerState;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;
use tempfile::tempdir;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message as WsMsg;
use x25519_dalek::{EphemeralSecret, PublicKey as X25519PublicKey};

struct E2eeTestClient {
    http: reqwest::Client,
    base_url: String,
    session_id: String,
    keys: SessionKeys,
    c2s_seq: u64,
    min_s2c_seq: u64,
    auth_token: Option<String>,
}

impl E2eeTestClient {
    async fn connect(base_url: &str, expected_fp: Option<&str>) -> (Self, HandshakeResponse) {
        let http = reqwest::Client::new();
        let eph_sk = EphemeralSecret::random_from_rng(rand::thread_rng());
        let eph_pub = X25519PublicKey::from(&eph_sk).to_bytes();
        let client_nonce = [42u8; 16];

        let req = HandshakeRequest {
            client_ephemeral_pub: B64.encode(eph_pub),
            client_nonce: B64.encode(client_nonce),
            client_version: "0.2.0-beta.2".to_string(),
            protocol_version: PROTOCOL_VERSION,
        };
        let resp: HandshakeResponse = http
            .post(format!("{base_url}/api/v1/handshake"))
            .json(&req)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        let (keys, _) =
            client_verify_handshake(eph_sk, &eph_pub, &client_nonce, &resp, expected_fp).unwrap();
        let client = Self {
            http,
            base_url: base_url.to_string(),
            session_id: resp.session_id.clone(),
            keys,
            c2s_seq: 1,
            min_s2c_seq: 1,
            auth_token: None,
        };
        (client, resp)
    }

    async fn call(&mut self, method: &str, params: Value) -> (u16, Value) {
        let seq = self.c2s_seq;
        self.c2s_seq += 1;
        let inner = json!({
            "method": method,
            "authToken": self.auth_token,
            "params": params,
        });
        let env = seal_envelope(
            &self.keys.c2s_rpc,
            &self.session_id,
            seq,
            serde_json::to_vec(&inner).unwrap().as_slice(),
        )
        .unwrap();

        let resp_env: EncryptedRpcEnvelope = self
            .http
            .post(format!("{}/api/v1/rpc", self.base_url))
            .json(&env)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();

        let plain =
            open_envelope(&self.keys.s2c_rpc, &self.session_id, self.min_s2c_seq, &resp_env)
                .unwrap();
        self.min_s2c_seq = resp_env.seq + 1;
        let parsed: Value = serde_json::from_slice(&plain).unwrap();
        let status = parsed["status"].as_u64().unwrap() as u16;
        (status, parsed)
    }
}

#[tokio::test]
async fn e2ee_server_full_lifecycle_rbac_occ_ws_and_encrypted_mode() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();

    // Seed an initial Server Admin directly in DB (simulating `q-one-server admin add`),
    // then boot ServerState in LOCKED state!
    {
        let init_kc = qone_server::keychain::KeychainState::default();
        create_admin(&db, &init_kc, "root", "Root Admin", "root-pw").unwrap();
    }
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    assert!(!state.keychain.is_unlocked());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://{addr}");
    tokio::spawn(async move {
        axum::serve(listener, build_router(state)).await.unwrap();
    });

    // 1. Handshake sees server_locked = true; E2EE unlock works over plain http://
    let (mut admin_client, hs) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    assert!(hs.server_locked);

    let (st, _) = admin_client
        .call("auth.login", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 503);

    let (st, _) = admin_client
        .call("admin.unlock", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);

    // Replay check: reusing seq 1 must fail at HTTP level
    let replayed = seal_envelope(&admin_client.keys.c2s_rpc, &admin_client.session_id, 1, b"{}")
        .unwrap();
    let replay_http = admin_client
        .http
        .post(format!("{base_url}/api/v1/rpc"))
        .json(&replayed)
        .send()
        .await
        .unwrap();
    assert_eq!(replay_http.status(), reqwest::StatusCode::UNAUTHORIZED);

    // 2. Login admin, create users (bob = Contributor, carol = ReadOnly)
    let (st, login_res) = admin_client
        .call("auth.login", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    admin_client.auth_token = Some(login_res["result"]["token"].as_str().unwrap().to_string());

    let (st, bob_res) = admin_client
        .call(
            "admin.createUser",
            json!({ "username": "bob", "displayName": "Bob", "password": "bob-pw" }),
        )
        .await;
    assert_eq!(st, 200);
    let bob_id = bob_res["result"]["userId"].as_str().unwrap().to_string();

    let (st, carol_res) = admin_client
        .call(
            "admin.createUser",
            json!({ "username": "carol", "displayName": "Carol", "password": "carol-pw" }),
        )
        .await;
    assert_eq!(st, 200);
    let carol_id = carol_res["result"]["userId"].as_str().unwrap().to_string();

    // 3. Import a .qone project with 1 drawing & 1 annotset
    let sample_qone = dir.path().join("sample.qone");
    let annot_payload = Annotset {
        id: "ann-1".into(),
        name: "Annotset 1".into(),
        created_at: "2026-12-14T00:00:00Z".into(),
        updated_at: None,
        created_by: None,
        updated_by: None,
        locked: false,
        locked_at: None,
        review_results: HashMap::new(),
        page_grids: vec![],
        discussions: vec![],
    };
    let pdata = ProjectData {
        schema_version: CURRENT_SCHEMA_VERSION,
        project_id: "p-local".into(),
        name: "Server E2E".into(),
        created_at: "2026-12-14T00:00:00Z".into(),
        updated_at: "2026-12-14T00:00:00Z".into(),
        parts: vec![],
        drawings: vec![DrawingEntry {
            id: "drw-1".into(),
            version: "A".into(),
            filename: "d1.pdf".into(),
            archive_path: "drawings/drw-1.pdf".into(),
            page_count: 1,
            annotsets: vec![annot_payload.clone()],
            latest_annotset_id: Some("ann-1".into()),
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        }],
        dimensions: vec![],
        point_groups: vec![],
        measurements: vec![],
        assets: vec![],
        metrology_designs: vec![],
        workspace_state: None,
    };
    let mut drw_map = HashMap::new();
    drw_map.insert("drw-1".to_string(), b"%PDF-1.7\n% e2e\n%%EOF\n".to_vec());
    write_qone_atomic_with_password(&sample_qone, &pdata, &drw_map, &HashMap::new(), None).unwrap();
    let qone_b64 = B64.encode(std::fs::read(&sample_qone).unwrap());

    let (st, imp_res) = admin_client
        .call("project.importQone", json!({ "qoneBytesBase64": qone_b64 }))
        .await;
    assert_eq!(st, 200);
    let pid = imp_res["result"]["projectId"].as_str().unwrap().to_string();

    admin_client
        .call(
            "project.setMember",
            json!({ "projectId": pid, "userId": bob_id, "isProjectAdmin": false }),
        )
        .await;
    admin_client
        .call(
            "project.setMember",
            json!({ "projectId": pid, "userId": carol_id, "isProjectAdmin": false }),
        )
        .await;
    admin_client
        .call(
            "project.setResourceAcl",
            json!({
                "projectId": pid,
                "resourceKind": "annotset",
                "resourceId": "ann-1",
                "userId": bob_id,
                "role": "contributor"
            }),
        )
        .await;

    // 4. Connect Bob & Carol over E2EE + Carol connects WebSocket
    let (mut bob_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (_, bob_login) = bob_client
        .call("auth.login", json!({ "username": "bob", "password": "bob-pw" }))
        .await;
    bob_client.auth_token = Some(bob_login["result"]["token"].as_str().unwrap().to_string());

    let (mut carol_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (_, carol_login) = carol_client
        .call("auth.login", json!({ "username": "carol", "password": "carol-pw" }))
        .await;
    let carol_token = carol_login["result"]["token"].as_str().unwrap().to_string();
    carol_client.auth_token = Some(carol_token.clone());

    let ws_url = format!(
        "ws://{addr}/api/v1/ws?sessionId={}&token={}",
        carol_client.session_id, carol_token
    );
    let (mut ws_stream, _) = connect_async(&ws_url).await.unwrap();
    let sub_ev = WsClientEvent::SubscribeProject {
        project_id: pid.clone(),
    };
    let sub_frame = seal_ws_frame(
        &carol_client.keys.c2s_ws,
        1,
        serde_json::to_vec(&sub_ev).unwrap().as_slice(),
    )
    .unwrap();
    ws_stream.send(WsMsg::Binary(sub_frame.into())).await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // Carol (ReadOnly) cannot edit annotset:ann-1
    let (st, _) = carol_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-1",
                "baseVersion": 1,
                "action": "editUnitContents",
                "payload": { "drawingId": "drw-1", "annotset": annot_payload, "dimensions": [], "pointGroups": [] },
                "summary": "Unauthorized edit"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Bob (Contributor) commits annotset:ann-1 -> 200 + Carol receives E2EE WS UnitUpdated!
    let mut updated_ann = annot_payload.clone();
    updated_ann.name = "Annotset 1 (Edited by Bob)".into();
    let (st, _) = bob_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-1",
                "baseVersion": 1,
                "action": "editUnitContents",
                "payload": { "drawingId": "drw-1", "annotset": updated_ann, "dimensions": [], "pointGroups": [] },
                "summary": "Bob edited annotset"
            }),
        )
        .await;
    assert_eq!(st, 200);

    let ws_msg = tokio::time::timeout(std::time::Duration::from_secs(2), ws_stream.next())
        .await
        .unwrap()
        .unwrap()
        .unwrap();
    let WsMsg::Binary(ws_bytes) = ws_msg else {
        panic!("Expected binary E2EE WS frame");
    };
    let (_, ws_plain) = open_ws_frame(&carol_client.keys.s2c_ws, 1, &ws_bytes).unwrap();
    let ws_ev: WsServerEvent = serde_json::from_slice(&ws_plain).unwrap();
    assert!(matches!(ws_ev, WsServerEvent::UnitUpdated { new_version: 2, .. }));

    // Stale OCC write by admin (baseVersion=1) returns 409 Conflict
    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-1",
                "baseVersion": 1,
                "action": "editUnitContents",
                "payload": { "drawingId": "drw-1", "annotset": annot_payload, "dimensions": [], "pointGroups": [] },
                "summary": "Stale"
            }),
        )
        .await;
    assert_eq!(st, 409);

    // 5. Encrypted Mode + Admin Key Reveal + Non-Admin Offline Export
    let (st, _) = admin_client
        .call("admin.enableEncryptedMode", json!({ "modePassword": "mode-pw" }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = bob_client
        .call("admin.revealProjectKey", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 403);

    let (st, rev) = admin_client
        .call("admin.revealProjectKey", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);
    let server_qone_pw = rev["result"]["qonePassword"].as_str().unwrap().to_string();
    assert!(!server_qone_pw.is_empty());

    let (st, exp_res) = bob_client
        .call(
            "project.exportQone",
            json!({ "projectId": pid, "exportPassword": "bob-offline-secret" }),
        )
        .await;
    assert_eq!(st, 200);
    let exported_bytes = B64
        .decode(exp_res["result"]["qoneBytesBase64"].as_str().unwrap())
        .unwrap();
    let exported_path = dir.path().join("exported.qone");
    std::fs::write(&exported_path, exported_bytes).unwrap();
    let (opened, _, _, _) =
        read_qone_with_password(&exported_path, Some("bob-offline-secret")).unwrap();
    assert_eq!(opened.drawings[0].annotsets[0].name, "Annotset 1 (Edited by Bob)");
}
