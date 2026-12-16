//! A plan checkpoint is accepted only at the expected revision. The renderer
//! owns scheduling and edits, while the host owns plan/job identity and links.
use super::{now, Hub, Job, Store};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

#[derive(Clone,Serialize)]
pub struct BuildState {
    pub version:i64,
    pub revision:i64,
    pub edit_version:i64,
    pub saved_at:i64,
    pub state:Value,
}

impl Hub {
    pub(crate) fn checkpoint_build(&self,store:&Store,project:i64,plan:i64,expected:i64,state:&Value)->Result<i64,String>{
        let _active=self.active.lock().map_err(|e|e.to_string())?;
        let revision=store.save_build_state(project,plan,expected,state)?;
        if state["complete"]==true || state["stopped"]==true ||
            (state["active"]!=true && state["changing"]!=true && state["issue"].as_str().is_some_and(|s|!s.is_empty())) {
            let mut policy=self.worker_approvals.lock().map_err(|e|e.to_string())?;
            if policy.get(&project).is_some_and(|g|g.build_id==Some(plan)){policy.remove(&project);}
        }
        Ok(revision)
    }
}

impl Store {
    pub(crate) fn save_build_state(&self,project:i64,plan:i64,expected:i64,state:&Value)->Result<i64,String>{
        let links=state.get("links").and_then(Value::as_object).ok_or("Missing build links.")?;
        let edit=state.get("editVersion").map_or(Some(0),Value::as_i64).ok_or("Invalid edit version.")?;
        let encoded=serde_json::to_string(state).map_err(|e|e.to_string())?;
        if !(0..9_007_199_254_740_991).contains(&expected) || edit<0 || state["id"]!=plan || state["project"]!=project ||
            encoded.len()>2*1024*1024 || links.len()>512 {
            return Err("Check the build identity, version and edit size.".into())
        }
        let mut db=self.conn.lock().map_err(|e|e.to_string())?;
        let tx=db.transaction().map_err(|e|e.to_string())?;
        let valid:bool=tx.query_row("SELECT EXISTS(SELECT 1 FROM studio_jobs WHERE project_id=?1 AND id=?2
            AND json_extract(payload,'$.spec.role')='orchestrator')", [project,plan], |r|r.get(0)).map_err(|e|e.to_string())?;
        if !valid{return Err("This project no longer has that plan.".into())}
        {
            let mut check=tx.prepare("SELECT EXISTS(SELECT 1 FROM studio_jobs j LEFT JOIN worker_attempts a ON j.id=a.job_id
                WHERE j.project_id=?1 AND j.id=?2 AND j.id<>?3 AND a.trial IS NULL
                  AND (a.build_id IS NULL OR a.build_id=?3)
                  AND (a.build_slot IS NULL OR a.build_slot=?4))").map_err(|e|e.to_string())?;
            for (slot,id) in links {
                let slot=slot.parse::<i64>().map_err(|_|"Invalid build slot.")?;
                let child=id.as_i64().ok_or("Invalid build link.")?;
                let belongs:bool=check.query_row([project,child,plan,slot], |r|r.get(0)).map_err(|e|e.to_string())?;
                if !belongs{return Err("An assignment does not match this build.".into())}
            }
        }
        let saved=if expected==0{
            tx.execute("INSERT OR IGNORE INTO build_checkpoints(plan_id,project_id,version,revision,edit_version,saved_at,state)
                VALUES(?1,?2,1,1,?3,?4,?5)",params![plan,project,edit,now() as i64,encoded])
        }else{
            tx.execute("UPDATE build_checkpoints SET revision=revision+1,edit_version=?3,saved_at=?4,state=?5
                WHERE plan_id=?1 AND project_id=?2 AND version=1 AND revision=?6 AND edit_version<=?3",
                params![plan,project,edit,now() as i64,encoded,expected])
        }.map_err(|e|e.to_string())?;
        if saved!=1{return Err("Another build edit was saved. Reopen Studio to load it before continuing.".into())}
        tx.commit().map_err(|e|e.to_string())?;
        Ok(expected+1)
    }

    pub(super) fn restore_builds(&self,jobs:&mut Vec<Job>,project:i64)->Result<(),String>{
        let db=self.conn.lock().map_err(|e|e.to_string())?;
        // Retries can push the original plan or a completed sibling outside
        // the recent-jobs window. Read only the IDs that the last plan needs.
        let mut linked=db.prepare("WITH latest AS (
             SELECT plan_id,state FROM build_checkpoints WHERE project_id=?1 ORDER BY plan_id DESC LIMIT 1
           ) SELECT id,payload FROM studio_jobs WHERE project_id=?1 AND id IN (
             SELECT plan_id FROM latest UNION SELECT v.value FROM latest JOIN json_each(latest.state,'$.links') v
           ) AND id NOT IN (SELECT value FROM json_each(?2))").map_err(|e|e.to_string())?;
        let seen=serde_json::to_string(&jobs.iter().map(|j|j.id).collect::<Vec<_>>()).map_err(|e|e.to_string())?;
        let missing=linked.query_map(params![project,seen],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?))).map_err(|e|e.to_string())?;
        for row in missing{
            let (id,payload)=row.map_err(|e|e.to_string())?;
            let mut job:Job=serde_json::from_str(&payload).map_err(|_|"A saved assignment could not be read.")?;
            job.id=id;
            job.applied_patch=None;
            if job.ended.is_none(){
                job.status="interrupted".into();
                job.activity="Studio closed during this task. Check the working tree before retrying.".into();
            }
            jobs.push(job);
        }
        jobs.sort_by_key(|j|std::cmp::Reverse(j.id));
        let mut query=db.prepare("SELECT version,revision,edit_version,saved_at,state FROM build_checkpoints
            WHERE project_id=?1 AND plan_id=?2").map_err(|e|e.to_string())?;
        for job in jobs.iter_mut().filter(|j|j.spec.role=="orchestrator"){
            let row=query.query_row([project,job.id], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get::<_,String>(4)?)))
                .optional().map_err(|e|e.to_string())?;
            if let Some((version,revision,edit_version,saved_at,encoded))=row {
                if version!=1 {return Err("Update Studio to restore this build version.".into())}
                let state=serde_json::from_str(&encoded).map_err(|_|"The saved build state could not be read.")?;
                job.run_state=Some(BuildState{version,revision,edit_version,saved_at,state});
            }
        }
        Ok(())
    }
}
