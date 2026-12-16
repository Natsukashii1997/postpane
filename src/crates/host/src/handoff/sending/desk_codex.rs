use super::Unsent;
use crate::messages::DeliveryClients;
use agent_hud_runtime::delivery::{
    DeliveryState, LocalClients, Operation, PromptForm, Provider, SendRequest, SessionTarget,
};
use agent_hud_runtime::l10n;
use std::sync::Arc;
use tauri::Manager;

/// The senders agent messages keep, which Codex words go through.
pub(super) fn codex_clients(app: &tauri::AppHandle) -> Result<Arc<LocalClients>, String> {
    app.try_state::<DeliveryClients>()
        .map(|clients| clients.0.clone())
        .ok_or_else(|| {
            l10n::text(
                "Codex 送话通道不可用",
                "The way into Codex sessions is unavailable",
            )
        })
}

/// One journal identity regardless of whether the calling turn is still running.
pub(super) fn codex_send(
    app: &tauri::AppHandle,
    thread: &str,
    id: &str,
    text: &str,
    origin: Option<&str>,
) -> Result<(), Unsent> {
    let clients = codex_clients(app).map_err(Unsent::Failed)?;
    // Known to the senders or not: after a restart they know no session
    // until agent messages run (#283).
    clients.know_target(SessionTarget {
        provider: Provider::Codex,
        session_id: thread.to_owned(),
        thread_id: Some(thread.to_owned()),
        parent_id: None,
    });
    let request = SendRequest {
        provider: Provider::Codex,
        session_id: thread.to_owned(),
        request_id: id.to_owned(),
        text: text.to_owned(),
        form: PromptForm::Labelled,
        operation: Operation::Enqueue,
        expected_turn_id: None,
    };
    let receipt = match origin {
        Some(turn) => clients.offer_codex_reply(request, turn, || {
            app.try_state::<super::Desk>()?.offer_reply(
                thread,
                turn,
                id,
                text,
                std::time::Duration::from_secs(2),
            )
        }),
        None => clients.send(request),
    }
    .map_err(|error| Unsent::Failed(error.to_string()))?;
    match receipt.state {
        DeliveryState::Refused | DeliveryState::Failed => {
            Err(Unsent::Failed(receipt.reason.unwrap_or_else(|| {
                l10n::text("Codex 没收下", "Codex did not take the words")
            })))
        }
        _ => Ok(()),
    }
}

/// How words left for a Codex thread stand, in the plugin's words
/// (`waiting`, `taken`, `started`, `refused`, `expired`). Codex's queue
/// says no more than queued: a turn its rollout shows begun with `words`
/// is `started` (#283); Codex takes them up as it starts the turn.
pub(super) fn codex_left(
    app: &tauri::AppHandle,
    thread: &str,
    id: &str,
    words: &str,
) -> Option<(String, Option<String>)> {
    let receipt = codex_clients(app)
        .ok()?
        .receipt(Provider::Codex, thread, id)
        .ok()??;
    let state = match receipt.state {
        DeliveryState::Waiting | DeliveryState::Queued | DeliveryState::Uncertain => {
            if crate::handoff::book::codex_began(app, thread, id, words) {
                "started"
            } else {
                "waiting"
            }
        }
        DeliveryState::Taken | DeliveryState::CancelRequested => "taken",
        DeliveryState::Started | DeliveryState::Steered => "started",
        DeliveryState::Refused | DeliveryState::Failed | DeliveryState::Interrupted => "refused",
        DeliveryState::Cancelled => "cancelled",
        DeliveryState::Expired => "expired",
    };
    Some((state.to_owned(), receipt.reason))
}
