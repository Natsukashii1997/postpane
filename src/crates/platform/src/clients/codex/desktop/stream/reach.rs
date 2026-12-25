//! Reaching the Codex app's local channel, and saying once that it cannot be:
//! the app stopped serving it (26.1218.51550, #796), and nothing said so.
use super::*;

#[derive(Default)]
pub(super) struct Reach {
    told: bool,
}

impl Reach {
    /// The channel, held where stopping the observer can end it.
    pub(super) fn connect(&mut self, shared: &Shared) -> Option<DesktopIpc> {
        match DesktopIpc::connect(&endpoint(&shared.data), Duration::from_secs(5)) {
            Ok(connection) => {
                self.told = false;
                let mut state = shared.state.lock().unwrap_or_else(|p| p.into_inner());
                state.connection = connection.shutdown_handle().ok();
                drop(state);
                Some(connection)
            }
            Err(error) => {
                if !std::mem::replace(&mut self.told, true) {
                    agent_hud_core::note!(
                        "the Codex app's local channel is out of reach ({error:?}): \
                         what its apps and browser ask to be allowed is not seen"
                    );
                }
                None
            }
        }
    }
}
