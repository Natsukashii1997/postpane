//! A late claim must not hold the desktop snapshot lock or the driver
//! that returns other handoffs. Reserve only this id until its job exits.
//! The normal send claim and journal still decide whether it may send.
use super::*;
use std::sync::Arc;

#[derive(Default, Clone)]
pub(super) struct Jobs {
    pending: Arc<Mutex<HashMap<String, bool>>>,
}
pub(super) struct Job {
    jobs: Jobs,
    id: Option<String>,
}
impl Job {
    // An observation of a longer reply or a changed verdict while this job
    // held the slot needs a fresh projection even if this job did no work.
    pub(super) fn finish(&mut self) -> bool {
        let Some(id) = self.id.take() else {
            return false;
        };
        self.jobs
            .pending
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .remove(&id)
            .unwrap_or(false)
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        self.finish();
    }
}
impl Jobs {
    pub(super) fn reserve(&self, id: &str) -> Option<Job> {
        let mut pending = self.pending.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(dirty) = pending.get_mut(id) {
            *dirty = true;
            return None;
        }
        pending.insert(id.into(), false);
        Some(Job {
            jobs: self.clone(),
            id: Some(id.into()),
        })
    }
}
impl Desk {
    // Do not enter track(), the backend lock or a synchronous delivery
    // here. Paused answers and requests to repair a tail still need the
    // normal pass. The same per-id job, claim and verdict checks apply.
    pub(super) fn dispatch_ready(&self, app: &tauri::AppHandle) {
        let ready = self
            .lock()
            .list
            .iter()
            .filter(|h| h.has_origin())
            .filter_map(|h| {
                h.next()
                    .filter(|n| *n != Next::Format)
                    .map(|n| (h.id.clone(), n))
            })
            .collect::<Vec<_>>();
        for (id, next) in ready {
            self.start_back(app.clone(), &id, Some(next));
        }
    }

    pub(super) fn run_back(
        &self,
        lines: &dyn Lines,
        id: &str,
        next: Option<Next>,
        now: i64,
    ) -> bool {
        let Some(app) = lines
            .delivery_host()
            .filter(|_| self.lock().get(id).is_some_and(Handoff::has_origin))
        else {
            return self.return_one(lines, id, next, now);
        };
        self.start_back(app, id, next);
        false
    }

    fn start_back(&self, app: tauri::AppHandle, id: &str, next: Option<Next>) {
        let Some(mut job) = self.returning.reserve(id) else {
            return;
        };
        let id = id.to_owned();
        tauri::async_runtime::spawn_blocking(move || {
            let Some(desk) = app.try_state::<Desk>() else {
                return;
            };
            let changed = desk.return_one(&AppLines(&app), &id, next, now_ms());
            let again = job.finish();
            if changed || again {
                republish(&app)
            }
        });
    }

    fn return_one(&self, lines: &dyn Lines, id: &str, next: Option<Next>, now: i64) -> bool {
        match next {
            Some(next) => self.auto_back(lines, id, next, now),
            None => self.hand_held(lines, id, now),
        }
    }
}
