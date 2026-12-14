use crate::auth::AuthenticatedUser;
use crate::db::Db;
use crate::keychain::{smk_decrypt, KeychainState, UserProfile};
use chrono::Utc;
use qone_core::model::Part;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RolePreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub is_builtin: bool,
    pub can_manage_parts: bool,
    pub can_manage_drawings: bool,
    pub can_manage_annotsets: bool,
    pub can_manage_metrology: bool,
    pub can_manage_measurements: bool,
    pub can_edit_contents: bool,
    pub can_view: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EffectivePartCaps {
    pub can_manage_parts: bool,
    pub can_manage_drawings: bool,
    pub can_manage_annotsets: bool,
    pub can_manage_metrology: bool,
    pub can_manage_measurements: bool,
    pub can_edit_contents: bool,
    pub can_view: bool,
}

impl EffectivePartCaps {
    pub fn all() -> Self {
        Self {
            can_manage_parts: true,
            can_manage_drawings: true,
            can_manage_annotsets: true,
            can_manage_metrology: true,
            can_manage_measurements: true,
            can_edit_contents: true,
            can_view: true,
        }
    }

    pub fn merge_role(&mut self, role: &RolePreset) {
        self.can_manage_parts |= role.can_manage_parts;
        self.can_manage_drawings |= role.can_manage_drawings;
        self.can_manage_annotsets |= role.can_manage_annotsets;
        self.can_manage_metrology |= role.can_manage_metrology;
        self.can_manage_measurements |= role.can_manage_measurements;
        self.can_edit_contents |= role.can_edit_contents;
        self.can_view |= role.can_view;
    }

    pub fn merge_caps(&mut self, other: &Self) {
        self.can_manage_parts |= other.can_manage_parts;
        self.can_manage_drawings |= other.can_manage_drawings;
        self.can_manage_annotsets |= other.can_manage_annotsets;
        self.can_manage_metrology |= other.can_manage_metrology;
        self.can_manage_measurements |= other.can_manage_measurements;
        self.can_edit_contents |= other.can_edit_contents;
        self.can_view |= other.can_view;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMemberEntry {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub role_id: String,
    pub role_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub members: Vec<TeamMemberEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartAclEntry {
    pub id: String,
    pub project_id: String,
    pub part_id: String,
    pub principal_type: String,
    pub principal_id: String,
    pub principal_label: String,
    pub role_id: Option<String>,
    pub role_name: Option<String>,
    pub scope: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RolePresetInput {
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub can_manage_parts: bool,
    #[serde(default)]
    pub can_manage_drawings: bool,
    #[serde(default)]
    pub can_manage_annotsets: bool,
    #[serde(default)]
    pub can_manage_metrology: bool,
    #[serde(default)]
    pub can_manage_measurements: bool,
    #[serde(default)]
    pub can_edit_contents: bool,
    #[serde(default = "default_true")]
    pub can_view: bool,
}

fn default_true() -> bool {
    true
}

pub fn list_role_presets(db: &Db) -> Result<Vec<RolePreset>, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, name, description, is_builtin, can_manage_parts, can_manage_drawings,
                    can_manage_annotsets, can_manage_metrology, can_manage_measurements,
                    can_edit_contents, can_view
             FROM role_presets
             ORDER BY is_builtin DESC, name ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(RolePreset {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                is_builtin: r.get::<_, i64>(3)? != 0,
                can_manage_parts: r.get::<_, i64>(4)? != 0,
                can_manage_drawings: r.get::<_, i64>(5)? != 0,
                can_manage_annotsets: r.get::<_, i64>(6)? != 0,
                can_manage_metrology: r.get::<_, i64>(7)? != 0,
                can_manage_measurements: r.get::<_, i64>(8)? != 0,
                can_edit_contents: r.get::<_, i64>(9)? != 0,
                can_view: r.get::<_, i64>(10)? != 0,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn upsert_role_preset(db: &Db, input: RolePresetInput) -> Result<RolePreset, String> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err("Role name cannot be empty.".to_string());
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let role_id = input
        .id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(|| format!("role_{}", &Uuid::new_v4().simple().to_string()[..12]));

    let existing_builtin: Option<i64> = conn
        .query_row(
            "SELECT is_builtin FROM role_presets WHERE id = ?1",
            params![role_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;

    let is_builtin = existing_builtin.unwrap_or(0) != 0;
    if is_builtin {
        return Err("Built-in role presets cannot be modified.".to_string());
    }

    conn.execute(
        "INSERT INTO role_presets (id, name, description, is_builtin, can_manage_parts, can_manage_drawings, can_manage_annotsets, can_manage_metrology, can_manage_measurements, can_edit_contents, can_view)
         VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           can_manage_parts = excluded.can_manage_parts,
           can_manage_drawings = excluded.can_manage_drawings,
           can_manage_annotsets = excluded.can_manage_annotsets,
           can_manage_metrology = excluded.can_manage_metrology,
           can_manage_measurements = excluded.can_manage_measurements,
           can_edit_contents = excluded.can_edit_contents,
           can_view = excluded.can_view",
        params![
            role_id,
            name,
            input.description.trim(),
            input.can_manage_parts as i64,
            input.can_manage_drawings as i64,
            input.can_manage_annotsets as i64,
            input.can_manage_metrology as i64,
            input.can_manage_measurements as i64,
            input.can_edit_contents as i64,
            input.can_view as i64,
        ],
    )
    .map_err(|e| format!("Failed to save role preset: {e}"))?;

    Ok(RolePreset {
        id: role_id,
        name: name.to_string(),
        description: input.description.trim().to_string(),
        is_builtin: false,
        can_manage_parts: input.can_manage_parts,
        can_manage_drawings: input.can_manage_drawings,
        can_manage_annotsets: input.can_manage_annotsets,
        can_manage_metrology: input.can_manage_metrology,
        can_manage_measurements: input.can_manage_measurements,
        can_edit_contents: input.can_edit_contents,
        can_view: input.can_view,
    })
}

pub fn delete_role_preset(db: &Db, role_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let is_builtin: Option<i64> = conn
        .query_row(
            "SELECT is_builtin FROM role_presets WHERE id = ?1",
            params![role_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    match is_builtin {
        None => return Err("Role preset not found.".to_string()),
        Some(1) => return Err("Built-in role presets cannot be deleted.".to_string()),
        _ => {}
    }
    let in_teams: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM team_members WHERE role_id = ?1",
            params![role_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let in_acls: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM part_acls WHERE role_id = ?1",
            params![role_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    if in_teams > 0 || in_acls > 0 {
        return Err("Role preset is still assigned to team members or part ACLs.".to_string());
    }
    conn.execute("DELETE FROM role_presets WHERE id = ?1", params![role_id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_teams(db: &Db, keychain: &KeychainState) -> Result<Vec<TeamSummary>, String> {
    let smk = keychain.get_smk().ok();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut t_stmt = conn
        .prepare("SELECT id, name, description, created_at FROM teams ORDER BY name ASC")
        .map_err(|e| e.to_string())?;
    let team_rows = t_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut m_stmt = conn
        .prepare(
            "SELECT tm.team_id, tm.user_id, u.username, u.encrypted_profile, tm.role_id, rp.name
             FROM team_members tm
             JOIN users u ON u.id = tm.user_id
             JOIN role_presets rp ON rp.id = tm.role_id
             ORDER BY u.username ASC",
        )
        .map_err(|e| e.to_string())?;
    let member_rows = m_stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<Vec<u8>>>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut members_by_team: HashMap<String, Vec<TeamMemberEntry>> = HashMap::new();
    for (team_id, user_id, username, enc_profile, role_id, role_name) in member_rows {
        let display_name = match (smk.as_ref(), enc_profile) {
            (Some(key), Some(blob)) => smk_decrypt(key, &blob)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<UserProfile>(&bytes).ok())
                .map(|p| p.display_name)
                .unwrap_or_else(|| username.clone()),
            _ => username.clone(),
        };
        members_by_team
            .entry(team_id)
            .or_default()
            .push(TeamMemberEntry {
                user_id,
                username,
                display_name,
                role_id,
                role_name,
            });
    }

    Ok(team_rows
        .into_iter()
        .map(|(id, name, description, created_at)| {
            let members = members_by_team.remove(&id).unwrap_or_default();
            TeamSummary {
                id,
                name,
                description,
                created_at,
                members,
            }
        })
        .collect())
}

pub fn create_team(db: &Db, name: &str, description: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Team name cannot be empty.".to_string());
    }
    let id = format!("team_{}", &Uuid::new_v4().simple().to_string()[..12]);
    let now = Utc::now().to_rfc3339();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO teams (id, name, description, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, trimmed, description.trim(), now],
    )
    .map_err(|e| format!("Failed to create team: {e}"))?;
    Ok(id)
}

pub fn update_team(db: &Db, team_id: &str, name: &str, description: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Team name cannot be empty.".to_string());
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let updated = conn
        .execute(
            "UPDATE teams SET name = ?1, description = ?2 WHERE id = ?3",
            params![trimmed, description.trim(), team_id],
        )
        .map_err(|e| format!("Failed to update team: {e}"))?;
    if updated == 0 {
        return Err("Team not found.".to_string());
    }
    Ok(())
}

pub fn delete_team(db: &Db, team_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "DELETE FROM part_acls WHERE principal_type = 'team' AND principal_id = ?1",
        params![team_id],
    )
    .map_err(|e| e.to_string())?;
    let deleted = conn
        .execute("DELETE FROM teams WHERE id = ?1", params![team_id])
        .map_err(|e| e.to_string())?;
    if deleted == 0 {
        return Err("Team not found.".to_string());
    }
    Ok(())
}

pub fn set_team_member(
    db: &Db,
    team_id: &str,
    user_id: &str,
    role_id: &str,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let role_exists: bool = conn
        .query_row(
            "SELECT 1 FROM role_presets WHERE id = ?1",
            params![role_id],
            |_| Ok(true),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(false);
    if !role_exists {
        return Err("Role preset not found.".to_string());
    }
    conn.execute(
        "INSERT INTO team_members (team_id, user_id, role_id)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(team_id, user_id) DO UPDATE SET role_id = excluded.role_id",
        params![team_id, user_id, role_id],
    )
    .map_err(|e| format!("Failed to assign team member: {e}"))?;
    Ok(())
}

pub fn remove_team_member(db: &Db, team_id: &str, user_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "DELETE FROM team_members WHERE team_id = ?1 AND user_id = ?2",
        params![team_id, user_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_part_acls(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
) -> Result<Vec<PartAclEntry>, String> {
    let smk = keychain.get_smk().ok();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT a.id, a.project_id, a.part_id, a.principal_type, a.principal_id, a.role_id, a.scope,
                    rp.name,
                    t.name,
                    u.username,
                    u.encrypted_profile
             FROM part_acls a
             LEFT JOIN role_presets rp ON rp.id = a.role_id
             LEFT JOIN teams t ON (a.principal_type = 'team' AND t.id = a.principal_id)
             LEFT JOIN users u ON (a.principal_type = 'user' AND u.id = a.principal_id)
             WHERE a.project_id = ?1
             ORDER BY a.part_id ASC, a.principal_type ASC",
        )
        .map_err(|e| e.to_string())?;

    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<String>>(7)?,
                r.get::<_, Option<String>>(8)?,
                r.get::<_, Option<String>>(9)?,
                r.get::<_, Option<Vec<u8>>>(10)?,
            ))
        })
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for row in rows {
        let (
            id,
            pid,
            part_id,
            principal_type,
            principal_id,
            role_id,
            scope,
            role_name,
            team_name,
            username,
            enc_profile,
        ) = row.map_err(|e| e.to_string())?;
        let principal_label = if principal_type == "team" {
            team_name.unwrap_or_else(|| principal_id.clone())
        } else {
            let uname = username.unwrap_or_else(|| principal_id.clone());
            match (smk.as_ref(), enc_profile) {
                (Some(key), Some(blob)) => smk_decrypt(key, &blob)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<UserProfile>(&bytes).ok())
                    .map(|p| format!("{} (@{uname})", p.display_name))
                    .unwrap_or_else(|| format!("@{uname}")),
                _ => format!("@{uname}"),
            }
        };
        out.push(PartAclEntry {
            id,
            project_id: pid,
            part_id,
            principal_type,
            principal_id,
            principal_label,
            role_id,
            role_name,
            scope,
        });
    }
    Ok(out)
}

pub fn set_part_acl(
    db: &Db,
    project_id: &str,
    part_id: &str,
    principal_type: &str,
    principal_id: &str,
    role_id: Option<&str>,
    scope: &str,
) -> Result<(), String> {
    if !matches!(principal_type, "user" | "team") {
        return Err("principalType must be 'user' or 'team'.".to_string());
    }
    if !matches!(scope, "self" | "subtree") {
        return Err("scope must be 'self' or 'subtree'.".to_string());
    }
    if principal_type == "user" && role_id.is_none() {
        return Err("roleId is required when assigning a user to a part.".to_string());
    }
    let id = Uuid::new_v4().to_string();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "INSERT INTO part_acls (id, project_id, part_id, principal_type, principal_id, role_id, scope)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(project_id, part_id, principal_type, principal_id) DO UPDATE SET
           role_id = excluded.role_id,
           scope = excluded.scope",
        params![id, project_id, part_id, principal_type, principal_id, role_id, scope],
    )
    .map_err(|e| format!("Failed to save part ACL: {e}"))?;
    Ok(())
}

pub fn remove_part_acl(db: &Db, project_id: &str, acl_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "DELETE FROM part_acls WHERE project_id = ?1 AND id = ?2",
        params![project_id, acl_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn collect_descendants(part_id: &str, children_map: &HashMap<&str, Vec<&str>>) -> Vec<String> {
    let mut out = Vec::new();
    let mut queue = VecDeque::new();
    let mut visited = HashSet::new();
    queue.push_back(part_id);
    while let Some(cur) = queue.pop_front() {
        if !visited.insert(cur) {
            continue;
        }
        out.push(cur.to_string());
        if let Some(children) = children_map.get(cur) {
            for ch in children {
                queue.push_back(*ch);
            }
        }
    }
    out
}

pub fn project_has_part_acls(db: &Db, project_id: &str) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM part_acls WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(count > 0)
}

pub fn resolve_project_part_caps(
    db: &Db,
    project_id: &str,
    user: &AuthenticatedUser,
    all_parts: &[Part],
) -> Result<HashMap<String, EffectivePartCaps>, String> {
    if user.is_server_admin {
        return Ok(all_parts
            .iter()
            .map(|p| (p.id.clone(), EffectivePartCaps::all()))
            .collect());
    }

    let (is_project_member, is_project_admin, legacy_drawing_parts, has_part_acls) = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let pm: Option<i64> = conn
            .query_row(
                "SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2",
                params![project_id, user.user_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let mut d_stmt = conn
            .prepare("SELECT part_id FROM part_drawing_admins WHERE project_id = ?1 AND user_id = ?2")
            .map_err(|e| e.to_string())?;
        let d_parts = d_stmt
            .query_map(params![project_id, user.user_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .collect::<Result<HashSet<String>, _>>()
            .map_err(|e| e.to_string())?;
        let acl_cnt: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM part_acls WHERE project_id = ?1",
                params![project_id],
                |r| r.get(0),
            )
            .map_err(|e| e.to_string())?;
        (pm.is_some(), pm == Some(1), d_parts, acl_cnt > 0)
    };

    if is_project_admin {
        return Ok(all_parts
            .iter()
            .map(|p| (p.id.clone(), EffectivePartCaps::all()))
            .collect());
    }

    let roles: HashMap<String, RolePreset> = list_role_presets(db)?
        .into_iter()
        .map(|r| (r.id.clone(), r))
        .collect();

    let (user_team_roles, raw_acls) = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut tm_stmt = conn
            .prepare("SELECT team_id, role_id FROM team_members WHERE user_id = ?1")
            .map_err(|e| e.to_string())?;
        let team_map = tm_stmt
            .query_map(params![user.user_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<HashMap<String, String>, _>>()
            .map_err(|e| e.to_string())?;

        let mut acl_stmt = conn
            .prepare(
                "SELECT part_id, principal_type, principal_id, role_id, scope
                 FROM part_acls WHERE project_id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let acls = acl_stmt
            .query_map(params![project_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<String>>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        (team_map, acls)
    };

    if !has_part_acls && is_project_member {
        // Legacy project with no part_acls: preserve Phase 1-4 member behavior
        let mut map = HashMap::new();
        for p in all_parts {
            let mut caps = EffectivePartCaps {
                can_view: true,
                can_edit_contents: true,
                ..Default::default()
            };
            if legacy_drawing_parts.contains(&p.id) {
                caps.can_manage_drawings = true;
            }
            map.insert(p.id.clone(), caps);
        }
        return Ok(map);
    }

    let mut children_map: HashMap<&str, Vec<&str>> = HashMap::new();
    for p in all_parts {
        if let Some(ref pid) = p.parent_id {
            children_map.entry(pid.as_str()).or_default().push(p.id.as_str());
        }
    }

    let mut result: HashMap<String, EffectivePartCaps> = HashMap::new();
    for (part_id, principal_type, principal_id, acl_role_id, scope) in raw_acls {
        let matched_role_id: Option<&str> = if principal_type == "user" && principal_id == user.user_id {
            acl_role_id.as_deref()
        } else if principal_type == "team" {
            // Option A: inherit member's role in the team, or use acl_role_id if explicitly overridden
            if let Some(team_role) = user_team_roles.get(&principal_id) {
                Some(acl_role_id.as_deref().unwrap_or(team_role.as_str()))
            } else {
                None
            }
        } else {
            None
        };

        let Some(rid) = matched_role_id else {
            continue;
        };
        let Some(role) = roles.get(rid) else {
            continue;
        };

        let target_parts = if scope == "subtree" {
            collect_descendants(&part_id, &children_map)
        } else {
            vec![part_id]
        };

        for target_pid in target_parts {
            result.entry(target_pid).or_default().merge_role(role);
        }
    }

    Ok(result)
}

pub fn filter_parts_rooted_subtree(
    all_parts: &[Part],
    caps: &HashMap<String, EffectivePartCaps>,
) -> Vec<Part> {
    let visible_ids: HashSet<&str> = caps
        .iter()
        .filter(|(_, c)| c.can_view)
        .map(|(id, _)| id.as_str())
        .collect();

    all_parts
        .iter()
        .filter(|p| visible_ids.contains(p.id.as_str()))
        .map(|p| {
            let mut cloned = p.clone();
            if let Some(ref pid) = cloned.parent_id {
                if !visible_ids.contains(pid.as_str()) {
                    cloned.parent_id = None;
                }
            }
            cloned
        })
        .collect()
}

pub fn user_has_any_part_access(db: &Db, project_id: &str, user_id: &str) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let direct: bool = conn
        .query_row(
            "SELECT 1 FROM part_acls WHERE project_id = ?1 AND principal_type = 'user' AND principal_id = ?2 LIMIT 1",
            params![project_id, user_id],
            |_| Ok(true),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(false);
    if direct {
        return Ok(true);
    }
    let via_team: bool = conn
        .query_row(
            "SELECT 1
             FROM part_acls a
             JOIN team_members tm ON tm.team_id = a.principal_id
             WHERE a.project_id = ?1 AND a.principal_type = 'team' AND tm.user_id = ?2
             LIMIT 1",
            params![project_id, user_id],
            |_| Ok(true),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or(false);
    Ok(via_team)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::{create_user, AuthenticatedUser};
    use crate::keychain::{create_admin, KeychainState};

    fn mk_part(id: &str, name: &str, parent_id: Option<&str>) -> Part {
        Part {
            id: id.to_string(),
            part_number: id.to_string(),
            name: name.to_string(),
            revision: "A".to_string(),
            notes: String::new(),
            parent_id: parent_id.map(ToOwned::to_owned),
            drawing_ids: Vec::new(),
            latest_drawing_id: None,
            created_by: None,
            created_at: None,
            updated_by: None,
            updated_at: None,
        }
    }

    #[test]
    fn three_tier_supply_chain_team_inheritance_and_rooted_subtree() {
        let db = Db::open_in_memory().unwrap();
        let kc = KeychainState::default();
        create_admin(&db, &kc, "root", "Root", "pw").unwrap();

        let u_draw = create_user(&db, &kc, "v_draw", "Vendor Drawing", None, "pw", true).unwrap();
        let u_view = create_user(&db, &kc, "v_view", "Vendor Viewer", None, "pw", true).unwrap();
        let u_part = create_user(&db, &kc, "v_part", "Sub Part Admin", None, "pw", true).unwrap();

        let team_id = create_team(&db, "Vendor A", "Sub-assembly supplier").unwrap();
        set_team_member(&db, &team_id, &u_draw, "role_drawing_admin").unwrap();
        set_team_member(&db, &team_id, &u_view, "role_viewer").unwrap();

        {
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO projects (id, name, created_at, updated_at, created_by) VALUES ('p1', 'Proj', '2026-01-01', '2026-01-01', 'root')",
                [],
            )
            .unwrap();
        }

        let parts = vec![
            mk_part("sys", "System Assembly", None),
            mk_part("sub", "Sub-Assembly A", Some("sys")),
            mk_part("comp", "Component A1", Some("sub")),
        ];

        // Assign Vendor A team to `sub` (subtree), and u_part as Part Admin on `comp` (self)
        set_part_acl(&db, "p1", "sub", "team", &team_id, None, "subtree").unwrap();
        set_part_acl(&db, "p1", "comp", "user", &u_part, Some("role_part_admin"), "self").unwrap();

        let draw_user = AuthenticatedUser {
            user_id: u_draw,
            username: "v_draw".into(),
            display_name: "Vendor Drawing".into(),
            is_server_admin: false,
            must_change_password: false,
        };
        let draw_caps = resolve_project_part_caps(&db, "p1", &draw_user, &parts).unwrap();
        assert!(!draw_caps.contains_key("sys"));
        assert!(draw_caps["sub"].can_view && draw_caps["sub"].can_manage_drawings);
        assert!(draw_caps["comp"].can_view && draw_caps["comp"].can_manage_drawings);
        assert!(!draw_caps["sub"].can_manage_parts);

        let visible_for_draw = filter_parts_rooted_subtree(&parts, &draw_caps);
        assert_eq!(visible_for_draw.len(), 2);
        let sub_node = visible_for_draw.iter().find(|p| p.id == "sub").unwrap();
        assert_eq!(sub_node.parent_id, None, "exposed root must strip upstream parentId");

        let view_user = AuthenticatedUser {
            user_id: u_view,
            username: "v_view".into(),
            display_name: "Vendor Viewer".into(),
            is_server_admin: false,
            must_change_password: false,
        };
        let view_caps = resolve_project_part_caps(&db, "p1", &view_user, &parts).unwrap();
        assert!(view_caps["sub"].can_view);
        assert!(!view_caps["sub"].can_edit_contents);
        assert!(!view_caps["sub"].can_manage_drawings);

        let part_user = AuthenticatedUser {
            user_id: u_part,
            username: "v_part".into(),
            display_name: "Sub Part Admin".into(),
            is_server_admin: false,
            must_change_password: false,
        };
        let part_caps = resolve_project_part_caps(&db, "p1", &part_user, &parts).unwrap();
        let visible_for_part = filter_parts_rooted_subtree(&parts, &part_caps);
        assert_eq!(visible_for_part.len(), 1);
        assert_eq!(visible_for_part[0].id, "comp");
        assert_eq!(visible_for_part[0].parent_id, None);
    }
}
