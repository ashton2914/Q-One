use crate::mcp::tools::{execute_tool, execute_tool_multi, list_tool_definitions, ToolExecutionOutcome};
use crate::mcp::validation::McpCreatedAnnotsetPayload;
use crate::mcp::McpWindowProjectEntry;
use crate::project::ProjectData;
use serde_json::{json, Value};
use std::collections::HashMap;

pub const MCP_PROTOCOL_VERSION: &str = "2025-03-26";

pub const MCP_SERVER_INSTRUCTIONS: &str = "\
Q-One Built-in MCP Server (Read + Immutable Append-Only Annotset Creation).

Data Model:
- An open Q-One project contains BOM Parts, Drawings (PDFs with pageCount), and per-drawing Annotsets (annotation sets).
- Each Annotset owns isolated Dimensions (6 kinds: 'linear', 'gdt', 'requirement', 'note', 'point', 'datum'), optional PointGroups, per-page Grid configurations (pageGrids), and Discussion threads (discussions).

Recommended Workflow:
1. When multiple Q-One project windows may be open, call 'list_open_projects' first to obtain 'projectId' (or 'windowLabel'), and pass 'projectId' to subsequent tools. If only one project is open, 'projectId' is optional.
2. Call 'get_project_overview' to inspect the target project and obtain valid drawingId and pageCount values.
3. Call 'get_drawing_pdf' to export the original PDF file (or base64) for local analysis, or 'render_drawing_page' to view a drawing page as a PNG image (when annotsetId/annotsetName is provided, overlays markers/balloons and page Grid lines/zone labels, and returns page annotations with grid zones, pageGrid, and annotset discussions).
4. Call 'list_annotsets', 'get_annotset', or 'search_annotsets' to inspect existing annotsets, annotations, pageGrids, and discussions.
5. Call 'compare_annotsets' to diff any two Annotsets (same drawing or cross-drawing) and obtain same/modified/added/removed rows.
6. Call 'create_annotset' to create a brand-new Annotset (with optional discussions), or 'add_annotset_discussions' to clone an existing Annotset into a new 'AI Generate - ' copy with new Discussions (e.g. compliance findings).

Strict Immutability Rules:
- You CANNOT modify, rename, append to, or delete ANY existing annotset (locked or unlocked, user-created or previously AI-created), nor change the drawing's Selected annotset.
- Any write ('create_annotset' or 'add_annotset_discussions') always creates a brand-new Annotset automatically prefixed with 'AI Generate - ' and deduplicated if needed.
- Required fields per kind: 'linear' requires nominal; 'gdt' requires gdt.{symbol, tolerance}; 'requirement' and 'note' require notes; 'point' requires point.{x|y|z}; all kinds except 'datum' require page (1..=pageCount).
- Cross-references: Assign local 'tempId' values to 'point' and 'note' dimensions to link them via linkedPointRefs, linkedPointSets, linkedNoteRefs, and pointGroups.";

pub enum JsonRpcOutcome {
    Response(Value),
    AcceptedNotification,
}

fn jsonrpc_result(id: Value, result: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn jsonrpc_error(id: Value, code: i64, message: impl Into<String>) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message.into()
        }
    })
}

fn handle_jsonrpc_message_with<T, F>(
    raw_body: &[u8],
    run_tool: F,
) -> (JsonRpcOutcome, Option<T>)
where
    F: FnOnce(&str, Value) -> (ToolExecutionOutcome, Option<T>),
{
    let value: Value = match serde_json::from_slice(raw_body) {
        Ok(v) => v,
        Err(e) => {
            return (
                JsonRpcOutcome::Response(jsonrpc_error(
                    Value::Null,
                    -32700,
                    format!("Parse error: {e}"),
                )),
                None,
            );
        }
    };

    let Some(obj) = value.as_object() else {
        return (
            JsonRpcOutcome::Response(jsonrpc_error(
                Value::Null,
                -32600,
                "Invalid Request: expected JSON object",
            )),
            None,
        );
    };

    let id_opt = obj.get("id").cloned();
    let Some(method) = obj.get("method").and_then(|m| m.as_str()) else {
        return (
            JsonRpcOutcome::Response(jsonrpc_error(
                id_opt.unwrap_or(Value::Null),
                -32600,
                "Invalid Request: missing 'method'",
            )),
            None,
        );
    };

    // Notifications (no id, or notifications/* methods) return 202 Accepted
    if id_opt.is_none() || method.starts_with("notifications/") {
        return (JsonRpcOutcome::AcceptedNotification, None);
    }

    let id = id_opt.unwrap_or(Value::Null);
    let params = obj
        .get("params")
        .cloned()
        .unwrap_or_else(|| Value::Object(serde_json::Map::new()));

    match method {
        "initialize" => {
            let requested_version = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or(MCP_PROTOCOL_VERSION);
            let negotiated = match requested_version {
                "2025-03-26" | "2025-06-18" | "2024-11-05" => requested_version,
                _ => MCP_PROTOCOL_VERSION,
            };
            (
                JsonRpcOutcome::Response(jsonrpc_result(
                    id,
                    json!({
                        "protocolVersion": negotiated,
                        "capabilities": {
                            "tools": {
                                "listChanged": false
                            }
                        },
                        "serverInfo": {
                            "name": "q-one-mcp",
                            "version": env!("CARGO_PKG_VERSION")
                        },
                        "instructions": MCP_SERVER_INSTRUCTIONS
                    }),
                )),
                None,
            )
        }
        "ping" => (JsonRpcOutcome::Response(jsonrpc_result(id, json!({}))), None),
        "tools/list" => (
            JsonRpcOutcome::Response(jsonrpc_result(
                id,
                json!({ "tools": list_tool_definitions() }),
            )),
            None,
        ),
        "tools/call" => {
            let Some(tool_name) = params.get("name").and_then(|n| n.as_str()) else {
                return (
                    JsonRpcOutcome::Response(jsonrpc_error(
                        id,
                        -32602,
                        "Invalid params: missing tool 'name'",
                    )),
                    None,
                );
            };
            let arguments = params
                .get("arguments")
                .cloned()
                .unwrap_or_else(|| json!({}));
            let (outcome, extra) = run_tool(tool_name, arguments);
            let result = json!({
                "content": [
                    {
                        "type": "text",
                        "text": outcome.text
                    }
                ],
                "isError": outcome.is_error
            });
            (JsonRpcOutcome::Response(jsonrpc_result(id, result)), extra)
        }
        other => (
            JsonRpcOutcome::Response(jsonrpc_error(
                id,
                -32601,
                format!("Method not found: '{other}'"),
            )),
            None,
        ),
    }
}

pub fn handle_jsonrpc_message(
    project: &mut Option<ProjectData>,
    raw_body: &[u8],
) -> (JsonRpcOutcome, Option<McpCreatedAnnotsetPayload>) {
    handle_jsonrpc_message_with(raw_body, |tool_name, arguments| {
        let outcome = execute_tool(project, tool_name, arguments);
        let created = outcome.created_annotset.clone();
        (outcome, created)
    })
}

pub fn handle_jsonrpc_message_multi(
    projects: &mut HashMap<String, McpWindowProjectEntry>,
    raw_body: &[u8],
) -> (JsonRpcOutcome, Option<(String, McpCreatedAnnotsetPayload)>) {
    handle_jsonrpc_message_with(raw_body, |tool_name, arguments| {
        execute_tool_multi(projects, tool_name, arguments)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn initialize_returns_protocol_version_capabilities_and_instructions() {
        let mut proj = None;
        let req = serde_json::to_vec(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-03-26",
                "capabilities": {},
                "clientInfo": { "name": "test", "version": "0.1" }
            }
        }))
        .unwrap();

        let (outcome, created) = handle_jsonrpc_message(&mut proj, &req);
        assert!(created.is_none());
        let JsonRpcOutcome::Response(resp) = outcome else {
            panic!("expected JSON-RPC response");
        };
        assert_eq!(resp["id"], 1);
        assert_eq!(resp["result"]["protocolVersion"], MCP_PROTOCOL_VERSION);
        assert_eq!(resp["result"]["serverInfo"]["name"], "q-one-mcp");
        assert!(resp["result"]["instructions"]
            .as_str()
            .unwrap()
            .contains("AI Generate - "));
    }

    #[test]
    fn notifications_return_accepted_and_ping_returns_empty_object() {
        let mut proj = None;
        let notif = serde_json::to_vec(&json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized"
        }))
        .unwrap();
        let (outcome, _) = handle_jsonrpc_message(&mut proj, &notif);
        assert!(matches!(outcome, JsonRpcOutcome::AcceptedNotification));

        let ping = serde_json::to_vec(&json!({
            "jsonrpc": "2.0",
            "id": "p1",
            "method": "ping"
        }))
        .unwrap();
        let (outcome, _) = handle_jsonrpc_message(&mut proj, &ping);
        let JsonRpcOutcome::Response(resp) = outcome else {
            panic!("expected response");
        };
        assert_eq!(resp["id"], "p1");
        assert_eq!(resp["result"], json!({}));
    }

    #[test]
    fn malformed_json_returns_parse_error_minus_32700() {
        let mut proj = None;
        let (outcome, _) = handle_jsonrpc_message(&mut proj, b"{not valid json");
        let JsonRpcOutcome::Response(resp) = outcome else {
            panic!("expected error response");
        };
        assert_eq!(resp["error"]["code"], -32700);
    }
}
