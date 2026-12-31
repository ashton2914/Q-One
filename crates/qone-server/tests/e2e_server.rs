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
            client_type: None,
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

    async fn call_http_status(&mut self, method: &str, params: Value) -> reqwest::StatusCode {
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
        self.http
            .post(format!("{}/api/v1/rpc", self.base_url))
            .json(&env)
            .send()
            .await
            .unwrap()
            .status()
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
        saved_views: vec![],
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
            status: qone_core::model::DrawingStatus::Official,
            draft_workspace: None,
            annotsets: vec![annot_payload.clone()],
            latest_annotset_id: Some("ann-1".into()),
            model3d: None,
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
        tolerance_analyses: vec![],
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

    let ws_url = format!("ws://{addr}/api/v1/ws?sessionId={}", carol_client.session_id);
    let (mut ws_stream, _) = connect_async(&ws_url).await.unwrap();
    let auth_ev = WsClientEvent::Authenticate { token: carol_token };
    let auth_frame = seal_ws_frame(
        &carol_client.keys.c2s_ws,
        1,
        serde_json::to_vec(&auth_ev).unwrap().as_slice(),
    )
    .unwrap();
    ws_stream.send(WsMsg::Binary(auth_frame.into())).await.unwrap();
    let sub_ev = WsClientEvent::SubscribeProject {
        project_id: pid.clone(),
    };
    let sub_frame = seal_ws_frame(
        &carol_client.keys.c2s_ws,
        2,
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

#[tokio::test]
async fn security_and_concurrency_hardening_tests() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();
    {
        let init_kc = qone_server::keychain::KeychainState::default();
        create_admin(&db, &init_kc, "root", "Root Admin", "root-pw").unwrap();
    }
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://{addr}");
    tokio::spawn(async move {
        axum::serve(listener, build_router(state)).await.unwrap();
    });

    let (mut admin_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, _) = admin_client
        .call("admin.unlock", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    let (st, login_res) = admin_client
        .call("auth.login", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    admin_client.auth_token = Some(login_res["result"]["token"].as_str().unwrap().to_string());
    let admin_id = login_res["result"]["user"]["userId"].as_str().unwrap().to_string();

    // Create users: alice (Project member ReadOnly), bob (Project member Contributor), eve (outsider)
    let (_, alice_res) = admin_client
        .call("admin.createUser", json!({ "username": "alice", "displayName": "Alice", "password": "alice-pw" }))
        .await;
    let alice_id = alice_res["result"]["userId"].as_str().unwrap().to_string();

    let (_, bob_res) = admin_client
        .call("admin.createUser", json!({ "username": "bob", "displayName": "Bob", "password": "bob-pw" }))
        .await;
    let bob_id = bob_res["result"]["userId"].as_str().unwrap().to_string();

    let (_, _) = admin_client
        .call("admin.createUser", json!({ "username": "eve", "displayName": "Eve", "password": "eve-pw" }))
        .await;

    let (mut alice_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (_, alice_login) = alice_client
        .call("auth.login", json!({ "username": "alice", "password": "alice-pw" }))
        .await;
    alice_client.auth_token = Some(alice_login["result"]["token"].as_str().unwrap().to_string());

    let (mut bob_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (_, bob_login) = bob_client
        .call("auth.login", json!({ "username": "bob", "password": "bob-pw" }))
        .await;
    bob_client.auth_token = Some(bob_login["result"]["token"].as_str().unwrap().to_string());

    let (mut eve_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (_, eve_login) = eve_client
        .call("auth.login", json!({ "username": "eve", "password": "eve-pw" }))
        .await;
    eve_client.auth_token = Some(eve_login["result"]["token"].as_str().unwrap().to_string());

    // Important #9: Non-Server-Admin cannot call project.create or project.importQone
    let (st, _) = bob_client
        .call("project.create", json!({ "name": "Unauthorized Project" }))
        .await;
    assert_eq!(st, 403, "non-server-admin project.create must return 403");

    // Admin creates project with 2 parts (part-a, part-b), 2 drawings (drw-a, drw-b), 1 locked annotset
    let (st, proj_res) = admin_client
        .call("project.create", json!({ "name": "Hardening Project" }))
        .await;
    assert_eq!(st, 200);
    let pid = proj_res["result"]["projectId"].as_str().unwrap().to_string();

    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "part_tree",
                "baseVersion": 1,
                "payload": [
                    { "id": "part-a", "name": "Part A", "drawingIds": ["drw-a"] },
                    { "id": "part-b", "name": "Part B", "drawingIds": ["drw-b"] }
                ],
                "summary": "Create parts"
            }),
        )
        .await;
    assert_eq!(st, 200);

    admin_client
        .call("project.setDrawingAdmin", json!({ "projectId": pid, "partId": "part-a", "userId": admin_id, "grant": true }))
        .await;
    admin_client
        .call("project.setDrawingAdmin", json!({ "projectId": pid, "partId": "part-b", "userId": admin_id, "grant": true }))
        .await;

    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-a",
                "baseVersion": 0,
                "payload": {
                    "id": "drw-a",
                    "version": "A",
                    "filename": "a.pdf",
                    "archivePath": "drawings/drw-a.pdf",
                    "pageCount": 1,
                    "annotsets": [],
                    "latestAnnotsetId": null
                },
                "summary": "Create drw-a"
            }),
        )
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-b",
                "baseVersion": 0,
                "payload": {
                    "id": "drw-b",
                    "version": "A",
                    "filename": "b.pdf",
                    "archivePath": "drawings/drw-b.pdf",
                    "pageCount": 1,
                    "annotsets": [],
                    "latestAnnotsetId": null
                },
                "summary": "Create drw-b"
            }),
        )
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-locked",
                "baseVersion": 0,
                "payload": {
                    "drawingId": "drw-a",
                    "annotset": {
                        "id": "ann-locked",
                        "name": "Locked Annotset",
                        "createdAt": "2026-12-14T00:00:00Z",
                        "locked": true,
                        "lockedAt": "2026-12-14T00:00:00Z",
                        "reviewResults": {},
                        "pageGrids": [],
                        "discussions": []
                    },
                    "dimensions": [{ "id": "dim-1" }],
                    "pointGroups": []
                },
                "summary": "Create locked annotset"
            }),
        )
        .await;
    assert_eq!(st, 200);

    // Add alice (ReadOnly) and bob (Owner of ann-locked, Drawing Admin of part-a ONLY)
    admin_client
        .call("project.setMember", json!({ "projectId": pid, "userId": alice_id, "isProjectAdmin": false }))
        .await;
    admin_client
        .call("project.setMember", json!({ "projectId": pid, "userId": bob_id, "isProjectAdmin": false }))
        .await;
    admin_client
        .call(
            "project.setResourceAcl",
            json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "ann-locked", "userId": bob_id, "role": "owner" }),
        )
        .await;
    admin_client
        .call(
            "project.setDrawingAdmin",
            json!({ "projectId": pid, "partId": "part-a", "userId": bob_id, "grant": true }),
        )
        .await;

    // Critical #2: Non-member (eve) with wrong baseVersion must get 403, NOT 409 with latest_snapshot
    let (st, eve_resp) = eve_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-locked",
                "baseVersion": 999,
                "payload": {},
                "summary": "Probe"
            }),
        )
        .await;
    assert_eq!(st, 403, "non-member stale write must return 403, got: {eve_resp}");

    // Critical #1a: ReadOnly member (alice) spoofing action="createChildUnit" on existing unit must get 403
    let (st, _) = alice_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-locked",
                "baseVersion": 1,
                "action": "createChildUnit",
                "payload": { "drawingId": "drw-a", "annotset": { "id": "ann-locked", "name": "Hacked" }, "dimensions": [], "pointGroups": [] },
                "summary": "Spoof createChildUnit"
            }),
        )
        .await;
    assert_eq!(st, 403, "alice spoofing createChildUnit on existing unit must return 403");

    // Critical #1b: Owner (bob) of locked annotset modifying dimensions under manageUnitLifecycleAndAcl must get 403
    let (st, _) = bob_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:ann-locked",
                "baseVersion": 1,
                "action": "manageUnitLifecycleAndAcl",
                "payload": {
                    "drawingId": "drw-a",
                    "annotset": {
                        "id": "ann-locked",
                        "name": "Locked Annotset",
                        "createdAt": "2026-12-14T00:00:00Z",
                        "locked": true,
                        "lockedAt": "2026-12-14T00:00:00Z",
                        "reviewResults": {},
                        "pageGrids": [],
                        "discussions": []
                    },
                    "dimensions": [{ "id": "dim-1" }, { "id": "dim-injected" }],
                    "pointGroups": []
                },
                "summary": "Mutate locked contents"
            }),
        )
        .await;
    assert_eq!(st, 403, "mutating dimensions of locked annotset under manageUnitLifecycleAndAcl must return 403");

    // Critical #1c: Part Drawing Admin for part-a (bob) spoofing partId="part-b" or editing drw-b must get 403
    let (st, _) = bob_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-b",
                "baseVersion": 1,
                "partId": "part-a",
                "action": "editDrawingFiles",
                "payload": {
                    "id": "drw-b",
                    "version": "B",
                    "filename": "hacked.pdf",
                    "archivePath": "drawings/drw-b.pdf",
                    "pageCount": 1,
                    "annotsets": [],
                    "latestAnnotsetId": null
                },
                "summary": "Cross-part drawing edit"
            }),
        )
        .await;
    assert_eq!(st, 403, "bob (admin of part-a only) editing drw-b must return 403");

    // Important #6: Blob upload & download in Encrypted Mode
    let (st, _) = admin_client
        .call("admin.enableEncryptedMode", json!({ "modePassword": "mode-pw" }))
        .await;
    assert_eq!(st, 200);

    let pdf_bytes = b"%PDF-1.7\n% encrypted blob test\n%%EOF\n".to_vec();
    let (st, _) = bob_client
        .call(
            "project.putBlob",
            json!({
                "projectId": pid,
                "archivePath": "drawings/drw-a.pdf",
                "bytesBase64": B64.encode(&pdf_bytes),
            }),
        )
        .await;
    assert_eq!(st, 200, "part-a drawing admin bob should be able to putBlob for drw-a");

    let (st, get_blob_res) = alice_client
        .call(
            "project.getBlob",
            json!({
                "projectId": pid,
                "archivePath": "drawings/drw-a.pdf",
            }),
        )
        .await;
    assert_eq!(st, 200, "member alice should be able to getBlob");
    let got_bytes = B64.decode(get_blob_res["result"]["bytesBase64"].as_str().unwrap()).unwrap();
    assert_eq!(got_bytes, pdf_bytes);

    // Critical #3: WS connects without ?token= in URL and authenticates via encrypted frame
    let ws_url_no_token = format!("ws://{addr}/api/v1/ws?sessionId={}", alice_client.session_id);
    let (mut ws_stream, _) = connect_async(&ws_url_no_token).await.unwrap();
    let auth_frame = seal_ws_frame(
        &alice_client.keys.c2s_ws,
        1,
        serde_json::to_vec(&json!({ "type": "authenticate", "token": alice_client.auth_token.clone().unwrap() })).unwrap().as_slice(),
    )
    .unwrap();
    ws_stream.send(WsMsg::Binary(auth_frame.into())).await.unwrap();
    let sub_frame = seal_ws_frame(
        &alice_client.keys.c2s_ws,
        2,
        serde_json::to_vec(&WsClientEvent::SubscribeProject { project_id: pid.clone() }).unwrap().as_slice(),
    )
    .unwrap();
    ws_stream.send(WsMsg::Binary(sub_frame.into())).await.unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // Trigger UnitUpdated by admin on part_tree -> alice should receive E2EE WS frame
    let (st, _) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "part_tree",
                "baseVersion": 2,
                "payload": [
                    { "id": "part-a", "name": "Part A Updated", "drawingIds": ["drw-a"] },
                    { "id": "part-b", "name": "Part B", "drawingIds": ["drw-b"] }
                ],
                "summary": "Trigger WS"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let ws_msg = tokio::time::timeout(std::time::Duration::from_secs(2), ws_stream.next())
        .await
        .expect("WS message should arrive after in-band Authenticate")
        .unwrap()
        .unwrap();
    let WsMsg::Binary(ws_bytes) = ws_msg else {
        panic!("Expected binary E2EE WS frame");
    };
    let (_, ws_plain) = open_ws_frame(&alice_client.keys.s2c_ws, 1, &ws_bytes).unwrap();
    let ws_ev: WsServerEvent = serde_json::from_slice(&ws_plain).unwrap();
    assert!(matches!(ws_ev, WsServerEvent::UnitUpdated { new_version: 3, .. }));

    // Important #7: seq == u64::MAX on RPC must be rejected cleanly (no overflow panic/wraparound)
    let max_env = seal_envelope(
        &alice_client.keys.c2s_rpc,
        &alice_client.session_id,
        u64::MAX,
        serde_json::to_vec(&json!({ "method": "auth.me", "authToken": alice_client.auth_token, "params": {} })).unwrap().as_slice(),
    )
    .unwrap();
    let max_resp = alice_client
        .http
        .post(format!("{base_url}/api/v1/rpc"))
        .json(&max_env)
        .send()
        .await
        .unwrap();
    assert_eq!(max_resp.status(), reqwest::StatusCode::UNAUTHORIZED);

    // Important #9b: promote_user_with_temp_password revokes existing sessions + enforces must_change_password
    let (st, _) = admin_client
        .call("admin.promoteUser", json!({ "userId": bob_id, "tempPassword": "temp-bob-pw" }))
        .await;
    assert_eq!(st, 200);

    // Old bob E2EE session must be killed immediately (HTTP 401)
    assert_eq!(
        bob_client.call_http_status("auth.me", json!({})).await,
        reqwest::StatusCode::UNAUTHORIZED,
        "old E2EE sessions must be killed on promoteToAdmin"
    );
    // Reconnecting with the old token must also be rejected (RPC 401)
    let old_bob_token = bob_client.auth_token.clone();
    let (mut bob_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    bob_client.auth_token = old_bob_token;
    let (st, _) = bob_client.call("auth.me", json!({})).await;
    assert_eq!(st, 401, "old auth tokens must be revoked on promoteToAdmin");

    // Logging in with temp password sets mustChangePassword and blocks non-auth RPCs until changed
    let (_, bob_temp_login) = bob_client
        .call("auth.login", json!({ "username": "bob", "password": "temp-bob-pw" }))
        .await;
    bob_client.auth_token = Some(bob_temp_login["result"]["token"].as_str().unwrap().to_string());
    let (st, _) = bob_client
        .call("project.create", json!({ "name": "Blocked Until Password Changed" }))
        .await;
    assert_eq!(st, 403, "must_change_password must block project.create");
}

#[tokio::test]
async fn embedded_webui_and_admin_project_rpcs_lifecycle() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();
    {
        let init_kc = qone_server::keychain::KeychainState::default();
        create_admin(&db, &init_kc, "root", "Root Admin", "root-pw").unwrap();
    }
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://{addr}");
    tokio::spawn(async move {
        axum::serve(listener, build_router(state)).await.unwrap();
    });

    // 1. Embedded Web UI redirects / -> /web/, serves index.html on GET /web/, and 404 on /api/v1/unknown
    let http = reqwest::Client::new();
    let root_resp = http.get(format!("{base_url}/")).send().await.unwrap();
    assert_eq!(root_resp.status(), reqwest::StatusCode::OK);
    assert!(root_resp.url().path().starts_with("/web/"));

    let web_resp = http.get(format!("{base_url}/web/")).send().await.unwrap();
    assert_eq!(web_resp.status(), reqwest::StatusCode::OK);
    let ct = web_resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    assert!(ct.contains("text/html"), "expected text/html, got {ct}");
    let body = web_resp.text().await.unwrap();
    assert!(body.contains("Q-One Server"));
    assert!(body.contains("/web/assets/"));

    let api_404 = http.get(format!("{base_url}/api/v1/unknown")).send().await.unwrap();
    assert_eq!(api_404.status(), reqwest::StatusCode::NOT_FOUND);

    let health_resp = http.get(format!("{base_url}/api/v1/health")).send().await.unwrap();
    assert_eq!(health_resp.status(), reqwest::StatusCode::OK);
    let health_json: serde_json::Value = health_resp.json().await.unwrap();
    assert_eq!(health_json["ok"], serde_json::json!(true));

    // 1b. CORS preflight for Desktop origins (tauri://localhost, http://localhost:...)
    let cors_preflight = http
        .request(reqwest::Method::OPTIONS, format!("{base_url}/api/v1/handshake"))
        .header("Origin", "tauri://localhost")
        .header("Access-Control-Request-Method", "POST")
        .header("Access-Control-Request-Headers", "content-type")
        .send()
        .await
        .unwrap();
    assert_eq!(cors_preflight.status(), reqwest::StatusCode::OK);
    assert_eq!(
        cors_preflight
            .headers()
            .get("access-control-allow-origin")
            .and_then(|v| v.to_str().ok()),
        Some("*")
    );

    // 2. E2EE unlock + server.info includes registrationPolicy, listenHost, listenPort
    let (mut admin_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, _) = admin_client
        .call("admin.unlock", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);

    let (st, info_res) = admin_client.call("server.info", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(info_res["result"]["registrationPolicy"], "admin_only");
    assert!(info_res["result"]["listenHost"].as_str().is_some());
    assert!(info_res["result"]["listenPort"].as_u64().is_some());

    let (st, login_res) = admin_client
        .call("auth.login", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    admin_client.auth_token = Some(login_res["result"]["token"].as_str().unwrap().to_string());

    let (st, status_res) = admin_client.call("server.status", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(status_res["result"]["running"], true);
    assert!(status_res["result"]["memoryTotalBytes"].as_u64().unwrap_or(0) > 0);

    let (st, sessions_res) = admin_client.call("server.sessions", json!({})).await;
    assert_eq!(st, 200);
    let sess_arr = sessions_res["result"].as_array().unwrap();
    assert!(!sess_arr.is_empty());
    let cur = sess_arr.iter().find(|s| s["isCurrent"] == true).expect("current session");
    assert_eq!(cur["username"], "root");
    assert_eq!(cur["authenticated"], true);

    let (st, net_res) = admin_client
        .call("admin.updateNetworkConfig", json!({ "host": "0.0.0.0", "port": 9000 }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(net_res["result"]["listenHost"], "0.0.0.0");
    assert_eq!(net_res["result"]["listenPort"], 9000);

    // 3. Create user, listUsers, setUserStatus, resetUserPassword, promote/demote, deleteUser
    let (st, _) = admin_client
        .call("admin.setRegistrationPolicy", json!({ "policy": "approval_required" }))
        .await;
    assert_eq!(st, 200);
    let (st, reg_res) = admin_client
        .call("auth.register", json!({ "username": "dave", "displayName": "Dave", "password": "dave-pw" }))
        .await;
    assert_eq!(st, 200);
    let dave_id = reg_res["result"]["userId"].as_str().unwrap().to_string();
    assert_eq!(reg_res["result"]["approved"], false);

    let (st, list_res) = admin_client.call("admin.listUsers", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(list_res["result"].as_array().unwrap().len(), 2);

    let (st, _) = admin_client
        .call("admin.setUserStatus", json!({ "userId": dave_id, "isApproved": true }))
        .await;
    assert_eq!(st, 200);

    // 3b. Manual session kill & auto-kill on user modification
    let (mut dave_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, dave_login) = dave_client
        .call("auth.login", json!({ "username": "dave", "password": "dave-pw" }))
        .await;
    assert_eq!(st, 200);
    let dave_tok_1 = dave_login["result"]["token"].as_str().unwrap().to_string();
    dave_client.auth_token = Some(dave_tok_1.clone());

    let (st, sess_list) = admin_client.call("server.sessions", json!({})).await;
    assert_eq!(st, 200);
    let dave_sess_id = sess_list["result"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["username"] == "dave")
        .expect("dave session should be listed")["sessionId"]
        .as_str()
        .unwrap()
        .to_string();

    let (st, kill_res) = admin_client
        .call("server.killSession", json!({ "sessionId": dave_sess_id }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(kill_res["result"]["killedSelf"], false);
    assert_eq!(
        dave_client.call_http_status("auth.me", json!({})).await,
        reqwest::StatusCode::UNAUTHORIZED
    );

    let (mut dave_client_2, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    dave_client_2.auth_token = Some(dave_tok_1);
    let (st, _) = dave_client_2.call("auth.me", json!({})).await;
    assert_eq!(st, 401, "killed session auth token must be revoked");

    let (st, dave_login_2) = dave_client_2
        .call("auth.login", json!({ "username": "dave", "password": "dave-pw" }))
        .await;
    assert_eq!(st, 200);
    let dave_tok_2 = dave_login_2["result"]["token"].as_str().unwrap().to_string();
    dave_client_2.auth_token = Some(dave_tok_2.clone());

    let (st, _) = admin_client
        .call("admin.setUserStatus", json!({ "userId": dave_id, "isActive": true }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(
        dave_client_2.call_http_status("auth.me", json!({})).await,
        reqwest::StatusCode::UNAUTHORIZED
    );
    let (mut dave_client_3, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    dave_client_3.auth_token = Some(dave_tok_2);
    let (st, _) = dave_client_3.call("auth.me", json!({})).await;
    assert_eq!(st, 401, "user modification must revoke all user tokens");

    let (st, _) = admin_client
        .call("admin.promoteUser", json!({ "userId": dave_id, "tempPassword": "dave-temp" }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call("admin.demoteAdmin", json!({ "userId": dave_id }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call("admin.resetUserPassword", json!({ "userId": dave_id, "tempPassword": "dave-reset" }))
        .await;
    assert_eq!(st, 200);

    // 4. Project list, listMembers, removeMember, delete + auth.logout
    let (st, proj_res) = admin_client
        .call("project.create", json!({ "name": "WebUI Project" }))
        .await;
    assert_eq!(st, 200);
    let pid = proj_res["result"]["projectId"].as_str().unwrap().to_string();

    let (st, rename_res) = admin_client
        .call("project.rename", json!({ "projectId": pid, "name": "Renamed WebUI Project" }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(rename_res["result"]["name"], "Renamed WebUI Project");

    // Commit and delete a measurement unit via project.deleteUnit
    let (st, m_commit) = admin_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:m-del",
                "baseVersion": 0,
                "payload": { "id": "m-del", "name": "To Delete", "createdAt": "2026-12-14T00:00:00Z", "rows": [] },
                "summary": "Create measurement"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let m_ver = m_commit["result"]["version"].as_u64().unwrap();
    let (st, _) = admin_client
        .call(
            "project.deleteUnit",
            json!({ "projectId": pid, "unitKey": "measurement:m-del", "baseVersion": m_ver }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, out_after_del) = admin_client
        .call("project.outline", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);
    assert!(
        !out_after_del["result"]["units"]
            .as_array()
            .unwrap()
            .iter()
            .any(|u| u["unitKey"] == "measurement:m-del"),
        "deleted unit must be removed from project.outline"
    );

    // Test chunked .qone import using exported bytes split into 2 chunks
    let (st, exp_res) = admin_client
        .call("project.exportQone", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);
    let exported_bytes = B64
        .decode(exp_res["result"]["qoneBytesBase64"].as_str().unwrap())
        .unwrap();
    let mid = exported_bytes.len() / 2;

    let (st, init_res) = admin_client.call("project.importInit", json!({})).await;
    assert_eq!(st, 200);
    let upload_id = init_res["result"]["uploadId"].as_str().unwrap().to_string();

    let (st, _) = admin_client
        .call(
            "project.importChunk",
            json!({ "uploadId": upload_id, "chunkBase64": B64.encode(&exported_bytes[..mid]) }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin_client
        .call(
            "project.importChunk",
            json!({ "uploadId": upload_id, "chunkBase64": B64.encode(&exported_bytes[mid..]) }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, fin_res) = admin_client
        .call("project.importFinish", json!({ "uploadId": upload_id }))
        .await;
    assert_eq!(st, 200);
    let imported_pid = fin_res["result"]["projectId"].as_str().unwrap().to_string();
    let (st, _) = admin_client
        .call("project.delete", json!({ "projectId": imported_pid }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call("project.setMember", json!({ "projectId": pid, "userId": dave_id, "isProjectAdmin": false }))
        .await;
    assert_eq!(st, 200);

    let (st, plist) = admin_client.call("project.list", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(plist["result"].as_array().unwrap().len(), 1);
    assert_eq!(plist["result"][0]["memberCount"], 2);

    let (st, members) = admin_client
        .call("project.listMembers", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(members["result"].as_array().unwrap().len(), 2);

    let (st, _) = admin_client
        .call("project.removeMember", json!({ "projectId": pid, "userId": dave_id }))
        .await;
    assert_eq!(st, 200);

    // 4b. Backup & Restore lifecycle
    let (st, bcfg_res) = admin_client
        .call("admin.backup.updateConfig", json!({ "enabled": true, "intervalHours": 12, "retainCount": 5 }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(bcfg_res["result"]["enabled"], true);
    assert_eq!(bcfg_res["result"]["intervalHours"], 12);

    let (st, created_bk) = admin_client.call("admin.backup.create", json!({})).await;
    assert_eq!(st, 200);
    let bk_id = created_bk["result"]["id"].as_str().unwrap().to_string();

    let (st, bk_list) = admin_client.call("admin.backup.list", json!({})).await;
    assert_eq!(st, 200);
    assert!(!bk_list["result"]["backups"].as_array().unwrap().is_empty());

    // Download backup in chunks
    let mut downloaded_bk = Vec::new();
    let mut offset = 0u64;
    loop {
        let (st, chunk_res) = admin_client
            .call("admin.backup.downloadChunk", json!({ "id": bk_id, "offset": offset, "length": 16384 }))
            .await;
        assert_eq!(st, 200);
        let chunk_bytes = B64.decode(chunk_res["result"]["chunkBase64"].as_str().unwrap()).unwrap();
        offset += chunk_bytes.len() as u64;
        downloaded_bk.extend_from_slice(&chunk_bytes);
        if chunk_res["result"]["done"] == true {
            break;
        }
    }
    assert!(!downloaded_bk.is_empty());

    // Delete project, then restore from backup and verify project returns
    let (st, _) = admin_client
        .call("project.delete", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);
    let (st, plist_after_del) = admin_client.call("project.list", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(plist_after_del["result"].as_array().unwrap().len(), 0);

    // Upload downloaded backup back as a new uploaded backup & restore from it
    let (st, up_init) = admin_client.call("admin.backup.uploadInit", json!({})).await;
    assert_eq!(st, 200);
    let up_id = up_init["result"]["uploadId"].as_str().unwrap().to_string();
    let bk_mid = downloaded_bk.len() / 2;
    let (st, _) = admin_client
        .call("admin.backup.uploadChunk", json!({ "uploadId": up_id, "chunkBase64": B64.encode(&downloaded_bk[..bk_mid]) }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin_client
        .call("admin.backup.uploadChunk", json!({ "uploadId": up_id, "chunkBase64": B64.encode(&downloaded_bk[bk_mid..]) }))
        .await;
    assert_eq!(st, 200);
    let (st, up_fin) = admin_client
        .call("admin.backup.uploadFinish", json!({ "uploadId": up_id }))
        .await;
    assert_eq!(st, 200);
    let uploaded_bk_id = up_fin["result"]["id"].as_str().unwrap().to_string();

    let (st, rest_res) = admin_client
        .call("admin.backup.restore", json!({ "id": uploaded_bk_id }))
        .await;
    assert_eq!(st, 200);
    assert!(rest_res["result"]["preRestoreBackup"]["id"].as_str().is_some());

    let (st, plist_after_restore) = admin_client.call("project.list", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(plist_after_restore["result"].as_array().unwrap().len(), 1);

    let (st, _) = admin_client
        .call("admin.backup.delete", json!({ "id": uploaded_bk_id }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call("project.delete", json!({ "projectId": pid }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client
        .call("admin.deleteUser", json!({ "userId": dave_id }))
        .await;
    assert_eq!(st, 200);

    let (st, _) = admin_client.call("auth.logout", json!({})).await;
    assert_eq!(st, 200);
    let (st, _) = admin_client.call("auth.me", json!({})).await;
    assert_eq!(st, 401);
}

#[tokio::test]
async fn supply_chain_teams_roles_and_part_subtree_isolation_e2e() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();
    {
        let init_kc = qone_server::keychain::KeychainState::default();
        create_admin(&db, &init_kc, "root", "Root Admin", "root-pw").unwrap();
    }
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let base_url = format!("http://{addr}");
    tokio::spawn(async move {
        axum::serve(listener, build_router(state)).await.unwrap();
    });

    let (mut admin, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, _) = admin
        .call("admin.unlock", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    let (st, login_res) = admin
        .call("auth.login", json!({ "username": "root", "password": "root-pw" }))
        .await;
    assert_eq!(st, 200);
    admin.auth_token = Some(login_res["result"]["token"].as_str().unwrap().to_string());

    // Create 3 users: vendor drawing admin, vendor viewer, and sub-assembly part admin
    let (st, u_draw) = admin
        .call("admin.createUser", json!({ "username": "v_draw", "displayName": "Vendor Draw", "password": "pw" }))
        .await;
    assert_eq!(st, 200);
    let draw_id = u_draw["result"]["userId"].as_str().unwrap().to_string();

    let (st, u_view) = admin
        .call("admin.createUser", json!({ "username": "v_view", "displayName": "Vendor View", "password": "pw" }))
        .await;
    assert_eq!(st, 200);
    let view_id = u_view["result"]["userId"].as_str().unwrap().to_string();

    let (st, u_part) = admin
        .call("admin.createUser", json!({ "username": "v_part", "displayName": "Sub Part Admin", "password": "pw" }))
        .await;
    assert_eq!(st, 200);
    let part_admin_id = u_part["result"]["userId"].as_str().unwrap().to_string();

    // Create nested Team hierarchy: Vendor A -> Vendor A Drawing (no roles on teams)
    let (st, team_res) = admin
        .call("admin.teams.create", json!({ "name": "Vendor A", "description": "Sub-assembly supplier" }))
        .await;
    assert_eq!(st, 200);
    let team_id = team_res["result"]["id"].as_str().unwrap().to_string();
    let (st, sub_team_res) = admin
        .call("admin.teams.create", json!({ "name": "Vendor A Drawing", "description": "Drawing sub-team", "parentId": team_id }))
        .await;
    assert_eq!(st, 200);
    let sub_team_id = sub_team_res["result"]["id"].as_str().unwrap().to_string();
    let (st, _) = admin
        .call("admin.teams.setMember", json!({ "teamId": sub_team_id, "userId": draw_id }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call("admin.teams.setMember", json!({ "teamId": team_id, "userId": view_id }))
        .await;
    assert_eq!(st, 200);

    // Create project with 3-tier part tree: sys -> sub -> comp
    let (st, proj_res) = admin.call("project.create", json!({ "name": "3-Tier BOM" })).await;
    assert_eq!(st, 200);
    let pid = proj_res["result"]["projectId"].as_str().unwrap().to_string();

    let (st, _) = admin
        .call(
            "project.savePartTree",
            json!({
                "projectId": pid,
                "parts": [
                    { "id": "sys", "parentId": null, "name": "System Assembly", "partNumber": "SYS-1", "revision": "A", "notes": "", "drawingIds": ["drw-sys"] },
                    { "id": "sub", "parentId": "sys", "name": "Sub-Assembly A", "partNumber": "SUB-A", "revision": "A", "notes": "", "drawingIds": ["drw-sub"] },
                    { "id": "comp", "parentId": "sub", "name": "Component A1", "partNumber": "CMP-1", "revision": "A", "notes": "", "drawingIds": [] }
                ]
            }),
        )
        .await;
    assert_eq!(st, 200);

    // Add drawings on sys and sub
    for (drw_id, path) in [("drw-sys", "drawings/drw-sys.pdf"), ("drw-sub", "drawings/drw-sub.pdf")] {
        let (st, _) = admin
            .call(
                "project.commitUnit",
                json!({
                    "projectId": pid,
                    "unitKey": format!("drawing:{drw_id}"),
                    "baseVersion": 0,
                    "payload": { "id": drw_id, "version": "A", "filename": format!("{drw_id}.pdf"), "archivePath": path, "pageCount": 1, "annotsets": [] },
                    "summary": "Add drawing"
                }),
            )
            .await;
        assert_eq!(st, 200);
        let (st, _) = admin
            .call("project.putBlob", json!({ "projectId": pid, "archivePath": path, "bytesBase64": B64.encode(b"%PDF-1.4\n") }))
            .await;
        assert_eq!(st, 200);
    }

    // Grant Vendor A team Part Access to `sub`, Vendor A Drawing sub-team to Drawing Admin on `sub`,
    // and v_part to Part Access + Part Admin on `sub` (per-member includeDownstream)
    let (st, _) = admin
        .call("project.partGroups.addMember", json!({ "projectId": pid, "partId": "sub", "groupKey": "part", "roleLevel": "access", "principalType": "team", "principalId": team_id, "includeDownstream": true }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call("project.partGroups.addMember", json!({ "projectId": pid, "partId": "sub", "groupKey": "drawing", "roleLevel": "admin", "principalType": "team", "principalId": sub_team_id }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call("project.partGroups.addMember", json!({ "projectId": pid, "partId": "sub", "groupKey": "part", "roleLevel": "access", "principalType": "user", "principalId": part_admin_id }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call("project.partGroups.setMemberDownstream", json!({ "projectId": pid, "partId": "sub", "groupKey": "part", "principalType": "user", "principalId": part_admin_id, "includeDownstream": true }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call("project.partGroups.setMemberRole", json!({ "projectId": pid, "partId": "sub", "groupKey": "part", "roleLevel": "admin", "principalType": "user", "principalId": part_admin_id }))
        .await;
    assert_eq!(st, 200);

    // Vendor Drawing Admin logs in
    let (mut draw_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, dl) = draw_client.call("auth.login", json!({ "username": "v_draw", "password": "pw" })).await;
    assert_eq!(st, 200);
    draw_client.auth_token = Some(dl["result"]["token"].as_str().unwrap().to_string());

    let (st, out_draw) = draw_client.call("project.outline", json!({ "projectId": pid })).await;
    assert_eq!(st, 200);
    let unit_keys: Vec<&str> = out_draw["result"]["units"].as_array().unwrap().iter().map(|u| u["unitKey"].as_str().unwrap()).collect();
    assert!(unit_keys.contains(&"drawing:drw-sub"));
    assert!(!unit_keys.contains(&"drawing:drw-sys"), "upstream drawing must be hidden from outline");

    // Batch fetch must also respect part RBAC isolation
    let (st, batch_draw) = draw_client
        .call("project.getUnitsBatch", json!({ "projectId": pid, "prefixes": ["part_tree", "drawing:"] }))
        .await;
    assert_eq!(st, 200);
    let batch_keys: Vec<&str> = batch_draw["result"]["units"]
        .as_array()
        .unwrap()
        .iter()
        .map(|u| u["unitKey"].as_str().unwrap())
        .collect();
    assert!(batch_keys.contains(&"part_tree"));
    assert!(batch_keys.contains(&"drawing:drw-sub"));
    assert!(!batch_keys.contains(&"drawing:drw-sys"));

    let (st, pt_draw) = draw_client.call("project.getUnit", json!({ "projectId": pid, "unitKey": "part_tree" })).await;
    assert_eq!(st, 200);
    let visible_parts = pt_draw["result"]["payload"].as_array().unwrap();
    assert_eq!(visible_parts.len(), 2);
    let sub_node = visible_parts.iter().find(|p| p["id"] == "sub").unwrap();
    assert!(sub_node["parentId"].is_null(), "exposed root must have parentId=null");

    // Upstream unit and blob must return 403
    let (st, _) = draw_client.call("project.getUnit", json!({ "projectId": pid, "unitKey": "drawing:drw-sys" })).await;
    assert_eq!(st, 403);
    let (st, _) = draw_client.call("project.getBlob", json!({ "projectId": pid, "archivePath": "drawings/drw-sys.pdf" })).await;
    assert_eq!(st, 403);
    let (st, _) = draw_client.call("project.getBlob", json!({ "projectId": pid, "archivePath": "drawings/drw-sub.pdf" })).await;
    assert_eq!(st, 200);

    // Vendor Viewer gets 403 when trying to create/delete drawing on `sub`, while Drawing Admin succeeds
    let (mut view_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, vl) = view_client.call("auth.login", json!({ "username": "v_view", "password": "pw" })).await;
    assert_eq!(st, 200);
    view_client.auth_token = Some(vl["result"]["token"].as_str().unwrap().to_string());
    let (st, _) = view_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-new-v",
                "baseVersion": 0,
                "payload": { "id": "drw-new-v", "partId": "sub", "version": "A", "filename": "x.pdf", "archivePath": "drawings/x.pdf", "pageCount": 1, "annotsets": [] },
                "summary": "Unauthorized"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Part Admin on `sub` can manage module roles on `sub` and inherits module Admin on `sub`,
    // but CANNOT assign Part Admin (403) and CANNOT modify the global BOM (403)
    let (mut part_client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, pl) = part_client.call("auth.login", json!({ "username": "v_part", "password": "pw" })).await;
    assert_eq!(st, 200);
    part_client.auth_token = Some(pl["result"]["token"].as_str().unwrap().to_string());
    let (st, _) = part_client
        .call(
            "project.partGroups.addMember",
            json!({ "projectId": pid, "partId": "sub", "groupKey": "annotset", "roleLevel": "maintainer", "principalType": "user", "principalId": view_id }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = part_client
        .call(
            "project.partGroups.addMember",
            json!({ "projectId": pid, "partId": "sub", "groupKey": "part", "roleLevel": "admin", "principalType": "user", "principalId": view_id }),
        )
        .await;
    assert_eq!(st, 403, "Part Admin must not appoint Part Admin");
    let (st, _) = part_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-pa-ok",
                "baseVersion": 0,
                "payload": { "id": "drw-pa-ok", "partId": "sub", "version": "A", "filename": "x.pdf", "archivePath": "drawings/x.pdf", "pageCount": 1, "annotsets": [] },
                "summary": "Part Admin inherits Drawing Admin on sub"
            }),
        )
        .await;
    assert_eq!(st, 200, "Part Admin inherits Drawing Admin on sub");
    let (st, _) = part_client
        .call("project.deleteUnit", json!({ "projectId": pid, "unitKey": "drawing:drw-pa-ok", "baseVersion": 0 }))
        .await;
    assert_eq!(st, 200);
    let (st, _) = part_client
        .call(
            "project.savePartTree",
            json!({
                "projectId": pid,
                "parts": [
                    { "id": "sub", "parentId": null, "name": "Sub-Assembly A", "partNumber": "SUB-A", "revision": "A", "notes": "", "drawingIds": ["drw-sub"] },
                    { "id": "comp", "parentId": "sub", "name": "Component A1", "partNumber": "CMP-1", "revision": "A", "notes": "", "drawingIds": [] },
                    { "id": "comp2", "parentId": "sub", "name": "Component A2", "partNumber": "CMP-2", "revision": "A", "notes": "", "drawingIds": [] }
                ]
            }),
        )
        .await;
    assert_eq!(st, 403, "Part Admin must not edit BOM part tree");

    // Drawing Admin inherits Annotset Admin (can create annotset on `sub` and manage Annotset roles),
    // CANNOT create metrology (independent), and CANNOT manage Metrology roles (403)
    let (st, _) = draw_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-draw-1",
                "baseVersion": 0,
                "payload": { "drawingId": "drw-sub", "annotset": { "id": "as-draw-1", "name": "Draw AS", "locked": false }, "dimensions": [], "pointGroups": [] },
                "summary": "Drawing Admin creates annotset"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = draw_client
        .call(
            "project.partGroups.addMember",
            json!({ "projectId": pid, "partId": "sub", "groupKey": "annotset", "roleLevel": "admin", "principalType": "user", "principalId": view_id }),
        )
        .await;
    assert_eq!(st, 200, "Drawing Admin can appoint Annotset Admin");
    let (st, _) = draw_client
        .call(
            "project.partGroups.addMember",
            json!({ "projectId": pid, "partId": "sub", "groupKey": "metrology", "roleLevel": "access", "principalType": "user", "principalId": view_id }),
        )
        .await;
    assert_eq!(st, 403, "Drawing Admin must not manage Metrology");
    let (st, _) = draw_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-draw-fail",
                "baseVersion": 0,
                "payload": { "id": "mtd-draw-fail", "partId": "sub", "name": "M1", "locked": false },
                "summary": "Drawing Admin cannot create metrology"
            }),
        )
        .await;
    assert_eq!(st, 403);
    // Reset v_view's annotset role back to maintainer for the ownership test below
    let (st, _) = draw_client
        .call(
            "project.partGroups.setMemberRole",
            json!({ "projectId": pid, "partId": "sub", "groupKey": "annotset", "roleLevel": "maintainer", "principalType": "user", "principalId": view_id }),
        )
        .await;
    assert_eq!(st, 200);

    // Annotset Maintainer (v_view) can create & delete OWN annotset, but CANNOT delete Drawing Admin's annotset or upload drawings
    let (st, _) = view_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-view-own",
                "baseVersion": 0,
                "payload": { "drawingId": "drw-sub", "annotset": { "id": "as-view-own", "name": "View AS", "locked": false }, "dimensions": [], "pointGroups": [] },
                "summary": "Annotset Maintainer creates own"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = view_client
        .call("project.deleteUnit", json!({ "projectId": pid, "unitKey": "annotset:as-draw-1", "baseVersion": 0 }))
        .await;
    assert_eq!(st, 403, "Maintainer must not delete another user's annotset");
    let (st, _) = view_client
        .call("project.deleteUnit", json!({ "projectId": pid, "unitKey": "annotset:as-view-own", "baseVersion": 0 }))
        .await;
    assert_eq!(st, 200, "Maintainer can delete own annotset");

    // Grant v_part Project Admin via project.projectGroups.addMember -> can edit global BOM & assign Part Admin,
    // still cannot create drawings without explicit Drawing role (Scheme 1)
    let (st, _) = admin
        .call(
            "project.projectGroups.addMember",
            json!({ "projectId": pid, "groupKey": "project_admin", "principalType": "user", "principalId": part_admin_id }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = part_client
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-proj-admin-fail",
                "baseVersion": 0,
                "payload": { "id": "drw-proj-admin-fail", "partId": "sys", "version": "A", "filename": "x.pdf", "archivePath": "drawings/x.pdf", "pageCount": 1, "annotsets": [] },
                "summary": "Project Admin without Part/Drawing role on sys"
            }),
        )
        .await;
    assert_eq!(st, 403, "Project Admin without Part/Drawing role on sys must not create drawings");
    let (st, pt_res) = part_client
        .call(
            "project.savePartTree",
            json!({
                "projectId": pid,
                "parts": [
                    { "id": "sys", "parentId": null, "name": "System Assembly", "partNumber": "SYS-1", "revision": "A", "notes": "", "drawingIds": ["drw-sys"] },
                    { "id": "sub", "parentId": "sys", "name": "Sub-Assembly A", "partNumber": "SUB-A", "revision": "A", "notes": "", "drawingIds": ["drw-sub"] },
                    { "id": "comp", "parentId": "sub", "name": "Component A1", "partNumber": "CMP-1", "revision": "A", "notes": "", "drawingIds": [] },
                    { "id": "comp2", "parentId": "sub", "name": "Component A2", "partNumber": "CMP-2", "revision": "A", "notes": "", "drawingIds": [] }
                ]
            }),
        )
        .await;
    assert_eq!(st, 200);
    assert_eq!(pt_res["result"]["payload"].as_array().unwrap().len(), 4);

    // Admin still sees all 4 parts including `sys`, and `sub` still has parentId == "sys"
    let (st, admin_pt) = admin.call("project.getUnit", json!({ "projectId": pid, "unitKey": "part_tree" })).await;
    assert_eq!(st, 200);
    let admin_parts = admin_pt["result"]["payload"].as_array().unwrap();
    assert_eq!(admin_parts.len(), 4);
    assert_eq!(admin_parts.iter().find(|p| p["id"] == "sub").unwrap()["parentId"], "sys");
}

#[tokio::test]
async fn initial_admin_web_setup_bootstrap_and_lockout() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let base_url = format!("http://{addr}");

    let (mut client, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;

    // Fresh server has no admin and is locked
    let (st, info) = client.call("server.info", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(info["result"]["hasAdmin"], false);
    assert_eq!(info["result"]["serverLocked"], true);

    // First-run bootstrap via admin.setup succeeds, unlocks, and logs in
    let (st, setup_res) = client
        .call(
            "admin.setup",
            json!({
                "username": "rootadmin",
                "displayName": "Root Admin",
                "password": "SetupPassword123!"
            }),
        )
        .await;
    assert_eq!(st, 200);
    assert_eq!(setup_res["result"]["user"]["username"], "rootadmin");
    assert_eq!(setup_res["result"]["user"]["isServerAdmin"], true);
    let token = setup_res["result"]["token"].as_str().unwrap().to_string();
    client.auth_token = Some(token);

    // server.info now reports hasAdmin: true and serverLocked: false
    let (st, info_after) = client.call("server.info", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(info_after["result"]["hasAdmin"], true);
    assert_eq!(info_after["result"]["serverLocked"], false);

    // Subsequent admin.setup calls are rejected with 403
    let (st, dup_res) = client
        .call(
            "admin.setup",
            json!({
                "username": "attacker",
                "password": "OtherPassword123!"
            }),
        )
        .await;
    assert_eq!(st, 403);
    assert!(dup_res["error"].as_str().unwrap().contains("already exists"));

    // Authenticated session works immediately
    let (st, me_res) = client.call("auth.me", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(me_res["result"]["username"], "rootadmin");
}

#[tokio::test]
async fn initial_setup_restore_from_backup_and_lockout() {
    // 1. Server A: create admin, project, and backup
    let dir_a = tempdir().unwrap();
    let cfg_a = load_or_init_config(&dir_a.path().join("config.json"), dir_a.path()).unwrap();
    let (id_key_a, fp_a) = load_or_create_identity_key(dir_a.path()).unwrap();
    let db_a = Db::open(dir_a.path()).unwrap();
    let state_a = Arc::new(ServerState::new(cfg_a, id_key_a, db_a));
    let app_a = build_router(state_a);

    let listener_a = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr_a = listener_a.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener_a, app_a).await.unwrap();
    });
    let base_url_a = format!("http://{addr_a}");

    let (mut client_a, _) = E2eeTestClient::connect(&base_url_a, Some(&fp_a)).await;
    let (st, setup_a) = client_a
        .call(
            "admin.setup",
            json!({ "username": "root", "displayName": "Root", "password": "RootPassword123!" }),
        )
        .await;
    assert_eq!(st, 200);
    client_a.auth_token = Some(setup_a["result"]["token"].as_str().unwrap().to_string());

    let (st, proj_res) = client_a
        .call("project.create", json!({ "name": "Restored Project" }))
        .await;
    assert_eq!(st, 200);
    let _pid = proj_res["result"]["projectId"].as_str().unwrap();

    let (st, bk_res) = client_a.call("admin.backup.create", json!({})).await;
    assert_eq!(st, 200);
    let bk_filename = bk_res["result"]["filename"].as_str().unwrap();
    let bk_bytes = std::fs::read(dir_a.path().join("backups").join(bk_filename)).unwrap();

    // 2. Server B: fresh server with no admin yet
    let dir_b = tempdir().unwrap();
    let cfg_b = load_or_init_config(&dir_b.path().join("config.json"), dir_b.path()).unwrap();
    let (id_key_b, fp_b) = load_or_create_identity_key(dir_b.path()).unwrap();
    let db_b = Db::open(dir_b.path()).unwrap();
    let state_b = Arc::new(ServerState::new(cfg_b, id_key_b, db_b));
    let app_b = build_router(state_b);

    let listener_b = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr_b = listener_b.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener_b, app_b).await.unwrap();
    });
    let base_url_b = format!("http://{addr_b}");

    let (mut client_b, _) = E2eeTestClient::connect(&base_url_b, Some(&fp_b)).await;
    let (st, info_before) = client_b.call("server.info", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(info_before["result"]["hasAdmin"], false);

    // 3. Upload backup in chunks via admin.setup.restoreUpload*
    let (st, init_res) = client_b.call("admin.setup.restoreUploadInit", json!({})).await;
    assert_eq!(st, 200);
    let upload_id = init_res["result"]["uploadId"].as_str().unwrap().to_string();

    for chunk in bk_bytes.chunks(4096) {
        let (st, ch_res) = client_b
            .call(
                "admin.setup.restoreUploadChunk",
                json!({
                    "uploadId": upload_id,
                    "chunkBase64": B64.encode(chunk),
                }),
            )
            .await;
        assert_eq!(st, 200);
        assert!(ch_res["result"]["receivedBytes"].as_u64().unwrap() > 0);
    }

    let (st, fin_res) = client_b
        .call("admin.setup.restoreUploadFinish", json!({ "uploadId": upload_id }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(fin_res["result"]["ok"], true);

    // 4. Subsequent admin.setup & restoreUploadInit calls are rejected with 403
    let (st, _) = client_b
        .call(
            "admin.setup",
            json!({ "username": "attacker", "password": "OtherPassword123!" }),
        )
        .await;
    assert_eq!(st, 403);
    let (st, _) = client_b.call("admin.setup.restoreUploadInit", json!({})).await;
    assert_eq!(st, 403);

    // 5. server.info now reports hasAdmin: true and serverLocked: true
    let (st, info_after) = client_b.call("server.info", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(info_after["result"]["hasAdmin"], true);
    assert_eq!(info_after["result"]["serverLocked"], true);

    // 6. Unlock and login with restored root password, verify Restored Project exists
    let (st, _) = client_b
        .call(
            "admin.unlock",
            json!({ "username": "root", "password": "RootPassword123!" }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, login_b) = client_b
        .call(
            "auth.login",
            json!({ "username": "root", "password": "RootPassword123!" }),
        )
        .await;
    assert_eq!(st, 200);
    client_b.auth_token = Some(login_b["result"]["token"].as_str().unwrap().to_string());

    let (st, plist) = client_b.call("project.list", json!({})).await;
    assert_eq!(st, 200);
    let names: Vec<&str> = plist["result"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Restored Project"));
}


#[tokio::test]
async fn resource_collaboration_annotset_mtd_measurement_e2e() {
    let dir = tempdir().unwrap();
    let cfg = load_or_init_config(&dir.path().join("config.json"), dir.path()).unwrap();
    let (id_key, fp) = load_or_create_identity_key(dir.path()).unwrap();
    let db = Db::open(dir.path()).unwrap();
    let state = Arc::new(ServerState::new(cfg, id_key, db));
    let app = build_router(state);

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let base_url = format!("http://{addr}");

    let (mut admin, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
    let (st, setup) = admin
        .call("admin.setup", json!({ "username": "root", "displayName": "Root", "password": "pw" }))
        .await;
    assert_eq!(st, 200);
    admin.auth_token = Some(setup["result"]["token"].as_str().unwrap().to_string());

    // Create owner (alice), collaborator (bob), access viewer (carol), module admin (dave), and outsider (eve)
    let mut uids = std::collections::HashMap::new();
    for (un, dn) in [
        ("alice", "Alice"),
        ("bob", "Bob"),
        ("carol", "Carol"),
        ("dave", "Dave"),
        ("eve", "Eve"),
    ] {
        let (st, cu) = admin
            .call("admin.createUser", json!({ "username": un, "displayName": dn, "password": "pw", "isServerAdmin": false }))
            .await;
        assert_eq!(st, 200);
        uids.insert(un.to_string(), cu["result"]["userId"].as_str().unwrap().to_string());
    }

    let (st, proj) = admin.call("project.create", json!({ "name": "Collab Demo" })).await;
    assert_eq!(st, 200);
    let pid = proj["result"]["projectId"].as_str().unwrap().to_string();

    // Save part tree & drawing
    let (st, _) = admin
        .call(
            "project.savePartTree",
            json!({
                "projectId": pid,
                "parts": [
                    { "id": "p1", "parentId": null, "name": "Housing", "partNumber": "H-1", "revision": "A", "notes": "", "drawingIds": ["drw-1"] }
                ]
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = admin
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "drawing:drw-1",
                "baseVersion": 0,
                "payload": { "id": "drw-1", "partId": "p1", "version": "A", "filename": "drw-1.pdf", "archivePath": "drawings/drw-1.pdf", "pageCount": 1, "annotsets": [] },
                "summary": "Add drawing"
            }),
        )
        .await;
    assert_eq!(st, 200);

    // Assign Part Maintainer to alice & bob, Part Access to carol, Part Admin to dave
    for (un, role) in [("alice", "maintainer"), ("bob", "maintainer"), ("carol", "access"), ("dave", "admin")] {
        let (st, _) = admin
            .call("project.partGroups.addMember", json!({ "projectId": pid, "partId": "p1", "groupKey": "part", "roleLevel": role, "principalType": "user", "principalId": uids[un] }))
            .await;
        assert_eq!(st, 200);
    }

    let mut clients = std::collections::HashMap::new();
    for un in ["alice", "bob", "carol", "dave", "eve"] {
        let (mut c, _) = E2eeTestClient::connect(&base_url, Some(&fp)).await;
        let (st, l) = c.call("auth.login", json!({ "username": un, "password": "pw" })).await;
        assert_eq!(st, 200);
        c.auth_token = Some(l["result"]["token"].as_str().unwrap().to_string());
        clients.insert(un.to_string(), c);
    }

    // Alice creates Annotset, Metrology, and Measurement on p1
    let alice = clients.get_mut("alice").unwrap();
    let (st, _) = alice
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 0,
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": false }, "dimensions": [], "pointGroups": [] },
                "summary": "Create annotset"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = alice
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-1",
                "baseVersion": 0,
                "payload": { "id": "mtd-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "name": "Plan A", "locked": false, "includedDimensionIds": ["d1"], "entries": { "d1": { "notes": "init" } } },
                "summary": "Create mtd"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = alice
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:meas-1",
                "baseVersion": 0,
                "payload": { "id": "meas-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "type": "fai", "name": "FAI 1", "excludedDimensionIds": ["d2"], "rows": [] },
                "summary": "Create meas"
            }),
        )
        .await;
    assert_eq!(st, 200);

    // Candidate list for as-1 includes bob (Maintainer), carol (Access), and dave (Admin), NOT eve (no access) or alice (Owner)
    let (st, cg) = alice
        .call("project.collab.get", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1" }))
        .await;
    assert_eq!(st, 200);
    let cands = cg["result"]["candidates"].as_array().unwrap();
    let cand_ids: Vec<&str> = cands.iter().map(|c| c["userId"].as_str().unwrap()).collect();
    assert!(cand_ids.contains(&uids["bob"].as_str()));
    assert!(cand_ids.contains(&uids["carol"].as_str()));
    assert!(cand_ids.contains(&uids["dave"].as_str()));
    assert!(!cand_ids.contains(&uids["eve"].as_str()));
    assert!(!cand_ids.contains(&uids["alice"].as_str()));
    let carol_cand = cands.iter().find(|c| c["userId"].as_str() == Some(uids["carol"].as_str())).unwrap();
    assert_eq!(carol_cand["moduleRole"].as_str(), Some("access"));

    // Search candidates RPC: empty query returns empty, substring query returns matching eligible users and respects limit
    let (st, empty_search) = alice
        .call("project.collab.searchCandidates", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1", "query": "", "limit": 8 }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(empty_search["result"]["candidates"].as_array().unwrap().len(), 0);
    assert_eq!(empty_search["result"]["totalMatched"].as_u64(), Some(0));

    let (st, carol_search) = alice
        .call("project.collab.searchCandidates", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1", "query": "car", "limit": 8 }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(carol_search["result"]["totalMatched"].as_u64(), Some(1));
    assert_eq!(carol_search["result"]["candidates"][0]["userId"].as_str(), Some(uids["carol"].as_str()));

    let (st, eve_search) = alice
        .call("project.collab.searchCandidates", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1", "query": "eve", "limit": 8 }))
        .await;
    assert_eq!(st, 200);
    assert_eq!(eve_search["result"]["totalMatched"].as_u64(), Some(0));

    // Eve (no part access) cannot be added as collaborator
    let (st, _) = alice
        .call("project.collab.set", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1", "userId": uids["eve"], "add": true }))
        .await;
    assert_eq!(st, 403);

    // Before adding any collaborators, collab.listMine must NOT list Alice's owned resources,
    // and Bob's project.outline must report "other_owner" for Alice's resources.
    let (st, alice_before) = alice.call("collab.listMine", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(alice_before["result"]["sharedByMe"].as_array().unwrap().len(), 0);
    let bob = clients.get_mut("bob").unwrap();
    let (st, bob_outline) = bob.call("project.outline", json!({ "projectId": pid })).await;
    assert_eq!(st, 200);
    assert_eq!(
        bob_outline["result"]["resourceRoles"]["annotset:as-1"].as_str(),
        Some("other_owner")
    );
    assert_eq!(
        bob_outline["result"]["resourceRoles"]["mtd:mtd-1"].as_str(),
        Some("other_owner")
    );
    let alice = clients.get_mut("alice").unwrap();

    // Alice adds Bob as collaborator on Annotset, Metrology, and Measurement
    for (rk, rid) in [("annotset", "as-1"), ("mtd", "mtd-1"), ("measurement", "meas-1")] {
        let (st, _) = alice
            .call("project.collab.set", json!({ "projectId": pid, "resourceKind": rk, "resourceId": rid, "userId": uids["bob"], "add": true }))
            .await;
        assert_eq!(st, 200);
    }

    // Check collab.listMine for alice (sharedByMe) and bob (sharedWithMe)
    let (st, alice_mine) = alice.call("collab.listMine", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(alice_mine["result"]["sharedByMe"].as_array().unwrap().len(), 3);
    let bob = clients.get_mut("bob").unwrap();
    let (st, bob_mine) = bob.call("collab.listMine", json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(bob_mine["result"]["sharedWithMe"].as_array().unwrap().len(), 3);

    // Bob (Collaborator) can edit Annotset contents, CANNOT lock or delete Annotset
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 1,
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": false }, "dimensions": [{ "id": "d1" }], "pointGroups": [] },
                "summary": "Bob edits annotset contents"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 2,
                "requestedAction": "manageUnitLifecycleAndAcl",
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": true }, "dimensions": [{ "id": "d1" }], "pointGroups": [] },
                "summary": "Bob tries to lock"
            }),
        )
        .await;
    assert_eq!(st, 403);
    let (st, _) = bob
        .call("project.deleteUnit", json!({ "projectId": pid, "unitKey": "annotset:as-1", "baseVersion": 2 }))
        .await;
    assert_eq!(st, 403);

    // Bob can edit Metrology entry contents, CANNOT add/remove dimensions or delete
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-1",
                "baseVersion": 1,
                "payload": { "id": "mtd-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "name": "Plan A", "locked": false, "includedDimensionIds": ["d1"], "entries": { "d1": { "notes": "bob updated" } } },
                "summary": "Bob edits entry"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-1",
                "baseVersion": 2,
                "payload": { "id": "mtd-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "name": "Plan A", "locked": false, "includedDimensionIds": ["d1", "d2"], "entries": { "d1": { "notes": "bob updated" }, "d2": { "notes": "added" } } },
                "summary": "Bob tries to add dimension"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Bob can edit Measurement rows, CANNOT modify scope (excludedDimensionIds)
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:meas-1",
                "baseVersion": 1,
                "payload": { "id": "meas-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "type": "fai", "name": "FAI 1", "excludedDimensionIds": ["d2"], "rows": [{ "id": "r1" }] },
                "summary": "Bob edits measurement rows"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:meas-1",
                "baseVersion": 2,
                "payload": { "id": "meas-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "type": "fai", "name": "FAI 1", "excludedDimensionIds": [], "rows": [{ "id": "r1" }] },
                "summary": "Bob tries to change scope"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Dave (Admin) is unaffected even if added as collaborator: can add dimensions to Metrology
    let dave = clients.get_mut("dave").unwrap();
    let (st, _) = dave
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-1",
                "baseVersion": 2,
                "payload": { "id": "mtd-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "name": "Plan A", "locked": false, "includedDimensionIds": ["d1", "d2"], "entries": { "d1": { "notes": "bob updated" }, "d2": { "notes": "admin added" } } },
                "summary": "Admin adds dimension"
            }),
        )
        .await;
    assert_eq!(st, 200);

    // Carol (Access) added as collaborator temporarily gains content-edit permission on Annotset, Metrology, and Measurement
    let alice = clients.get_mut("alice").unwrap();
    for (rk, rid) in [("annotset", "as-1"), ("mtd", "mtd-1"), ("measurement", "meas-1")] {
        let (st, _) = alice
            .call("project.collab.set", json!({ "projectId": pid, "resourceKind": rk, "resourceId": rid, "userId": uids["carol"], "add": true }))
            .await;
        assert_eq!(st, 200);
    }
    let carol = clients.get_mut("carol").unwrap();
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 2,
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": false }, "dimensions": [{ "id": "d1" }, { "id": "d3" }], "pointGroups": [] },
                "summary": "Carol (Access) collaborates on annotset"
            }),
        )
        .await;
    assert_eq!(st, 200);
    // Carol still CANNOT lock or delete Annotset
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 3,
                "requestedAction": "manageUnitLifecycleAndAcl",
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": true }, "dimensions": [{ "id": "d1" }, { "id": "d3" }], "pointGroups": [] },
                "summary": "Carol tries to lock"
            }),
        )
        .await;
    assert_eq!(st, 403);
    // Carol can edit Metrology entry & Measurement rows, CANNOT add MTD dimensions or change Measurement scope
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "mtd:mtd-1",
                "baseVersion": 3,
                "payload": { "id": "mtd-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "name": "Plan A", "locked": false, "includedDimensionIds": ["d1", "d2"], "entries": { "d1": { "notes": "carol updated" }, "d2": { "notes": "admin added" } } },
                "summary": "Carol edits mtd entry"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:meas-1",
                "baseVersion": 2,
                "payload": { "id": "meas-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "type": "fai", "name": "FAI 1", "excludedDimensionIds": ["d2"], "rows": [{ "id": "r1" }, { "id": "r2" }] },
                "summary": "Carol edits measurement rows"
            }),
        )
        .await;
    assert_eq!(st, 200);
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "measurement:meas-1",
                "baseVersion": 3,
                "payload": { "id": "meas-1", "partId": "p1", "drawingId": "drw-1", "annotsetId": "as-1", "type": "fai", "name": "FAI 1", "excludedDimensionIds": [], "rows": [{ "id": "r1" }, { "id": "r2" }] },
                "summary": "Carol tries to change scope"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Removing Carol as collaborator revokes her edit permission
    let alice = clients.get_mut("alice").unwrap();
    let (st, _) = alice
        .call("project.collab.set", json!({ "projectId": pid, "resourceKind": "annotset", "resourceId": "as-1", "userId": uids["carol"], "add": false }))
        .await;
    assert_eq!(st, 200);
    let carol = clients.get_mut("carol").unwrap();
    let (st, _) = carol
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 3,
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": false }, "dimensions": [], "pointGroups": [] },
                "summary": "Removed carol tries edit"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Removing Bob's Part Access immediately revokes Bob's collaborator write access
    let (st, _) = admin
        .call("project.partGroups.removeMember", json!({ "projectId": pid, "partId": "p1", "groupKey": "part", "principalType": "user", "principalId": uids["bob"] }))
        .await;
    assert_eq!(st, 200);
    let bob = clients.get_mut("bob").unwrap();
    let (st, _) = bob
        .call(
            "project.commitUnit",
            json!({
                "projectId": pid,
                "unitKey": "annotset:as-1",
                "baseVersion": 3,
                "payload": { "drawingId": "drw-1", "annotset": { "id": "as-1", "name": "Rev 1", "locked": false }, "dimensions": [], "pointGroups": [] },
                "summary": "Revoked bob tries edit"
            }),
        )
        .await;
    assert_eq!(st, 403);

    // Drawing Admin (dave) deleting drawing:drw-1 also prunes part_tree.drawingIds and child annotset:as-1
    let dave = clients.get_mut("dave").unwrap();
    let (st, _) = dave
        .call("project.deleteUnit", json!({ "projectId": pid, "unitKey": "drawing:drw-1", "baseVersion": 1 }))
        .await;
    assert_eq!(st, 200);
    let (st, after_del_outline) = dave.call("project.outline", json!({ "projectId": pid })).await;
    assert_eq!(st, 200);
    let unit_keys: Vec<&str> = after_del_outline["result"]["units"]
        .as_array()
        .unwrap()
        .iter()
        .map(|u| u["unitKey"].as_str().unwrap())
        .collect();
    assert!(!unit_keys.contains(&"drawing:drw-1"));
    assert!(!unit_keys.contains(&"annotset:as-1"));
    let (st, pt_res) = dave
        .call("project.getUnit", json!({ "projectId": pid, "unitKey": "part_tree" }))
        .await;
    assert_eq!(st, 200);
    let drawing_ids = pt_res["result"]["payload"][0]["drawingIds"].as_array().unwrap();
    assert!(!drawing_ids.iter().any(|v| v.as_str() == Some("drw-1")));
}
