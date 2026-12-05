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
/// dictionary (empty, or changed), an on/off that is neither, or a proxy
/// switched on without a host and port a proxy address can be made of
/// (review PP649-P2-09).
fn unreadable(text: &str) -> Option<String> {
    if !text.contains("<dictionary>") {
        return Some("scutil --proxy answered no settings".into());
    }
    ["HTTPS", "HTTP"].into_iter().find_map(|kind| {
        let on = match setting(text, &format!("{kind}Enable")) {
            None | Some("0") => false,
            Some("1") => true,
            Some(other) => return Some(format!("{kind}Enable reads {other}")),
        };
        let url = || {
            proxy_url(
                setting(text, &format!("{kind}Proxy"))?,
                setting(text, &format!("{kind}Port"))?,
            )
        };
        (on && url().is_none()).then(|| format!("the {kind} proxy is on without a host and port"))
    })
}

/// The proxy at `host` and `port` as a URL, when a URL parser takes them for
/// a host and a port and nothing more: an IPv6 address bracketed, a name in
/// any script written as DNS has it; port 0, a broken address, or a scheme,
/// path or user in the host make none (review PP649-P2-09).
fn proxy_url(host: &str, port: &str) -> Option<String> {
    let port = port.parse::<u16>().ok().filter(|port| *port != 0)?;
    let host = if host.contains(':') && !host.starts_with('[') {
        format!("[{host}]")
    } else {
        host.to_owned()
    };
    let url = reqwest::Url::parse(&format!("http://{host}:{port}")).ok()?;
    let plain = url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none()
        && url.port_or_known_default() == Some(port);
    plain.then(|| url.as_str().trim_end_matches('/').to_owned())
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
        proxy_url(
            value(&format!("{kind}Proxy"))?,
            value(&format!("{kind}Port"))?,
        )
    })
}

#[cfg(test)]
mod tests {
    use super::{from_scutil, proxy_url, unreadable};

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
        let port_0 = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : h\n  HTTPSPort : 0\n}";
        assert!(unreadable(port_0).is_some());
        let bad_host =
            "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : invalid host\n  HTTPSPort : 8086\n}";
        assert!(unreadable(bad_host).is_some());
        let url_host =
            "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : http://h/\n  HTTPSPort : 8086\n}";
        assert!(unreadable(url_host).is_some());
        // An on/off that is neither is not read as off.
        assert!(unreadable("<dictionary> {\n  HTTPSEnable : yes\n}").is_some());
    }

    #[test]
    fn settings_that_read_are_readable() {
        assert_eq!(unreadable(ON), None);
        // Off, an automatic (PAC) configuration, or nothing set at all.
        let off = "<dictionary> {\n  HTTPSEnable : 0\n  ProxyAutoConfigEnable : 1\n}";
        assert_eq!(unreadable(off), None);
        assert_eq!(unreadable("<dictionary> {\n}"), None);
        let ipv6 = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : ::1\n  HTTPSPort : 8086\n}";
        assert_eq!(unreadable(ipv6), None);
        let named =
            "<dictionary> {\n  HTTPEnable : 1\n  HTTPProxy : proxy.lan\n  HTTPPort : 7890\n}";
        assert_eq!(unreadable(named), None);
    }

    #[test]
    fn a_proxy_address_is_what_a_url_parser_takes_for_one() {
        let ok = |host: &str| proxy_url(host, "8086");
        assert_eq!(ok("proxy.lan").as_deref(), Some("http://proxy.lan:8086"));
        assert_eq!(ok("127.0.0.1").as_deref(), Some("http://127.0.0.1:8086"));
        assert_eq!(ok("::1").as_deref(), Some("http://[::1]:8086"));
        assert_eq!(ok("[::1]").as_deref(), Some("http://[::1]:8086"));
        // A name in another script, written as DNS has it.
        assert_eq!(
            ok("代理.example").as_deref(),
            Some("http://xn--mnq481g.example:8086")
        );
        for bad in [
            "",
            "[]",
            "[",
            "::::",
            "[::1",
            "http://proxy/",
            "invalid host",
            "u@proxy",
            "proxy/x",
        ] {
            assert_eq!(ok(bad), None, "{bad}");
        }
        assert_eq!(proxy_url("proxy.lan", "0"), None);
        assert_eq!(proxy_url("proxy.lan", "70000"), None);
        assert_eq!(
            proxy_url("proxy.lan", "80").as_deref(),
            Some("http://proxy.lan")
        );
    }
}
