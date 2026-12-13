//! Agent messages (`agent_hud_messaging`): the tool group through which agents
//! message, start and read other agent sessions on this computer. Its calls
//! come from the local tools channel and run on the caller's thread, never
//! with the application's lock held. A look every 5 seconds, while a message
//! still waits for something, captures deliveries and throws planes back.
//!
//! The sends go through the product's own senders when it has some
//! (`ProductExtension::delivery`), else through the host's: the app's data
//! folder keeps their receipts, and the host follows a started Claude job
//! into the desktop app itself.
use crate::{activity, claude_plugin::ClaudePlugin, extension::Delivery, Backend};
use agent_hud_messaging::{Host, Messaging, Places, Preferences, Turns};
use agent_hud_runtime::delivery::{
    Handoffs, LocalClientPaths, LocalClients, NativeCodexTransport, SessionStarts, StartConfig,
};
use serde_json::Value;
use std::{
    path::PathBuf,
    sync::{mpsc, Arc, Mutex, PoisonError, Weak},
    thread::JoinHandle,
    time::{Duration, SystemTime},
};
use tauri::Manager;

pub(crate) mod handoff;

const LOOK: Duration = Duration::from_secs(5);

/// The host's own senders, shared with handoffs: a Codex doer's words go
/// back through them (#280).
pub(crate) struct DeliveryClients(pub(crate) Arc<LocalClients>);

/// The host's own senders: their receipts, and the Claude jobs it follows.
struct Own {
    clients: Arc<LocalClients>,
    starts: SessionStarts,
    handoffs: Mutex<Handoffs>,
}

pub(crate) struct AgentMessages {
    messaging: Mutex<Messaging>,
    conversations: Option<Arc<dyn Turns>>,
    own: Option<Arc<Own>>,
    backend: Weak<Mutex<Backend>>,
    looks: Mutex<Option<(mpsc::Sender<()>, JoinHandle<()>)>>,
}

impl AgentMessages {
    /// Agent messages over the product's senders, else the host's own in
    /// `data` (the app's data folder; the demo's own folder in the demo).
    pub(crate) fn start(
        app: &tauri::AppHandle,
        backend: Weak<Mutex<Backend>>,
        product: Option<Delivery>,
        data: PathBuf,
    ) -> Result<Arc<Self>, String> {
        let (delivery, own) = match product {
            Some(delivery) => (delivery, None),
            None => own_delivery(app, data)?,
        };
        let places = Places {
            codex_data: delivery.starts.codex_data.clone(),
            applications: delivery.starts.applications(),
            codex_command: delivery.starts.codex_executable.is_some(),
        };
        let starts = SessionStarts::new(delivery.starts, delivery.start_receipts)
            .map_err(|error| error.to_string())?;
        let flights = app.clone();
        let messaging = Messaging::new(
            &delivery.directory,
            places,
            delivery.clients,
            starts,
            delivery.follow,
            // The handoffs' paper plane, with no stamp: the owner chose it for
            // agent messages too (2026-11-09, #278).
            Arc::new(move |flight| activity::publish(&flights, crate::events::FLIGHT, &flight)),
        );
        let owner = Arc::new(Self {
            messaging: Mutex::new(messaging),
            conversations: delivery.conversations,
            own,
            backend,
            looks: Mutex::new(None),
        });
        let (stop, stopped) = mpsc::channel::<()>();
        let looker = Arc::downgrade(&owner);
        let thread = std::thread::Builder::new()
            .name("agenthud-messages".into())
            .spawn(move || {
                while let Err(mpsc::RecvTimeoutError::Timeout) = stopped.recv_timeout(LOOK) {
                    match looker.upgrade() {
                        Some(owner) => owner.look(),
                        None => break,
                    }
                }
            })
            .map_err(|error| error.to_string())?;
        *owner.looks.lock().unwrap_or_else(PoisonError::into_inner) = Some((stop, thread));
        Ok(owner)
    }

    /// The group's tools while it is on, as the relay lists them.
    pub(crate) fn tools(snapshot: &Value) -> Value {
        Messaging::tools(Preferences::read(&snapshot["settings"]).enabled)
    }

    /// One tool call from the relay: `{name, arguments, caller}`.
    pub(crate) fn call(&self, params: &Value) -> Result<Value, String> {
        // The settings a call goes by are read once it is its turn, not
        // before it waited behind another (#721 review round 2).
        let mut messaging = self
            .messaging
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let snapshot = self.snapshot()?;
        let query = self.query();
        let fresh = || self.snapshot().ok().map(|now| now["settings"].clone());
        let host = Host {
            snapshot: &snapshot,
            query: &query,
            conversations: self.conversations.as_deref(),
            settings: Some(&fresh),
        };
        messaging.call(params, &host, chrono::Utc::now().timestamp_millis())
    }

    /// The messaging switch a Settings write turns off, if it does.
    pub(crate) fn switch_off(method: &str, params: &Value) -> Option<String> {
        let key = params["key"].as_str()?;
        let switch = matches!(
            key,
            "agentMessages" | "agentMessagesAsUser" | "claudeMessages" | "deepseekMessages"
        );
        (method == "set_setting" && switch && params["value"] == false).then(|| key.to_owned())
    }

    /// A switch was turned off in Settings: what it held never goes (#721
    /// review round 2). Called with no lock of the app's held.
    pub(crate) fn turned_off(&self, key: &str) {
        let language = agent_hud_runtime::l10n::text("zh", "en");
        self.messaging
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .settings_turned_off(key, &serde_json::json!({ "language": language }));
    }

    /// The 5-second look: the host's own senders' receipts and moves, and
    /// the messages that still wait for something while the group is on.
    fn look(&self) {
        if let Some(own) = &self.own {
            let _ = own.clients.maintain(SystemTime::now());
            own.handoffs
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .hand_off_stopped(&own.starts, |session| own.clients.waits_for(session));
        }
        // The settings are read once it is the look's turn, not before it
        // waited behind a call (#721 review round 3).
        let mut messaging = self
            .messaging
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let Ok(snapshot) = self.snapshot() else {
            return;
        };
        let enabled = Preferences::read(&snapshot["settings"]).enabled;
        // Turned off: what is held never goes, even if turned on again (#721).
        if !enabled {
            messaging.let_held_go(&snapshot);
            return;
        }
        if !messaging.waiting() {
            return;
        }
        let query = self.query();
        let fresh = || self.snapshot().ok().map(|now| now["settings"].clone());
        let host = Host {
            snapshot: &snapshot,
            query: &query,
            conversations: self.conversations.as_deref(),
            settings: Some(&fresh),
        };
        messaging.maintain(&host, chrono::Utc::now().timestamp_millis());
    }

    fn snapshot(&self) -> Result<Arc<Value>, String> {
        let backend = self
            .backend
            .upgrade()
            .ok_or("The application is stopping")?;
        let backend = backend.lock().unwrap_or_else(PoisonError::into_inner);
        backend
            .snapshot
            .clone()
            .ok_or_else(|| "Application data is loading".into())
    }

    /// The app's queries (`session_detail` pages), each under the
    /// application's lock only while it runs.
    fn query(&self) -> impl Fn(&str, Value) -> Result<Value, String> {
        let backend = self.backend.clone();
        move |method, params| {
            let backend = backend.upgrade().ok_or("The application is stopping")?;
            let mut backend = backend.lock().unwrap_or_else(PoisonError::into_inner);
            backend.runtime.local_query(method, params)
        }
    }

    pub(crate) fn stop(&self) {
        let looks = self
            .looks
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        if let Some((stop, thread)) = looks {
            let _ = stop.send(());
            let _ = thread.join();
        }
    }
}

/// The host's own senders, over `data` and Agent HUD's plugins' folders.
fn own_delivery(
    app: &tauri::AppHandle,
    data: PathBuf,
) -> Result<(Delivery, Option<Arc<Own>>), String> {
    let home = agent_hud_runtime::home_directory()?;
    let config = StartConfig::find(&home);
    let receipts = data.join("local-client-receipts");
    let clients = LocalClients::with_transport(
        LocalClientPaths {
            claude_channel: app.state::<ClaudePlugin>().channel_directory(),
            codex_data: config.codex_data.clone(),
            receipts: receipts.clone(),
        },
        Vec::new(),
        Arc::new(NativeCodexTransport {
            queue: config.codex_queue(),
        }),
        Duration::from_secs(15),
    )
    .map_err(|error| error.to_string())?
    .recording_deliveries(Some(data.clone()))
    .with_deepseek_channel(Some(agent_hud_runtime::deepseek_plugin::channel_directory(
        &data,
    )));
    let clients = Arc::new(clients);
    app.manage(DeliveryClients(clients.clone()));
    let start_receipts = receipts.join("starts");
    let starts = SessionStarts::new(config.clone(), start_receipts.clone())
        .map_err(|error| error.to_string())?;
    let own = Arc::new(Own {
        clients: clients.clone(),
        handoffs: Mutex::new(Handoffs::load(&starts)),
        starts,
    });
    let follower = own.clone();
    let delivery = Delivery {
        clients,
        starts: config,
        start_receipts,
        directory: data,
        follow: Arc::new(move |receipt| {
            let waiting = receipt
                .session_id
                .as_deref()
                .is_some_and(|session| follower.clients.waits_for(session));
            follower
                .handoffs
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .follow(&follower.starts, &receipt, waiting);
        }),
        conversations: None,
    };
    Ok((delivery, Some(own)))
}

#[cfg(test)]
mod switch_tests {
    use super::AgentMessages;
    use serde_json::json;

    #[test]
    fn settings_turning_a_messaging_switch_off_reach_messaging() {
        // #721 review round 3: the host's wiring, as the app's settings
        // command decides it.
        for key in [
            "agentMessages",
            "agentMessagesAsUser",
            "claudeMessages",
            "deepseekMessages",
        ] {
            let off = json!({"key":key,"value":false});
            assert_eq!(
                AgentMessages::switch_off("set_setting", &off).as_deref(),
                Some(key)
            );
            let on = json!({"key":key,"value":true});
            assert_eq!(AgentMessages::switch_off("set_setting", &on), None);
        }
        let other = json!({"key":"hudTools","value":false});
        assert_eq!(AgentMessages::switch_off("set_setting", &other), None);
        let read = json!({"key":"agentMessages","value":false});
        assert_eq!(AgentMessages::switch_off("snapshot", &read), None);
    }
}
