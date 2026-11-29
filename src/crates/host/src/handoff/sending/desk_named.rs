//! 送进常浩指定的已有对话（#598）：送审默认新开 ChatGPT 会话；常浩明确要送进他自己的
//! 某个对话时，发起方在 `relay_to_chatgpt` 里给出那个对话的链接或编号，第一段话就送进去，
//! 之后照旧在这个对话里往返。别的接力占着的对话、同一会话还在别处审着的，都拒收；
//! 对话是常浩的，接力结束不关它的标签页（`desk_ended.rs`）。
use super::{Desk, Lines};
use crate::handoff::book::{Book, Handoff};
use agent_hud_agents::chatgpt::conversation_id;
use agent_hud_runtime::chatgpt::SendFailed;
use agent_hud_runtime::l10n;

/// The conversation a link to it, or its id, names: `chatgpt.com/c/<id>`,
/// a project's `chatgpt.com/g/<project>/c/<id>`, or the id alone.
pub(crate) fn conversation_named(text: &str) -> Result<String, String> {
    let text = text.trim();
    let bare = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"))
        .unwrap_or(text);
    let id = if bare.contains('/') {
        let (host, path) = bare.split_once('/').unwrap_or((bare, ""));
        let host = host.strip_prefix("www.").unwrap_or(host);
        let path = path.split(['?', '#']).next().unwrap_or("");
        let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
        let at = parts.iter().rposition(|part| *part == "c");
        match (host, at) {
            ("chatgpt.com" | "chat.openai.com", Some(at)) if at + 2 == parts.len() => parts[at + 1],
            _ => "",
        }
    } else {
        bare
    };
    if id.len() >= 8 && conversation_id(id) {
        Ok(id.to_owned())
    } else {
        Err(l10n::text(
            "认不出要送进哪个 ChatGPT 对话：请给对话的链接（chatgpt.com/c/… 或项目里的 chatgpt.com/g/…/c/…）或对话编号。没有发出。",
            "Could not tell which ChatGPT conversation: give its link (chatgpt.com/c/… or a project's chatgpt.com/g/…/c/…) or its id. Nothing was sent.",
        ))
    }
}

/// The conversation `relay_to_chatgpt` was asked to go into, if any.
pub(crate) fn of_params(params: &serde_json::Value) -> Result<Option<String>, String> {
    let given = params["conversation"].as_str().map(str::trim);
    given
        .filter(|c| !c.is_empty())
        .map(conversation_named)
        .transpose()
}

/// What `relay_to_chatgpt` answers when the words go into the named one.
pub(crate) fn going_in() -> String {
    l10n::text(
        "已交给 ChatGPT 审核：正在送进你指定的对话。",
        "Handed to ChatGPT for review: going into the conversation named. ",
    )
}

/// Notes on a handoff just begun the conversation it is to go into.
pub(super) fn set(book: &mut Book, id: &str, conversation: Option<&str>) {
    if let Some(handoff) = book.list.iter_mut().find(|handoff| handoff.id == id) {
        handoff.named = conversation.map(str::to_owned);
    }
}

impl Desk {
    /// Whether `session` may have its review go into `conversation`: not
    /// while another review is in it, or opening into it; nor while the
    /// session's own review goes on in another conversation (it is ended
    /// first, by its agent or the person).
    pub(super) fn named_free(
        &self,
        session: &str,
        conversation: Option<&str>,
    ) -> Result<(), String> {
        let Some(conversation) = conversation else {
            return Ok(());
        };
        let book = self.lock();
        let holder = book
            .list
            .iter()
            .find(|h| h.live() && h.claude_session != session && its(h) == Some(conversation));
        if let Some(holder) = holder {
            return Err(l10n::text(
                &format!("这个 ChatGPT 对话正被另一次接力（{}，「{}」）用着，没有发出。等那次结束后再送，或换一个对话。", holder.id, holder.title),
                &format!("Another handoff ({}, “{}”) is in this ChatGPT conversation; nothing was sent. Send once it ends, or name another conversation.", holder.id, holder.title),
            ));
        }
        let elsewhere = book
            .for_session(session)
            .and_then(its)
            .is_some_and(|its| its != conversation);
        if elsewhere {
            return Err(l10n::text(
                "这个会话的接力还在另一个 ChatGPT 对话里进行，没有发出。要改送进指定的对话，先用 relay_end 结束那一次，再送。",
                "This session's handoff goes on in another ChatGPT conversation; nothing was sent. To send into the named one, end that handoff with relay_end first.",
            ));
        }
        Ok(())
    }
}

/// The conversation a handoff is in, or is opening into.
fn its(handoff: &Handoff) -> Option<&str> {
    (handoff.chatgpt_conversation.as_deref()).or(handoff.named.as_deref())
}

impl Desk {
    /// The first words of a handoff into the person's own `conversation`:
    /// put on the extension's watched list, then sent. Turns heard there
    /// before are the person's own and are let go. Never known to have
    /// gone in, it is bound all the same, so an answer if one comes is
    /// taken; send never pressed, it failed.
    pub(super) fn send_named(
        &self,
        lines: &dyn Lines,
        conversation: &str,
        text: &str,
        title: &str,
        request: &str,
        now: i64,
    ) -> Result<(String, Option<String>), String> {
        {
            let mut early = self.early.lock().unwrap_or_else(|p| p.into_inner());
            let (before, rest) = std::mem::take(&mut *early)
                .into_iter()
                .partition::<Vec<_>, _>(|turn| turn.conversation == conversation);
            *early = rest;
            for turn in before {
                self.note_turn(&turn.message, now, "evicted");
            }
        }
        lines.watch(conversation, title)?;
        match lines.send(conversation, text, request) {
            Ok(asked) => Ok((conversation.to_owned(), asked)),
            Err(SendFailed::NotPressed(error)) => Err(error),
            Err(SendFailed::Unsure(_)) => Ok((conversation.to_owned(), None)),
        }
    }
}
