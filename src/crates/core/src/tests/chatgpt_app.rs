//! The ChatGPT conversations OpenAI's desktop app holds, on the sidebar
//! (#796): no hook tells of them, only the app's own files do.
use super::*;
use agent_hud_agents::HookEvent;

const MINUTE: i64 = 60_000;
const CONVERSATION: &str = "00000000-0796";
const ID: &str = "chatgpt:00000000-0796";

/// The app's two files under `home`, written as the app would.
struct App {
    catalogue: rusqlite::Connection,
    state: rusqlite::Connection,
}

impl App {
    fn new(home: &Path) -> Self {
        let codex = home.join(".codex");
        fs::create_dir_all(codex.join("sqlite")).unwrap();
        let open = |file: &str, tables: &str| {
            let database = rusqlite::Connection::open(codex.join(file)).unwrap();
            database.execute_batch(tables).unwrap();
            database
        };
        Self {
            catalogue: open(
                "sqlite/codex.db",
                "CREATE TABLE local_thread_catalog (thread_id TEXT PRIMARY KEY, display_title TEXT, \
                 source_updated_at REAL, source_kind TEXT, missing_candidate INTEGER, project_id TEXT, \
                 conversation_origin TEXT, chatgpt_async_status INTEGER);",
            ),
            state: open(
                ".codex-global-state.sqlite",
                "CREATE TABLE settings (scope TEXT, key TEXT, value TEXT, PRIMARY KEY (scope, key));",
            ),
        }
    }

    /// The server's word on a Work conversation, as the app last heard it.
    fn hears(&self, id: &str, updated: i64, status: Option<i64>, project: Option<&str>) {
        self.catalogues(id, updated, status, project, Some("tpp"));
    }

    /// Its word on an ordinary chat, which can keep a stale status.
    fn hears_of_chat(&self, id: &str, updated: i64) {
        self.catalogues(id, updated, Some(3), None, None);
    }

    fn catalogues(
        &self,
        id: &str,
        updated: i64,
        status: Option<i64>,
        project: Option<&str>,
        origin: Option<&str>,
    ) {
        self.catalogue
            .execute(
                "INSERT OR REPLACE INTO local_thread_catalog VALUES (?1, '整理周报', ?2, 'chatgpt', 0, ?3, ?4, ?5)",
                rusqlite::params![id, updated as f64 / 1000.0, project, origin, status],
            )
            .unwrap();
    }

    /// Archived or deleted: the app takes it out of its catalogue.
    fn puts_away(&self, id: &str) {
        let sql = "DELETE FROM local_thread_catalog WHERE thread_id = ?1";
        assert_eq!(self.catalogue.execute(sql, [id]).unwrap(), 1);
    }

    fn sends(&self, id: &str, at: i64) {
        let records = json!({json!(["owner", id]).to_string(): {"expiresAtMs": at + 4 * 60 * MINUTE, "token": "secret"}});
        self.state
            .execute(
                "INSERT OR REPLACE INTO settings VALUES ('owner', 'chatgpt-conversation-resume-tokens-v1', ?1)",
                [records.to_string()],
            )
            .unwrap();
    }
}

fn core(home: &Path) -> AgentHudCore {
    let mut core = fixture(home);
    core.set_chatgpt_ours(HashSet::new);
    core
}

/// The snapshot as of `now`, after the look that comes before it.
fn at(core: &mut AgentHudCore, now: i64) -> Value {
    crate::snapshot::PINNED_CLOCK.set(Some(now));
    core.look();
    core.request("snapshot", json!({})).unwrap()
}

fn row(snapshot: &Value) -> Option<Value> {
    let rows = snapshot["sessions"].as_array().unwrap();
    let mut found = rows.iter().filter(|row| row["id"] == ID).cloned();
    let row = found.next();
    assert!(found.next().is_none(), "one row for one conversation");
    row
}

fn replies(snapshot: &Value) -> Vec<Value> {
    let events = snapshot["islandEvents"]["items"].as_array().unwrap();
    let mut replies = events.clone();
    replies.retain(|event| event["kind"] == "completion" && event["sessionId"] == ID);
    replies
}

#[test]
fn a_conversation_in_the_chatgpt_app_is_at_work_until_it_ends_and_then_a_reply_once() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let sent = Utc::now().timestamp_millis() + 1_000;
    app.hears(CONVERSATION, sent - 19 * MINUTE, None, None);
    at(&mut core, sent - 1);
    app.sends(CONVERSATION, sent);
    let asked = at(&mut core, sent + 10_000);
    let working = row(&asked).expect("listed as soon as it is sent");
    assert_eq!(working["state"], "running");
    assert_eq!(working["title"], "整理周报");
    assert_eq!(working["review"], false);
    assert!(replies(&asked).is_empty());

    app.hears(CONVERSATION, sent + 5 * MINUTE, Some(3), None);
    assert_eq!(
        row(&at(&mut core, sent + 6 * MINUTE)).unwrap()["state"],
        "running"
    );

    app.hears(CONVERSATION, sent + 9 * MINUTE, None, None);
    let told = at(&mut core, sent + 12 * MINUTE);
    let over = row(&told).unwrap();
    assert_eq!(over["state"], "idle");
    assert_eq!(over["liveFacts"]["outcome"], "completed");
    let reply = replies(&told);
    assert_eq!(reply.len(), 1, "{}", told["islandEvents"]);
    assert_eq!(reply[0]["title"], "整理周报");
    assert_eq!(
        reply[0]["navigationTarget"],
        json!({"kind": "chatgpt-app-conversation", "id": CONVERSATION})
    );
    assert_eq!(replies(&at(&mut core, sent + 20 * MINUTE)).len(), 1);
}

#[test]
fn a_conversation_the_app_stopped_hearing_of_is_to_be_checked_not_answered() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let sent = Utc::now().timestamp_millis() + 1_000;
    app.hears(CONVERSATION, sent + 3_000, Some(3), None);
    app.sends(CONVERSATION, sent);
    assert_eq!(
        row(&at(&mut core, sent + MINUTE)).unwrap()["state"],
        "running"
    );
    let due = core.next_due().unwrap();
    assert!(due <= sent + 3_000 + 30 * MINUTE, "{due}");
    // Nothing changed on disk: only the clock did.
    let quiet = at(&mut core, sent + 31 * MINUTE);
    let unheard = row(&quiet).unwrap();
    assert_eq!(unheard["state"], "unverified");
    assert!(replies(&quiet).is_empty());
}

/// The app never says that an ordinary chat's answer is whole (#796 review,
/// P1-01): said to be answered, one still being written would ask to be read.
#[test]
fn an_ordinary_chat_is_never_said_to_be_answered() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let sent = Utc::now().timestamp_millis() + 1_000;
    app.hears_of_chat(CONVERSATION, sent - 19 * MINUTE);
    at(&mut core, sent - 1);
    app.sends(CONVERSATION, sent);
    let asked = at(&mut core, sent + 1_000);
    assert_eq!(row(&asked).unwrap()["state"], "running");

    // The catalogue moves as the answer begins.
    app.hears_of_chat(CONVERSATION, sent + 3_000);
    let begun = at(&mut core, sent + 6_000);
    let unsure = row(&begun).unwrap();
    assert_eq!(unsure["state"], "unverified");
    assert_eq!(unsure["liveFacts"]["outcome"], Value::Null);
    assert!(core.next_due().unwrap() <= sent + 3_000 + 30 * MINUTE);

    // Nothing changed on disk: only the clock did.
    let quiet = at(&mut core, sent + 31 * MINUTE);
    let over = row(&quiet).unwrap();
    assert_eq!(over["state"], "idle");
    assert_eq!(over["liveFacts"]["outcome"], Value::Null);
    for snapshot in [asked, begun, quiet] {
        assert!(replies(&snapshot).is_empty());
    }
}

#[test]
fn a_conversation_put_away_in_the_app_leaves_no_new_chat_behind() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let sent = Utc::now().timestamp_millis();
    // A new one, sent before the app catalogued it.
    app.sends(CONVERSATION, sent);
    let new = row(&at(&mut core, sent + 1_000)).unwrap();
    assert_eq!(new["state"], "running");
    app.hears(CONVERSATION, sent + 3_000, None, None);
    let told = row(&at(&mut core, sent + 6_000)).unwrap();
    assert_eq!(told["title"], "整理周报");

    // The record of its turn is there still.
    app.puts_away(CONVERSATION);
    for after in [9_000, 12_000] {
        assert!(row(&at(&mut core, sent + after)).is_none());
    }
    app.hears(CONVERSATION, sent + 3_000, None, None);
    assert!(row(&at(&mut core, sent + 15_000)).is_some(), "taken back");
}

#[test]
fn a_conversation_postpane_opened_is_not_the_owners() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = fixture(home.path());
    let sent = Utc::now().timestamp_millis();
    app.hears(CONVERSATION, sent, Some(3), Some("g-p-review"));
    // Which ones are PostPane's is not known yet.
    assert!(row(&at(&mut core, sent + MINUTE)).is_none());
    core.set_chatgpt_ours(|| HashSet::from(["g-p-review".to_owned()]));
    assert!(row(&at(&mut core, sent + MINUTE)).is_none());
    core.set_chatgpt_ours(|| HashSet::from([CONVERSATION.to_owned()]));
    assert!(row(&at(&mut core, sent + MINUTE)).is_none());
    core.set_chatgpt_ours(HashSet::new);
    assert!(row(&at(&mut core, sent + MINUTE)).is_some());
    core.request("set_provider", json!({"id": "chatgpt", "enabled": false}))
        .unwrap();
    assert!(row(&at(&mut core, sent + MINUTE)).is_none());
}

#[test]
fn a_conversation_the_extension_reports_too_is_told_by_whichever_knows_the_later_turn() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let ended = Utc::now().timestamp_millis() + 1_000;
    at(&mut core, ended - 1);
    core.ingest_hook_events(vec![HookEvent {
        source: "chatgpt".into(),
        session_id: ID.into(),
        kind: "completion".into(),
        at_ms: ended,
        data: json!({"turnId": "msg-1", "title": "周报方案", "message": "写好了。", "review": false}),
    }]);
    // The server's own time for the same answer, a little later.
    app.hears(CONVERSATION, ended + 2_000, None, None);
    let told = at(&mut core, ended + MINUTE);
    assert_eq!(row(&told).unwrap()["liveFacts"]["message"], "写好了。");
    assert_eq!(replies(&told).len(), 1);

    // Taken up again in the app.
    app.sends(CONVERSATION, ended + 2 * MINUTE);
    let again = row(&at(&mut core, ended + 3 * MINUTE)).unwrap();
    assert_eq!(again["state"], "running");
    app.hears(CONVERSATION, ended + 5 * MINUTE, None, None);
    let over = at(&mut core, ended + 6 * MINUTE);
    assert_eq!(row(&over).unwrap()["state"], "idle");
    assert_eq!(replies(&over).len(), 2);
}

#[test]
fn a_long_answer_both_the_extension_and_the_app_tell_of_is_told_once_with_its_words() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let ended = Utc::now().timestamp_millis() + 1_000;
    let asked = ended - 5 * MINUTE;
    at(&mut core, asked - 1);
    let mut told = |kind: &str, at_ms: i64, data: Value| {
        core.ingest_hook_events(vec![HookEvent {
            source: "chatgpt".into(),
            session_id: ID.into(),
            kind: kind.into(),
            at_ms,
            data,
        }]);
        at(&mut core, at_ms + 5_000)
    };
    // Sent in the app, with the conversation open in Chrome as well.
    app.sends(CONVERSATION, asked);
    let start = json!({"state": "running", "turnId": "start-1", "startedAtMs": asked + 500, "review": false});
    let begun = told("session-observation", asked + 500, start);
    assert_eq!(row(&begun).unwrap()["state"], "running");
    app.hears(CONVERSATION, ended + 2_000, None, None);
    let reply =
        json!({"turnId": "msg-1", "title": "周报方案", "message": "写好了。", "review": false});
    let over = told("completion", ended, reply);
    assert_eq!(row(&over).unwrap()["liveFacts"]["message"], "写好了。");
    assert_eq!(replies(&over).len(), 1, "{:#?}", replies(&over));
}

#[test]
fn an_ordinary_chat_renamed_after_the_extension_saw_it_answered_is_answered_still() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let ended = Utc::now().timestamp_millis() + 1_000;
    at(&mut core, ended - 1);
    core.ingest_hook_events(vec![HookEvent {
        source: "chatgpt".into(),
        session_id: ID.into(),
        kind: "completion".into(),
        at_ms: ended,
        data: json!({"turnId": "msg-1", "title": "周报方案", "message": "写好了。", "review": false}),
    }]);
    app.hears_of_chat(CONVERSATION, ended + 10 * MINUTE);
    let told = row(&at(&mut core, ended + 11 * MINUTE)).unwrap();
    assert_eq!(told["liveFacts"]["outcome"], "completed");
    assert_eq!(told["liveFacts"]["message"], "写好了。");

    // Taken up again in the app within the same minute.
    app.sends(CONVERSATION, ended + 30_000);
    app.hears_of_chat(CONVERSATION, ended - MINUTE);
    let again = row(&at(&mut core, ended + 40_000)).unwrap();
    assert_eq!(again["state"], "running");
}

#[test]
fn an_answer_the_extension_sees_being_written_is_not_over() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let asked = Utc::now().timestamp_millis() + 1_000;
    at(&mut core, asked - 1);
    core.ingest_hook_events(vec![HookEvent {
        source: "chatgpt".into(),
        session_id: ID.into(),
        kind: "session-observation".into(),
        at_ms: asked,
        data: json!({"state": "running", "turnId": "start-1", "startedAtMs": asked, "review": false}),
    }]);
    app.hears(CONVERSATION, asked + 2 * MINUTE, None, None);
    let written = row(&at(&mut core, asked + 3 * MINUTE)).unwrap();
    assert_eq!(written["state"], "running");
}

#[test]
fn an_app_that_keeps_its_conversations_otherwise_is_said_so() {
    let home = tempfile::tempdir().unwrap();
    let app = App::new(home.path());
    let mut core = core(home.path());
    let notice = |snapshot: &Value| {
        let providers = snapshot["providers"].as_array().unwrap();
        let chatgpt = providers.iter().find(|row| row["id"] == "chatgpt").unwrap();
        chatgpt["notice"].clone()
    };
    let now = Utc::now().timestamp_millis();
    assert_eq!(notice(&at(&mut core, now)), Value::Null);
    app.catalogue
        .execute_batch("ALTER TABLE local_thread_catalog RENAME TO catalog;")
        .unwrap();
    // A busy app can keep a read waiting: one failure says nothing yet.
    assert_eq!(notice(&at(&mut core, now + 3_000)), Value::Null);
    assert!(notice(&at(&mut core, now + 2 * MINUTE)).is_string());
    app.catalogue
        .execute_batch("ALTER TABLE catalog RENAME TO local_thread_catalog;")
        .unwrap();
    assert_eq!(notice(&at(&mut core, now + 3 * MINUTE)), Value::Null);
}

/// A turn begun on chatgpt.com in Chrome, as the extension tells of it.
fn begun_on_the_web(at: i64, review: bool) -> HookEvent {
    HookEvent {
        source: "chatgpt".into(),
        session_id: ID.into(),
        kind: "session-observation".into(),
        at_ms: at,
        data: json!({"state": "running", "turnId": format!("start-{at}"), "startedAtMs": at,
            "title": "周报方案", "review": review}),
    }
}

/// Yesterday at `hour`:`minute` by this computer's clock.
fn yesterday(hour: u32, minute: u32) -> i64 {
    let day = chrono::Local::now().date_naive() - chrono::Days::new(1);
    day.and_hms_opt(hour, minute, 0)
        .and_then(|time| time.and_local_timezone(chrono::Local).earliest())
        .unwrap()
        .timestamp_millis()
}

/// What `core` shows of the conversation as of `now`: its state, and whether
/// its answer is known of.
fn stands(core: &mut AgentHudCore, now: i64) -> (String, bool) {
    let row = row(&at(core, now)).expect("listed");
    let state = row["state"].as_str().unwrap().to_owned();
    (state, !row["liveFacts"]["outcome"].is_null())
}

/// The extension sees an answer end only while its page is open: after the
/// tab is closed no one tells of it, and it is not said to be answered.
#[test]
fn a_chat_on_the_web_whose_end_is_never_told_is_to_be_checked_till_its_day_ends() {
    let home = tempfile::tempdir().unwrap();
    let mut core = core(home.path());
    let began = yesterday(10, 0);
    let midnight = yesterday(23, 59) + MINUTE;
    at(&mut core, began - 1);
    // Answered once before that day: the answer is not that of this turn.
    core.ingest_hook_events(vec![
        HookEvent {
            source: "chatgpt".into(),
            session_id: ID.into(),
            kind: "completion".into(),
            at_ms: began - 30 * MINUTE,
            data: json!({"turnId": "msg-1", "title": "周报方案", "message": "写好了。", "review": false}),
        },
        begun_on_the_web(began, false),
    ]);
    let said = |state: &str| (state.to_owned(), false);
    assert_eq!(stands(&mut core, began + 14 * MINUTE), said("running"));
    let quiet = began + 15 * MINUTE;
    assert_eq!(core.hook_events.next_change(began + MINUTE), Some(quiet));
    for now in [quiet, began + 200 * MINUTE, midnight - 1] {
        assert_eq!(stands(&mut core, now), said("unverified"));
    }
    assert_eq!(core.hook_events.next_change(quiet), Some(midnight));
    let over = at(&mut core, midnight);
    assert_eq!(row(&over).unwrap()["state"], "idle");
    assert!(row(&over).unwrap()["liveFacts"]["outcome"].is_null());
    assert!(replies(&over).is_empty());
}

#[test]
fn a_chat_begun_on_the_web_just_before_midnight_is_not_dropped_at_once() {
    let home = tempfile::tempdir().unwrap();
    let mut core = core(home.path());
    let began = yesterday(23, 50);
    at(&mut core, began - 1);
    core.ingest_hook_events(vec![begun_on_the_web(began, false)]);
    for (minutes, state) in [
        (14, "running"),
        (15, "unverified"),
        (44, "unverified"),
        (45, "idle"),
    ] {
        assert_eq!(stands(&mut core, began + minutes * MINUTE).0, state);
    }
}

/// The relay that opened it tells how it goes.
#[test]
fn a_review_whose_end_is_never_told_is_over_after_a_quarter_of_an_hour() {
    let home = tempfile::tempdir().unwrap();
    let mut core = core(home.path());
    let began = yesterday(10, 0);
    at(&mut core, began - 1);
    core.ingest_hook_events(vec![begun_on_the_web(began, true)]);
    assert_eq!(stands(&mut core, began + 14 * MINUTE).0, "running");
    assert_eq!(stands(&mut core, began + 15 * MINUTE).0, "idle");
}
