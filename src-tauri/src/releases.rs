use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::time::Duration;

const GITHUB_REPO: &str = "ashton2914/Q-One";
const GITHUB_RELEASES_API: &str =
    "https://api.github.com/repos/ashton2914/Q-One/releases?per_page=25";
const GITHUB_RELEASES_ATOM: &str = "https://github.com/ashton2914/Q-One/releases.atom";
const HTTP_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GithubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GithubReleaseItem {
    pub tag_name: String,
    pub name: Option<String>,
    pub body: Option<String>,
    pub html_url: String,
    pub draft: bool,
    pub prerelease: bool,
    pub published_at: Option<String>,
    #[serde(default)]
    pub assets: Vec<GithubReleaseAsset>,
}

fn extract_tag_text<'a>(block: &'a str, tag: &str) -> Option<&'a str> {
    let open_prefix = format!("<{tag}");
    let start_idx = block.find(&open_prefix)?;
    let after_open = &block[start_idx + open_prefix.len()..];
    let gt_idx = after_open.find('>')?;
    let content_start = &after_open[gt_idx + 1..];
    let close_tag = format!("</{tag}>");
    let end_idx = content_start.find(&close_tag)?;
    Some(&content_start[..end_idx])
}

fn extract_link_href(block: &str) -> Option<String> {
    let mut rest = block;
    while let Some(link_idx) = rest.find("<link") {
        let after_link = &rest[link_idx + 5..];
        let end_idx = after_link.find('>')?;
        let tag_body = &after_link[..end_idx];
        if let Some(href_idx) = tag_body.find("href=\"") {
            let after_href = &tag_body[href_idx + 6..];
            if let Some(quote_end) = after_href.find('"') {
                return Some(decode_xml_entities(&after_href[..quote_end]));
            }
        }
        rest = &after_link[end_idx + 1..];
    }
    None
}

fn decode_xml_entities(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.char_indices().peekable();
    while let Some((i, ch)) = chars.next() {
        if ch == '&' {
            if let Some(semi_rel) = input[i..].find(';') {
                let entity = &input[i + 1..i + semi_rel];
                let decoded = match entity {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "nbsp" => Some(' '),
                    _ if entity.starts_with('#') => {
                        let num_str = &entity[1..];
                        let code = if let Some(hex) =
                            num_str.strip_prefix('x').or_else(|| num_str.strip_prefix('X'))
                        {
                            u32::from_str_radix(hex, 16).ok()
                        } else {
                            num_str.parse::<u32>().ok()
                        };
                        code.and_then(char::from_u32)
                    }
                    _ => None,
                };
                if let Some(decoded_ch) = decoded {
                    out.push(decoded_ch);
                    let target_end = i + semi_rel;
                    while let Some(&(next_i, _)) = chars.peek() {
                        chars.next();
                        if next_i == target_end {
                            break;
                        }
                    }
                    continue;
                }
            }
        }
        out.push(ch);
    }
    out
}

fn html_to_plain_text(html: &str) -> String {
    let unescaped = decode_xml_entities(html);
    let mut out = String::with_capacity(unescaped.len());
    let mut in_tag = false;
    let mut tag_buf = String::new();

    for ch in unescaped.chars() {
        if ch == '<' {
            in_tag = true;
            tag_buf.clear();
            continue;
        }
        if in_tag {
            if ch == '>' {
                in_tag = false;
                let tag_lower = tag_buf.trim().to_ascii_lowercase();
                let tag_name = tag_lower
                    .split_whitespace()
                    .next()
                    .unwrap_or("")
                    .trim_end_matches('/');
                match tag_name {
                    "li" => {
                        if !out.ends_with('\n') && !out.is_empty() {
                            out.push('\n');
                        }
                        out.push_str("- ");
                    }
                    "br" | "/p" | "/li" | "/h1" | "/h2" | "/h3" | "/h4" | "/h5" | "/h6"
                    | "/div" | "/ul" | "/ol" => {
                        if !out.ends_with('\n') && !out.is_empty() {
                            out.push('\n');
                        }
                    }
                    _ => {}
                }
            } else {
                tag_buf.push(ch);
            }
            continue;
        }
        out.push(ch);
    }

    let decoded = decode_xml_entities(&out);
    let mut lines = Vec::new();
    let mut prev_blank = false;
    for raw_line in decoded.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            if !prev_blank && !lines.is_empty() {
                lines.push(String::new());
                prev_blank = true;
            }
        } else {
            lines.push(trimmed.to_string());
            prev_blank = false;
        }
    }
    lines.join("\n").trim().to_string()
}

fn tag_from_release_url(url: &str) -> Option<String> {
    let marker = "/releases/tag/";
    let idx = url.find(marker)?;
    let tail = &url[idx + marker.len()..];
    let tag = tail.split(['?', '#']).next()?.trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.to_string())
    }
}

pub fn parse_releases_atom(xml: &str, repo: &str) -> Vec<GithubReleaseItem> {
    let mut items = Vec::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<entry>") {
        let after_start = &rest[start + 7..];
        let Some(end) = after_start.find("</entry>") else {
            break;
        };
        let entry = &after_start[..end];
        rest = &after_start[end + 8..];

        let html_url = extract_link_href(entry).unwrap_or_default();
        let tag_name = tag_from_release_url(&html_url).or_else(|| {
            extract_tag_text(entry, "id")
                .and_then(|id| id.rsplit('/').next())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });

        let Some(tag_name) = tag_name else {
            continue;
        };

        let resolved_url = if html_url.is_empty() {
            format!("https://github.com/{repo}/releases/tag/{tag_name}")
        } else {
            html_url
        };

        let name = extract_tag_text(entry, "title")
            .map(decode_xml_entities)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let published_at = extract_tag_text(entry, "updated")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let body = extract_tag_text(entry, "content")
            .map(html_to_plain_text)
            .filter(|s| !s.is_empty());

        let prerelease = tag_name.contains('-');

        items.push(GithubReleaseItem {
            tag_name,
            name,
            body,
            html_url: resolved_url,
            draft: false,
            prerelease,
            published_at,
            assets: Vec::new(),
        });
    }
    items
}

pub fn parse_human_size_bytes(text: &str) -> Option<u64> {
    let mut parts = text.split_whitespace();
    let value: f64 = parts.next()?.parse().ok()?;
    let unit = parts.next()?.to_ascii_uppercase();
    if !value.is_finite() || value <= 0.0 {
        return None;
    }
    let multiplier = match unit.as_str() {
        "B" | "BYTE" | "BYTES" => 1.0,
        "KB" | "KIB" => 1024.0,
        "MB" | "MIB" => 1024.0 * 1024.0,
        "GB" | "GIB" => 1024.0 * 1024.0 * 1024.0,
        _ => return None,
    };
    Some((value * multiplier).round() as u64)
}

pub fn parse_expanded_assets_html(html: &str, repo: &str, tag: &str) -> Vec<GithubReleaseAsset> {
    let prefix = format!("/{repo}/releases/download/{tag}/");
    let needle = format!("href=\"{prefix}");
    let mut assets = Vec::new();
    let mut seen = HashSet::new();
    let mut rest = html;

    while let Some(idx) = rest.find(&needle) {
        let after_href = &rest[idx + 6..];
        let Some(quote_end) = after_href.find('"') else {
            break;
        };
        let rel_path = &after_href[..quote_end];
        rest = &after_href[quote_end + 1..];

        let Some(filename) = rel_path.strip_prefix(&prefix) else {
            continue;
        };
        let filename = filename.split(['?', '#']).next().unwrap_or("").trim();
        if filename.is_empty() || !seen.insert(filename.to_string()) {
            continue;
        }

        // Look ahead within the same <li> for a size span like ">4.35 MB<"
        let li_end = rest.find("</li>").unwrap_or(rest.len().min(4096));
        let row_slice = &rest[..li_end];
        let size = extract_size_from_row(row_slice).unwrap_or(0);

        assets.push(GithubReleaseAsset {
            name: filename.to_string(),
            browser_download_url: format!("https://github.com{rel_path}"),
            size,
        });
    }

    assets
}

fn extract_size_from_row(row_html: &str) -> Option<u64> {
    let mut rest = row_html;
    while let Some(gt) = rest.find('>') {
        let after_gt = &rest[gt + 1..];
        let Some(lt) = after_gt.find('<') else {
            break;
        };
        let text = after_gt[..lt].trim();
        if let Some(bytes) = parse_human_size_bytes(text) {
            return Some(bytes);
        }
        rest = &after_gt[lt + 1..];
    }
    None
}

fn build_http_client() -> Result<reqwest::Client, String> {
    let user_agent = format!("Q-One/{}", env!("CARGO_PKG_VERSION"));
    reqwest::Client::builder()
        .user_agent(user_agent)
        .timeout(HTTP_TIMEOUT)
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))
}

async fn fetch_via_atom(
    client: &reqwest::Client,
    include_pre_releases: bool,
) -> Result<Vec<GithubReleaseItem>, String> {
    let resp = client
        .get(GITHUB_RELEASES_ATOM)
        .header(
            reqwest::header::ACCEPT,
            "application/atom+xml, application/xml;q=0.9, */*;q=0.8",
        )
        .send()
        .await
        .map_err(|e| format!("GitHub releases feed request failed: {e}"))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if !resp.status().is_success() {
        return Err(format!(
            "GitHub releases feed returned HTTP {}",
            resp.status().as_u16()
        ));
    }

    let xml = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read GitHub releases feed: {e}"))?;
    let mut items = parse_releases_atom(&xml, GITHUB_REPO);

    // Best-effort fetch of downloadable assets for the top matching release
    if let Some(target) = items
        .iter_mut()
        .find(|item| include_pre_releases || !item.prerelease)
    {
        let assets_url = format!(
            "https://github.com/{GITHUB_REPO}/releases/expanded_assets/{}",
            target.tag_name
        );
        if let Ok(assets_resp) = client
            .get(&assets_url)
            .header(reqwest::header::ACCEPT, "text/html")
            .send()
            .await
        {
            if assets_resp.status().is_success() {
                if let Ok(html) = assets_resp.text().await {
                    target.assets =
                        parse_expanded_assets_html(&html, GITHUB_REPO, &target.tag_name);
                }
            }
        }
    }

    Ok(items)
}

#[tauri::command]
pub async fn fetch_github_releases(
    include_pre_releases: bool,
) -> Result<Vec<GithubReleaseItem>, String> {
    let client = build_http_client()?;

    // Primary: GitHub REST API (gives exact markdown release notes and exact asset byte sizes)
    let api_error = match client
        .get(GITHUB_RELEASES_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
    {
        Ok(resp) => {
            if resp.status().is_success() {
                match resp.json::<Vec<GithubReleaseItem>>().await {
                    Ok(items) => return Ok(items),
                    Err(e) => format!("Failed to parse GitHub API response: {e}"),
                }
            } else if resp.status() == reqwest::StatusCode::NOT_FOUND {
                return Ok(Vec::new());
            } else {
                format!("GitHub API returned HTTP {}", resp.status().as_u16())
            }
        }
        Err(e) => format!("GitHub API request failed: {e}"),
    };

    // Fallback: GitHub Atom feed (not subject to the 60 req/hr unauthenticated REST API IP limit)
    fetch_via_atom(&client, include_pre_releases)
        .await
        .map_err(|atom_err| format!("{api_error}; {atom_err}"))
}

#[cfg(test)]
mod tests {
    use super::{
        parse_expanded_assets_html, parse_human_size_bytes, parse_releases_atom,
        GithubReleaseAsset,
    };

    const SAMPLE_ATOM: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Release notes from Q-One</title>
  <entry>
    <id>tag:github.com,2008:Repository/1469780145/v0.2.0-alpha.3</id>
    <updated>2026-12-01T02:05:05Z</updated>
    <link rel="alternate" type="text/html" href="https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-alpha.3"/>
    <title>Q-One v0.2.0-alpha.3</title>
    <content type="html">&lt;h2&gt;What&amp;#39;s Changed&lt;/h2&gt;
&lt;ul&gt;
&lt;li&gt;feat(windows): per-user installer &amp;amp; .qone association (&lt;a href=&quot;https://github.com/ashton2914/Q-One/issues/15&quot;&gt;#15&lt;/a&gt;)&lt;/li&gt;
&lt;/ul&gt;</content>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1469780145/v0.1.0</id>
    <updated>2026-11-30T06:00:00Z</updated>
    <link rel="alternate" type="text/html" href="https://github.com/ashton2914/Q-One/releases/tag/v0.1.0"/>
    <title>Q-One v0.1.0</title>
    <content type="html">&lt;p&gt;Initial stable release.&lt;/p&gt;</content>
  </entry>
</feed>"#;

    #[test]
    fn parses_atom_releases_with_prerelease_flag_and_notes() {
        let items = parse_releases_atom(SAMPLE_ATOM, "ashton2914/Q-One");
        assert_eq!(items.len(), 2);

        assert_eq!(items[0].tag_name, "v0.2.0-alpha.3");
        assert_eq!(items[0].name.as_deref(), Some("Q-One v0.2.0-alpha.3"));
        assert!(items[0].prerelease);
        assert!(!items[0].draft);
        assert_eq!(
            items[0].html_url,
            "https://github.com/ashton2914/Q-One/releases/tag/v0.2.0-alpha.3"
        );
        assert_eq!(
            items[0].published_at.as_deref(),
            Some("2026-12-01T02:05:05Z")
        );
        let body = items[0].body.as_deref().unwrap_or("");
        assert!(body.contains("What's Changed"));
        assert!(body.contains("- feat(windows): per-user installer & .qone association (#15)"));

        assert_eq!(items[1].tag_name, "v0.1.0");
        assert!(!items[1].prerelease);
        assert_eq!(items[1].body.as_deref(), Some("Initial stable release."));
    }

    #[test]
    fn parses_expanded_assets_html_and_sizes() {
        let html = r#"
        <ul>
          <li class="Box-row">
            <a href="/ashton2914/Q-One/releases/download/v0.2.0-alpha.3/Q-One_0.2.0-alpha.3_aarch64.dmg">
              <span>Q-One_0.2.0-alpha.3_aarch64.dmg</span>
            </a>
            <span>4.35 MB</span>
          </li>
          <li class="Box-row">
            <a href="/ashton2914/Q-One/releases/download/v0.2.0-alpha.3/Q-One_0.2.0-alpha.3_x64-setup.exe">
              <span>Q-One_0.2.0-alpha.3_x64-setup.exe</span>
            </a>
            <span>3.2 MB</span>
          </li>
        </ul>
        "#;

        let assets =
            parse_expanded_assets_html(html, "ashton2914/Q-One", "v0.2.0-alpha.3");
        assert_eq!(
            assets,
            vec![
                GithubReleaseAsset {
                    name: "Q-One_0.2.0-alpha.3_aarch64.dmg".to_string(),
                    browser_download_url: "https://github.com/ashton2914/Q-One/releases/download/v0.2.0-alpha.3/Q-One_0.2.0-alpha.3_aarch64.dmg".to_string(),
                    size: 4_561_306,
                },
                GithubReleaseAsset {
                    name: "Q-One_0.2.0-alpha.3_x64-setup.exe".to_string(),
                    browser_download_url: "https://github.com/ashton2914/Q-One/releases/download/v0.2.0-alpha.3/Q-One_0.2.0-alpha.3_x64-setup.exe".to_string(),
                    size: 3_355_443,
                },
            ]
        );
    }

    #[test]
    fn parses_human_readable_sizes() {
        assert_eq!(parse_human_size_bytes("512 KB"), Some(524_288));
        assert_eq!(parse_human_size_bytes("1.5 MB"), Some(1_572_864));
        assert_eq!(parse_human_size_bytes("800 Bytes"), Some(800));
        assert_eq!(parse_human_size_bytes("invalid"), None);
    }
}
