//! Whether a decision fits the native card it answers (moved out of
//! `requests.rs`, #719).
use super::*;

pub(super) fn validate_native_decision(view: &Value, decision: &Value) -> Result<(), String> {
    let kind = decision
        .get("kind")
        .and_then(Value::as_str)
        .ok_or("Decision kind is required")?;
    let request = view
        .get("kind")
        .and_then(Value::as_str)
        .unwrap_or("permission");
    let allowed = match kind {
        "leave" => true,
        "allow" | "deny" => request == "permission",
        "always" => {
            request == "permission"
                && view.get("allowsAlways").and_then(Value::as_bool) == Some(true)
        }
        "answer" if request == "question" && view["answersQuestion"] != false => {
            return validate_native_answers(view, decision)
        }
        "approve_plan" => {
            request == "plan"
                && view["answersPlan"] != false
                && decision.get("acceptEdits").is_none_or(Value::is_boolean)
        }
        "keep_planning" => {
            request == "plan"
                && view["answersPlan"] != false
                && decision.get("message").is_none_or(Value::is_string)
        }
        _ => false,
    };
    if allowed {
        Ok(())
    } else {
        Err("This decision is not supported by this request".into())
    }
}

fn validate_native_answers(view: &Value, decision: &Value) -> Result<(), String> {
    let answers = decision["answers"]
        .as_object()
        .ok_or("Answers must be an object")?;
    let questions = view["questions"]
        .as_array()
        .ok_or("This request has no questions")?;
    for (key, answer) in answers {
        let question = questions
            .iter()
            .find(|question| question["answerKey"] == *key)
            .ok_or("Unknown answer key")?;
        let answer = answer.as_object().ok_or("Answer must be an object")?;
        let selected = match answer.get("selected") {
            Some(value) => value
                .as_array()
                .ok_or("Selected options must be an array")?
                .iter()
                .map(|value| value.as_str().ok_or("Selected options must be strings"))
                .collect::<Result<Vec<_>, _>>()?,
            None => vec![],
        };
        let options = question["options"].as_array();
        if selected.iter().any(|selected| {
            !options
                .is_some_and(|options| options.iter().any(|option| option["label"] == *selected))
        }) {
            return Err("Unknown question option".into());
        }
        if question["multiSelect"] != true && selected.len() > 1 {
            return Err("This question allows one choice".into());
        }
        let custom = match answer.get("custom") {
            None | Some(Value::Null) => "",
            Some(value) => value.as_str().ok_or("Custom answer must be text")?,
        };
        if selected.is_empty() && custom.trim().is_empty() {
            return Err("Answer cannot be empty".into());
        }
    }
    Ok(())
}
