use std::process::Command;

/// Validates that a URL uses an explicit `http://` or `https://` scheme,
/// has a non-empty host, and contains no embedded whitespace or control characters.
pub fn validate_external_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("URL contains invalid whitespace or control characters.".to_string());
    }

    let lower = trimmed.to_ascii_lowercase();
    let rest = if lower.starts_with("https://") {
        &trimmed[8..]
    } else if lower.starts_with("http://") {
        &trimmed[7..]
    } else {
        return Err("Only http:// and https:// URLs are allowed.".to_string());
    };

    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() {
        return Err("URL must include a valid host.".to_string());
    }

    Ok(trimmed.to_string())
}

pub fn open_url_in_browser(raw_url: &str) -> Result<(), String> {
    let url = validate_external_url(raw_url)?;

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL in browser: {e}"))?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to open URL in browser: {e}"))?;
        Ok(())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| format!("Failed to open URL in browser: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    open_url_in_browser(&url)
}

#[cfg(test)]
mod tests {
    use super::validate_external_url;

    #[test]
    fn accepts_valid_https_and_http_urls() {
        assert_eq!(
            validate_external_url("https://github.com/ashton2914/Q-One").unwrap(),
            "https://github.com/ashton2914/Q-One"
        );
        assert_eq!(
            validate_external_url(
                "  https://github.com/ashton2914/Q-One/releases/download/v0.2.0/Q-One_0.2.0_aarch64.dmg  "
            )
            .unwrap(),
            "https://github.com/ashton2914/Q-One/releases/download/v0.2.0/Q-One_0.2.0_aarch64.dmg"
        );
        assert_eq!(
            validate_external_url("http://example.com/path?a=1&b=2#top").unwrap(),
            "http://example.com/path?a=1&b=2#top"
        );
        assert_eq!(
            validate_external_url("HTTPS://GITHUB.COM/ashton2914/Q-One").unwrap(),
            "HTTPS://GITHUB.COM/ashton2914/Q-One"
        );
    }

    #[test]
    fn rejects_empty_or_non_http_schemes() {
        assert!(validate_external_url("").is_err());
        assert!(validate_external_url("   ").is_err());
        assert!(validate_external_url("file:///etc/passwd").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("mailto:test@example.com").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
    }

    #[test]
    fn rejects_embedded_whitespace_control_chars_or_missing_host() {
        assert!(validate_external_url("https://github.com/a b").is_err());
        assert!(validate_external_url("https://github.com/\nfoo").is_err());
        assert!(validate_external_url("https://").is_err());
        assert!(validate_external_url("https:///only-path").is_err());
    }
}
