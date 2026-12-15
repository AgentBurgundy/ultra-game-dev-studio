use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[path = "worker_records.rs"]
mod worker_records;
pub use worker_records::{Attempt, WorkerDecision};

#[derive(Serialize, Clone, Debug)]
pub struct Project {
    pub id: i64,
    pub name: String,
    pub path: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct ProbeRecord {
    pub id: String,
    pub ok: bool,
    pub detail: String,
    pub probed_at: i64,
}

#[derive(Serialize, Clone, Debug)]
pub struct ProjectTotal {
    pub project_id: i64,
    pub name: String,
    pub turns: i64,
    pub cost_usd: f64,
    pub unpriced_turns: i64,
    pub missing_turns: i64,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct UsageRecord {
    pub project_id: i64,
    pub agent: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_read_tokens: i64,
    pub cache_write_5m_tokens: i64,
    pub cache_write_1h_tokens: i64,
    pub cost_usd: Option<f64>,
    pub raw: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct LedgerRow {
    pub agent: String,
    pub model: String,
    pub turns: i64,
    pub input_tokens: i64,
    pub output_tokens: i64,
    pub cache_read_tokens: i64,
    pub cache_write_tokens: i64,
    pub cost_usd: f64,
    pub priced: bool,
    pub unpriced_turns: i64,
    pub missing_turns: i64,
}

#[derive(Serialize, Clone, Debug)]
pub struct Ledger {
    pub rows: Vec<LedgerRow>,
    pub attempts: Vec<Attempt>,
    pub total_turns: i64,
    pub total_input: i64,
    pub total_output: i64,
    pub total_cache_read: i64,
    pub total_cache_write: i64,
    pub total_cost_usd: f64,
    pub unpriced_turns: i64,
    pub missing_turns: i64,
}

#[derive(Clone)]
pub struct Store {
    pub(crate) conn: Arc<Mutex<Connection>>,
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl Store {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let mut conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                path TEXT NOT NULL,
                created_at INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                agent TEXT NOT NULL,
                model TEXT NOT NULL,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                cache_read_tokens INTEGER NOT NULL DEFAULT 0,
                cache_write_5m_tokens INTEGER NOT NULL DEFAULT 0,
                cache_write_1h_tokens INTEGER NOT NULL DEFAULT 0,
                cost_usd REAL,
                raw TEXT NOT NULL,
                created_at INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS studio_ollama (id INTEGER PRIMARY KEY, settings TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS engine_mode (project_id INTEGER PRIMARY KEY, mode TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS studio_provider_policy (project_id INTEGER PRIMARY KEY, rules TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS studio_adapters (
                project_id INTEGER PRIMARY KEY, path TEXT NOT NULL, acp INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS studio_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, payload TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS studio_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id INTEGER NOT NULL,
                payload TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS studio_jobs_by_project ON studio_jobs(project_id,id);
             CREATE INDEX IF NOT EXISTS studio_jobs_by_trial ON studio_jobs(
                project_id, CASE WHEN json_valid(payload) THEN json_extract(payload,'$.spec.engine') IS 'Asset trial' ELSE 0 END, id
             );
             CREATE TABLE IF NOT EXISTS probes (
                id TEXT PRIMARY KEY,
                ok INTEGER NOT NULL,
                detail TEXT NOT NULL,
                probed_at INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS usage_project_idx ON usage(project_id);",
        )
        .map_err(|e| e.to_string())?;
        worker_records::initialize(&mut conn).map_err(|e|e.to_string())?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)) })
    }

    pub fn create_project(&self, name: &str, path: &str) -> Result<Project, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO projects (name, path, created_at) VALUES (?1, ?2, ?3)",
            params![name, path, now()],
        )
        .map_err(|e| e.to_string())?;
        Ok(Project { id: conn.last_insert_rowid(), name: name.to_string(), path: path.to_string() })
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, name, path FROM projects ORDER BY id DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Project { id: r.get(0)?, name: r.get(1)?, path: r.get(2)? })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    /// A drivability probe is a real headless turn, so its result is kept
    /// and reused instead of being paid for again on every launch.
    pub fn save_probe(&self, id: &str, ok: bool, detail: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO probes (id, ok, detail, probed_at) VALUES (?1, ?2, ?3, ?4)",
            params![id, ok as i64, detail, now()],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn probes(&self) -> Result<Vec<ProbeRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, ok, detail, probed_at FROM probes")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProbeRecord {
                    id: r.get(0)?,
                    ok: r.get::<_, i64>(1)? != 0,
                    detail: r.get(2)?,
                    probed_at: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    /// Spend per project, so a project can be compared with another without
    /// switching to it first.
    pub fn project_totals(&self) -> Result<Vec<ProjectTotal>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.name, COUNT(u.id), COALESCE(SUM(u.cost_usd), 0),
                        COUNT(*) FILTER (WHERE u.missing = 0 AND u.cost_usd IS NULL),
                        COUNT(*) FILTER (WHERE u.missing = 1)
                 FROM projects p LEFT JOIN usage u ON u.project_id = p.id
                 GROUP BY p.id, p.name ORDER BY p.id DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProjectTotal {
                    project_id: r.get(0)?,
                    name: r.get(1)?,
                    turns: r.get(2)?,
                    cost_usd: r.get(3)?,
                    unpriced_turns: r.get(4)?,
                    missing_turns: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn record_usage(&self, u: &UsageRecord) -> Result<(), String> {
        self.record_turn(u, None, false)
    }

    pub(crate) fn record_turn(&self, u: &UsageRecord, job_id: Option<i64>, missing: bool) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO usage (project_id, agent, model, input_tokens, output_tokens,
                cache_read_tokens, cache_write_5m_tokens, cache_write_1h_tokens, cost_usd, raw, created_at, job_id, missing)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)",
            params![
                u.project_id, u.agent, u.model, u.input_tokens, u.output_tokens,
                u.cache_read_tokens, u.cache_write_5m_tokens, u.cache_write_1h_tokens,
                if missing { None } else { u.cost_usd }, u.raw, now(), job_id, missing
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn ledger(&self, project_id: i64) -> Result<Ledger, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT agent, model, COUNT(*),
                        SUM(input_tokens), SUM(output_tokens),
                        SUM(cache_read_tokens),
                        SUM(cache_write_5m_tokens + cache_write_1h_tokens),
                        SUM(COALESCE(cost_usd, 0)),
                        COUNT(*) FILTER (WHERE cost_usd IS NULL AND missing = 0),
                        COUNT(*) FILTER (WHERE missing = 1)
                 FROM usage WHERE project_id = ?1
                 GROUP BY agent, model ORDER BY SUM(COALESCE(cost_usd,0)) DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                let unpriced: i64 = r.get(8)?;
                let missing: i64 = r.get(9)?;
                Ok(LedgerRow {
                    agent: r.get(0)?,
                    model: r.get(1)?,
                    turns: r.get(2)?,
                    input_tokens: r.get(3)?,
                    output_tokens: r.get(4)?,
                    cache_read_tokens: r.get(5)?,
                    cache_write_tokens: r.get(6)?,
                    cost_usd: r.get(7)?,
                    priced: unpriced == 0 && missing == 0,
                    unpriced_turns: unpriced,
                    missing_turns: missing,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut ledger = Ledger {
            attempts: worker_records::attempts(&conn, project_id).map_err(|e|e.to_string())?,
            rows: Vec::new(),
            total_turns: 0,
            total_input: 0,
            total_output: 0,
            total_cache_read: 0,
            total_cache_write: 0,
            total_cost_usd: 0.0,
            unpriced_turns: 0,
            missing_turns: 0,
        };
        for r in rows {
            let row = r.map_err(|e| e.to_string())?;
            ledger.total_turns += row.turns;
            ledger.total_input += row.input_tokens;
            ledger.total_output += row.output_tokens;
            ledger.total_cache_read += row.cache_read_tokens;
            ledger.total_cache_write += row.cache_write_tokens;
            ledger.total_cost_usd += row.cost_usd;
            ledger.unpriced_turns += row.unpriced_turns;
            ledger.missing_turns += row.missing_turns;
            ledger.rows.push(row);
        }
        Ok(ledger)
    }
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ledger_aggregates_and_flags_unpriced() {
        let dir = std::env::temp_dir().join("ugds_store_test");
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::open(&dir.join("t.sqlite3")).unwrap();
        let p = store.create_project("demo", "C:/demo").unwrap();

        store
            .record_usage(&UsageRecord {
                project_id: p.id,
                agent: "mcode".into(),
                model: "MiniMax-M4".into(),
                input_tokens: 100,
                output_tokens: 10,
                cache_read_tokens: 5,
                cache_write_5m_tokens: 0,
                cache_write_1h_tokens: 0,
                cost_usd: None,
                raw: "{}".into(),
            })
            .unwrap();

        store
            .record_usage(&UsageRecord {
                project_id: p.id,
                agent: "claude".into(),
                model: "claude-opus-5-5".into(),
                input_tokens: 200,
                output_tokens: 20,
                cache_read_tokens: 0,
                cache_write_5m_tokens: 0,
                cache_write_1h_tokens: 1000,
                cost_usd: Some(0.05),
                raw: "{}".into(),
            })
            .unwrap();

        let l = store.ledger(p.id).unwrap();
        assert_eq!(l.total_turns, 2);
        assert_eq!(l.total_input, 300);
        assert_eq!(l.total_output, 30);
        assert_eq!(l.total_cache_read, 5);
        assert_eq!(l.total_cache_write, 1000);
        assert_eq!(l.unpriced_turns, 1);
        assert!((l.total_cost_usd - 0.05).abs() < 1e-9);
        assert_eq!(l.rows.len(), 2);
        // Ordered by cost descending, so the priced row comes first.
        assert_eq!(l.rows[0].agent, "claude");
        assert!(l.rows[0].priced);
        assert!(!l.rows[1].priced);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn probes_are_saved_and_replaced() {
        let dir = std::env::temp_dir().join("ugds_store_probe_test");
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::open(&dir.join("t.sqlite3")).unwrap();
        assert!(store.probes().unwrap().is_empty());

        store.save_probe("mcode", true, "ok").unwrap();
        store.save_probe("claude", false, "boom").unwrap();
        assert_eq!(store.probes().unwrap().len(), 2);

        store.save_probe("mcode", false, "later").unwrap();
        let all = store.probes().unwrap();
        assert_eq!(all.len(), 2, "a re-probe must replace, not duplicate");
        let m = all.iter().find(|p| p.id == "mcode").unwrap();
        assert!(!m.ok);
        assert_eq!(m.detail, "later");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn totals_are_kept_per_project() {
        let dir = std::env::temp_dir().join("ugds_store_totals_test");
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::open(&dir.join("t.sqlite3")).unwrap();
        let a = store.create_project("a", "C:/a").unwrap();
        let b = store.create_project("b", "C:/b").unwrap();

        for cost in [Some(0.25), Some(0.75)] {
            store
                .record_usage(&UsageRecord {
                    project_id: a.id,
                    agent: "mcode".into(),
                    model: "m".into(),
                    cost_usd: cost,
                    ..Default::default()
                })
                .unwrap();
        }
        store
            .record_usage(&UsageRecord {
                project_id: b.id,
                agent: "mcode".into(),
                model: "m".into(),
                cost_usd: None,
                ..Default::default()
            })
            .unwrap();

        let totals = store.project_totals().unwrap();
        assert_eq!(totals.len(), 2);
        let ta = totals.iter().find(|t| t.project_id == a.id).unwrap();
        assert_eq!(ta.turns, 2);
        assert!((ta.cost_usd - 1.0).abs() < 1e-9);
        let tb = totals.iter().find(|t| t.project_id == b.id).unwrap();
        assert_eq!(tb.turns, 1);
        assert!(tb.cost_usd.abs() < 1e-9, "an unpriced turn adds no cost");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn projects_are_isolated() {
        let dir = std::env::temp_dir().join("ugds_store_test2");
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::open(&dir.join("t.sqlite3")).unwrap();
        let a = store.create_project("a", "C:/a").unwrap();
        let b = store.create_project("b", "C:/b").unwrap();
        store
            .record_usage(&UsageRecord {
                project_id: a.id,
                agent: "mcode".into(),
                model: "MiniMax-M4".into(),
                input_tokens: 42,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(store.ledger(a.id).unwrap().total_input, 42);
        assert_eq!(store.ledger(b.id).unwrap().total_turns, 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
