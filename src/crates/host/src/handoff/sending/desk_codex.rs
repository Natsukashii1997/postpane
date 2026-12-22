use super::{Delivery, Handoff, Posted, Route, Unsent};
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
) -> Result<(), Unsent> {
    let (clients, request) = prepare(app, thread, id, text)?;
    let receipt = clients
        .send(request)
        .map_err(|e| Unsent::Failed(e.to_string()))?;
    match receipt.state {
        DeliveryState::Refused | DeliveryState::Failed => {
            Err(Unsent::Failed(receipt.reason.unwrap_or_else(|| {
                l10n::text("Codex 没收下", "Codex did not take the words")
            })))
        }
        _ => Ok(()),
    }
}

fn prepare(
    app: &tauri::AppHandle,
    thread: &str,
    id: &str,
    text: &str,
) -> Result<(Arc<LocalClients>, SendRequest), Unsent> {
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
    Ok((clients, request))
}

// Only the queue for manual returns or when the original caller is gone.
// Never interpret an unknown journal result as an accepted letter.
pub(super) fn codex_formal(
    app: &tauri::AppHandle,
    h: &Handoff,
    id: &str,
    text: &str,
    route: Route,
) -> Result<Posted, Unsent> {
    use agent_hud_runtime::delivery::Failure;
    let thread = &h.claude_session;
    let (clients, request) = prepare(app, thread, id, text)?;
    let Some(desk) = app.try_state::<super::Desk>() else {
        return Ok(Posted::Changed);
    };
    let origin = h
        .reply_origin(thread, id)
        .filter(|_| route == Route::Original);
    let result = clients.offer_current_codex_reply(
        request,
        origin,
        || desk.offer_reply(thread, origin?, id, text, std::time::Duration::from_secs(2)),
        || desk.current_back(h),
    );
    match result {
        Ok(receipt) => posted(
            receipt.state,
            receipt.at_ms,
            receipt.owner_client_id.as_deref(),
            receipt.reason,
        ),
        Err(Failure::AcceptanceUncertain | Failure::IdentityConflict) => Ok(Posted::Uncertain),
        Err(e) => Err(Unsent::Failed(e.to_string())),
    }
}

pub(super) fn posted(
    state: DeliveryState,
    at_ms: u64,
    owner: Option<&str>,
    reason: Option<String>,
) -> Result<Posted, Unsent> {
    use DeliveryState::*;
    Ok(match state {
        Uncertain => Posted::Uncertain,
        Steered if owner == Some("relay_receive") => Posted::Confirmed(Delivery::Taken),
        Taken => Posted::Confirmed(Delivery::Taken),
        Started | Steered => Posted::Confirmed(Delivery::Started),
        Queued => Posted::Queued(i64::try_from(at_ms).unwrap_or_else(|_| super::now_ms())),
        Waiting => Posted::Confirmed(Delivery::Waiting),
        _ => {
            return Err(Unsent::Failed(reason.unwrap_or_else(|| {
                l10n::text("Codex 没收下", "Codex did not take the words")
            })))
        }
    })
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
            } else if receipt.state == DeliveryState::Uncertain {
                "uncertain"
            } else {
                "waiting"
            }
        }
        DeliveryState::Steered if receipt.owner_client_id.as_deref() == Some("relay_receive") => {
            "taken"
        }
        DeliveryState::Taken | DeliveryState::CancelRequested => "taken",
        DeliveryState::Started | DeliveryState::Steered => "started",
        DeliveryState::Refused | DeliveryState::Failed | DeliveryState::Interrupted => "refused",
        DeliveryState::Cancelled => "cancelled",
        DeliveryState::Expired => "expired",
    };
    Some((state.to_owned(), receipt.reason))
}
