use crate::auth::{list_users, AuthenticatedUser};
use crate::db::Db;
use crate::keychain::KeychainState;
use qone_core::model::Part;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

pub const PART_GROUP_KEYS: [&str; 6] = [
    "access",
    "part_admin",
    "drawing_admin",
    "annotset_admin",
    "metrology_admin",
    "measurement_admin",
];

pub fn is_valid_group_key(key: &str) -> bool {
    PART_GROUP_KEYS.contains(&key)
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartGroupState {
    pub group_key: String,
    pub include_downstream: bool,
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
            if let Ok(rows) = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))) {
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
    // Promote direct child teams to the deleted team's parent so they are not orphaned.
    conn.execute(
        "UPDATE teams SET parent_id = ?1 WHERE parent_id = ?2",
        params![parent_of_deleted, team_id],
    )
    .map_err(|e| format!("Failed to reparent child teams: {e}"))?;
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

fn load_group_settings_map(
    conn: &Connection,
    project_id: &str,
) -> Result<HashMap<(String, String), bool>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT part_id, group_key, include_downstream FROM part_group_settings WHERE project_id = ?1",
        )
        .map_err(|e| format!("Failed to query part group settings: {e}"))?;
    let rows = stmt
        .query_map(params![project_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)? != 0))
        })
        .map_err(|e| format!("Failed to read part group settings: {e}"))?;
    let mut map = HashMap::new();
    for row in rows {
        let (part_id, group_key, inc) =
            row.map_err(|e| format!("Failed to decode part group setting: {e}"))?;
        map.insert((part_id, group_key), inc);
    }
    Ok(map)
}

pub fn list_part_groups(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    part_id: &str,
) -> Result<Vec<PartGroupState>, String> {
    let user_map = load_user_display_map(db, keychain);
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let team_paths = load_team_full_paths(&conn)?;
    let settings = load_group_settings_map(&conn, project_id)?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT id, group_key, principal_type, principal_id
            FROM part_group_members
            WHERE project_id = ?1 AND part_id = ?2
            ORDER BY CASE principal_type WHEN 'team' THEN 0 ELSE 1 END, id ASC
            "#,
        )
        .map_err(|e| format!("Failed to query part group members: {e}"))?;
    let rows = stmt
        .query_map(params![project_id, part_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| format!("Failed to read part group members: {e}"))?;

    let mut by_group: HashMap<String, Vec<PartGroupMemberEntry>> = HashMap::new();
    for row in rows {
        let (id, group_key, principal_type, principal_id) =
            row.map_err(|e| format!("Failed to decode part group member: {e}"))?;
        let (principal_name, principal_subtitle) = if principal_type == "team" {
            let name = team_paths
                .get(&principal_id)
                .cloned()
                .unwrap_or_else(|| principal_id.clone());
            (name, None)
        } else {
            if let Some((dn, un)) = user_map.get(&principal_id) {
                (dn.clone(), Some(format!("@{un}")))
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
                    Some(u) => (u.clone(), Some(format!("@{u}"))),
                    None => (principal_id.clone(), None),
                }
            }
        };
        by_group
            .entry(group_key)
            .or_default()
            .push(PartGroupMemberEntry {
                id,
                principal_type,
                principal_id,
                principal_name,
                principal_subtitle,
            });
    }

    let mut out = Vec::with_capacity(PART_GROUP_KEYS.len());
    for key in PART_GROUP_KEYS {
        let include_downstream = settings
            .get(&(part_id.to_string(), key.to_string()))
            .copied()
            .unwrap_or(false);
        let mut members = by_group.remove(key).unwrap_or_default();
        members.sort_by(|a, b| {
            let a_rank = if a.principal_type == "team" { 0 } else { 1 };
            let b_rank = if b.principal_type == "team" { 0 } else { 1 };
            a_rank
                .cmp(&b_rank)
                .then_with(|| a.principal_name.to_lowercase().cmp(&b.principal_name.to_lowercase()))
        });
        out.push(PartGroupState {
            group_key: key.to_string(),
            include_downstream,
            members,
        });
    }
    Ok(out)
}

pub fn set_part_group_downstream(
    db: &Db,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    include_downstream: bool,
) -> Result<(), String> {
    if !is_valid_group_key(group_key) {
        return Err(format!("Invalid part group key '{group_key}'"));
    }
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    conn.execute(
        r#"
        INSERT INTO part_group_settings (project_id, part_id, group_key, include_downstream)
        VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(project_id, part_id, group_key) DO UPDATE SET include_downstream = excluded.include_downstream
        "#,
        params![project_id, part_id, group_key, if include_downstream { 1 } else { 0 }],
    )
    .map_err(|e| format!("Failed to update part group setting: {e}"))?;
    Ok(())
}

/// Checks whether `(principal_type, principal_id)` already has `Part Access` on `part_id`
/// directly or inherited from an upstream part whose `access` group has `include_downstream = true`
/// (including parent teams for nested teams, and team membership for users).
fn principal_has_part_access(
    conn: &Connection,
    project_id: &str,
    part_id: &str,
    principal_type: &str,
    principal_id: &str,
    part_parents: &HashMap<String, Option<String>>,
) -> Result<bool, String> {
    let settings = load_group_settings_map(conn, project_id)?;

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

    let allowed_teams: HashSet<String> = if principal_type == "team" {
        let mut set = HashSet::new();
        let mut cursor = Some(principal_id.to_string());
        while let Some(tid) = cursor {
            if !set.insert(tid.clone()) {
                break;
            }
            cursor = parent_by_team.get(&tid).cloned().flatten();
        }
        set
    } else {
        user_effective_team_ids(conn, principal_id)?
    };

    let mut access_members_by_part: HashMap<String, Vec<(String, String)>> = HashMap::new();
    let mut m_stmt = conn
        .prepare(
            "SELECT part_id, principal_type, principal_id FROM part_group_members WHERE project_id = ?1 AND group_key = 'access'",
        )
        .map_err(|e| format!("Failed to query access group members: {e}"))?;
    for row in m_stmt
        .query_map(params![project_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
        })
        .map_err(|e| format!("Failed to read access group members: {e}"))?
    {
        let (pid, pt, prid) = row.map_err(|e| format!("Failed to decode access member: {e}"))?;
        access_members_by_part.entry(pid).or_default().push((pt, prid));
    }

    let mut cursor = Some(part_id.to_string());
    let mut visited = HashSet::new();
    while let Some(cur) = cursor {
        if !visited.insert(cur.clone()) {
            break;
        }
        let is_direct = cur == part_id;
        let inc_downstream = settings
            .get(&(cur.clone(), "access".to_string()))
            .copied()
            .unwrap_or(false);
        if is_direct || inc_downstream {
            if let Some(members) = access_members_by_part.get(&cur) {
                for (pt, prid) in members {
                    if principal_type == "user" && pt == "user" && prid == principal_id {
                        return Ok(true);
                    }
                    if pt == "team" && allowed_teams.contains(prid) {
                        return Ok(true);
                    }
                }
            }
        }
        cursor = part_parents.get(&cur).cloned().flatten();
    }
    Ok(false)
}

pub fn add_part_group_member(
    db: &Db,
    keychain: &KeychainState,
    project_id: &str,
    part_id: &str,
    group_key: &str,
    principal_type: &str,
    principal_id: &str,
    part_parents: &HashMap<String, Option<String>>,
) -> Result<PartGroupMemberEntry, String> {
    if !is_valid_group_key(group_key) {
        return Err(format!("Invalid part group key '{group_key}'"));
    }
    if principal_type != "team" && principal_type != "user" {
        return Err("principalType must be 'team' or 'user'".to_string());
    }

    let user_map = if principal_type == "user" {
        load_user_display_map(db, keychain)
    } else {
        HashMap::new()
    };

    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let (principal_name, principal_subtitle) = if principal_type == "team" {
        let team_paths = load_team_full_paths(&conn)?;
        let Some(full_name) = team_paths.get(principal_id).cloned() else {
            return Err("Team not found".to_string());
        };
        (full_name, None)
    } else {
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
        (dn, Some(format!("@{u}")))
    };

    if group_key != "access"
        && !principal_has_part_access(
            &conn,
            project_id,
            part_id,
            principal_type,
            principal_id,
            part_parents,
        )?
    {
        return Err("Principal must have Part Access on this part before being added to an admin group".to_string());
    }

    let id = format!("pgm_{}", Uuid::new_v4().simple());
    conn.execute(
        r#"
        INSERT INTO part_group_members (id, project_id, part_id, group_key, principal_type, principal_id)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(project_id, part_id, group_key, principal_type, principal_id) DO NOTHING
        "#,
        params![id, project_id, part_id, group_key, principal_type, principal_id],
    )
    .map_err(|e| format!("Failed to add part group member: {e}"))?;

    let stored_id: String = conn
        .query_row(
            r#"
            SELECT id FROM part_group_members
            WHERE project_id = ?1 AND part_id = ?2 AND group_key = ?3 AND principal_type = ?4 AND principal_id = ?5
            "#,
            params![project_id, part_id, group_key, principal_type, principal_id],
            |r| r.get(0),
        )
        .map_err(|e| format!("Failed to reload part group member: {e}"))?;

    Ok(PartGroupMemberEntry {
        id: stored_id,
        principal_type: principal_type.to_string(),
        principal_id: principal_id.to_string(),
        principal_name,
        principal_subtitle,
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
        "SELECT EXISTS(SELECT 1 FROM part_group_members WHERE project_id = ?1 AND group_key = 'access')",
        params![project_id],
        |r| r.get(0),
    )
    .map_err(|e| format!("Failed to check project part groups: {e}"))
}

pub fn user_has_any_part_access(db: &Db, project_id: &str, user_id: &str) -> Result<bool, String> {
    let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
    let effective_teams = user_effective_team_ids(&conn, user_id)?;
    let mut stmt = conn
        .prepare(
            "SELECT principal_type, principal_id FROM part_group_members WHERE project_id = ?1 AND group_key = 'access'",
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
    let (is_member, is_pa) = {
        let conn = db.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let row: Option<bool> = conn
            .query_row(
                "SELECT is_project_admin FROM project_members WHERE project_id = ?1 AND user_id = ?2",
                params![project_id, user.user_id],
                |r| Ok(r.get::<_, i64>(0)? != 0),
            )
            .optional()
            .map_err(|e| format!("Failed to check project membership: {e}"))?;
        match row {
            Some(pa) => (true, pa),
            None => (false, false),
        }
    };
    if is_pa {
        return Ok(parts
            .iter()
            .map(|p| (p.id.clone(), PartCapabilities::admin_full()))
            .collect());
    }
    if !project_has_part_acls(db, project_id)? {
        let cap = if is_member {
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
    let effective_teams = user_effective_team_ids(&conn, user_id)?;
    let settings = load_group_settings_map(&conn, project_id)?;

    let mut members_by_part_group: HashMap<(String, String), Vec<(String, String)>> = HashMap::new();
    let mut stmt = conn
        .prepare(
            "SELECT part_id, group_key, principal_type, principal_id FROM part_group_members WHERE project_id = ?1",
        )
        .map_err(|e| format!("Failed to query part group members: {e}"))?;
    for row in stmt
        .query_map(params![project_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })
        .map_err(|e| format!("Failed to read part group members: {e}"))?
    {
        let (pid, gkey, pt, prid) = row.map_err(|e| format!("Failed to decode part group member: {e}"))?;
        members_by_part_group
            .entry((pid, gkey))
            .or_default()
            .push((pt, prid));
    }

    let matches_user = |members: &[(String, String)]| -> bool {
        members.iter().any(|(pt, prid)| {
            (pt == "user" && prid == user_id) || (pt == "team" && effective_teams.contains(prid))
        })
    };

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

        let has_group = |group_key: &str| -> bool {
            for (depth, anc_id) in chain.iter().enumerate() {
                let inc_downstream = settings
                    .get(&(anc_id.clone(), group_key.to_string()))
                    .copied()
                    .unwrap_or(false);
                if depth > 0 && !inc_downstream {
                    continue;
                }
                if let Some(members) = members_by_part_group.get(&(anc_id.clone(), group_key.to_string()))
                {
                    if matches_user(members) {
                        return true;
                    }
                }
            }
            false
        };

        if !has_group("access") {
            out.insert(part_id.clone(), PartCapabilities::default());
            continue;
        }

        let can_manage_parts = has_group("part_admin");
        let can_manage_drawings = has_group("drawing_admin");
        let can_manage_annotsets = has_group("annotset_admin");
        let can_manage_metrology = has_group("metrology_admin");
        let can_manage_measurements = has_group("measurement_admin");
        let can_edit_contents = can_manage_parts
            || can_manage_drawings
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
            },
        );
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nested_team_and_per_group_downstream_caps() {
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
        let fernvale = create_team(&db, "Fernvale Dev Team", "Product team", Some(&jdm1.id)).unwrap();
        let other_proj = create_team(&db, "Other Dev Team", "Another project", Some(&jdm1.id)).unwrap();
        let pm_team = create_team(&db, "PM Team", "PM sub-team", Some(&fernvale.id)).unwrap();
        let pm_team_other = create_team(&db, "PM Team", "Other PM sub-team", Some(&other_proj.id)).unwrap();
        assert_eq!(pm_team.full_path, "JDM1 Team / Fernvale Dev Team / PM Team");
        assert_eq!(pm_team_other.full_path, "JDM1 Team / Other Dev Team / PM Team");
        // Duplicate sibling name under the same parent must fail
        assert!(create_team(&db, "PM Team", "Duplicate sibling", Some(&fernvale.id)).is_err());

        // Same user can belong to multiple teams
        add_team_member(&db, &pm_team.id, &alice_id).unwrap();
        add_team_member(&db, &pm_team_other.id, &alice_id).unwrap();

        // Cycle rejection
        assert!(update_team(&db, &jdm1.id, "JDM1 Team", "", Some(&pm_team.id)).is_err());

        let conn = db.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES (?1, ?2, 't', 't')",
            params!["proj1", "Demo"],
        )
        .unwrap();
        drop(conn);

        let mut parents = HashMap::new();
        parents.insert("root".to_string(), None);
        parents.insert("sub".to_string(), Some("root".to_string()));
        parents.insert("leaf".to_string(), Some("sub".to_string()));

        // Bob cannot be added to drawing_admin without Part Access
        assert!(add_part_group_member(&db, &kc, "proj1", "sub", "drawing_admin", "user", &bob_id, &parents).is_err());

        // Grant JDM1 Team Part Access on sub (include_downstream = false by default)
        add_part_group_member(&db, &kc, "proj1", "sub", "access", "team", &jdm1.id, &parents).unwrap();
        let caps_default = resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert!(caps_default["sub"].can_view);
        assert!(!caps_default["leaf"].can_view, "downstream should be off by default");

        // Enable include_downstream for access on sub; leave drawing_admin default (false)
        set_part_group_downstream(&db, "proj1", "sub", "access", true).unwrap();
        add_part_group_member(&db, &kc, "proj1", "sub", "drawing_admin", "team", &pm_team.id, &parents).unwrap();

        let alice_caps = resolve_part_caps_by_parents(&db, "proj1", &alice_id, &parents).unwrap();
        assert!(!alice_caps["root"].can_view);
        assert!(alice_caps["sub"].can_view);
        assert!(alice_caps["sub"].can_manage_drawings);
        assert!(alice_caps["leaf"].can_view);
        assert!(!alice_caps["leaf"].can_manage_drawings);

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
}
