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
    from_scutil(&text)
}

/// Reads `scutil --proxy`'s dictionary: `HTTPSEnable : 1` with its
/// `HTTPSProxy` and `HTTPSPort`, else the same for HTTP. A proxy switched on
/// without a host and port it can be reached at is not read as none.
fn from_scutil(text: &str) -> Result<Option<String>, String> {
    if !text.contains("<dictionary>") {
        return Err("scutil --proxy answered no settings".into());
    }
    let value = |key: &str| {
        text.lines().find_map(|line| {
            let (name, value) = line.split_once(" : ")?;
            (name.trim() == key).then(|| value.trim())
        })
    };
    for kind in ["HTTPS", "HTTP"] {
        if value(&format!("{kind}Enable")) != Some("1") {
            continue;
        }
        let host = value(&format!("{kind}Proxy")).filter(|host| !host.is_empty());
        let port = value(&format!("{kind}Port")).and_then(|port| port.parse::<u16>().ok());
        let (Some(host), Some(port)) = (host, port) else {
            return Err(format!("the {kind} proxy is on without a host and port"));
        };
        let host = if host.contains(':') && !host.starts_with('[') {
            format!("[{host}]")
        } else {
            host.to_owned()
        };
        return Ok(Some(format!("http://{host}:{port}")));
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::from_scutil;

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
        assert_eq!(from_scutil(ON), Ok(Some("http://127.0.0.1:8086".into())));
    }

    #[test]
    fn falls_back_to_the_http_proxy() {
        let text = "<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7890
  HTTPProxy : proxy.lan
  HTTPSEnable : 0
}";
        assert_eq!(from_scutil(text), Ok(Some("http://proxy.lan:7890".into())));
    }

    #[test]
    fn brackets_an_ipv6_host() {
        let text = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSPort : 8086\n  HTTPSProxy : ::1\n}";
        assert_eq!(from_scutil(text), Ok(Some("http://[::1]:8086".into())));
    }

    #[test]
    fn no_proxy_when_none_is_on() {
        let off = "<dictionary> {
  HTTPEnable : 0
  HTTPSEnable : 0
  ProxyAutoConfigEnable : 1
  ProxyAutoConfigURLString : http://wpad/wpad.dat
}";
        assert_eq!(from_scutil(off), Ok(None));
        // Nothing set at all lists no Enable keys.
        assert_eq!(from_scutil("<dictionary> {\n}"), Ok(None));
    }

    #[test]
    fn what_does_not_read_as_settings_is_not_none() {
        // Empty, or not the dictionary scutil prints.
        assert!(from_scutil("").is_err());
        assert!(from_scutil("No proxies\n").is_err());
        // On, but without a port or a host it names nothing to go through.
        let no_port = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n}";
        assert!(from_scutil(no_port).is_err());
        let no_host = "<dictionary> {\n  HTTPEnable : 1\n  HTTPPort : 8086\n}";
        assert!(from_scutil(no_host).is_err());
        let bad_port = "<dictionary> {\n  HTTPSEnable : 1\n  HTTPSProxy : h\n  HTTPSPort : x\n}";
        assert!(from_scutil(bad_port).is_err());
    }
}
