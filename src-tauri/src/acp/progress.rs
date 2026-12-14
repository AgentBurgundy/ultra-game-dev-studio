//! A session may spend a long time building assets. Only the absence of
//! work consumes the idle allowance. Never count a pending human decision.
use serde_json::Value;
use tokio::sync::{oneshot, watch};
use tokio::time::{sleep_until, Duration, Instant};

const IDLE: Duration = Duration::from_secs(30 * 60);

#[derive(Clone, Copy)]
struct State {
    last: Instant,
    approvals: usize,
}

#[derive(Clone)]
pub(super) struct Progress(watch::Sender<State>);

pub(super) struct Approval(watch::Sender<State>);

impl Drop for Approval {
    fn drop(&mut self) {
        self.0.send_modify(|s| {
            s.approvals -= 1;
            s.last = Instant::now();
        });
    }
}

impl Progress {
    pub fn new() -> Self {
        Self(watch::channel(State { last: Instant::now(), approvals: 0 }).0)
    }

    pub fn approval(&self) -> Approval {
        self.0.send_modify(|s| s.approvals += 1);
        Approval(self.0.clone())
    }

    pub fn update(&self, kind: &str, update: &Value) {
        // Catalogs, usage counters, and other housekeeping cannot keep
        // a stuck job alive. Do not retain the text or tool payload.
        let working = match kind {
            "agent_message_chunk" | "agent_thought_chunk" => update.pointer("/content/text")
                .and_then(Value::as_str).is_some_and(|s| !s.is_empty()),
            "tool_call" | "plan" => true,
            "tool_call_update" => update.get("status").is_some()
                || update.get("content").is_some() || update.get("rawOutput").is_some(),
            _ => false,
        };
        if working {
            self.0.send_modify(|s| s.last = Instant::now());
        }
    }

    pub async fn wait(&self, mut reply: oneshot::Receiver<Value>) -> Result<Value, String> {
        let start = Instant::now();
        let mut events = self.0.subscribe();
        loop {
            let state = *events.borrow_and_update();
            let deadline = state.last.max(start) + IDLE;
            tokio::select! {
                biased;
                result = &mut reply => return result.map_err(|_| "agent closed the connection".into()),
                _ = events.changed() => continue,
                _ = sleep_until(deadline), if state.approvals == 0 => {
                    return Err("No agent progress for 30 minutes. Check saved work before continuing.".into());
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::time::advance;

    #[tokio::test(start_paused = true)]
    async fn rig_export_and_checks_may_cross_the_old_deadline() {
        let progress = Progress::new();
        let (tx, rx) = oneshot::channel();
        let run = progress.clone();
        let task = tokio::spawn(async move { run.wait(rx).await });
        tokio::task::yield_now().await;
        for _ in 0..3 {
            advance(Duration::from_secs(27 * 60)).await;
            progress.update("tool_call_update", &json!({"status":"completed"}));
            tokio::task::yield_now().await;
            assert!(!task.is_finished());
        }
        tx.send(json!({"result":"ok"})).unwrap();
        assert_eq!(task.await.unwrap().unwrap()["result"], "ok");
    }

    #[tokio::test(start_paused = true)]
    async fn pending_decisions_pause_idle_until_the_final_answer() {
        let progress = Progress::new();
        let (tx, rx) = oneshot::channel();
        let run = progress.clone();
        let task = tokio::spawn(async move { run.wait(rx).await });
        tokio::task::yield_now().await;
        let a = progress.approval();
        let b = progress.approval();
        tokio::task::yield_now().await;
        advance(IDLE * 2).await;
        drop(a);
        tokio::task::yield_now().await;
        advance(IDLE * 2).await;
        drop(b);
        tokio::task::yield_now().await;
        advance(IDLE / 2).await;
        tx.send(json!({"result":"approved"})).unwrap();
        assert!(task.await.unwrap().is_ok());
    }

    #[tokio::test(start_paused = true)]
    async fn housekeeping_does_not_extend_a_silent_session() {
        let progress = Progress::new();
        let (_tx, rx) = oneshot::channel();
        let run = progress.clone();
        let task = tokio::spawn(async move { run.wait(rx).await });
        tokio::task::yield_now().await;
        advance(IDLE / 2).await;
        progress.update("usage_update", &json!({}));
        progress.update("agent_message_chunk", &json!({"content":{"text":""}}));
        let before = Instant::now();
        assert!(task.await.unwrap().unwrap_err().contains("No agent progress"));
        assert_eq!(before.elapsed(), IDLE / 2);
    }
}
