//! The system proxy, handed to each program PostPane starts and to its own
//! requests as it is at that moment (#567, #648). A GUI app gets no proxy
//! variables, and `claude` and `git` read only those, not the system's
//! setting: started bare they go straight out, are refused or time out.
//!
//! Read once at launch (#567) it went stale: on 2026-12-04 PostPane and the
//! proxy app started in the same second at login, the proxy was not on yet,
//! and for a day and a half every program PostPane started went straight
//! out; a pass on agent-kit#214 stayed 「版本待核」 twice (#648). So it is
//! read each time a program starts, and each time PostPane asks the web.
use std::collections::HashMap;
use std::process::Command;
use std::sync::{Arc, Mutex};

/// The variables a program reads its proxy from; one set is the user's own
/// choice and stands as it is.
const PROXY_KEYS: [&str; 6] = [
    "HTTPS_PROXY",
    "https_proxy",
    "HTTP_PROXY",
    "http_proxy",
    "ALL_PROXY",
    "all_proxy",
];
/// What stays off the proxy unless the user said otherwise: this machine.
const LOCAL: &str = "localhost,127.0.0.1,::1";

fn named(env: &HashMap<String, String>, key: &str) -> bool {
    env.get(key).is_some_and(|value| !value.trim().is_empty())
}

/// Whether the environment already names a proxy.
fn has_proxy(env: &HashMap<String, String>) -> bool {
    PROXY_KEYS.iter().any(|key| named(env, key))
}

/// What to add to `env` so its programs go through `proxy`: both spellings
/// of each variable, and this machine kept direct. Nothing when `env`
/// already names a proxy or there is none to hand on.
pub(crate) fn additions(
    env: &HashMap<String, String>,
    proxy: Option<&str>,
) -> Vec<(&'static str, String)> {
    let Some(proxy) = proxy.map(str::trim).filter(|proxy| !proxy.is_empty()) else {
        return vec![];
    };
    if has_proxy(env) {
        return vec![];
    }
    let mut out: Vec<(&'static str, String)> =
        ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]
            .into_iter()
            .map(|key| (key, proxy.to_owned()))
            .collect();
    if !named(env, "NO_PROXY") && !named(env, "no_proxy") {
        out.push(("NO_PROXY", LOCAL.into()));
        out.push(("no_proxy", LOCAL.into()));
    }
    out
}

/// The environment `command` starts with: `process`'s, as `command` changes
/// it. `Command::env_clear` does not show here: call this only on commands
/// that start from the process's environment.
fn starting_env(command: &Command, mut env: HashMap<String, String>) -> HashMap<String, String> {
    for (key, value) in command.get_envs() {
        let key = key.to_string_lossy().into_owned();
        match value {
            Some(value) => env.insert(key, value.to_string_lossy().into_owned()),
            None => env.remove(&key),
        };
    }
    env
}

/// Hands `command` the system proxy as it is now, unless what it starts
/// with already names a proxy. Call it on every program that goes to the
/// web, just before it starts.
pub fn hand_system_proxy(command: &mut Command) {
    hand(command, std::env::vars().collect(), current);
}

fn hand(
    command: &mut Command,
    process: HashMap<String, String>,
    current: impl FnOnce() -> Option<String>,
) {
    let env = starting_env(command, process);
    if has_proxy(&env) {
        return;
    }
    let proxy = current();
    for (key, value) in additions(&env, proxy.as_deref()) {
        command.env(key, value);
    }
}

/// The system proxy as last read; None until it has been.
static SEEN: Mutex<Option<Option<String>>> = Mutex::new(None);

/// The system proxy now. Read under the lock, so reads and their log lines
/// keep their order (#648 review PP649-P2-05).
fn current() -> Option<String> {
    let mut seen = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    settle(&mut seen, crate::os::system_proxy())
}

/// What a read of the system proxy says, the log told when it changes. A
/// read that failed says nothing of whether a proxy is on: the last one read
/// stands, not "none" (#648 review PP649-P1-03).
fn settle(
    seen: &mut Option<Option<String>>,
    read: Result<Option<String>, String>,
) -> Option<String> {
    match read {
        Ok(proxy) => {
            if seen.as_ref() != Some(&proxy) {
                match &proxy {
                    Some(proxy) => agent_hud_core::note!(
                        "Programs started from here go through the system proxy {proxy} (#567, #648)"
                    ),
                    None => agent_hud_core::note!(
                        "No system proxy is on: programs started from here go straight out (#648)"
                    ),
                }
                *seen = Some(proxy.clone());
            }
            proxy
        }
        Err(error) => {
            let last = seen.clone().flatten();
            agent_hud_core::note!(
                "The system proxy could not be read ({error}); the last one read stands: {}",
                last.as_deref().unwrap_or("none")
            );
            last
        }
    }
}

/// A client this app keeps (#648), built again when the system proxy
/// changes. reqwest reads the proxy once, as a client is built, from the
/// environment (`NO_PROXY` too) and the system's own settings (Windows' as
/// well); a client built before the proxy was on would go straight out for
/// good. Naming a proxy, the environment is what reqwest goes by: no watch.
#[derive(Clone)]
pub(crate) struct LiveClient<T> {
    build: fn() -> Result<T, String>,
    held: Arc<Mutex<(Option<String>, T)>>,
    watch: bool,
}

impl<T: Clone> LiveClient<T> {
    pub(crate) fn new(build: fn() -> Result<T, String>) -> Result<Self, String> {
        Self::start(build, !has_proxy(&std::env::vars().collect()), current)
    }

    fn start(
        build: fn() -> Result<T, String>,
        watch: bool,
        current: impl FnOnce() -> Option<String>,
    ) -> Result<Self, String> {
        let proxy = if watch { current() } else { None };
        let held = Arc::new(Mutex::new((proxy, build()?)));
        Ok(Self { build, held, watch })
    }

    /// The client for the system proxy as it is now; read here, on the
    /// caller's thread, not inside reqwest's runtime (PP649-P2-04).
    pub(crate) fn get(&self) -> T {
        self.get_with(current)
    }

    fn get_with(&self, current: impl FnOnce() -> Option<String>) -> T {
        let proxy = if self.watch { current() } else { None };
        let mut held = self.held.lock().unwrap_or_else(|e| e.into_inner());
        if held.0 != proxy {
            match (self.build)() {
                Ok(client) => *held = (proxy, client),
                Err(error) => agent_hud_core::note!(
                    "A client could not be built again for the system proxy now: {error}"
                ),
            }
        }
        held.1.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(key, value)| ((*key).into(), (*value).into()))
            .collect()
    }

    fn handed(command: &Command) -> HashMap<String, String> {
        starting_env(command, HashMap::new())
    }

    #[test]
    fn a_proxy_switched_on_after_launch_reaches_the_next_program() {
        // At launch the proxy app has not switched the system proxy on yet.
        let mut first = Command::new("git");
        hand(&mut first, env(&[("PATH", "/usr/bin")]), || None);
        assert!(!has_proxy(&handed(&first)));
        // Later it has: the next program started goes through it.
        let mut later = Command::new("git");
        hand(&mut later, env(&[("PATH", "/usr/bin")]), || {
            Some("http://127.0.0.1:8086".into())
        });
        let got = handed(&later);
        assert_eq!(got["HTTPS_PROXY"], "http://127.0.0.1:8086");
        assert_eq!(got["no_proxy"], LOCAL);
    }

    #[test]
    fn a_proxy_the_process_was_given_stands_and_the_system_is_not_asked() {
        let mut command = Command::new("git");
        hand(
            &mut command,
            env(&[("ALL_PROXY", "socks5://10.0.0.1:1080")]),
            || panic!("asked the system"),
        );
        assert!(command.get_envs().next().is_none());
    }

    #[test]
    fn a_proxy_the_command_names_stands() {
        let mut command = Command::new("git");
        command.env("https_proxy", "http://10.0.0.1:3128");
        hand(&mut command, env(&[]), || {
            Some("http://127.0.0.1:8086".into())
        });
        assert_eq!(handed(&command).len(), 1);
    }

    #[test]
    fn a_proxy_the_command_takes_away_is_handed_again() {
        // The process was given one, but this command is to go without it.
        let mut command = Command::new("git");
        command.env_remove("HTTPS_PROXY");
        hand(
            &mut command,
            env(&[("HTTPS_PROXY", "http://10.0.0.1:3128")]),
            || Some("http://127.0.0.1:8086".into()),
        );
        assert_eq!(handed(&command)["HTTPS_PROXY"], "http://127.0.0.1:8086");
    }

    #[test]
    fn a_read_that_failed_keeps_the_proxy_last_read() {
        let on = || Ok(Some("http://127.0.0.1:8086".to_owned()));
        let mut seen = None;
        assert_eq!(settle(&mut seen, Err("no answer".into())), None);
        assert_eq!(
            settle(&mut seen, on()).as_deref(),
            Some("http://127.0.0.1:8086")
        );
        assert_eq!(
            settle(&mut seen, Err("no answer".into())).as_deref(),
            Some("http://127.0.0.1:8086")
        );
        assert_eq!(settle(&mut seen, Ok(None)), None);
        assert_eq!(settle(&mut seen, Err("no answer".into())), None);
    }

    static BUILT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    fn build() -> Result<u32, String> {
        Ok(BUILT.fetch_add(1, std::sync::atomic::Ordering::SeqCst))
    }

    #[test]
    fn a_client_is_built_again_only_when_the_system_proxy_changes() {
        let proxy = || Some("http://127.0.0.1:8086".to_owned());
        let client = LiveClient::start(build, true, || None).unwrap();
        let first = client.get_with(|| None);
        let switched_on = client.get_with(proxy);
        assert_ne!(first, switched_on);
        assert_eq!(client.get_with(proxy), switched_on);
        // With a proxy the environment names, reqwest goes by that alone.
        let named = LiveClient::start(build, false, || panic!("asked")).unwrap();
        let held = named.get_with(|| panic!("asked"));
        assert_eq!(named.get_with(|| panic!("asked")), held);
    }

    #[test]
    fn a_bare_environment_gets_the_proxy_and_keeps_this_machine_direct() {
        let added = additions(&env(&[("PATH", "/usr/bin")]), Some("http://127.0.0.1:8086"));
        assert_eq!(
            added,
            vec![
                ("HTTPS_PROXY", "http://127.0.0.1:8086".to_owned()),
                ("https_proxy", "http://127.0.0.1:8086".to_owned()),
                ("HTTP_PROXY", "http://127.0.0.1:8086".to_owned()),
                ("http_proxy", "http://127.0.0.1:8086".to_owned()),
                ("NO_PROXY", "localhost,127.0.0.1,::1".to_owned()),
                ("no_proxy", "localhost,127.0.0.1,::1".to_owned()),
            ]
        );
    }

    #[test]
    fn a_proxy_the_user_named_stands() {
        for key in PROXY_KEYS {
            let added = additions(
                &env(&[(key, "http://10.0.0.1:3128")]),
                Some("http://127.0.0.1:8086"),
            );
            assert!(added.is_empty(), "{key} was overridden");
        }
    }

    #[test]
    fn an_empty_variable_names_no_proxy() {
        let added = additions(
            &env(&[("HTTPS_PROXY", "  ")]),
            Some("http://127.0.0.1:8086"),
        );
        assert_eq!(added.len(), 6);
    }

    #[test]
    fn the_users_exceptions_stand() {
        let added = additions(
            &env(&[("no_proxy", ".corp")]),
            Some("http://127.0.0.1:8086"),
        );
        assert!(added
            .iter()
            .all(|(key, _)| !key.eq_ignore_ascii_case("no_proxy")));
        assert_eq!(added.len(), 4);
    }

    #[test]
    fn without_a_system_proxy_nothing_changes() {
        assert!(additions(&env(&[]), None).is_empty());
        assert!(additions(&env(&[]), Some(" ")).is_empty());
    }
}
