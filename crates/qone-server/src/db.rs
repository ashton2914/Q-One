use rusqlite::Connection;
use std::path::Path;
use std::sync::Mutex;

pub struct Db {
    pub conn: Mutex<Connection>,
}

impl Db {
    pub fn open(data_dir: &Path) -> Result<Self, String> {
        let db_path = data_dir.join("server.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open SQLite '{}': {e}", db_path.display()))?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("Failed to configure SQLite pragmas: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Failed to open in-memory SQLite: {e}"))?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|e| format!("Failed to configure SQLite pragmas: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS server_meta (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                encrypted_mode INTEGER NOT NULL DEFAULT 0,
                mode_password_hash TEXT,
                registration_policy TEXT NOT NULL DEFAULT 'admin_only'
            );
            INSERT OR IGNORE INTO server_meta (id, encrypted_mode, registration_policy)
            VALUES (1, 0, 'admin_only');

            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                is_server_admin INTEGER NOT NULL DEFAULT 0,
                is_active INTEGER NOT NULL DEFAULT 1,
                is_approved INTEGER NOT NULL DEFAULT 1,
                must_change_password INTEGER NOT NULL DEFAULT 0,
                encrypted_profile BLOB,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS admin_key_wraps (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                salt BLOB NOT NULL,
                m_cost INTEGER NOT NULL,
                t_cost INTEGER NOT NULL,
                p_cost INTEGER NOT NULL,
                nonce BLOB NOT NULL,
                wrapped_smk BLOB NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                token TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                created_by TEXT
            );

            CREATE TABLE IF NOT EXISTS project_keys (
                project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
                encrypted_qone_password BLOB NOT NULL
            );

            CREATE TABLE IF NOT EXISTS project_members (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                is_project_admin INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (project_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS part_drawing_admins (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                part_id TEXT NOT NULL,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                PRIMARY KEY (project_id, part_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS resource_acls (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                resource_kind TEXT NOT NULL,
                resource_id TEXT NOT NULL,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                PRIMARY KEY (project_id, resource_kind, resource_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS project_units (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                unit_key TEXT NOT NULL,
                version INTEGER NOT NULL,
                updated_at TEXT NOT NULL,
                updated_by TEXT NOT NULL,
                payload_json BLOB NOT NULL,
                is_smk_encrypted INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (project_id, unit_key)
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                timestamp TEXT NOT NULL,
                actor_user_id TEXT NOT NULL,
                actor_username TEXT NOT NULL,
                resource_kind TEXT NOT NULL,
                resource_id TEXT NOT NULL,
                resource_name TEXT NOT NULL,
                action TEXT NOT NULL,
                summary TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_audit_logs_project_ts
                ON audit_logs (project_id, timestamp DESC);

            CREATE TABLE IF NOT EXISTS role_presets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                is_builtin INTEGER NOT NULL DEFAULT 0,
                can_manage_parts INTEGER NOT NULL DEFAULT 0,
                can_manage_drawings INTEGER NOT NULL DEFAULT 0,
                can_manage_annotsets INTEGER NOT NULL DEFAULT 0,
                can_manage_metrology INTEGER NOT NULL DEFAULT 0,
                can_manage_measurements INTEGER NOT NULL DEFAULT 0,
                can_manage_simulation INTEGER NOT NULL DEFAULT 0,
                can_edit_contents INTEGER NOT NULL DEFAULT 0,
                can_view INTEGER NOT NULL DEFAULT 1
            );

            INSERT OR IGNORE INTO role_presets (id, name, description, is_builtin, can_manage_parts, can_manage_drawings, can_manage_annotsets, can_manage_metrology, can_manage_measurements, can_edit_contents, can_view)
            VALUES
                ('role_part_admin', 'Part Admin', 'Manage sub-parts, part ACLs, and all module lifecycles within scope', 1, 1, 1, 1, 1, 1, 1, 1),
                ('role_drawing_admin', 'Drawing Admin', 'Add, replace, and delete drawings within scope', 1, 0, 1, 0, 0, 0, 1, 1),
                ('role_annotset_admin', 'Annotset Admin', 'Create, lock/unlock, and delete annotation sets within scope', 1, 0, 0, 1, 0, 0, 1, 1),
                ('role_metrology_admin', 'Metrology Admin', 'Create, lock/unlock, and delete metrology designs within scope', 1, 0, 0, 0, 1, 0, 1, 1),
                ('role_measurement_admin', 'Measurement Admin', 'Create and delete measurement datasets within scope', 1, 0, 0, 0, 0, 1, 1, 1),
                ('role_engineer', 'Engineer', 'View and edit unlocked engineering contents within scope', 1, 0, 0, 0, 0, 0, 1, 1),
                ('role_viewer', 'Viewer', 'Read-only access within scope', 1, 0, 0, 0, 0, 0, 0, 1);

            CREATE TABLE IF NOT EXISTS teams (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                parent_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS team_members (
                team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role_id TEXT NOT NULL DEFAULT 'role_viewer' REFERENCES role_presets(id),
                PRIMARY KEY (team_id, user_id)
            );

            CREATE TABLE IF NOT EXISTS part_acls (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                part_id TEXT NOT NULL,
                principal_type TEXT NOT NULL,
                principal_id TEXT NOT NULL,
                role_id TEXT REFERENCES role_presets(id),
                scope TEXT NOT NULL DEFAULT 'subtree',
                UNIQUE(project_id, part_id, principal_type, principal_id)
            );

            CREATE TABLE IF NOT EXISTS part_group_settings (
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                part_id TEXT NOT NULL,
                group_key TEXT NOT NULL,
                include_downstream INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (project_id, part_id, group_key)
            );

            CREATE TABLE IF NOT EXISTS part_group_members (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                part_id TEXT NOT NULL,
                group_key TEXT NOT NULL,
                role_level TEXT NOT NULL DEFAULT 'admin',
                principal_type TEXT NOT NULL,
                principal_id TEXT NOT NULL,
                include_downstream INTEGER NOT NULL DEFAULT 0,
                UNIQUE(project_id, part_id, group_key, principal_type, principal_id)
            );

            CREATE TABLE IF NOT EXISTS project_group_members (
                id TEXT PRIMARY KEY,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                group_key TEXT NOT NULL,
                principal_type TEXT NOT NULL,
                principal_id TEXT NOT NULL,
                UNIQUE(project_id, group_key, principal_type, principal_id)
            );
            "#,
        )
        .map_err(|e| format!("Failed to run SQLite migrations: {e}"))?;
        let _ = conn.execute(
            "ALTER TABLE teams ADD COLUMN parent_id TEXT REFERENCES teams(id) ON DELETE SET NULL",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE part_group_members ADD COLUMN include_downstream INTEGER NOT NULL DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE part_group_members ADD COLUMN role_level TEXT NOT NULL DEFAULT 'admin'",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE role_presets ADD COLUMN can_manage_simulation INTEGER NOT NULL DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "UPDATE role_presets SET can_manage_simulation = 1 WHERE id = 'role_part_admin'",
            [],
        );
        let _ = conn.execute(
            "INSERT OR IGNORE INTO role_presets (id, name, description, is_builtin, can_manage_parts, can_manage_drawings, can_manage_annotsets, can_manage_metrology, can_manage_measurements, can_manage_simulation, can_edit_contents, can_view) VALUES ('role_simulation_admin', 'Simulation Admin', 'Create, edit, and delete simulation analyses within scope', 1, 0, 0, 0, 0, 0, 1, 1, 1)",
            [],
        );
        let has_legacy_part_groups: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM part_group_members WHERE group_key IN ('access', 'part_admin', 'drawing_admin', 'annotset_admin', 'metrology_admin', 'measurement_admin'))",
                [],
                |r| r.get(0),
            )
            .unwrap_or(false);
        if has_legacy_part_groups {
            conn.execute_batch(
                r#"
                BEGIN IMMEDIATE;
                UPDATE part_group_members
                SET include_downstream = 1
                WHERE group_key = 'part_admin'
                  AND EXISTS (
                      SELECT 1 FROM part_group_members a
                      WHERE a.project_id = part_group_members.project_id
                        AND a.part_id = part_group_members.part_id
                        AND a.principal_type = part_group_members.principal_type
                        AND a.principal_id = part_group_members.principal_id
                        AND a.group_key = 'access'
                        AND a.include_downstream = 1
                  );
                DELETE FROM part_group_members
                WHERE group_key = 'access'
                  AND EXISTS (
                      SELECT 1 FROM part_group_members p
                      WHERE p.project_id = part_group_members.project_id
                        AND p.part_id = part_group_members.part_id
                        AND p.principal_type = part_group_members.principal_type
                        AND p.principal_id = part_group_members.principal_id
                        AND p.group_key IN ('part_admin', 'part')
                  );
                DELETE FROM part_group_members
                WHERE group_key = 'part_admin'
                  AND EXISTS (
                      SELECT 1 FROM part_group_members p
                      WHERE p.project_id = part_group_members.project_id
                        AND p.part_id = part_group_members.part_id
                        AND p.principal_type = part_group_members.principal_type
                        AND p.principal_id = part_group_members.principal_id
                        AND p.group_key = 'part'
                  );
                UPDATE part_group_members SET group_key = 'part', role_level = 'access' WHERE group_key = 'access';
                UPDATE part_group_members SET group_key = 'part', role_level = 'admin' WHERE group_key = 'part_admin';
                UPDATE part_group_members SET group_key = 'drawing', role_level = 'admin' WHERE group_key = 'drawing_admin';
                UPDATE part_group_members SET group_key = 'annotset', role_level = 'admin' WHERE group_key = 'annotset_admin';
                UPDATE part_group_members SET group_key = 'metrology', role_level = 'admin' WHERE group_key = 'metrology_admin';
                UPDATE part_group_members SET group_key = 'measurement', role_level = 'admin' WHERE group_key = 'measurement_admin';
                COMMIT;
                "#,
            )
            .map_err(|e| format!("Failed to migrate legacy part_group_members: {e}"))?;
        }
        let teams_ddl: String = conn
            .query_row(
                "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type = 'table' AND name = 'teams'",
                [],
                |r| r.get(0),
            )
            .unwrap_or_default();
        if teams_ddl.to_ascii_uppercase().contains("UNIQUE") {
            conn.execute_batch(
                r#"
                PRAGMA foreign_keys = OFF;
                BEGIN IMMEDIATE;
                CREATE TABLE teams_migrated (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    parent_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
                    created_at TEXT NOT NULL
                );
                INSERT INTO teams_migrated (id, name, description, parent_id, created_at)
                SELECT id, name, description, parent_id, created_at FROM teams;
                DROP TABLE teams;
                ALTER TABLE teams_migrated RENAME TO teams;
                COMMIT;
                PRAGMA foreign_keys = ON;
                "#,
            )
            .map_err(|e| format!("Failed to migrate teams table uniqueness: {e}"))?;
        }
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_parent_name ON teams(COALESCE(parent_id, ''), name)",
            [],
        )
        .map_err(|e| format!("Failed to create teams sibling unique index: {e}"))?;
        conn.execute(
            "DELETE FROM project_group_members WHERE group_key != 'project_admin'",
            [],
        )
        .map_err(|e| format!("Failed to drop legacy project_access rows: {e}"))?;
        conn.execute(
            r#"
            INSERT OR IGNORE INTO project_group_members (id, project_id, group_key, principal_type, principal_id)
            SELECT 'prgm_legacy_' || project_id || '_' || user_id, project_id, 'project_admin', 'user', user_id
            FROM project_members
            WHERE is_project_admin = 1
            "#,
            [],
        )
        .map_err(|e| format!("Failed to backfill legacy project admins: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn migrates_legacy_role_presets_without_can_manage_simulation() {
        let dir = tempdir().unwrap();
        let db_path = dir.path().join("server.db");
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                r#"
                CREATE TABLE role_presets (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE,
                    description TEXT NOT NULL DEFAULT '',
                    is_builtin INTEGER NOT NULL DEFAULT 0,
                    can_manage_parts INTEGER NOT NULL DEFAULT 0,
                    can_manage_drawings INTEGER NOT NULL DEFAULT 0,
                    can_manage_annotsets INTEGER NOT NULL DEFAULT 0,
                    can_manage_metrology INTEGER NOT NULL DEFAULT 0,
                    can_manage_measurements INTEGER NOT NULL DEFAULT 0,
                    can_edit_contents INTEGER NOT NULL DEFAULT 0,
                    can_view INTEGER NOT NULL DEFAULT 1
                );
                INSERT INTO role_presets (id, name, description, is_builtin, can_manage_parts, can_manage_drawings, can_manage_annotsets, can_manage_metrology, can_manage_measurements, can_edit_contents, can_view)
                VALUES
                    ('role_part_admin', 'Part Admin', 'Legacy part admin', 1, 1, 1, 1, 1, 1, 1, 1),
                    ('role_viewer', 'Viewer', 'Legacy viewer', 1, 0, 0, 0, 0, 0, 0, 1);
                "#,
            )
            .unwrap();
        }

        let db = Db::open(dir.path()).unwrap();
        let conn = db.conn.lock().unwrap();
        let part_admin_sim: i64 = conn
            .query_row(
                "SELECT can_manage_simulation FROM role_presets WHERE id = 'role_part_admin'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let sim_admin_sim: i64 = conn
            .query_row(
                "SELECT can_manage_simulation FROM role_presets WHERE id = 'role_simulation_admin'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let viewer_sim: i64 = conn
            .query_row(
                "SELECT can_manage_simulation FROM role_presets WHERE id = 'role_viewer'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(part_admin_sim, 1);
        assert_eq!(sim_admin_sim, 1);
        assert_eq!(viewer_sim, 0);
    }
}
