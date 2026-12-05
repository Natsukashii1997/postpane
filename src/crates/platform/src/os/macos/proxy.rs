//! The system proxy as System Settings sets it, read through `scutil --proxy`
//! (#567). Only a fixed HTTPS or HTTP proxy is handed on; an automatic
//! (PAC) configuration has no single address to name.

/// The system proxy as a URL (`http://127.0.0.1:8086`), the HTTPS one
/// before the HTTP one; None when neither is on. An error when `scutil` did
/// not answer, or answered what does not read as its settings: that says
/// nothing of whether a proxy is on (#648, review PP649-P1-03).
pub(crate) fn system_proxy() -> Result<Option<String>, String> {
    let text = super::super::unix::script_output("exec /usr/sbin/scutil --proxy")
        .ok_or("scutil --proxy did not answer")?;
    match unreadable(&text) {
        Some(why) => Err(why),
        None => Ok(from_scutil(&text)),
    }
}

/// Why `text` does not read as `scutil --proxy`'s settings: not its
/// dictionary (empty, or changed), or a proxy switched on without a host and
/// port it can be reached at.
fn unreadable(text: &str) -> Option<String> {
    if !text.contains("<dictionary>") {
        return Some("scutil --proxy answered no settings".into());
    }
    ["HTTPS", "HTTP"].into_iter().find_map(|kind| {
        let on = setting(text, &format!("{kind}Enable")) == Some("1");
        let host = setting(text, &format!("{kind}Proxy")).filter(|host| !host.is_empty());
        let port = setting(text, &format!("{kind}Port")).and_then(|port| port.parse::<u16>().ok());
        (on && (host.is_none() || port.is_none()))
            .then(|| format!("the {kind} proxy is on without a host and port"))
    })
}

/// One `name : value` line of `scutil --proxy`'s dictionary.
fn setting<'a>(text: &'a str, key: &str) -> Option<&'a str> {
    text.lines().find_map(|line| {
        let (name, value) = line.split_once(" : ")?;
        (name.trim() == key).then(|| value.trim())
    })
}

/// Reads `scutil --proxy`'s dictionary: `HTTPSEnable : 1` with its
/// `HTTPSProxy` and `HTTPSPort`, else the same for HTTP.
fn from_scutil(text: &str) -> Option<String> {
    let value = |key: &str| setting(text, key);
    ["HTTPS", "HTTP"].into_iter().find_map(|kind| {
        if value(&format!("{kind}Enable")) != Some("1") {
            return None;
        }
        let host = value(&format!("{kind}Proxy")).filter(|host| !host.is_empty())?;
        let port = value(&format!("{kind}Port"))?.parse::<u16>().ok()?;
        let host = if host.contains(':') && !host.starts_with('[') {
            format!("[{host}]")
        } else {
            host.to_owned()
        };
        Some(format!("http://{host}:{port}"))
    })
}

#[cfg(test)]
mod tests {
    use super::{from_scutil, unreadable};

    const ON: &str = "<dictionary> {
  ExceptionsList : <array> {
    0 : 127.0.0.1
    1 : localhost
  }
  HTTPEnable : 1
  HTTPPort : 8086
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 8086
  HTTPSProxy : 127.0.0.1
  SOCKSEnable : 0
}";

    #[test]
    fn reads_the_https_proxy() {
        assert_eq!(from_scutil(ON).as_deref(), Some("http://127.0.0.1:8086"));
    }

    #[test]
    fn falls_back_to_the_http_proxy() {
        let text = "<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : proxy.lan
  HTTPSEnable : 0
}";
        assert_eq!(from_scutil(text).as_deref(), Some("http://proxy.lan:7890"));
    }

    #[test]
    fn brackets_an_ipv6_host() {
        let text = "  HTTPSEnable : 1\n  HTTPSPort : 8086\n  HTTPSProxy : ::1\n";
        assert_eq!(from_scutil(text).as_deref(), Some("http://[::1]:8086"));
    }

    #[test]
    fn no_proxy_when_none_is_on() {
        let off = "<dictionary> {
  HTTPEnable : 0
  HTTPSEnable : 0
  ProxyAutoConfigEnable : 1
  ProxyAutoConfigURLString : http://wpad/wpad.dat
}";
        assert_eq!(from_scutil(off), None);
        assert_eq!(from_scutil(""), None);
        // On, but without a port it names nothing to go through.
        assert_eq!(
            from_scutil("  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n"),
            None
        );
    }

    #[test]
    fn what_does_not_read_as_settings_is_not_none() {
        // Empty, or not the dictionary scutil prints.
        assert!(unreadable("").is_some());
        assert!(unreadable("No proxies\n").is_some());
        // On, but without a port or a host it names nothing to go through.
        let no_port = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n}";
        assert!(unreadable(no_port).is_some());
        let no_host = "<dictionary> {\n  HTTPEnable : 1\n  HTTPPort : 8086\n}";
        assert!(unreadable(no_host).is_some());
        let bad_port = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : h\n  HTTPSPort : x\n}";
        assert!(unreadable(bad_port).is_some());
    }

    #[test]
    fn settings_that_read_are_readable() {
        assert_eq!(unreadable(ON), None);
        // Off, an automatic (PAC) configuration, or nothing set at all.
        let off = "<dictionary> {\n  HTTPSEnable : 0\n  ProxyAutoConfigEnable : 1\n}";
        assert_eq!(unreadable(off), None);
        assert_eq!(unreadable("<dictionary> {\n}"), None);
    }
}
