//! 送进常浩指定的已有对话（#598）：送审默认新开 ChatGPT 会话；常浩明确要送进他自己的
//! 某个对话时，发起方在 `relay_to_chatgpt` 里给出那个对话的链接或编号，第一段话就送进去，
//! 之后照旧在这个对话里往返。别的接力占着的对话、同一会话还在别处审着的，都拒收；
//! 对话是常浩的，接力结束不关它的标签页（`desk_ended.rs`）。
use super::{Desk, Lines};
use crate::handoff::book::{Book, Handoff};
use crate::handoff::send_gate::{Delivery, Sent};
use agent_hud_runtime::chatgpt::SendFailed;
use agent_hud_runtime::l10n;
use serde_json::Value;

#[path = "desk_named_find.rs"]
mod find;
#[cfg(test)]
pub(crate) use find::{conversation_named, pick, theirs};
pub(crate) use find::{known_in, of_params};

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

/// The project a working folder belongs to: a worktree's
/// (`<project>/.claude/worktrees/<name>`) is its project's (#604), and so
/// is any folder under it: the nearest holding `.git` (#616). A folder in
/// no repository is its own.
pub(crate) fn project_of(cwd: &str) -> String {
    let cwd = cwd.split("/.claude/worktrees/").next().unwrap_or(cwd);
    let path = std::path::Path::new(cwd.trim_end_matches('/'));
    let mut up = path.ancestors();
    let root = up.find(|dir| dir.join(".git").exists()).unwrap_or(path);
    root.to_string_lossy().into_owned()
}

/// Whether the handoff `relay_to_chatgpt` began goes into a conversation
/// of the person's, named now or before (#600).
pub(crate) fn went_named(app: &tauri::AppHandle, answer: &Value) -> bool {
    use tauri::Manager;
    let id = answer["handoffId"].as_str().unwrap_or("");
    let desk = app.try_state::<Desk>();
    desk.is_some_and(|desk| desk.lock().get(id).is_some_and(|h| h.named.is_some()))
}

impl Desk {
    /// Books what became of a first brief, opened or sent into a named
    /// conversation, as `delivery` reads it (#444 review round 7): in, it is
    /// bound and known by its prompt; never known to have gone in (the send
    /// unsure, or the extension's earlier word not booked), it is bound all
    /// the same to the conversation already named or opened, since no late
    /// word would bind it, and kept unsure, so no answer passes it (L3
    /// P1-10); not opened at all, it failed and its brief stays for a retry.
    pub(super) fn finish_open(
        &self,
        id: &str,
        request: &str,
        sent: &str,
        opened: Result<(String, Sent), String>,
        now: impl Fn() -> i64,
    ) -> Result<String, String> {
        let opened = opened.map(|(conversation, sent)| (conversation, self.delivery(sent)));
        self.change(|book| match &opened {
            Ok((conversation, Delivery::Sure(asked_id))) => {
                book.opened(id, conversation, now()) | book.asked_as(id, asked_id.as_deref())
            }
            Ok((conversation, Delivery::Unsure(reason))) => {
                let bound = book.opened(id, conversation, now());
                if bound {
                    book.trouble(id, reason, now());
                    book.opened_unsure(id, request, sent);
                    book.unconfirmed(id, &super::guard::send_unconfirmed(), true, now());
                }
                bound
            }
            Err(error) => book.failed(id, error, now()),
        });
        opened.map(|(conversation, _)| conversation)
    }

    /// The conversation a new handoff goes into: the one named now; else
    /// the one the review it goes on from went into at the person's word
    /// (#600): the review chain's or pull request's last handoff
    /// (`earlier`); else the last of the same title from the session, or
    /// from the same project (#604: a 思维评审 has no chain, and goes on
    /// from a handover's session, a worktree's, or the session under a new
    /// id). A new handoff of the same review, past its cap or ended
    /// meanwhile, stays in their conversation, though its agent names it
    /// no more.
    pub(super) fn named_for(
        &self,
        session: &str,
        cwd: Option<&str>,
        title: &str,
        rule: &super::Rule,
        earlier: Option<&str>,
    ) -> Result<Option<String>, String> {
        if let Some(named) = &rule.conversation {
            return Ok(Some(named.clone()));
        }
        let named = {
            let book = self.lock();
            let project = cwd.map(project_of);
            let ours = |h: &&Handoff| {
                h.claude_session == session
                    || (project.is_some() && h.cwd.as_deref().map(project_of) == project)
            };
            let mine = || {
                let mut mine = book.list.iter().rev();
                mine.find(|h| h.title == title && ours(h))
            };
            let from = earlier.and_then(|id| book.get(id)).or_else(mine);
            from.and_then(|h| h.named.clone())
        };
        if named.is_some() {
            self.named_free(session, named.as_deref())?;
        }
        Ok(named)
    }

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
    ) -> Result<(String, Sent), String> {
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
            Ok(asked) => Ok((conversation.to_owned(), Sent::Sure(asked))),
            Err(SendFailed::NotPressed(error)) => Err(error),
            Err(SendFailed::Unsure(error)) => Ok((conversation.to_owned(), Sent::Unsure(error))),
        }
    }
}
