//! The questions a Codex turn asks without stopping for the answer
//! (`request_user_input_async`). Codex takes the call at once
//! (`{"accepted":true}`) and works on, so a question outlives its call: it
//! stands until the person's reply names it, or its turn ends (#796).
use super::AGENT;
use crate::transcript::{
    asked::line_at,
    live::{Activity, Call, Work},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

pub const TOOL: &str = "request_user_input_async";

/// One call's questions the person has not answered yet.
#[derive(Clone, Serialize, Deserialize)]
pub struct Ask {
    pub call: Call,
    /// Their places among the call's questions.
    pub left: Vec<usize>,
    /// Where the call's line starts in its log, to read their words from: a
    /// checkpoint keeps no words.
    #[serde(default)]
    pub offset: Option<u64>,
}

impl Activity {
    /// Whether the call `id` of the tool `name` asks questions that outlive
    /// it; they stand from here on.
    pub(super) fn ask(&mut self, name: &str, id: &str, at: i64, call: &Value) -> bool {
        if name.strip_prefix("functions.").unwrap_or(name) != TOOL {
            return false;
        }
        self.asks.retain(|ask| ask.call.id != id);
        self.asks.push(Ask {
            call: Call {
                id: id.into(),
                work: Some(Work::Question),
                at,
                request: Some("question".into()),
            },
            left: (0..questions(call).len()).collect(),
            offset: None,
        });
        true
    }

    /// Codex's own word on the call `id`: a question it refused was never
    /// shown.
    pub(super) fn ask_taken(&mut self, id: &str, output: &Value) {
        let Some(at) = self.asks.iter().position(|ask| ask.call.id == id) else {
            return;
        };
        let said = output
            .as_str()
            .and_then(|text| serde_json::from_str::<Value>(text).ok());
        if said.is_none_or(|said| said["accepted"] != true) {
            self.asks.remove(at);
        }
    }

    /// Takes the answers of a message the person sent, when it is a reply.
    pub(super) fn ask_answered(&mut self, message: &Value) {
        if self.asks.is_empty() || message["role"] != "user" {
            return;
        }
        let Some([part]) = message["content"].as_array().map(Vec::as_slice) else {
            return;
        };
        for key in replied(part["text"].as_str().unwrap_or("")) {
            for ask in &mut self.asks {
                let id = &ask.call.id;
                ask.left.retain(|index| self::key(id, *index) != key);
            }
        }
        self.asks.retain(|ask| !ask.left.is_empty());
    }
}

/// What a reply calls the question at `index` of the call `id`.
pub fn key(id: &str, index: usize) -> String {
    json!([TOOL, id, index]).to_string()
}

/// The keys of the questions the message `text` answers: the whole of a reply
/// is its answers, so words that only quote one answer nothing.
pub fn replied(text: &str) -> Vec<String> {
    let answers = text
        .trim()
        .strip_prefix("<send_user_message_question_reply>")
        .and_then(|text| text.strip_suffix("</send_user_message_question_reply>"))
        .and_then(|text| serde_json::from_str::<Value>(text).ok());
    let answers = match answers {
        Some(Value::Array(answers)) => answers,
        Some(answer) => vec![answer],
        None => return Vec::new(),
    };
    let named = |answer: &Value| {
        let whole = answer["question"].is_string() && answer["answer"].is_string();
        answer["questionItemId"]
            .as_str()
            .filter(|_| whole)
            .map(str::to_owned)
    };
    answers
        .iter()
        .map(named)
        .collect::<Option<_>>()
        .unwrap_or_default()
}

fn questions(call: &Value) -> Vec<Value> {
    call["arguments"]
        .as_str()
        .and_then(|text| serde_json::from_str::<Value>(text).ok())
        .and_then(|mut arguments| match arguments["questions"].take() {
            Value::Array(questions) => Some(questions),
            _ => None,
        })
        .unwrap_or_default()
}

/// A question as a card lists it.
pub fn question(key: &str, title: &str, options: &[String]) -> Value {
    let options = options
        .iter()
        .map(|label| json!({ "label": label }))
        .collect::<Vec<_>>();
    json!({"id":key,"answerKey":key,"question":title,"options":options,"multiSelect":false})
}

/// The card of the questions of `ask` at `left`, their words read again from
/// the log at `path`. None when the call's line no longer reads as it did.
pub fn card(
    path: &Path,
    ask: &Ask,
    left: &[usize],
    session: &str,
    cwd: Option<&str>,
) -> Option<Value> {
    let line = line_at(path, ask.offset?)?;
    let call = &line["payload"];
    let asked = questions(call);
    if call["call_id"] != ask.call.id.as_str() {
        return None;
    }
    let listed = left
        .iter()
        .filter_map(|index| {
            let asked = asked.get(*index)?;
            let title = asked["title"].as_str().filter(|t| !t.trim().is_empty())?;
            let options = asked["options"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|label| label.as_str().map(str::to_owned))
                .collect::<Vec<_>>();
            Some(question(&key(&ask.call.id, *index), title, &options))
        })
        .collect::<Vec<_>>();
    let title = listed.first()?["question"].clone();
    let at = chrono::DateTime::<chrono::Utc>::from_timestamp_millis(ask.call.at)?;
    Some(
        json!({"source":AGENT.id,"vendor":AGENT.name,"sessionId":session,"title":title,"summary":title,"toolName":TOOL,"kind":"question","input":"","detail":null,"cwd":cwd,"createdAt":at.to_rfc3339(),"allowsAlways":false,"questions":listed,"answersQuestion":false,"answersPlan":false,"plan":null,"suggestions":[]}),
    )
}

#[cfg(test)]
mod tests {
    use crate::Log;
    use chrono::{DateTime, Utc};
    use serde_json::{json, Value};

    const SECOND: i64 = 1_000;

    fn iso(at: i64) -> String {
        DateTime::<Utc>::from_timestamp_millis(at)
            .unwrap()
            .to_rfc3339()
    }

    /// A Codex log read line by line, each line a second after the last.
    struct Rollout {
        log: Log,
        at: i64,
    }

    impl Rollout {
        /// A turn that has begun and asked `titles` in the call `call-1`.
        fn asking(titles: &[&str]) -> Self {
            let mut rollout = Self {
                log: Log::new("codex-asks.jsonl".into(), "codex"),
                at: Utc::now().timestamp_millis() - 60 * SECOND,
            };
            rollout.event(json!({"type": "task_started", "turn_id": "t1"}));
            let questions = titles
                .iter()
                .map(|title| json!({"title": title, "options": ["先装机", "先不装"]}))
                .collect::<Vec<_>>();
            rollout.item(
                json!({"type": "function_call", "name": "request_user_input_async",
                "call_id": "call-1", "arguments": json!({"questions": questions}).to_string()}),
            );
            rollout
        }
        fn line(&mut self, kind: &str, payload: Value) {
            self.at += SECOND;
            self.log
                .parse(&json!({"type": kind, "timestamp": iso(self.at), "payload": payload}));
        }
        fn event(&mut self, payload: Value) {
            self.line("event_msg", payload);
        }
        fn item(&mut self, payload: Value) {
            self.line("response_item", payload);
        }
        fn result(&mut self, output: &str) {
            self.item(
                json!({"type": "function_call_output", "call_id": "call-1", "output": output}),
            );
        }
        fn works(&mut self) {
            self.item(json!({"type": "function_call", "name": "exec_command", "call_id": "work"}));
            self.item(json!({"type": "function_call_output", "call_id": "work", "output": "ok"}));
        }
        /// The person's words, which are the whole of one message.
        fn says(&mut self, text: &str) {
            self.item(json!({"type": "message", "role": "user",
                "content": [{"type": "input_text", "text": text}]}));
        }
        fn replies(&mut self, answered: &[usize]) {
            let answers = answered
                .iter()
                .map(|index| {
                    let key = json!(["request_user_input_async", "call-1", index]).to_string();
                    json!({"questionItemId": key, "question": "?", "answer": "先装机"})
                })
                .collect::<Vec<_>>();
            self.says(&format!(
                "<send_user_message_question_reply>\n{}\n</send_user_message_question_reply>\n",
                json!(answers)
            ));
        }
        fn state(&self) -> &'static str {
            self.log.live.session_state(self.at, "codex", None)
        }
        fn requests(&self) -> Vec<Value> {
            self.log.live.facts("s", "codex", self.at, None).unwrap()["requests"]
                .as_array()
                .unwrap()
                .clone()
        }
    }

    const ACCEPTED: &str = r#"{"accepted":true}"#;

    #[test]
    fn a_question_asked_while_working_waits_until_the_reply_names_it() {
        let mut rollout = Rollout::asking(&["装不装？"]);
        let asked = rollout.at;
        assert_eq!(rollout.state(), "waiting");
        rollout.result(ACCEPTED);
        rollout.works();
        assert_eq!(
            rollout.state(),
            "waiting",
            "Codex works on; the question stands"
        );
        let requests = rollout.requests();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0]["kind"], "question");
        assert_eq!(requests[0]["at"], iso(asked));

        // Words that answer nothing, the reply's own format quoted among them.
        rollout.says("先看看日志");
        rollout.says(
            "贴一段：<send_user_message_question_reply>\n[]\n</send_user_message_question_reply>",
        );
        assert_eq!(rollout.state(), "waiting");

        rollout.replies(&[0]);
        assert_eq!(rollout.state(), "running");
        assert!(rollout.requests().is_empty());
    }

    #[test]
    fn a_question_codex_refused_waits_on_nobody() {
        let mut rollout = Rollout::asking(&["装不装？"]);
        rollout
            .result("failed to parse function arguments: unknown field `_`, expected `questions`");
        assert_eq!(rollout.state(), "running");
        assert!(rollout.requests().is_empty());
    }

    #[test]
    fn a_question_left_unanswered_goes_with_its_turn() {
        for end in ["task_complete", "turn_aborted"] {
            let mut rollout = Rollout::asking(&["装不装？"]);
            rollout.result(ACCEPTED);
            rollout.event(json!({"type": end, "turn_id": "t1"}));
            assert_eq!(rollout.state(), "idle", "{end}");
            assert!(rollout.requests().is_empty(), "{end}");
            rollout.event(json!({"type": "task_started", "turn_id": "t2"}));
            assert_eq!(rollout.state(), "running", "{end}");
        }
    }

    #[test]
    fn a_call_with_several_questions_waits_for_the_last_answer() {
        let mut rollout = Rollout::asking(&["装不装？", "先合哪个？"]);
        rollout.result(ACCEPTED);
        rollout.replies(&[1]);
        assert_eq!(rollout.state(), "waiting");
        rollout.replies(&[0]);
        assert_eq!(rollout.state(), "running");
    }
}
