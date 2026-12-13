//! Reading a transcript's new lines into its log (moved out of `ingestion.rs`, #719).
use super::*;

pub(crate) fn read_lines(
    log: &mut Log,
    reader: &mut dyn BufRead,
    budget: &mut u64,
    requests: &requests::Requests,
    errors: &mut Vec<String>,
    archive: bool,
    mut conversation: Option<&mut crate::conversation_collect::Gathered>,
) -> std::io::Result<()> {
    let mut page = 2 * 1024 * 1024u64;
    log.waiting_for_more = false;
    while *budget > 0 && page > 0 {
        let (bytes, skeleton, consumed, complete) = line_with_skeleton(reader)?;
        if consumed == 0 {
            log.decoded_complete = archive;
            break;
        }
        if !complete {
            log.waiting_for_more = true;
            log.decoded_complete = archive;
            break;
        }
        log.meter_line_start = log.offset;
        log.offset += consumed;
        *budget = budget.saturating_sub(consumed);
        page = page.saturating_sub(consumed);
        let bytes = if bytes.len() > MAX_LINE {
            match skeleton {
                Some(skeleton) => skeleton,
                None => {
                    errors.push(format!(
                        "{} contains an oversized record; usage may be incomplete",
                        log.source
                    ));
                    continue;
                }
            }
        } else {
            bytes
        };
        match serde_json::from_slice::<Value>(&bytes) {
            Ok(value) => {
                let before = conversation
                    .is_some()
                    .then(|| crate::conversation_collect::before(log));
                log.parse(&value);
                if let (Some(facts), Some(before)) = (conversation.as_deref_mut(), &before) {
                    crate::conversation_collect::line(
                        log,
                        &value,
                        log.meter_line_start,
                        before,
                        facts,
                    );
                }
                if log.source == "codex" && value["type"] == "turn_context" {
                    if let Some(turn) = value["payload"]["turn_id"].as_str() {
                        let now = Utc::now().timestamp_millis();
                        let at = value["timestamp"]
                            .as_str()
                            .and_then(metering::date_ms)
                            .unwrap_or(now);
                        requests.note_reviewer(
                            "codex",
                            &log.id,
                            turn,
                            value["payload"]["approvals_reviewer"]
                                .as_str()
                                .map(str::to_owned),
                            at,
                            now,
                        );
                    }
                }
            }
            Err(_) => errors.push(format!(
                "{} contains an invalid JSON record; usage may be incomplete",
                log.source
            )),
        }
    }
    Ok(())
}
