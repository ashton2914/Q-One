use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncUnitKind {
    PartTree,
    Drawing(String),
    Annotset(String),
    Mtd(String),
    Measurement(String),
    Simulation(String),
    Asset(String),
}

impl SyncUnitKind {
    pub fn unit_key(&self) -> String {
        match self {
            Self::PartTree => "part_tree".to_string(),
            Self::Drawing(id) => format!("drawing:{id}"),
            Self::Annotset(id) => format!("annotset:{id}"),
            Self::Mtd(id) => format!("mtd:{id}"),
            Self::Measurement(id) => format!("measurement:{id}"),
            Self::Simulation(id) => format!("simulation:{id}"),
            Self::Asset(id) => format!("asset:{id}"),
        }
    }

    pub fn parse(key: &str) -> Option<Self> {
        if key == "part_tree" {
            return Some(Self::PartTree);
        }
        let (prefix, id) = key.split_once(':')?;
        if id.trim().is_empty() {
            return None;
        }
        match prefix {
            "drawing" => Some(Self::Drawing(id.to_string())),
            "annotset" => Some(Self::Annotset(id.to_string())),
            "mtd" => Some(Self::Mtd(id.to_string())),
            "measurement" => Some(Self::Measurement(id.to_string())),
            "simulation" => Some(Self::Simulation(id.to_string())),
            "asset" => Some(Self::Asset(id.to_string())),
            _ => None,
        }
    }

    pub fn resource_kind(&self) -> &'static str {
        match self {
            Self::PartTree => "part_tree",
            Self::Drawing(_) => "drawing",
            Self::Annotset(_) => "annotset",
            Self::Mtd(_) => "mtd",
            Self::Measurement(_) => "measurement",
            Self::Simulation(_) => "simulation",
            Self::Asset(_) => "asset",
        }
    }

    pub fn resource_id(&self) -> Option<&str> {
        match self {
            Self::PartTree => None,
            Self::Drawing(id)
            | Self::Annotset(id)
            | Self::Mtd(id)
            | Self::Measurement(id)
            | Self::Simulation(id)
            | Self::Asset(id) => Some(id.as_str()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictPayload {
    pub unit_key: String,
    pub current_version: u64,
    pub updated_by: Option<String>,
    pub updated_at: Option<String>,
    pub latest_snapshot: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub id: String,
    pub project_id: String,
    pub timestamp: String,
    pub actor_user_id: String,
    pub actor_username: String,
    pub resource_kind: String,
    pub resource_id: String,
    pub resource_name: String,
    pub action: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WsClientEvent {
    Authenticate { token: String },
    SubscribeProject { project_id: String },
    PresenceUpdate { project_id: String, active_unit_key: Option<String> },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WsServerEvent {
    UnitUpdated {
        project_id: String,
        unit_key: String,
        new_version: u64,
        unit_data: serde_json::Value,
        actor: String,
    },
    Presence {
        project_id: String,
        user_id: String,
        username: String,
        active_unit_key: Option<String>,
    },
    AclUpdated {
        project_id: String,
        resource_kind: String,
        resource_id: String,
    },
    ProjectMetaUpdated {
        project_id: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_unit_kind_round_trips() {
        for kind in [
            SyncUnitKind::PartTree,
            SyncUnitKind::Drawing("d1".to_string()),
            SyncUnitKind::Annotset("a1".to_string()),
            SyncUnitKind::Mtd("m1".to_string()),
            SyncUnitKind::Measurement("meas1".to_string()),
            SyncUnitKind::Simulation("sim1".to_string()),
            SyncUnitKind::Asset("ast1".to_string()),
        ] {
            let key = kind.unit_key();
            assert_eq!(SyncUnitKind::parse(&key), Some(kind));
        }
        assert_eq!(SyncUnitKind::parse("unknown:1"), None);
        assert_eq!(SyncUnitKind::parse("annotset:"), None);
    }
}
