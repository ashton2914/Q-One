use crate::auth::{list_users, AuthenticatedUser};
use crate::db::Db;
use crate::keychain::KeychainState;
use qone_core::model::Part;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub const PART_GROUP_KEYS: [&str; 5] = [
    "part",
    "drawing",
    "annotset",
    "metrology",
    "measurement",
];

pub const PROJECT_GROUP_KEYS: [&str; 1] = ["project_admin"];

pub fn is_valid_group_key(key: &str) -> bool {
    PART_GROUP_KEYS.contains(&key)
}

pub fn is_valid_project_group_key(key: &str) -> bool {
    PROJECT_GROUP_KEYS.contains(&key)
}

pub fn is_valid_role_for_group(group_key: &str, role_level: &str) -> bool {
    PART_GROUP_KEYS.contains(&group_key)
        && matches!(role_level, "access" | "maintainer" | "admin")
}

pub fn default_role_for_group(_group_key: &str) -> &'static str {
    "access"
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ModuleAccessLevel {
    #[default]
    None,
    Access,
    Maintainer,
    Admin,
}

impl ModuleAccessLevel {
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "admin" => Self::Admin,
            "maintainer" => Self::Maintainer,
            "access" => Self::Access,
            _ => Self::None,
        }
    }

    pub fn is_at_least(self, required: Self) -> bool {
        self >= required
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PartCapabilities {
    pub can_view: bool,
    pub can_manage_parts: bool,
    pub can_manage_drawings: bool,
    pub can_manage_annotsets: bool,
    pub can_manage_metrology: bool,
    pub can_manage_measurements: bool,
    pub can_edit_contents: bool,
    pub drawing_role: ModuleAccessLevel,
    pub annotset_role: ModuleAccessLevel,
    pub metrology_role: ModuleAccessLevel,
    pub measurement_role: ModuleAccessLevel,
}

pub type EffectivePartCaps = PartCapabilities;

impl PartCapabilities {
    pub fn admin_full() -> Self {
        Self {
            can_view: true,
            can_manage_parts: true,
            can_manage_drawings: true,
            can_manage_annotsets: true,
            can_manage_metrology: true,
            can_manage_measurements: true,
            can_edit_contents: true,
            drawing_role: ModuleAccessLevel::Admin,
            annotset_role: ModuleAccessLevel::Admin,
            metrology_role: ModuleAccessLevel::Admin,
            measurement_role: ModuleAccessLevel::Admin,
        }
    }

    pub fn all() -> Self {
        Self::admin_full()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMemberEntry {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamSummary {
    pub id: String,
    pub name: String,
    pub full_path: String,
    pub description: String,
    pub parent_id: Option<String>,
    pub created_at: String,
    pub members: Vec<TeamMemberEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartGroupMemberEntry {
    pub id: String,
    pub principal_type: String,
    pub principal_id: String,
    pub principal_name: String,
    pub principal_subtitle: Option<String>,
    pub role_level: String,
    pub include_downstream: bool,
    pub inherited: bool,
    pub inherited_from_part_id: Option<String>,
    pub inherited_from_part_name: Option<String>,
    pub inherited_from_group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartGroupState {
    pub group_key: String,
    pub members: Vec<PartGroupMemberEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectGroupState {
    pub group_key: String,
    pub members: Vec<PartGroupMemberEntry>,
}

fn load_user_display_map(db: &Db, keychain: &KeychainState) -> HashMap<String, (String, String)> {
    let mut map = HashMap::new();
    if let Ok(users) = list_users(db, keychain) {
        for u in users {
            let dn = if u.display_name.is_empty() {
                u.username.clone()
            } else {
                u.display_name
            };
            map.insert(u.user_id, (dn, u.username));
        }
        return map;
    }
    if let Ok(conn) = db.conn.lock() {
        if let Ok(mut stmt) = conn.prepare("SELECT id, username FROM users") {
            if let Ok(rows) =
                stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            {
                for row in rows.flatten() {
                    map.insert(row.0, (row.1.clone(), row.1));
                }
            }
        }
    }
    map
}

fn load_team_full_paths(conn: &Connection) -> Result<HashMap<String, String>, String> {
    let mut stmt = conn
        .prepare("SELECT id, name, parent_id FROM teams")
        .map_err(|e| format!("Failed to query teams: {e}"))?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })
        .map_err(|e| format!("Failed to read teams: {e}"))?;

    let mut by_id: HashMap<String, (String, Option<String>)> = HashMap::new();
    for row in rows {
        let (id, name, pid) = row.map_err(|e| format!("Failed to decode team: {e}"))?;
        by_id.insert(id, (name, pid));
    }

    let mut paths = HashMap::with_capacity(by_id.len());
    for id in by_id.keys() {
        let mut segments = Vec::new();
        let mut cursor = Some(id.clone());
        let mut seen = HashSet::new();
        while let Some(cur) = cursor {
            if !seen.insert(cur.clone()) {
                break;
            }
            if let Some((name, pid)) = by_id.get(&cur) {
                segments.push(name.clone());
                cursor = pid.clone();
            } else {
                break;
            }
        }
        segments.reverse();
        paths.insert(id.clone(), segments.join(" / "));
    }
    Ok(paths)
}

fn resolve_principal_label(
    conn: &Connection,
    user_map: &HashMap<String, (String, String)>,
    team_paths: &HashMap<String, String>,
    principal_type: &str,
    principal_id: &str,
) -> Result<(String, Option<String>), String> {
    if principal_type == "team" {
        let name = team_paths
            .get(principal_id)
            .cloned()
            .unwrap_or_else(|| principal_id.to_string());
        Ok((name, None))
    } else if let Some((dn, un)) = user_map.get(principal_id) {
        Ok((dn.clone(), Some(format!("@{un}"))))
    } else {
        let un: Option<String> = conn
            .query_row(
                "SELECT username FROM users WHERE id = ?1",
                params![principal_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to resolve username: {e}"))?;
        match un {
            Some(u) => Ok((u.clone(), Some(format!("@{u}")))),
            None => Ok((principal_id.to_string(), None)),
        }
    }
}

fn validate_principal_exists(
    conn: &Connection,
    user_map: &HashMap<String, (String, String)>,
    team_paths: &HashMap<String, String>,
    principal_type: &str,
    principal_id: &str,
) -> Result<(String, Option<String>), String> {
    if principal_type == "team" {
        let Some(full_name) = team_paths.get(principal_id).cloned() else {
            return Err("Team not found".to_string());
        };
        Ok((full_name, None))
    } else if principal_type == "user" {
        let un: Option<String> = conn
            .query_row(
                "SELECT username FROM users WHERE id = ?1",
                params![principal_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check user: {e}"))?;
        let Some(un) = un else {
            return Err("User not found".to_string());
        };
        let (dn, u) = user_map
            .get(principal_id)
            .cloned()
            .unwrap_or_else(|| (un.clone(), un));
        Ok((dn, Some(format!("@{u}"))))
    } else {
        Err("principalType must be 'team' or 'user'".to_string())
    }
}

pub fn list_teams(db: &Db, keychain: &KeychainState) -> Result<Vec<TeamSummary>, String> {
    let user_map = load_user_display_map(db, keychain);
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let path_map = load_team_full_paths(&conn)?;
    let mut stmt = conn
        .prepare("SELECT id, name, description, parent_id, created_at FROM teams ORDER BY name ASC")
        .map_err(|e| format!("Failed to query teams: {e}"))?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, String>(4)?,
            ))
        })
        .map_err(|e| format!("Failed to read teams: {e}"))?;

    let mut teams = Vec::new();
    for row in rows {
        let (id, name, description, parent_id, created_at) =
            row.map_err(|e| format!("Failed to decode team: {e}"))?;
        let full_path = path_map.get(&id).cloned().unwrap_or_else(|| name.clone());
        teams.push(TeamSummary {
            id,
            name,
            full_path,
            description,
            parent_id,
            created_at,
            members: Vec::new(),
        });
    }

    let mut member_stmt = conn
        .prepare(
            r#"
            SELECT tm.team_id, tm.user_id, u.username
            FROM team_members tm
            JOIN users u ON u.id = tm.user_id
            ORDER BY u.username ASC
            "#,
        )
        .map_err(|e| format!("Failed to query team members: {e}"))?;
    let mrows = member_stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| format!("Failed to read team members: {e}"))?;
    let mut by_team: HashMap<String, Vec<TeamMemberEntry>> = HashMap::new();
    for m in mrows {
        let (tid, uid, username) = m.map_err(|e| format!("Failed to decode team member: {e}"))?;
        let (display_name, un) = user_map
            .get(&uid)
            .cloned()
            .unwrap_or_else(|| (username.clone(), username));
        by_team.entry(tid).or_default().push(TeamMemberEntry {
            user_id: uid,
            username: un,
            display_name,
        });
    }

    for team in &mut teams {
        if let Some(list) = by_team.remove(&team.id) {
            team.members = list;
        }
    }
    Ok(teams)
}

pub fn create_team(
    db: &Db,
    name: &str,
    description: &str,
    parent_id: Option<&str>,
) -> Result<TeamSummary, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Team name cannot be empty".to_string());
    }
    let clean_parent = parent_id.map(str::trim).filter(|s| !s.is_empty());
    let id = format!("team_{}", Uuid::new_v4().simple());
    let now = chrono::Utc::now().to_rfc3339();
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    if let Some(pid) = clean_parent {
        let exists: bool = conn
            .query_row("SELECT EXISTS(SELECT 1 FROM teams WHERE id = ?1)", params![pid], |r| r.get(0))
            .map_err(|e| format!("Failed to check parent team: {e}"))?;
        if !exists {
            return Err("Parent team not found".to_string());
        }
    }
    let sibling_dup: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM teams WHERE COALESCE(parent_id, '') = COALESCE(?1, '') AND name = ?2)",
            params![clean_parent, trimmed],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed to check sibling team name: {e}"))?;
    if sibling_dup {
        return Err(format!("A team named '{trimmed}' already exists under this parent"));
    }
    conn.execute(
        "INSERT INTO teams (id, name, description, parent_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, trimmed, description.trim(), clean_parent, now],
    )
    .map_err(|e| format!("Failed to create team: {e}"))?;
    let full_path = load_team_full_paths(&conn)?
        .remove(&id)
        .unwrap_or_else(|| trimmed.to_string());
    Ok(TeamSummary {
        id,
        name: trimmed.to_string(),
        full_path,
        description: description.trim().to_string(),
        parent_id: clean_parent.map(str::to_string),
        created_at: now,
        members: Vec::new(),
    })
}

pub fn update_team(
    db: &Db,
    team_id: &str,
    name: &str,
    description: &str,
    parent_id: Option<&str>,
) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Team name cannot be empty".to_string());
    }
    let clean_parent = parent_id.map(str::trim).filter(|s| !s.is_empty());
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    if let Some(pid) = clean_parent {
        if pid == team_id {
            return Err("A team cannot be its own parent".to_string());
        }
        let mut cursor = Some(pid.to_string());
        let mut visited = HashSet::new();
        while let Some(cur) = cursor {
            if !visited.insert(cur.clone()) {
                return Err("Cycle detected in team hierarchy".to_string());
            }
            if cur == team_id {
                return Err("Cannot move a team under its own sub-team".to_string());
            }
            let row: Option<Option<String>> = conn
                .query_row("SELECT parent_id FROM teams WHERE id = ?1", params![cur], |r| r.get(0))
                .optional()
                .map_err(|e| format!("Failed to validate parent team: {e}"))?;
            match row {
                Some(next) => cursor = next,
                None => return Err("Parent team not found".to_string()),
            }
        }
    }
    let sibling_dup: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM teams WHERE COALESCE(parent_id, '') = COALESCE(?1, '') AND name = ?2 AND id != ?3)",
            params![clean_parent, trimmed, team_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed to check sibling team name: {e}"))?;
    if sibling_dup {
        return Err(format!("A team named '{trimmed}' already exists under this parent"));
    }
    let affected = conn
        .execute(
            "UPDATE teams SET name = ?1, description = ?2, parent_id = ?3 WHERE id = ?4",
            params![trimmed, description.trim(), clean_parent, team_id],
        )
        .map_err(|e| format!("Failed to update team: {e}"))?;
    if affected == 0 {
        return Err("Team not found".to_string());
    }
    Ok(())
}

pub fn delete_team(db: &Db, team_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let parent_of_deleted: Option<String> = conn
        .query_row("SELECT parent_id FROM teams WHERE id = ?1", params![team_id], |r| r.get(0))
        .optional()
        .map_err(|e| format!("Failed to lookup team: {e}"))?
        .flatten();
    {
        let mut child_stmt = conn
            .prepare("SELECT name FROM teams WHERE parent_id = ?1")
            .map_err(|e| format!("Failed to check child teams: {e}"))?;
        let child_names = child_stmt
            .query_map(params![team_id], |r| r.get::<_, String>(0))
            .map_err(|e| format!("Failed to read child teams: {e}"))?;
        for cname in child_names {
            let cname = cname.map_err(|e| format!("Failed to decode child team name: {e}"))?;
            let collision: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM teams WHERE COALESCE(parent_id, '') = COALESCE(?1, '') AND name = ?2 AND id != ?3)",
                    params![parent_of_deleted, cname, team_id],
                    |r| r.get(0),
                )
                .map_err(|e| format!("Failed to check child reparenting collision: {e}"))?;
            if collision {
                return Err(format!(
                    "Cannot delete team: sub-team '{cname}' conflicts with an existing sibling under its parent"
                ));
            }
        }
    }
    conn.execute(
        "UPDATE teams SET parent_id = ?1 WHERE parent_id = ?2",
        params![parent_of_deleted, team_id],
    )
    .map_err(|e| format!("Failed to reparent child teams: {e}"))?;
    conn.execute(
        "DELETE FROM project_group_members WHERE principal_type = 'team' AND principal_id = ?1",
        params![team_id],
    )
    .map_err(|e| format!("Failed to remove team project memberships: {e}"))?;
    conn.execute(
        "DELETE FROM part_group_members WHERE principal_type = 'team' AND principal_id = ?1",
        params![team_id],
    )
    .map_err(|e| format!("Failed to remove team part memberships: {e}"))?;
    conn.execute("DELETE FROM team_members WHERE team_id = ?1", params![team_id])
        .map_err(|e| format!("Failed to remove team members: {e}"))?;
    let affected = conn
        .execute("DELETE FROM teams WHERE id = ?1", params![team_id])
        .map_err(|e| format!("Failed to delete team: {e}"))?;
    if affected == 0 {
        return Err("Team not found".to_string());
    }
    Ok(())
}

pub fn add_team_member(db: &Db, team_id: &str, user_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_exists: bool = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM teams WHERE id = ?1)", params![team_id], |r| r.get(0))
        .map_err(|e| format!("Failed to check team: {e}"))?;
    if !team_exists {
        return Err("Team not found".to_string());
    }
    let user_exists: bool = conn
        .query_row("SELECT EXISTS(SELECT 1 FROM users WHERE id = ?1)", params![user_id], |r| r.get(0))
        .map_err(|e| format!("Failed to check user: {e}"))?;
    if !user_exists {
        return Err("User not found".to_string());
    }
    conn.execute(
        r#"
        INSERT OR IGNORE INTO team_members (team_id, user_id, role_id)
        VALUES (?1, ?2, 'role_viewer')
        "#,
        params![team_id, user_id],
    )
    .map_err(|e| format!("Failed to add team member: {e}"))?;
    Ok(())
}

pub fn remove_team_member(db: &Db, team_id: &str, user_id: &str) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        "DELETE FROM team_members WHERE team_id = ?1 AND user_id = ?2",
        params![team_id, user_id],
    )
    .map_err(|e| format!("Failed to remove team member: {e}"))?;
    Ok(())
}

/// Collects all direct teams for `user_id` plus every ancestor team via `teams.parent_id`.
pub fn user_effective_team_ids(conn: &Connection, user_id: &str) -> Result<HashSet<String>, String> {
    let mut parent_by_team: HashMap<String, Option<String>> = HashMap::new();
    let mut team_stmt = conn
        .prepare("SELECT id, parent_id FROM teams")
        .map_err(|e| format!("Failed to query teams: {e}"))?;
    let team_rows = team_stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
        .map_err(|e| format!("Failed to read teams: {e}"))?;
    for row in team_rows {
        let (tid, pid) = row.map_err(|e| format!("Failed to decode team hierarchy: {e}"))?;
        parent_by_team.insert(tid, pid);
    }

    let mut direct_stmt = conn
        .prepare("SELECT team_id FROM team_members WHERE user_id = ?1")
        .map_err(|e| format!("Failed to query user teams: {e}"))?;
    let direct_rows = direct_stmt
        .query_map(params![user_id], |r| r.get::<_, String>(0))
        .map_err(|e| format!("Failed to read user teams: {e}"))?;

    let mut result = HashSet::new();
    for row in direct_rows {
        let mut cursor = Some(row.map_err(|e| format!("Failed to decode user team: {e}"))?);
        while let Some(tid) = cursor {
            if !result.insert(tid.clone()) {
                break;
            }
            cursor = parent_by_team.get(&tid).cloned().flatten();
        }
    }
    Ok(result)
}

fn load_team_ancestors_map(conn: &Connection) -> Result<HashMap<String, Option<String>>, String> {
    let mut parent_by_team: HashMap<String, Option<String>> = HashMap::new();
    let mut team_stmt = conn
        .prepare("SELECT id, parent_id FROM teams")
        .map_err(|e| format!("Failed to query teams: {e}"))?;
    for row in team_stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
        .map_err(|e| format!("Failed to read teams: {e}"))?
    {
        let (tid, pid) = row.map_err(|e| format!("Failed to decode team: {e}"))?;
        parent_by_team.insert(tid, pid);
    }
    Ok(parent_by_team)
}

fn principal_allowed_teams(
    conn: &Connection,
    principal_type: &str,
    principal_id: &str,
) -> Result<HashSet<String>, String> {
    if principal_type == "team" {
        let parent_by_team = load_team_ancestors_map(conn)?;
        let mut set = HashSet::new();
        let mut cursor = Some(principal_id.to_string());
        while let Some(tid) = cursor {
            if !set.insert(tid.clone()) {
                break;
            }
            cursor = parent_by_team.get(&tid).cloned().flatten();
        }
        Ok(set)
    } else {
        user_effective_team_ids(conn, principal_id)
    }
}

fn has_project_group_match(
    conn: &Connection,
    project_id: &str,
    group_keys: &[&str],
    principal_type: &str,
    principal_id: &str,
) -> Result<bool, String> {
    let allowed_teams = principal_allowed_teams(conn, principal_type, principal_id)?;
    let mut stmt = conn
        .prepare(
            "SELECT group_key, principal_type, principal_id FROM project_group_members WHERE project_id = ?1",
        )
        .map_err(|e| format!("Failed to query project group members: {e}"))?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(|e| format!("Failed to read project group members: {e}"))?;
    for row in rows {
        let (gk, pt, pid) = row.map_err(|e| format!("Failed to decode project group member: {e}"))?;
        if !group_keys.contains(&gk.as_str()) {
            continue;
        }
        if (principal_type == "user" && pt == "user" && pid == principal_id)
            || (pt == "team" && allowed_teams.contains(&pid))
        {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn is_effective_project_admin(
    db: &Db,
    project_id: &str,
    user: &AuthenticatedUser,
) -> Result<bool, String> {
    if user.is_server_admin {
        return Ok(true);
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let legacy_pa: bool = conn
        .query_row(
            "SELECT COALESCE((SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2), 0)",
            params![project_id, user.user_id],
            |r| Ok(r.get::<_, i64>(0)? != 0),
        )
        .map_err(|e| format!("Failed to check project membership: {e}"))?;
    if legacy_pa {
        return Ok(true);
    }
    has_project_group_match(&conn, project_id, &["project_admin"], "user", &user.user_id)
}

pub fn has_effective_project_access(
    db: &Db,
    project_id: &str,
    user_id: &str,
) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    has_project_group_match(
        &conn,
        project_id,
        &["project_admin"],
        "user",
        user_id,
    )
}

pub fn list_project_groups(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
) -> Result<Vec<ProjectGroupState>, String> {
    let user_map = load_user_display_map(db, keychain);
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_paths = load_team_full_paths(&conn)?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, group_key, principal_type, principal_id
            FROM project_group_members
            WHERE project_id = ?1
            ORDER BY CASE principal_type WHEN 'team' THEN 0 ELSE 1 END, id ASC
            "#,
        )
        .map_err(|e| format!("Failed to query project group members: {e}"))?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| format!("Failed to read project group members: {e}"))?;

    let mut by_group: HashMap<String, Vec<PartGroupMemberEntry>> = HashMap::new();
    for row in rows {
        let (id, group_key, principal_type, principal_id) =
            row.map_err(|e| format!("Failed to decode project group member: {e}"))?;
        let (principal_name, principal_subtitle) = resolve_principal_label(
            &conn,
            &user_map,
            &team_paths,
            &principal_type,
            &principal_id,
        )?;
        by_group
            .entry(group_key.clone())
            .or_default()
            .push(PartGroupMemberEntry {
                id,
                principal_type,
                principal_id,
                principal_name,
                principal_subtitle,
                role_level: if group_key == "project_admin" {
                    "admin".to_string()
                } else {
                    "access".to_string()
                },
                include_downstream: false,
                inherited: false,
                inherited_from_part_id: None,
                inherited_from_part_name: None,
                inherited_from_group: None,
            });
    }

    let mut out = Vec::with_capacity(PROJECT_GROUP_KEYS.len());
    for key in PROJECT_GROUP_KEYS {
        let mut members = by_group.remove(key).unwrap_or_default();
        members.sort_by(|a, b| {
            let a_rank = if a.principal_type == "team" { 0 } else { 1 };
            let b_rank = if b.principal_type == "team" { 0 } else { 1 };
            a_rank
                .cmp(&b_rank)
                .then_with(|| a.principal_name.to_lowercase().cmp(&b.principal_name.to_lowercase()))
        });
        out.push(ProjectGroupState {
            group_key: key.to_string(),
            members,
        });
    }
    Ok(out)
}

pub fn add_project_group_member(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
) -> Result<PartGroupMemberEntry, String> {
    if !is_valid_project_group_key(group_key) {
        return Err(format!("Invalid project group key '{group_key}'"));
    }
    let user_map = if principal_type == "user" {
        load_user_display_map(db, keychain)
    } else {
        HashMap::new()
    };
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_paths = load_team_full_paths(&conn)?;
    let (principal_name, principal_subtitle) = validate_principal_exists(
        &conn,
        &user_map,
        &team_paths,
        principal_type,
        principal_id,
    )?;

    conn.execute(
        r#"
        DELETE FROM project_group_members
        WHERE project_id = ?1 AND principal_type = ?2 AND principal_id = ?3 AND group_key != ?4
        "#,
        params![project_id, principal_type, principal_id, group_key],
    )
    .map_err(|e| format!("Failed to clear previous project group role: {e}"))?;

    let id = format!("prgm_{}", Uuid::new_v4().simple());
    conn.execute(
        r#"
        INSERT INTO project_group_members (id, project_id, group_key, principal_type, principal_id)
        VALUES (?1, ?2, ?3, ?4, ?5)
        ON CONFLICT(project_id, group_key, principal_type, principal_id) DO NOTHING
        "#,
        params![id, project_id, group_key, principal_type, principal_id],
    )
    .map_err(|e| format!("Failed to add project group member: {e}"))?;

    let stored_id: String = conn
        .query_row(
            r#"
            SELECT id FROM project_group_members
            WHERE project_id = ?1 AND group_key = ?2 AND principal_type = ?3 AND principal_id = ?4
            "#,
            params![project_id, group_key, principal_type, principal_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed to reload project group member: {e}"))?;

    Ok(PartGroupMemberEntry {
        id: stored_id,
        principal_type: principal_type.to_string(),
        principal_id: principal_id.to_string(),
        principal_name,
        principal_subtitle,
        role_level: if group_key == "project_admin" {
            "admin".to_string()
        } else {
            "access".to_string()
        },
        include_downstream: false,
        inherited: false,
        inherited_from_part_id: None,
        inherited_from_part_name: None,
        inherited_from_group: None,
    })
}

pub fn set_project_group_member_role(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    principal_type: &str,
    principal_id: &str,
    new_group_key: &str,
) -> Result<PartGroupMemberEntry, String> {
    add_project_group_member(
        db,
        keychain,
        project_id,
        new_group_key,
        principal_type,
        principal_id,
    )
}

pub fn remove_project_group_member(
    db: &Db,
    project_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        r#"
        DELETE FROM project_group_members
        WHERE project_id = ?1 AND group_key = ?2 AND principal_type = ?3 AND principal_id = ?4
        "#,
        params![project_id, group_key, principal_type, principal_id],
    )
    .map_err(|e| format!("Failed to remove project group member: {e}"))?;
    if group_key == "project_admin" && principal_type == "user" {
        conn.execute(
            "DELETE FROM project_members WHERE project_id = ?1 AND user_id = ?2",
            params![project_id, principal_id],
        )
        .map_err(|e| format!("Failed to remove legacy project admin membership: {e}"))?;
    }
    Ok(())
}

pub fn list_part_groups(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    part_id: &str,
    parts: &[Part],
) -> Result<Vec<PartGroupState>, String> {
    let user_map = load_user_display_map(db, keychain);
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_paths = load_team_full_paths(&conn)?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, part_id, group_key, role_level, principal_type, principal_id, include_downstream
            FROM part_group_members
            WHERE project_id = ?1
            ORDER BY CASE principal_type WHEN 'team' THEN 0 ELSE 1 END, id ASC
            "#,
        )
        .map_err(|e| format!("Failed to query part group members: {e}"))?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, i64>(6)? != 0,
            ))
        })
        .map_err(|e| format!("Failed to read part group members: {e}"))?;

    #[derive(Clone)]
    struct RawMember {
        id: String,
        role_level: String,
        principal_type: String,
        principal_id: String,
        include_downstream: bool,
    }

    let mut by_part_group: HashMap<(String, String), Vec<RawMember>> = HashMap::new();
    for row in rows {
        let (id, pid, gkey, role_level, ptype, prid, inc) =
            row.map_err(|e| format!("Failed to decode part group member: {e}"))?;
        by_part_group
            .entry((pid, gkey))
            .or_default()
            .push(RawMember {
                id,
                role_level,
                principal_type: ptype,
                principal_id: prid,
                include_downstream: inc,
            });
    }

    let part_by_id: HashMap<&str, &Part> = parts.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut ancestors = Vec::new();
    let mut cursor = part_by_id.get(part_id).and_then(|p| p.parent_id.as_deref());
    let mut visited = HashSet::new();
    visited.insert(part_id);
    while let Some(anc_id) = cursor {
        if !visited.insert(anc_id) {
            break;
        }
        ancestors.push(anc_id.to_string());
        cursor = part_by_id.get(anc_id).and_then(|p| p.parent_id.as_deref());
    }

    let sort_members = |list: &mut Vec<PartGroupMemberEntry>| {
        list.sort_by(|a, b| {
            a.inherited
                .cmp(&b.inherited)
                .then_with(|| {
                    let a_rank = if a.principal_type == "team" { 0 } else { 1 };
                    let b_rank = if b.principal_type == "team" { 0 } else { 1 };
                    a_rank.cmp(&b_rank)
                })
                .then_with(|| a.principal_name.to_lowercase().cmp(&b.principal_name.to_lowercase()))
        });
    };

    let mut out = Vec::with_capacity(PART_GROUP_KEYS.len());
    for key in PART_GROUP_KEYS {
        let mut members = Vec::new();

        if let Some(direct) = by_part_group.get(&(part_id.to_string(), key.to_string())) {
            for m in direct {
                let (principal_name, principal_subtitle) = resolve_principal_label(
                    &conn,
                    &user_map,
                    &team_paths,
                    &m.principal_type,
                    &m.principal_id,
                )?;
                members.push(PartGroupMemberEntry {
                    id: m.id.clone(),
                    principal_type: m.principal_type.clone(),
                    principal_id: m.principal_id.clone(),
                    principal_name,
                    principal_subtitle,
                    role_level: m.role_level.clone(),
                    include_downstream: m.include_downstream,
                    inherited: false,
                    inherited_from_part_id: None,
                    inherited_from_part_name: None,
                    inherited_from_group: None,
                });
            }
        }

        let mut seen_inherited: HashSet<(String, String)> = HashSet::new();
        for anc_id in &ancestors {
            if let Some(anc_members) = by_part_group.get(&(anc_id.clone(), key.to_string())) {
                let anc_name = part_by_id
                    .get(anc_id.as_str())
                    .map(|p| p.name.clone())
                    .unwrap_or_else(|| anc_id.clone());
                for m in anc_members {
                    if !m.include_downstream {
                        continue;
                    }
                    if !seen_inherited.insert((m.principal_type.clone(), m.principal_id.clone())) {
                        continue;
                    }
                    let (principal_name, principal_subtitle) = resolve_principal_label(
                        &conn,
                        &user_map,
                        &team_paths,
                        &m.principal_type,
                        &m.principal_id,
                    )?;
                    members.push(PartGroupMemberEntry {
                        id: format!("inherited:{}:{}", anc_id, m.id),
                        principal_type: m.principal_type.clone(),
                        principal_id: m.principal_id.clone(),
                        principal_name,
                        principal_subtitle,
                        role_level: m.role_level.clone(),
                        include_downstream: true,
                        inherited: true,
                        inherited_from_part_id: Some(anc_id.clone()),
                        inherited_from_part_name: Some(anc_name.clone()),
                        inherited_from_group: None,
                    });
                }
            }
        }

        // Inward inheritance:
        // - Drawing, Metrology, Measurement inherit from Part
        // - Annotset inherits from Drawing (and Part)
        let source_groups: &[&str] = match key {
            "drawing" | "metrology" | "measurement" => &["part"],
            "annotset" => &["drawing", "part"],
            _ => &[],
        };
        if !source_groups.is_empty() {
            let mut group_inherited: HashMap<(String, String), PartGroupMemberEntry> =
                HashMap::new();
            let role_rank = |rl: &str| -> u8 {
                match rl {
                    "admin" => 3,
                    "maintainer" => 2,
                    "access" => 1,
                    _ => 0,
                }
            };

            for &src_group in source_groups {
                if let Some(direct_src) =
                    by_part_group.get(&(part_id.to_string(), src_group.to_string()))
                {
                    for m in direct_src {
                        let k = (m.principal_type.clone(), m.principal_id.clone());
                        if let Some(existing) = group_inherited.get(&k) {
                            if role_rank(&existing.role_level) >= role_rank(&m.role_level) {
                                continue;
                            }
                        }
                        let (principal_name, principal_subtitle) = resolve_principal_label(
                            &conn,
                            &user_map,
                            &team_paths,
                            &m.principal_type,
                            &m.principal_id,
                        )?;
                        group_inherited.insert(
                            k,
                            PartGroupMemberEntry {
                                id: format!("inherited-group:{src_group}:{}", m.id),
                                principal_type: m.principal_type.clone(),
                                principal_id: m.principal_id.clone(),
                                principal_name,
                                principal_subtitle,
                                role_level: m.role_level.clone(),
                                include_downstream: m.include_downstream,
                                inherited: true,
                                inherited_from_part_id: None,
                                inherited_from_part_name: None,
                                inherited_from_group: Some(src_group.to_string()),
                            },
                        );
                    }
                }

                for anc_id in &ancestors {
                    if let Some(anc_src) =
                        by_part_group.get(&(anc_id.clone(), src_group.to_string()))
                    {
                        let anc_name = part_by_id
                            .get(anc_id.as_str())
                            .map(|p| p.name.clone())
                            .unwrap_or_else(|| anc_id.clone());
                        for m in anc_src {
                            if !m.include_downstream {
                                continue;
                            }
                            let k = (m.principal_type.clone(), m.principal_id.clone());
                            if let Some(existing) = group_inherited.get(&k) {
                                if role_rank(&existing.role_level) >= role_rank(&m.role_level) {
                                    continue;
                                }
                            }
                            let (principal_name, principal_subtitle) = resolve_principal_label(
                                &conn,
                                &user_map,
                                &team_paths,
                                &m.principal_type,
                                &m.principal_id,
                            )?;
                            group_inherited.insert(
                                k,
                                PartGroupMemberEntry {
                                    id: format!("inherited-group:{src_group}:{anc_id}:{}", m.id),
                                    principal_type: m.principal_type.clone(),
                                    principal_id: m.principal_id.clone(),
                                    principal_name,
                                    principal_subtitle,
                                    role_level: m.role_level.clone(),
                                    include_downstream: true,
                                    inherited: true,
                                    inherited_from_part_id: Some(anc_id.clone()),
                                    inherited_from_part_name: Some(anc_name.clone()),
                                    inherited_from_group: Some(src_group.to_string()),
                                },
                            );
                        }
                    }
                }
            }

            members.extend(group_inherited.into_values());
        }

        sort_members(&mut members);
        out.push(PartGroupState {
            group_key: key.to_string(),
            members,
        });
    }
    Ok(out)
}

pub fn get_part_group_member_role(
    db: &Db,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
) -> Result<Option<String>, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.query_row(
        r#"
        SELECT role_level FROM part_group_members
        WHERE project_id = ?1 AND part_id = ?2 AND group_key = ?3 AND principal_type = ?4 AND principal_id = ?5
        "#,
        params![project_id, part_id, group_key, principal_type, principal_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(|e| format!("Failed to lookup member role: {e}"))
}

fn role_rank_str(role: &str) -> u8 {
    match role {
        "access" => 1,
        "maintainer" => 2,
        "admin" => 3,
        _ => 0,
    }
}

fn outer_scopes_for(group_key: &str) -> &'static [&'static str] {
    match group_key {
        "drawing" | "metrology" | "measurement" => &["part"],
        "annotset" => &["part", "drawing"],
        _ => &[],
    }
}

fn inner_scopes_for(group_key: &str) -> &'static [&'static str] {
    match group_key {
        "part" => &["drawing", "annotset", "metrology", "measurement"],
        "drawing" => &["annotset"],
        _ => &[],
    }
}

fn collect_user_team_ancestors(
    conn: &rusqlite::Connection,
    user_id: &str,
) -> Result<std::collections::HashSet<String>, String> {
    let mut team_parents: HashMap<String, Option<String>> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, parent_id FROM teams")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?)))
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (id, pid) = row.map_err(|e| e.to_string())?;
            team_parents.insert(id, pid);
        }
    }
    let mut direct_teams = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT team_id FROM team_members WHERE user_id = ?1")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![user_id], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for row in rows {
            direct_teams.push(row.map_err(|e| e.to_string())?);
        }
    }
    let mut out = std::collections::HashSet::new();
    for tid in direct_teams {
        let mut cur = Some(tid);
        let mut steps = 0;
        while let Some(id) = cur {
            if steps > 64 || !out.insert(id.clone()) {
                break;
            }
            cur = team_parents.get(&id).and_then(|p| p.clone());
            steps += 1;
        }
    }
    Ok(out)
}

fn compute_inherited_rank_for_principal(
    conn: &rusqlite::Connection,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
    part_parents: &HashMap<String, Option<String>>,
) -> Result<(u8, bool), String> {
    let mut team_ids = std::collections::HashSet::new();
    if principal_type == "user" {
        team_ids = collect_user_team_ancestors(conn, principal_id)?;
    }
    let matches_principal = |pt: &str, pid: &str| -> bool {
        (pt == principal_type && pid == principal_id)
            || (principal_type == "user" && pt == "team" && team_ids.contains(pid))
    };

    let mut ancestor_parts = Vec::new();
    let mut cur = part_parents.get(part_id).and_then(|p| p.clone());
    let mut steps = 0;
    while let Some(pid) = cur {
        if steps > 64 || ancestor_parts.contains(&pid) {
            break;
        }
        ancestor_parts.push(pid.clone());
        cur = part_parents.get(&pid).and_then(|p| p.clone());
        steps += 1;
    }

    let mut stmt = conn
        .prepare(
            "SELECT part_id, group_key, role_level, principal_type, principal_id, include_downstream
             FROM part_group_members WHERE project_id = ?1",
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
                r.get::<_, i64>(5)? != 0,
            ))
        })
        .map_err(|e| e.to_string())?;

    let outer = outer_scopes_for(group_key);
    let mut max_rank = 0u8;
    let mut max_downstream = false;

    for row in rows {
        let (row_pid, row_gk, row_role, row_pt, row_prid, row_ds) =
            row.map_err(|e| e.to_string())?;
        if !matches_principal(&row_pt, &row_prid) {
            continue;
        }
        let same_part_outer = row_pid == part_id && outer.contains(&row_gk.as_str());
        let upstream_match = row_ds
            && ancestor_parts.contains(&row_pid)
            && (row_gk == group_key || outer.contains(&row_gk.as_str()));
        if same_part_outer || upstream_match {
            let r = role_rank_str(&row_role);
            if r > max_rank {
                max_rank = r;
                max_downstream = row_ds;
            } else if r == max_rank && row_ds {
                max_downstream = true;
            }
        }
    }

    Ok((max_rank, max_downstream))
}

fn prune_redundant_inner_rows(
    conn: &rusqlite::Connection,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    new_role: &str,
    new_downstream: bool,
    principal_type: &str,
    principal_id: &str,
) -> Result<(), String> {
    let inner = inner_scopes_for(group_key);
    if inner.is_empty() {
        return Ok(());
    }
    let new_rank = role_rank_str(new_role);
    let mut to_delete: Vec<String> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT id, group_key, role_level, include_downstream
                 FROM part_group_members
                 WHERE project_id = ?1 AND part_id = ?2 AND principal_type = ?3 AND principal_id = ?4",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(
                params![project_id, part_id, principal_type, principal_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, i64>(3)? != 0,
                    ))
                },
            )
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (id, gk, rl, ds) = row.map_err(|e| e.to_string())?;
            if inner.contains(&gk.as_str())
                && role_rank_str(&rl) <= new_rank
                && (!ds || new_downstream)
            {
                to_delete.push(id);
            }
        }
    }
    for id in to_delete {
        conn.execute("DELETE FROM part_group_members WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn set_part_group_member_role(
    db: &Db,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
    role_level: &str,
) -> Result<(), String> {
    if !is_valid_group_key(group_key) {
        return Err(format!("Invalid part group key '{group_key}'"));
    }
    if !is_valid_role_for_group(group_key, role_level) {
        return Err(format!(
            "Invalid role level '{role_level}' for group '{group_key}'"
        ));
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let affected = conn
        .execute(
            r#"
            UPDATE part_group_members
            SET role_level = ?1
            WHERE project_id = ?2 AND part_id = ?3 AND group_key = ?4 AND principal_type = ?5 AND principal_id = ?6
            "#,
            params![
                role_level,
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id
            ],
        )
        .map_err(|e| format!("Failed to update member role: {e}"))?;
    if affected == 0 {
        return Err("Direct part group member not found".to_string());
    }
    let cur_ds: bool = conn
        .query_row(
            "SELECT include_downstream FROM part_group_members WHERE project_id = ?1 AND part_id = ?2 AND group_key = ?3 AND principal_type = ?4 AND principal_id = ?5",
            params![project_id, part_id, group_key, principal_type, principal_id],
            |r| Ok(r.get::<_, i64>(0)? != 0),
        )
        .unwrap_or(false);
    prune_redundant_inner_rows(
        &conn,
        project_id,
        part_id,
        group_key,
        role_level,
        cur_ds,
        principal_type,
        principal_id,
    )?;
    Ok(())
}

pub fn set_part_group_member_downstream(
    db: &Db,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
    include_downstream: bool,
) -> Result<(), String> {
    if !is_valid_group_key(group_key) {
        return Err(format!("Invalid part group key '{group_key}'"));
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let affected = conn
        .execute(
            r#"
            UPDATE part_group_members
            SET include_downstream = ?1
            WHERE project_id = ?2 AND part_id = ?3 AND group_key = ?4 AND principal_type = ?5 AND principal_id = ?6
            "#,
            params![
                if include_downstream { 1 } else { 0 },
                project_id,
                part_id,
                group_key,
                principal_type,
                principal_id
            ],
        )
        .map_err(|e| format!("Failed to update member downstream flag: {e}"))?;
    if affected == 0 {
        return Err("Direct part group member not found".to_string());
    }
    Ok(())
}

pub fn can_manage_scope_role(
    is_project_admin: bool,
    caps: &PartCapabilities,
    group_key: &str,
    role_level: &str,
) -> bool {
    let is_target_admin = role_level == "admin";
    match group_key {
        "part" => {
            if is_target_admin {
                is_project_admin
            } else {
                is_project_admin || caps.can_manage_parts
            }
        }
        "drawing" => {
            if is_target_admin {
                is_project_admin || caps.can_manage_parts
            } else {
                is_project_admin
                    || caps.can_manage_parts
                    || caps.drawing_role == ModuleAccessLevel::Admin
            }
        }
        "annotset" => {
            if is_target_admin {
                is_project_admin
                    || caps.can_manage_parts
                    || caps.drawing_role == ModuleAccessLevel::Admin
            } else {
                is_project_admin
                    || caps.can_manage_parts
                    || caps.drawing_role == ModuleAccessLevel::Admin
                    || caps.annotset_role == ModuleAccessLevel::Admin
            }
        }
        "metrology" => {
            if is_target_admin {
                is_project_admin || caps.can_manage_parts
            } else {
                is_project_admin
                    || caps.can_manage_parts
                    || caps.metrology_role == ModuleAccessLevel::Admin
            }
        }
        "measurement" => {
            if is_target_admin {
                is_project_admin || caps.can_manage_parts
            } else {
                is_project_admin
                    || caps.can_manage_parts
                    || caps.measurement_role == ModuleAccessLevel::Admin
            }
        }
        _ => false,
    }
}

pub fn can_manage_any_scope(is_project_admin: bool, caps: &PartCapabilities) -> bool {
    is_project_admin
        || caps.can_manage_parts
        || caps.drawing_role == ModuleAccessLevel::Admin
        || caps.annotset_role == ModuleAccessLevel::Admin
        || caps.metrology_role == ModuleAccessLevel::Admin
        || caps.measurement_role == ModuleAccessLevel::Admin
}

#[allow(clippy::too_many_arguments)]
pub fn add_part_group_member(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    role_level: &str,
    principal_type: &str,
    principal_id: &str,
    include_downstream: bool,
    _part_parents: &HashMap<String, Option<String>>,
) -> Result<PartGroupMemberEntry, String> {
    if !is_valid_group_key(group_key) {
        return Err(format!("Invalid part group key '{group_key}'"));
    }
    if !is_valid_role_for_group(group_key, role_level) {
        return Err(format!(
            "Invalid role level '{role_level}' for group '{group_key}'"
        ));
    }
    let user_map = if principal_type == "user" {
        load_user_display_map(db, keychain)
    } else {
        HashMap::new()
    };

    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_paths = load_team_full_paths(&conn)?;
    let (principal_name, principal_subtitle) = validate_principal_exists(
        &conn,
        &user_map,
        &team_paths,
        principal_type,
        principal_id,
    )?;

    let (inherited_rank, inherited_ds) = compute_inherited_rank_for_principal(
        &conn,
        project_id,
        part_id,
        group_key,
        principal_type,
        principal_id,
        _part_parents,
    )?;
    if role_rank_str(role_level) <= inherited_rank && (!include_downstream || inherited_ds) {
        return Err(
            "Duplicate permission: principal already inherits an equal or higher role on this scope."
                .to_string(),
        );
    }

    let id = format!("pgm_{}", Uuid::new_v4().simple());
    conn.execute(
        r#"
        INSERT INTO part_group_members (id, project_id, part_id, group_key, role_level, principal_type, principal_id, include_downstream)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT(project_id, part_id, group_key, principal_type, principal_id)
        DO UPDATE SET role_level = excluded.role_level
        "#,
        params![
            id,
            project_id,
            part_id,
            group_key,
            role_level,
            principal_type,
            principal_id,
            if include_downstream { 1 } else { 0 }
        ],
    )
    .map_err(|e| format!("Failed to add part group member: {e}"))?;

    let (stored_id, stored_role, stored_inc): (String, String, bool) = conn
        .query_row(
            r#"
            SELECT id, role_level, include_downstream FROM part_group_members
            WHERE project_id = ?1 AND part_id = ?2 AND group_key = ?3 AND principal_type = ?4 AND principal_id = ?5
            "#,
            params![project_id, part_id, group_key, principal_type, principal_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? != 0)),
        )
        .map_err(|e| format!("Failed to reload part group member: {e}"))?;

    prune_redundant_inner_rows(
        &conn,
        project_id,
        part_id,
        group_key,
        &stored_role,
        stored_inc,
        principal_type,
        principal_id,
    )?;

    Ok(PartGroupMemberEntry {
        id: stored_id,
        principal_type: principal_type.to_string(),
        principal_id: principal_id.to_string(),
        principal_name,
        principal_subtitle,
        role_level: stored_role,
        include_downstream: stored_inc,
        inherited: false,
        inherited_from_part_id: None,
        inherited_from_part_name: None,
        inherited_from_group: None,
    })
}

pub fn remove_part_group_member(
    db: &Db,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
) -> Result<(), String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        r#"
        DELETE FROM part_group_members
        WHERE project_id = ?1 AND part_id = ?2 AND group_key = ?3 AND principal_type = ?4 AND principal_id = ?5
        "#,
        params![project_id, part_id, group_key, principal_type, principal_id],
    )
    .map_err(|e| format!("Failed to remove part group member: {e}"))?;
    Ok(())
}

pub fn project_has_part_acls(db: &Db, project_id: &str) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.query_row(
        r#"
        SELECT EXISTS(SELECT 1 FROM part_group_members WHERE project_id = ?1)
            OR EXISTS(SELECT 1 FROM project_group_members WHERE project_id = ?1)
        "#,
        params![project_id],
        |r| r.get(0),
    )
    .map_err(|e| format!("Failed to check project part groups: {e}"))
}

pub fn user_has_any_part_access(db: &Db, project_id: &str, user_id: &str) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    if has_project_group_match(
        &conn,
        project_id,
        &["project_admin"],
        "user",
        user_id,
    )? {
        return Ok(true);
    }
    let effective_teams = user_effective_team_ids(&conn, user_id)?;
    let mut stmt = conn
        .prepare(
            "SELECT principal_type, principal_id FROM part_group_members WHERE project_id = ?1",
        )
        .map_err(|e| format!("Failed to query project access groups: {e}"))?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| format!("Failed to read project access groups: {e}"))?;
    for row in rows {
        let (ptype, pid) = row.map_err(|e| format!("Failed to decode access member: {e}"))?;
        if (ptype == "user" && pid == user_id) || (ptype == "team" && effective_teams.contains(&pid)) {
            return Ok(true);
        }
    }
    Ok(false)
}

pub fn resolve_project_part_caps(
    db: &Db,
    project_id: &str,
    user: &AuthenticatedUser,
    parts: &[Part],
) -> Result<HashMap<String, PartCapabilities>, String> {
    if user.is_server_admin {
        return Ok(parts
            .iter()
            .map(|p| (p.id.clone(), PartCapabilities::admin_full()))
            .collect());
    }
    let is_legacy_member = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM project_members WHERE project_id = ?1 AND user_id = ?2)",
            params![project_id, user.user_id],
            |r| r.get::<_, bool>(0),
        )
        .map_err(|e| format!("Failed to check project membership: {e}"))?
    };
    if !project_has_part_acls(db, project_id)? {
        let cap = if is_legacy_member {
            PartCapabilities::admin_full()
        } else {
            PartCapabilities::default()
        };
        return Ok(parts.iter().map(|p| (p.id.clone(), cap.clone())).collect());
    }
    let part_parents: HashMap<String, Option<String>> = parts
        .iter()
        .map(|p| (p.id.clone(), p.parent_id.clone()))
        .collect();
    resolve_part_caps_by_parents(db, project_id, &user.user_id, &part_parents)
}

pub fn filter_parts_rooted_subtree(
    parts: &[Part],
    caps: &HashMap<String, PartCapabilities>,
) -> Vec<Part> {
    let visible_ids: HashSet<&str> = parts
        .iter()
        .filter(|p| caps.get(&p.id).is_some_and(|c| c.can_view))
        .map(|p| p.id.as_str())
        .collect();
    parts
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

pub fn resolve_part_caps_by_parents(
    db: &Db,
    project_id: &str,
    user_id: &str,
    part_parents: &HashMap<String, Option<String>>,
) -> Result<HashMap<String, PartCapabilities>, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let legacy_pa: bool = conn
        .query_row(
            "SELECT COALESCE((SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2), 0)",
            params![project_id, user_id],
            |r| Ok(r.get::<_, i64>(0)? != 0),
        )
        .map_err(|e| format!("Failed to check project membership: {e}"))?;
    let is_proj_admin = legacy_pa
        || has_project_group_match(&conn, project_id, &["project_admin"], "user", user_id)?;
    let effective_teams = user_effective_team_ids(&conn, user_id)?;

    let mut members_by_part_group: HashMap<(String, String), Vec<(String, String, String, bool)>> =
        HashMap::new();
    let mut stmt = conn
        .prepare(
            "SELECT part_id, group_key, role_level, principal_type, principal_id, include_downstream FROM part_group_members WHERE project_id = ?1",
        )
        .map_err(|e| format!("Failed to query part group members: {e}"))?;
    for row in stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)? != 0,
            ))
        })
        .map_err(|e| format!("Failed to read part group members: {e}"))?
    {
        let (pid, gkey, role_level, pt, prid, inc) =
            row.map_err(|e| format!("Failed to decode part group member: {e}"))?;
        members_by_part_group
            .entry((pid, gkey))
            .or_default()
            .push((role_level, pt, prid, inc));
    }

    let mut out = HashMap::with_capacity(part_parents.len());
    for part_id in part_parents.keys() {
        let mut chain = Vec::new();
        let mut cursor = Some(part_id.clone());
        let mut visited = HashSet::new();
        while let Some(cur) = cursor {
            if !visited.insert(cur.clone()) {
                break;
            }
            chain.push(cur.clone());
            cursor = part_parents.get(&cur).cloned().flatten();
        }

        let max_module_role = |group_key: &str| -> ModuleAccessLevel {
            let mut best = ModuleAccessLevel::None;
            for (depth, anc_id) in chain.iter().enumerate() {
                if let Some(members) =
                    members_by_part_group.get(&(anc_id.clone(), group_key.to_string()))
                {
                    for (role_level, pt, prid, inc_downstream) in members {
                        if depth > 0 && !*inc_downstream {
                            continue;
                        }
                        if (pt == "user" && prid == user_id)
                            || (pt == "team" && effective_teams.contains(prid))
                        {
                            let lvl = ModuleAccessLevel::parse(role_level);
                            if lvl > best {
                                best = lvl;
                            }
                        }
                    }
                }
            }
            best
        };

        let project_base = if is_proj_admin {
            ModuleAccessLevel::Access
        } else {
            ModuleAccessLevel::None
        };
        let part_role = max_module_role("part");
        let effective_part_role = part_role.max(project_base);
        let drawing_role = max_module_role("drawing").max(effective_part_role);
        let annotset_role = max_module_role("annotset").max(drawing_role);
        let metrology_role = max_module_role("metrology").max(effective_part_role);
        let measurement_role = max_module_role("measurement").max(effective_part_role);

        let can_view = effective_part_role >= ModuleAccessLevel::Access
            || drawing_role >= ModuleAccessLevel::Access
            || annotset_role >= ModuleAccessLevel::Access
            || metrology_role >= ModuleAccessLevel::Access
            || measurement_role >= ModuleAccessLevel::Access;

        if !can_view {
            out.insert(part_id.clone(), PartCapabilities::default());
            continue;
        }

        let can_manage_parts = is_proj_admin || part_role == ModuleAccessLevel::Admin;

        let can_manage_drawings = drawing_role >= ModuleAccessLevel::Maintainer;
        let can_manage_annotsets = annotset_role >= ModuleAccessLevel::Maintainer;
        let can_manage_metrology = metrology_role >= ModuleAccessLevel::Maintainer;
        let can_manage_measurements = measurement_role >= ModuleAccessLevel::Maintainer;
        let can_edit_contents = can_manage_drawings
            || can_manage_annotsets
            || can_manage_metrology
            || can_manage_measurements;

        out.insert(
            part_id.clone(),
            PartCapabilities {
                can_view: true,
                can_manage_parts,
                can_manage_drawings,
                can_manage_annotsets,
                can_manage_metrology,
                can_manage_measurements,
                can_edit_contents,
                drawing_role,
                annotset_role,
                metrology_role,
                measurement_role,
            },
        );
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_part(id: &str, parent_id: Option<&str>, name: &str) -> Part {
        serde_json::from_value(serde_json::json!({
            "id": id,
            "parentId": parent_id,
            "name": name,
            "partNumber": "",
            "revision": "A",
            "notes": "",
            "drawingIds": []
        }))
        .unwrap()
    }

    #[test]
    fn nested_team_and_per_member_downstream_caps() {
        let dir = std::env::temp_dir().join(format!("qone_part_rbac_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(&dir).unwrap();

        let alice_id = "user_alice".to_string();
        let bob_id = "user_bob".to_string();
        let kc = KeychainState::default();
        {
            let conn = db.conn.lock().unwrap();
            for (uid, uname) in [(&alice_id, "alice"), (&bob_id, "bob")] {
                conn.execute(
                    "INSERT INTO users (id, username, password_hash, is_server_admin, is_approved, created_at) VALUES (?1, ?2, 'h', 0, 1, 't')",
                    params![uid, uname],
                )
                .unwrap();
            }
        }

        let jdm1 = create_team(&db, "JDM1 Team", "Top OEM team", None).unwrap();
        let fernvale =
            create_team(&db, "Fernvale Dev Team", "Product team", Some(&jdm1.id)).unwrap();
        let other_proj =
            create_team(&db, "Other Dev Team", "Another project", Some(&jdm1.id)).unwrap();
        let pm_team = create_team(&db, "PM Team", "PM sub-team", Some(&fernvale.id)).unwrap();
        let pm_team_other =
            create_team(&db, "PM Team", "Other PM sub-team", Some(&other_proj.id)).unwrap();
        assert_eq!(pm_team.full_path, "JDM1 Team / Fernvale Dev Team / PM Team");
        assert_eq!(
            pm_team_other.full_path,
            "JDM1 Team / Other Dev Team / PM Team"
        );
        assert!(create_team(&db, "PM Team", "Duplicate sibling", Some(&fernvale.id)).is_err());

        add_team_member(&db, &pm_team.id, &alice_id).unwrap();
        add_team_member(&db, &pm_team_other.id, &alice_id).unwrap();

        assert!(update_team(&db, &jdm1.id, "JDM1 Team", "", Some(&pm_team.id)).is_err());

        let conn = db.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES (?1, ?2, 't', 't')",
            params!["proj1", "Demo"],
        )
        .unwrap();
        drop(conn);

        let parts = vec![
            mk_part("root", None, "System"),
            mk_part("sub", Some("root"), "Sub-Assembly"),
            mk_part("leaf", Some("sub"), "Component"),
        ];
        let mut parents = HashMap::new();
        parents.insert("root".to_string(), None);
        parents.insert("sub".to_string(), Some("root".to_string()));
        parents.insert("leaf".to_string(), Some("sub".to_string()));

        // Bob CAN be added directly to drawing as Access without Part Access, seeing only Drawing & Annotset
        add_part_group_member(
            &db,
            &kc,
            "proj1",
            "sub",
            "drawing",
            "access",
            "user",
            &bob_id,
            false,
            &parents,
        )
        .unwrap();
        let bob_drw_only = resolve_part_caps_by_parents(&db, "proj1", &bob_id, &parents).unwrap();
        assert!(bob_drw_only["sub"].can_view);
        assert_eq!(bob_drw_only["sub"].drawing_role, ModuleAccessLevel::Access);
        assert_eq!(bob_drw_only["sub"].annotset_role, ModuleAccessLevel::Access);
        assert_eq!(bob_drw_only["sub"].metrology_role, ModuleAccessLevel::None);
        assert_eq!(bob_drw_only["sub"].measurement_role, ModuleAccessLevel::None);
        remove_part_group_member(&db, "proj1", "sub", "drawing", "user", &bob_id).unwrap();

        // Verify symmetric pyramid management helper
        let part_admin_caps = PartCapabilities {
            can_manage_parts: true,
            ..Default::default()
        };
        assert!(!can_manage_scope_role(false, &part_admin_caps, "part", "admin"));
        assert!(can_manage_scope_role(false, &part_admin_caps, "part", "access"));
        assert!(can_manage_scope_role(false, &part_admin_caps, "drawing", "admin"));

        let drawing_admin_caps = PartCapabilities {
            drawing_role: ModuleAccessLevel::Admin,
            annotset_role: ModuleAccessLevel::Admin,
            ..Default::default()
        };
        assert!(!can_manage_scope_role(false, &drawing_admin_caps, "drawing", "admin"));
        assert!(can_manage_scope_role(false, &drawing_admin_caps, "drawing", "maintainer"));
        assert!(can_manage_scope_role(false, &drawing_admin_caps, "annotset", "admin"));
        assert!(!can_manage_scope_role(false, &drawing_admin_caps, "metrology", "access"));

        // Grant JDM1 Team Part Access on sub (include_downstream = false by default)
        add_part_group_member(
            &db,
            &kc,
            "proj1",
            "sub",
            "part",
            "access",
            "team",
            &jdm1.id,
            false,
            &parents,
        )
        .unwrap();
        let caps_default = resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert!(caps_default["sub"].can_view);
        assert!(!caps_default["leaf"].can_view, "downstream should be off by default");

        // Enable per-member include_downstream for JDM1 Team on sub
        set_part_group_member_downstream(
            &db,
            "proj1",
            "sub",
            "part",
            "team",
            &jdm1.id,
            true,
        )
        .unwrap();

        // Leaf part must list JDM1 Team as inherited (read-only) in part group
        let leaf_groups = list_part_groups(&db, &kc, "proj1", "leaf", &parts).unwrap();
        let leaf_access = leaf_groups.iter().find(|g| g.group_key == "part").unwrap();
        assert_eq!(leaf_access.members.len(), 1);
        assert!(leaf_access.members[0].inherited);
        assert_eq!(leaf_access.members[0].role_level, "access");
        assert_eq!(
            leaf_access.members[0].inherited_from_part_name.as_deref(),
            Some("Sub-Assembly")
        );

        // Add PM Team to drawing Maintainer on sub (include_downstream = false)
        add_part_group_member(
            &db,
            &kc,
            "proj1",
            "sub",
            "drawing",
            "maintainer",
            "team",
            &pm_team.id,
            false,
            &parents,
        )
        .unwrap();

        let alice_caps = resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert!(!alice_caps["root"].can_view);
        assert!(alice_caps["sub"].can_view);
        assert_eq!(alice_caps["sub"].drawing_role, ModuleAccessLevel::Maintainer);
        assert_eq!(
            alice_caps["sub"].annotset_role,
            ModuleAccessLevel::Maintainer,
            "Drawing Maintainer inherits Annotset Maintainer"
        );
        assert_eq!(alice_caps["sub"].metrology_role, ModuleAccessLevel::Access);
        assert_eq!(alice_caps["sub"].measurement_role, ModuleAccessLevel::Access);
        assert!(alice_caps["leaf"].can_view);
        assert_eq!(alice_caps["leaf"].drawing_role, ModuleAccessLevel::Access);

        let sub_groups = list_part_groups(&db, &kc, "proj1", "sub", &parts).unwrap();
        // Drawing inherits JDM1 Team (Access) from Part
        let sub_drawing = sub_groups.iter().find(|g| g.group_key == "drawing").unwrap();
        assert_eq!(sub_drawing.members.len(), 2);
        assert!(sub_drawing.members.iter().any(|m| {
            m.inherited
                && m.inherited_from_group.as_deref() == Some("part")
                && m.role_level == "access"
        }));

        // Sub annotset group lists PM Team (Maintainer, from Drawing) and JDM1 Team (Access, from Part)
        let sub_annot = sub_groups.iter().find(|g| g.group_key == "annotset").unwrap();
        assert_eq!(sub_annot.members.len(), 2);
        let pm_annot = sub_annot
            .members
            .iter()
            .find(|m| m.principal_id == pm_team.id)
            .unwrap();
        assert!(pm_annot.inherited);
        assert_eq!(pm_annot.inherited_from_group.as_deref(), Some("drawing"));
        assert_eq!(pm_annot.role_level, "maintainer");

        // Promote JDM1 Team on Part to Maintainer -> inherits Maintainer into Metrology & Measurement
        set_part_group_member_role(&db, "proj1", "sub", "part", "team", &jdm1.id, "maintainer")
            .unwrap();
        let alice_part_maint =
            resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert_eq!(
            alice_part_maint["sub"].metrology_role,
            ModuleAccessLevel::Maintainer
        );
        assert_eq!(
            alice_part_maint["sub"].measurement_role,
            ModuleAccessLevel::Maintainer
        );

        // Promote PM Team to Drawing Admin -> Annotset Admin
        set_part_group_member_role(
            &db,
            "proj1",
            "sub",
            "drawing",
            "team",
            &pm_team.id,
            "admin",
        )
        .unwrap();
        let alice_caps_promoted =
            resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert_eq!(alice_caps_promoted["sub"].drawing_role, ModuleAccessLevel::Admin);
        assert_eq!(alice_caps_promoted["sub"].annotset_role, ModuleAccessLevel::Admin);

        // Project Access is no longer supported; only Project Admin is valid
        assert!(
            add_project_group_member(&db, &kc, "proj1", "project_access", "user", &bob_id).is_err()
        );

        // Project Admin grants Bob global read-only + part management, NOT module edit (Scheme 1)
        add_project_group_member(&db, &kc, "proj1", "project_admin", "user", &bob_id).unwrap();
        let bob_pa_caps = resolve_part_caps_by_parents(&db, "proj1", &bob_id, &parents).unwrap();
        assert!(bob_pa_caps["root"].can_view);
        assert!(bob_pa_caps["root"].can_manage_parts);
        assert!(!bob_pa_caps["root"].can_edit_contents);
        assert_eq!(bob_pa_caps["root"].drawing_role, ModuleAccessLevel::Access);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_part_group_members_and_merges_part_access_admin() {
        let dir = std::env::temp_dir().join(format!("qone_pgm_mig_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        {
            let db = Db::open(&dir).unwrap();
            let conn = db.conn.lock().unwrap();
            conn.execute_batch(
                r#"
                INSERT INTO users (id, username, password_hash, created_at) VALUES ('u1', 'alice', 'h', 't');
                INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'Proj', 't', 't');
                INSERT INTO project_group_members (id, project_id, group_key, principal_type, principal_id)
                VALUES ('pg1', 'p1', 'project_access', 'user', 'u1');
                INSERT INTO part_group_members (id, project_id, part_id, group_key, principal_type, principal_id, include_downstream)
                VALUES
                    ('m1', 'p1', 'part1', 'access', 'user', 'u1', 1),
                    ('m2', 'p1', 'part1', 'part_admin', 'user', 'u1', 0),
                    ('m3', 'p1', 'part1', 'drawing_admin', 'user', 'u1', 0),
                    ('m4', 'p1', 'part1', 'metrology_admin', 'user', 'u1', 0);
                "#,
            )
            .unwrap();
        }

        let db = Db::open(&dir).unwrap();
        let kc = KeychainState::default();
        let proj_groups = list_project_groups(&db, &kc, "p1").unwrap();
        assert_eq!(proj_groups.len(), 1);
        assert_eq!(proj_groups[0].group_key, "project_admin");
        assert!(proj_groups[0].members.is_empty(), "legacy project_access rows should be dropped");
        let parts = vec![mk_part("part1", None, "Part 1")];
        let groups = list_part_groups(&db, &kc, "p1", "part1", &parts).unwrap();
        let part_g = groups.iter().find(|g| g.group_key == "part").unwrap();
        assert_eq!(part_g.members.len(), 1);
        assert_eq!(part_g.members[0].role_level, "admin");
        assert!(part_g.members[0].include_downstream, "merged include_downstream should be preserved");

        let drw_g = groups.iter().find(|g| g.group_key == "drawing").unwrap();
        assert_eq!(drw_g.members.iter().filter(|m| !m.inherited).count(), 1);
        assert_eq!(drw_g.members[0].role_level, "admin");

        let met_g = groups.iter().find(|g| g.group_key == "metrology").unwrap();
        assert_eq!(met_g.members.iter().filter(|m| !m.inherited).count(), 1);
        assert_eq!(met_g.members[0].role_level, "admin");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_legacy_unique_teams_table_and_preserves_members() {
        let dir = std::env::temp_dir().join(format!("qone_teams_mig_{}", Uuid::new_v4().simple()));
        std::fs::create_dir_all(&dir).unwrap();
        {
            let db = Db::open(&dir).unwrap();
            let conn = db.conn.lock().unwrap();
            conn.execute_batch(
                r#"
                PRAGMA foreign_keys = OFF;
                DROP TABLE teams;
                CREATE TABLE teams (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                INSERT INTO users (id, username, password_hash, created_at) VALUES ('u1', 'alice', 'h', 't');
                INSERT INTO teams (id, name, description, created_at) VALUES ('t_root1', 'JDM1', '', 't');
                INSERT INTO teams (id, name, description, created_at) VALUES ('t_root2', 'JDM2', '', 't');
                INSERT INTO team_members (team_id, user_id, role_id) VALUES ('t_root1', 'u1', 'role_viewer');
                PRAGMA foreign_keys = ON;
                "#,
            )
            .unwrap();
        }

        let db = Db::open(&dir).unwrap();
        let kc = KeychainState::default();
        let c1 = create_team(&db, "PM Team", "", Some("t_root1")).unwrap();
        let c2 = create_team(&db, "PM Team", "", Some("t_root2")).unwrap();
        assert_eq!(c1.full_path, "JDM1 / PM Team");
        assert_eq!(c2.full_path, "JDM2 / PM Team");

        let teams = list_teams(&db, &kc).unwrap();
        let jdm1 = teams.iter().find(|t| t.id == "t_root1").unwrap();
        assert_eq!(jdm1.members.len(), 1);
        assert_eq!(jdm1.members[0].user_id, "u1");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_duplicate_inherited_permission_and_prunes_redundant_inner_rows() {
        let dir = std::env::temp_dir().join(format!("qone_rbac_dedup_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(&dir).unwrap();
        let kc = KeychainState::default();
        {
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO users (id, username, password_hash, created_at) VALUES ('u1', 'alice', 'h', 't')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO projects (id, name, created_at, updated_at, created_by) VALUES ('proj1', 'P', 't', 't', 'root')",
                [],
            )
            .unwrap();
        }
        let parents = HashMap::from([("p1".to_string(), None)]);

        // Adding Drawing Access first, then adding Part Access prunes redundant Drawing Access
        add_part_group_member(&db, &kc, "proj1", "p1", "drawing", "access", "user", "u1", false, &parents).unwrap();
        add_part_group_member(&db, &kc, "proj1", "p1", "part", "access", "user", "u1", false, &parents).unwrap();

        let parts: Vec<Part> = vec![serde_json::from_value(serde_json::json!({
            "id": "p1",
            "name": "Part 1"
        }))
        .unwrap()];
        let groups = list_part_groups(&db, &kc, "proj1", "p1", &parts).unwrap();
        let drw_grp = groups.iter().find(|g| g.group_key == "drawing").unwrap();
        assert_eq!(drw_grp.members.len(), 1);
        assert!(drw_grp.members[0].inherited);

        // Trying to add Drawing Access again when already inherited from Part Access is rejected
        let dup_err = add_part_group_member(&db, &kc, "proj1", "p1", "drawing", "access", "user", "u1", false, &parents)
            .unwrap_err();
        assert!(dup_err.contains("Duplicate permission"));

        // Upgrading Drawing to Maintainer (strictly higher than Part Access) is allowed
        add_part_group_member(&db, &kc, "proj1", "p1", "drawing", "maintainer", "user", "u1", false, &parents).unwrap();

        let _ = std::fs::remove_dir_all(&dir);
    }
}
