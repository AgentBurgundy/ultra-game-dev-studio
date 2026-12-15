//! Compact records for worker activity. Never copy provider payloads, tool
//! titles, prompts, or file names into the permission history.
use super::{now, Store};
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::Value;

pub(super) fn initialize(db: &mut Connection) -> rusqlite::Result<()> {
    let tx = db.transaction()?;
    // Older installs recorded zero when the provider omitted usage. Migrate
    // those rows, preserving reported zeroes and manually entered token counts.
    let migrated: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('usage') WHERE name='missing')",
        [],
        |r| r.get(0),
    )?;
    if !migrated {
        tx.execute_batch(
            "ALTER TABLE usage ADD COLUMN missing INTEGER NOT NULL DEFAULT 0;
             ALTER TABLE usage ADD COLUMN job_id INTEGER;
             UPDATE usage SET missing=1, cost_usd=NULL
             WHERE input_tokens=0 AND output_tokens=0 AND cache_read_tokens=0
               AND cache_write_5m_tokens=0 AND cache_write_1h_tokens=0
               AND CASE WHEN json_valid(raw) THEN
                    COALESCE(json_type(raw,'$.inputTokens'),json_type(raw,'$.input_tokens'),'') NOT IN ('integer','real')
                    OR COALESCE(json_type(raw,'$.outputTokens'),json_type(raw,'$.output_tokens'),'') NOT IN ('integer','real')
                   ELSE 1 END;",
        )?;
    }
    tx.execute_batch(
        "CREATE INDEX IF NOT EXISTS usage_by_job ON usage(job_id) WHERE job_id IS NOT NULL;
         CREATE TABLE IF NOT EXISTS worker_decisions (
             id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, job_id INTEGER NOT NULL,
             at INTEGER NOT NULL, provider TEXT NOT NULL, category TEXT NOT NULL,
             decision TEXT NOT NULL, duration TEXT NOT NULL, source TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS decisions_by_project ON worker_decisions(project_id,id);
         CREATE TABLE IF NOT EXISTS worker_attempts (
             job_id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, build_id INTEGER,
             build_slot INTEGER, trial TEXT, role TEXT NOT NULL, agent TEXT NOT NULL,
             started INTEGER NOT NULL, ended INTEGER, status TEXT NOT NULL, applied INTEGER NOT NULL DEFAULT 0
         );
         CREATE INDEX IF NOT EXISTS attempts_by_project ON worker_attempts(project_id,job_id);
         CREATE TABLE IF NOT EXISTS build_checkpoints (
             plan_id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL,
             version INTEGER NOT NULL, revision INTEGER NOT NULL, edit_version INTEGER NOT NULL,
             saved_at INTEGER NOT NULL, state TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS checkpoints_by_project ON build_checkpoints(project_id,plan_id);
         CREATE TRIGGER IF NOT EXISTS attempt_status AFTER UPDATE OF payload ON studio_jobs
             WHEN json_valid(NEW.payload)
             BEGIN
                 UPDATE worker_attempts SET status=json_extract(NEW.payload,'$.status'),
                    ended=json_extract(NEW.payload,'$.ended'),
                    applied=COALESCE(json_extract(NEW.payload,'$.applied'),0)
                 WHERE job_id=NEW.id;
             END;",
    )?;
    tx.commit()
}

#[derive(Clone, Debug, Serialize)]
pub struct Attempt {
    pub job_id: i64,
    pub build_id: Option<i64>,
    pub build_slot: Option<i64>,
    pub trial: Option<String>,
    pub role: String,
    pub agent: String,
    pub started: i64,
    pub ended: Option<i64>,
    pub status: String,
    pub applied: bool,
    pub accepted: Option<bool>,
    pub turns: i64,
    pub cost_usd: f64,
    pub unpriced_turns: i64,
    pub missing_turns: i64,
}

pub(super) fn attempts(db: &Connection, project: i64) -> rusqlite::Result<Vec<Attempt>> {
    let mut stmt = db.prepare(
        "SELECT a.job_id,a.build_id,a.build_slot,a.trial,a.role,a.agent,a.started,a.ended,a.status,a.applied,
            COUNT(u.id),COALESCE(SUM(u.cost_usd),0),
            COUNT(*) FILTER (WHERE u.missing=0 AND u.cost_usd IS NULL),
            COUNT(*) FILTER (WHERE u.missing=1),
            CASE WHEN a.role IN ('orchestrator','review','import') OR a.build_slot IS NULL THEN NULL
                 WHEN json_extract(b.state,'$.links.' || a.build_slot) <> a.job_id THEN 0
                 WHEN json_extract(b.state,'$.links.' || a.build_slot) = a.job_id
                    AND (json_extract(b.state,'$.complete')=1
                         OR (a.role='concept' AND json_extract(b.state,'$.review')='approved'))
                    THEN 1
                 ELSE NULL END
         FROM worker_attempts a LEFT JOIN usage u ON u.job_id=a.job_id AND u.project_id=a.project_id
         LEFT JOIN build_checkpoints b ON b.plan_id=a.build_id AND b.project_id=a.project_id
         WHERE a.project_id=?1 GROUP BY a.job_id ORDER BY a.job_id DESC",
    )?;
    let rows = stmt.query_map([project], |r| {
        Ok(Attempt {
            job_id: r.get(0)?, build_id: r.get(1)?, build_slot: r.get(2)?, trial: r.get(3)?,
            role: r.get(4)?, agent: r.get(5)?, started: r.get(6)?, ended: r.get(7)?,
            status: r.get(8)?, applied: r.get(9)?, turns: r.get(10)?, cost_usd: r.get(11)?,
            unpriced_turns: r.get(12)?, missing_turns: r.get(13)?,
            accepted: r.get(14)?,
        })
    })?;
    rows.collect()
}

#[derive(Debug, Serialize)]
pub struct WorkerDecision {
    pub at: i64,
    pub project_id: i64,
    pub job_id: i64,
    pub provider: String,
    pub category: String,
    pub decision: String,
    pub duration: String,
    pub source: String,
}

impl Store {
    pub(crate) fn log_decision(&self, project: i64, job: i64, provider: &str,
        request: &Value, option_id: &str, source: &'static str) -> Result<(),String> {
        let category = match request.pointer("/params/toolCall/kind").and_then(Value::as_str) {
            Some(kind @ ("read"|"edit"|"delete"|"move"|"search"|"execute"|"think"|"fetch"|"switch_mode")) => kind,
            _ => "other",
        };
        let selected = request.pointer("/params/options").and_then(Value::as_array)
            .and_then(|options| options.iter().find(|o| o["optionId"] == option_id))
            .and_then(|o| o["kind"].as_str());
        let (decision, duration) = match selected {
            Some("allow_once") => ("allow","once"),
            Some("allow_always") => ("allow","persistent"),
            Some("reject_once") => ("deny","once"),
            Some("reject_always") => ("deny","persistent"),
            _ => ("other","unknown"),
        };
        self.conn.lock().map_err(|e|e.to_string())?.execute(
            "INSERT INTO worker_decisions(project_id,job_id,at,provider,category,decision,duration,source)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            params![project,job,now(),provider,category,decision,duration,source],
        ).map_err(|e|e.to_string())?;
        Ok(())
    }

    pub fn worker_permission_history(&self, project: i64) -> Result<Vec<WorkerDecision>,String> {
        let db = self.conn.lock().map_err(|e|e.to_string())?;
        let mut stmt = db.prepare(
            "SELECT at,project_id,job_id,provider,category,decision,duration,source
             FROM worker_decisions WHERE project_id=?1 ORDER BY id DESC",
        ).map_err(|e|e.to_string())?;
        let rows = stmt.query_map([project], |r| Ok(WorkerDecision {
            at:r.get(0)?, project_id:r.get(1)?, job_id:r.get(2)?, provider:r.get(3)?,
            category:r.get(4)?, decision:r.get(5)?, duration:r.get(6)?, source:r.get(7)?,
        })).map_err(|e|e.to_string())?;
        rows.collect::<rusqlite::Result<_>>().map_err(|e|e.to_string())
    }

    // Called under the hub's launch lock. This is a threshold on reported
    // project estimates, not a guarantee about provider-side charges.
    pub(crate) fn check_budget(&self, project:i64, cap:f64, conservative:bool, running:bool) -> Result<(),String> {
        if cap == 0.0 { return Ok(()); }
        if !cap.is_finite() || cap < 0.0 { return Err("Choose a positive project limit or clear it.".into()); }
        let (spent,unpriced,missing):(f64,i64,i64) = self.conn.lock().map_err(|e|e.to_string())?
            .query_row("SELECT COALESCE(SUM(cost_usd),0),
                      COUNT(*) FILTER (WHERE cost_usd IS NULL AND missing=0),
                      COUNT(*) FILTER (WHERE missing=1) FROM usage WHERE project_id=?1",
                [project], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?))).map_err(|e|e.to_string())?;
        if spent >= cap {
            return Err(format!("Project limit reached. Reported estimates total ${spent:.2} of ${cap:.2}. Review usage and raise the limit in Game brief to continue."));
        }
        if missing > 0 {
            return Err(format!("Missing usage reports for {missing} turns. Check provider billing before clearing the project limit in Game brief."));
        }
        if unpriced > 0 {
            return Err(format!("Unknown prices for {unpriced} turns. Check model pricing in Usage before clearing the project limit in Game brief."));
        }
        if conservative && running && spent >= 0.8 * cap {
            return Err("Budget queue: waiting for active workers to report usage before starting another assignment.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::UsageRecord;
    use std::path::Path;

    #[test]
    fn usage_coverage_counts_individual_missing_and_unpriced_turns() {
        let store=Store::open(Path::new(":memory:")).unwrap();
        let id=store.create_project("Demo","demo").unwrap().id;
        let empty=store.create_project("Empty","empty").unwrap().id;
        let turn=|cost,missing|store.record_turn(&UsageRecord{
            agent:"test".into(),model:"same".into(),project_id:id,cost_usd:cost,..Default::default()
        },None,missing).unwrap();
        turn(Some(0.5),false);
        turn(None,false);
        let mixed=store.ledger(id).unwrap();
        assert_eq!(mixed.rows.len(),1);
        assert_eq!((mixed.total_turns,mixed.unpriced_turns,mixed.missing_turns),(2,1,0));
        assert_eq!(mixed.total_cost_usd,0.5);
        assert!(store.check_budget(id,1.0,false,false).unwrap_err().contains("Unknown prices"));
        turn(Some(0.0),false);
        turn(Some(0.0),true);
        let ledger=store.ledger(id).unwrap();
        assert_eq!((ledger.total_turns,ledger.unpriced_turns,ledger.missing_turns),(4,1,1));
        assert_eq!(ledger.total_cost_usd,0.5);
        assert!(store.check_budget(id,1.0,false,false).unwrap_err().contains("Missing usage"));
        assert!(store.check_budget(id,0.0,false,false).is_ok());
        let totals=store.project_totals().unwrap();
        let a=totals.iter().find(|t|t.project_id==id).unwrap();
        assert_eq!((a.turns,a.unpriced_turns,a.missing_turns,a.cost_usd),(4,1,1,0.5));
        let b=totals.iter().find(|t|t.project_id==empty).unwrap();
        assert_eq!((b.turns,b.unpriced_turns,b.missing_turns),(0,0,0));
    }

    #[test]
    fn existing_database_migrates_missing_telemetry_idempotently() {
        let mut db=Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE studio_jobs(id INTEGER,payload TEXT);
            CREATE TABLE usage(input_tokens INTEGER,output_tokens INTEGER,cache_read_tokens INTEGER,
                cache_write_5m_tokens INTEGER,cache_write_1h_tokens INTEGER,cost_usd REAL,raw TEXT);").unwrap();
        for raw in ["null","{}",r#"{"inputTokens":0,"outputTokens":0}"#] {
            db.execute("INSERT INTO usage VALUES(0,0,0,0,0,0,?1)",[raw]).unwrap();
        }
        initialize(&mut db).unwrap();
        initialize(&mut db).unwrap();
        let (missing,priced):(i64,i64)=db.query_row("SELECT SUM(missing), COUNT(cost_usd) FROM usage",[],
            |r|Ok((r.get(0)?,r.get(1)?))).unwrap();
        assert_eq!((missing,priced),(2,1));
    }
}
