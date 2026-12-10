//! What the ChatGPT extension says is booked in order on its own thread.
//! The channel's reading thread only queues messages, so bookkeeping that
//! waits for a notice cannot hold up the word that wakes a sender (#444).
//! Senders wait, with a time limit, for the queued messages that came before
//! their confirmation before checking the writing gate or booking `sent`.
//! Prompt ids distinguish replies first; text matching is only the fallback.
//! Driving may send words through the channel and wait for word that they
//! went in, and only the reading thread brings that word; the sidebar's
//! refresh drives too (`projection`) and waits for the backend, which the
//! data thread may hold while it waits for such word itself. Both are done
//! on threads of their own (#440).
use serde_json::Value;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{sync_channel, SyncSender, TrySendError};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum ListenerWait {
    Ready,
    Behind,
    Broken,
}

#[derive(Default)]
struct Position {
    queued: u64,
    processed: u64,
    broken: bool,
}

/// Orders listener bookkeeping against sends that the channel acknowledges
/// before calling its listener.
#[derive(Default)]
pub(super) struct ListenerProgress {
    position: Mutex<Position>,
    changed: Condvar,
}

impl ListenerProgress {
    fn queued(&self) -> u64 {
        let mut position = self
            .position
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        position.queued += 1;
        position.queued
    }

    fn processed(&self, sequence: u64, succeeded: bool) {
        let mut position = self
            .position
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        position.processed = sequence;
        position.broken |= !succeeded;
        self.changed.notify_all();
    }

    pub(super) fn broken(&self) -> bool {
        self.position
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .broken
    }

    /// Waits for all messages queued before this call, without waiting for
    /// the channel's reading thread.
    pub(super) fn wait(&self, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        let mut position = self
            .position
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if position.broken {
            return false;
        }
        let target = position.queued;
        while position.processed < target {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return false;
            }
            let (next, timed_out) = self
                .changed
                .wait_timeout(position, remaining)
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            position = next;
            if position.broken {
                return false;
            }
            if timed_out.timed_out() && position.processed < target {
                return false;
            }
        }
        position.processed >= target
    }
}

/// Does its work on a thread of its own whenever it is asked to. Asked
/// while it works, it works once more after, however often it was asked.
pub(super) struct Driver {
    work: Arc<dyn Fn() + Send + Sync>,
    /// The way to its thread, once that runs.
    ask: Mutex<Option<SyncSender<()>>>,
}

impl Driver {
    pub(super) fn new(work: impl Fn() + Send + Sync + 'static) -> Self {
        Self {
            work: Arc::new(work),
            ask: Mutex::new(None),
        }
    }
    /// Never works on the caller's thread. Its own thread starts with the
    /// first asking, and again should it be gone; when it cannot start,
    /// the data thread's passes still drive what waits (`catch_up`, every
    /// `SAFETY_REFRESH_MS` at the latest).
    pub(super) fn ask(&self) {
        let mut ask = self.ask.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(thread) = ask.as_ref() {
            match thread.try_send(()) {
                // One asking waits already: its work comes after this one too.
                Ok(()) | Err(TrySendError::Full(())) => return,
                Err(TrySendError::Disconnected(())) => {}
            }
        }
        *ask = self.start();
        if let Some(thread) = ask.as_ref() {
            let _ = thread.try_send(());
        }
    }
    fn start(&self) -> Option<SyncSender<()>> {
        let (ask, asked) = sync_channel(1);
        let work = Arc::clone(&self.work);
        let thread = std::thread::Builder::new().name("postpane-handoff-driver".into());
        let started = thread.spawn(move || {
            while asked.recv().is_ok() {
                // Work that panics is over, not the thread: the next asking
                // works again.
                if catch_unwind(AssertUnwindSafe(|| work())).is_err() {
                    agent_hud_runtime::note!("The handoff driver's work panicked");
                }
            }
        });
        match started {
            Ok(_) => Some(ask),
            Err(error) => {
                agent_hud_runtime::note!("The handoff driver could not start: {error}");
                None
            }
        }
    }
}

/// What the channel calls with each thing the extension says: queue it for
/// ordered bookkeeping. When that changes a handoff, the driver's thread
/// takes it on (`drive`) and shows the sidebar what there is now
/// (`republish`).
pub(super) fn hearing(
    progress: Arc<ListenerProgress>,
    observe: impl Fn(&Value) -> bool + Send + Sync + 'static,
    drive: impl Fn() + Send + Sync + 'static,
    republish: impl Fn() + Send + Sync + 'static,
) -> impl Fn(&Value) + Send + Sync + 'static {
    let driver = Arc::new(Driver::new(move || {
        drive();
        republish();
    }));
    let observe = Arc::new(observe);
    let worker_observe = Arc::clone(&observe);
    let worker_driver = Arc::clone(&driver);
    let worker_progress = Arc::clone(&progress);
    let (messages, queued) = mpsc::channel::<(u64, Value)>();
    let (finished, drained) = mpsc::channel();
    let worker = std::thread::Builder::new()
        .name("postpane-handoff-listener".into())
        .spawn(move || {
            for (sequence, message) in queued {
                let changed = catch_unwind(AssertUnwindSafe(|| worker_observe(&message)));
                worker_progress.processed(sequence, changed.is_ok());
                match changed {
                    Ok(true) => worker_driver.ask(),
                    Ok(false) => {}
                    Err(_) => listener_panicked(),
                }
            }
            let _ = finished.send(());
        });
    if let Err(error) = &worker {
        agent_hud_runtime::note!("The handoff listener could not start: {error}");
    }
    let queue = ListenerQueue {
        messages: Some(messages),
        progress,
        send_lock: Mutex::new(()),
        drained: Mutex::new(drained),
        worker: Mutex::new(worker.ok()),
    };
    move |message| {
        if let Err((sequence, message)) = queue.send(message.clone()) {
            let observed = catch_unwind(AssertUnwindSafe(|| observe(&message)));
            queue.progress.processed(sequence, observed.is_ok());
            match observed {
                Ok(true) => driver.ask(),
                Ok(false) => {}
                Err(_) => listener_panicked(),
            }
        }
    }
}

fn listener_panicked() {
    agent_hud_runtime::note!(
        "The handoff listener panicked; sending is stopped, restart PostPane to recover"
    );
}

/// Keeps the listener alive until its queued messages have been booked.
struct ListenerQueue {
    messages: Option<mpsc::Sender<(u64, Value)>>,
    progress: Arc<ListenerProgress>,
    send_lock: Mutex<()>,
    drained: Mutex<mpsc::Receiver<()>>,
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
}

impl ListenerQueue {
    fn send(&self, message: Value) -> Result<(), (u64, Value)> {
        let _sending = self
            .send_lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let sequence = self.progress.queued();
        if self
            .messages
            .as_ref()
            .expect("listener queue is alive")
            .send((sequence, message.clone()))
            .is_err()
        {
            Err((sequence, message))
        } else {
            Ok(())
        }
    }
}

impl Drop for ListenerQueue {
    fn drop(&mut self) {
        self.messages.take();
        let _ = self
            .drained
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .recv_timeout(Duration::from_secs(1))
            .is_ok();
        let _ = self
            .worker
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take();
    }
}
