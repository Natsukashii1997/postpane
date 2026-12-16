//! Bridge for an already running MCP with a cached tool set. No browser
//! command is constructed here. Old servers reject both L0 and blank briefs.
use super::*;
use std::time::Duration;

const RESERVED: &str = "postpane:relay_receive:";
const PREFIX: &str = "postpane:relay_receive:v1:";

pub(crate) fn list(mut catalog: Value) -> Value {
    if let Some(tools) = catalog["tools"].as_array_mut() {
        if !tools.iter().any(|t| t["name"] == "relay_receive") {
            tools.push(json!({
                "name":"relay_receive", "readOnly":false,
                "description":"仅送审的 Codex 原轮可收信。用 receive 调用，waiting 继续。offered 时立即把 claim 原样传给 relay_to_chatgpt 在本机领取，取得 reply 全文后立即同法传 confirm。未确认不重投。",
                "inputSchema":{"type":"object","additionalProperties":false,
                    "properties":{"handoffId":{"type":"string","minLength":1},
                                  "ask":{"type":"integer","minimum":1}},
                    "required":["handoffId","ask"]}
            }));
        }
    }
    catalog
}

pub(super) fn reserved(params: &Value) -> bool {
    params["title"]
        .as_str()
        .is_some_and(|s| s.trim_start().starts_with(RESERVED))
}

pub(super) fn packet(args: &Value) -> Value {
    json!({"title":format!("{PREFIX}{args}"),"risk":"L0","brief":" "})
}

pub(super) fn instructions(answer: &mut Value, message: &str, args: Value) {
    answer["receiveCompat"] = packet(&args);
    answer["receive"] = args;
    answer["message"]=json!(format!("{message} 请在本轮立即连续收信，等到工具结果返回本轮再做其他耗时工作。若调用转为后台运行，立即等待同一次调用完成。用 receive 调用 relay_receive。若工具列表未更新，改将 receiveCompat 原样传给 relay_to_chatgpt，仅本机收信，不再送审。waiting 用原参数继续，offered 立即传 claim，拿到 reply 全文后如有 confirm 立即传 confirm。claim 和 confirm 都用 relay_to_chatgpt 原样传入，连续执行，不等下一轮。确认不明保留原文，勿补投。"));
}

const INVALID: &str = "本机收信参数无效，未发往网页。请核对本轮返回的原始参数。";

pub(crate) fn hosted(desk: &Desk, params: &Value) -> Result<Value, String> {
    run(desk, &params["caller"], params["arguments"].clone(), false)
}

pub(super) fn local(desk: &Desk, params: &Value) -> Result<Value, String> {
    let title = params["title"]
        .as_str()
        .and_then(|s| s.strip_prefix(PREFIX))
        .ok_or(INVALID)?;
    if params["brief"] != " "
        || params["risk"] != "L0"
        || params.as_object().ok_or(INVALID)?.keys().any(|k| {
            !matches!(
                k.as_str(),
                "title" | "risk" | "brief" | "caller" | "cwd" | "parent"
            )
        })
    {
        return Err(INVALID.into());
    }
    let args = serde_json::from_str(title).map_err(|_| INVALID)?;
    run(desk, &params["caller"], args, true)
}

fn run(desk: &Desk, caller: &Value, mut args: Value, local: bool) -> Result<Value, String> {
    let fields = args.as_object().ok_or(INVALID)?;
    let step = fields.contains_key("claim") || fields.contains_key("ack");
    if args["handoffId"].as_str().is_none_or(str::is_empty)
        || args["ask"].as_u64().unwrap_or_default() == 0
        || fields.len() != if step { 3 } else { 2 }
        || (step && (!local || !(args["claim"].is_string() || args["ack"].is_string())))
    {
        return Err(INVALID.into());
    }
    // Never accept an identity inside arguments. The old engine serializes
    // requests, so don't occupy it for the native 24-second long poll.
    args["caller"] = caller.clone();
    let mut result = desk.read_letter(&args, Duration::from_millis(700), true);
    let mut next = json!({"handoffId":args["handoffId"],"ask":args["ask"]});
    match result["status"].as_str() {
        Some("waiting") => {
            result["message"] = json!("请用刚才的工具和原收信参数立即继续。不要重送审查。");
        }
        Some("offered") => {
            next["claim"] = result["delivery"].clone();
            result["claim"] = packet(&next);
            result["message"] =
                json!("立即用 relay_to_chatgpt 原样传入 claim，在本机领取本轮正文。");
        }
        Some("received") => {
            next["ack"] = result["confirmation"].take();
            result.as_object_mut().unwrap().remove("confirmation");
            result["confirm"] = packet(&next);
            result["message"]=json!("收到完整 reply 后立即用 relay_to_chatgpt 原样传入 confirm，仅在本机确认。确认不明请保留原文，不能补投。");
        }
        _ => {}
    }
    Ok(result)
}
