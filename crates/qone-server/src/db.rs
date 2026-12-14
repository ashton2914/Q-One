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

    fn migrate(&self) -> Result<(), String> {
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
            "#,
        )
        .map_err(|e| format!("Failed to run SQLite migrations: {e}"))?;
        Ok(())
    }
}
