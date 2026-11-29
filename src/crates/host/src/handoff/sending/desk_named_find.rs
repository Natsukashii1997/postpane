//! 按链接、编号或名称认出常浩要送进的 ChatGPT 对话（#598、#600），从
//! `desk_named.rs` 拆出（300 行棘轮）。
use super::Desk;
use crate::handoff::book::Book;
use agent_hud_agents::chatgpt::conversation_id;
use agent_hud_runtime::l10n;
use serde_json::Value;

/// The conversation a link to it, or its id, names: `chatgpt.com/c/<id>`,
/// a project's `chatgpt.com/g/<project>/c/<id>`, or the id alone. Anything
/// else is the conversation's name (#600): `None`, for `pick`.
pub(crate) fn conversation_named(text: &str) -> Result<Option<String>, String> {
    let text = text.trim();
    let bare = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"));
    let host_first = ["chatgpt.com/", "www.chatgpt.com/", "chat.openai.com/"];
    let link = bare.or_else(|| {
        host_first
            .iter()
            .any(|h| text.starts_with(h))
            .then_some(text)
    });
    let Some(link) = link else {
        let id = text.len() >= 20 && text.contains('-') && conversation_id(text);
        return Ok(id.then(|| text.to_owned()));
    };
    let (host, path) = link.split_once('/').unwrap_or((link, ""));
    let host = host.strip_prefix("www.").unwrap_or(host);
    let path = path.split(['?', '#']).next().unwrap_or("");
    let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
    let at = parts.iter().rposition(|part| *part == "c");
    let id = match (host, at) {
        ("chatgpt.com" | "chat.openai.com", Some(at)) if at + 2 == parts.len() => parts[at + 1],
        _ => "",
    };
    if id.len() >= 8 && conversation_id(id) {
        Ok(Some(id.to_owned()))
    } else {
        Err(l10n::text(
            "这个链接认不出是哪个 ChatGPT 对话：请给对话的链接（chatgpt.com/c/… 或项目里的 chatgpt.com/g/…/c/…）、对话编号或对话名称。没有发出。",
            "This link names no ChatGPT conversation: give its link (chatgpt.com/c/… or a project's chatgpt.com/g/…/c/…), its id or its name. Nothing was sent.",
        ))
    }
}

/// The conversation called `name` among the ChatGPT conversations PostPane
/// knows (`known`, its sessions list: those opened in Chrome with the
/// extension): the whole name before a part of one; the person's own before
/// a review PostPane opened, whose names copy the handoff's. More than one
/// left is not guessed: their links are offered instead.
pub(crate) fn pick(name: &str, known: &[Value]) -> Result<String, String> {
    let name = name.trim();
    let chats: Vec<(&str, &str, bool)> = known
        .iter()
        .filter_map(|item| {
            let id = item["id"].as_str()?.strip_prefix("chatgpt:")?;
            let title = item["title"].as_str().unwrap_or("").trim();
            Some((id, title, item["review"] == true))
        })
        .collect();
    let lower = name.to_lowercase();
    let whole: Vec<_> = chats.iter().filter(|c| c.1 == name).collect();
    let found = if whole.is_empty() {
        chats
            .iter()
            .filter(|c| c.1.to_lowercase().contains(&lower))
            .collect()
    } else {
        whole
    };
    let own: Vec<_> = found.iter().filter(|c| !c.2).copied().collect();
    let left = if own.is_empty() { found } else { own };
    match left.as_slice() {
        [one] => Ok(one.0.to_owned()),
        [] => Err(l10n::text(
            &format!("驿窗没见过叫「{name}」的 ChatGPT 对话（只认得在这台电脑的 Chrome 里打开过的）。请给对话链接，没有发出。"),
            &format!("PostPane knows no ChatGPT conversation called “{name}” (only those opened in this Mac's Chrome). Give its link; nothing was sent."),
        )),
        many => {
            let lines: Vec<String> = many
                .iter()
                .take(8)
                .map(|(id, title, review)| {
                    let whose = if *review { "（驿窗开的审核对话）" } else { "" };
                    format!("- 「{title}」{whose} https://chatgpt.com/c/{id}")
                })
                .collect();
            Err(format!(
                "{}\n{}",
                l10n::text(
                    &format!("叫「{name}」的 ChatGPT 对话不止一个，没有猜，没有发出。请用其中一个的链接再送："),
                    &format!("More than one ChatGPT conversation is called “{name}”; none was guessed and nothing was sent. Send again with one's link:"),
                ),
                lines.join("\n")
            ))
        }
    }
}

/// The conversation `relay_to_chatgpt` was asked to go into, if any: by
/// its link or id, else by its name among those PostPane knows (#600).
pub(crate) fn of_params(
    params: &Value,
    known: impl FnOnce(&str) -> Result<Vec<Value>, String>,
) -> Result<Option<String>, String> {
    let given = params["conversation"].as_str().map(str::trim);
    let Some(given) = given.filter(|c| !c.is_empty()) else {
        return Ok(None);
    };
    match conversation_named(given)? {
        Some(id) => Ok(Some(id)),
        None => pick(given, &known(given)?).map(Some),
    }
}

/// The ChatGPT conversations whose names hold `name`, as the app's sessions
/// list has them. One the person had a review go into is theirs still: the
/// list counts it a review once it is watched, and it is not marked so.
pub(crate) fn known_in(app: &tauri::AppHandle, name: &str) -> Result<Vec<Value>, String> {
    use tauri::Manager;
    let service = app
        .try_state::<crate::Service>()
        .ok_or("The application is stopping")?;
    let query = serde_json::json!({"source":"chatgpt","scope":"all","search":name,"limit":200});
    let page = {
        let mut backend =
            (service.backend.lock()).unwrap_or_else(std::sync::PoisonError::into_inner);
        backend.runtime.local_query("sessions", query)?
    };
    let mut items = page["items"].as_array().cloned().unwrap_or_default();
    if let Some(desk) = app.try_state::<Desk>() {
        theirs(&desk.lock(), &mut items);
    }
    Ok(items)
}

/// Unmarks as a review each of `items` a handoff went into at the person's
/// word (#598): theirs, not one PostPane opened.
pub(crate) fn theirs(book: &Book, items: &mut [Value]) {
    let named: std::collections::HashSet<&str> = book
        .list
        .iter()
        .filter_map(|h| h.named.as_deref())
        .collect();
    for item in items {
        let id = item["id"]
            .as_str()
            .and_then(|id| id.strip_prefix("chatgpt:"));
        if id.is_some_and(|id| named.contains(id)) {
            item["review"] = Value::Bool(false);
        }
    }
}
