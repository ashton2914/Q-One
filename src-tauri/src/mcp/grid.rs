use crate::project::{
    Dimension, DiscussionMention, MarkerPosition, PageGridBounds, PageGridConfig,
};
use std::collections::{HashMap, HashSet};

const MIN_LINE_GAP: f64 = 0.008;

fn round_coord(v: f64) -> f64 {
    (v * 10000.0).round() / 10000.0
}

pub fn resolve_grid_bounds(bounds: Option<&PageGridBounds>) -> PageGridBounds {
    let Some(b) = bounds else {
        return PageGridBounds {
            left: 0.0,
            right: 1.0,
            top: 0.0,
            bottom: 1.0,
        };
    };
    let left = b.left.clamp(0.0, 0.45);
    let right = b.right.clamp((left + 0.1).max(0.55), 1.0);
    let top = b.top.clamp(0.0, 0.45);
    let bottom = b.bottom.clamp((top + 0.1).max(0.55), 1.0);
    PageGridBounds {
        left: round_coord(left),
        right: round_coord(right),
        top: round_coord(top),
        bottom: round_coord(bottom),
    }
}

pub fn row_index_to_label(index: usize) -> String {
    let mut n = index as isize;
    let mut label = String::new();
    loop {
        let ch = ((b'A') + ((n % 26) as u8)) as char;
        label.insert(0, ch);
        n = (n / 26) - 1;
        if n < 0 {
            break;
        }
    }
    label
}

pub fn col_index_to_label(index: usize) -> String {
    (index + 1).to_string()
}

fn normalize_axis_lines(lines: &[f64], min_bound: f64, max_bound: f64) -> Vec<f64> {
    let lo = min_bound + MIN_LINE_GAP;
    let hi = max_bound - MIN_LINE_GAP;
    if lo >= hi {
        return Vec::new();
    }
    let mut sorted: Vec<f64> = lines
        .iter()
        .copied()
        .filter(|v| v.is_finite())
        .map(|v| round_coord(v.clamp(lo, hi)))
        .collect();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let mut deduped: Vec<f64> = Vec::new();
    for val in sorted {
        if deduped.last().is_none_or(|prev| val - *prev >= MIN_LINE_GAP) {
            deduped.push(val);
        }
    }
    deduped
}

pub fn get_effective_row_labels(grid: &PageGridConfig) -> Vec<String> {
    let bounds = resolve_grid_bounds(grid.bounds.as_ref());
    let y_lines = normalize_axis_lines(&grid.y_lines, bounds.top, bounds.bottom);
    let row_count = y_lines.len() + 1;
    let bottom_to_top = grid.row_direction.as_deref() == Some("bottom_to_top");
    (0..row_count)
        .map(|r| {
            let custom = grid
                .row_labels
                .get(r)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            if let Some(c) = custom {
                c.to_string()
            } else {
                let idx = if bottom_to_top { row_count - 1 - r } else { r };
                row_index_to_label(idx)
            }
        })
        .collect()
}

pub fn get_effective_col_labels(grid: &PageGridConfig) -> Vec<String> {
    let bounds = resolve_grid_bounds(grid.bounds.as_ref());
    let x_lines = normalize_axis_lines(&grid.x_lines, bounds.left, bounds.right);
    let col_count = x_lines.len() + 1;
    let right_to_left = grid.col_direction.as_deref() == Some("right_to_left");
    (0..col_count)
        .map(|c| {
            let custom = grid
                .col_labels
                .get(c)
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            if let Some(lbl) = custom {
                lbl.to_string()
            } else {
                let idx = if right_to_left { col_count - 1 - c } else { c };
                col_index_to_label(idx)
            }
        })
        .collect()
}

pub fn resolve_point_zone(grid: &PageGridConfig, x: f64, y: f64) -> Option<String> {
    let bounds = resolve_grid_bounds(grid.bounds.as_ref());
    let x_lines = normalize_axis_lines(&grid.x_lines, bounds.left, bounds.right);
    let y_lines = normalize_axis_lines(&grid.y_lines, bounds.top, bounds.bottom);
    if x_lines.is_empty() && y_lines.is_empty() {
        return None;
    }
    let row_labels = get_effective_row_labels(grid);
    let col_labels = get_effective_col_labels(grid);

    let mut col_idx = 0usize;
    while col_idx < x_lines.len() && x >= x_lines[col_idx] {
        col_idx += 1;
    }
    let mut row_idx = 0usize;
    while row_idx < y_lines.len() && y >= y_lines[row_idx] {
        row_idx += 1;
    }
    Some(format!("{}{}", row_labels[row_idx], col_labels[col_idx]))
}

pub fn resolve_marker_zone(
    marker: &MarkerPosition,
    page_grids: &[PageGridConfig],
) -> Option<String> {
    let grid = page_grids.iter().find(|g| g.page == marker.page)?;
    let cx = marker.x + marker.width / 2.0;
    let cy = marker.y + marker.height / 2.0;
    resolve_point_zone(grid, cx, cy)
}

pub fn format_marker_location(marker: &MarkerPosition, page_grids: &[PageGridConfig]) -> String {
    match resolve_marker_zone(marker, page_grids) {
        Some(zone) => format!("P{}-{zone}", marker.page),
        None => format!("P{}", marker.page),
    }
}

pub fn format_annotation_mention_token(dim: &Dimension) -> String {
    let clean_name: String = dim.name.trim().chars().filter(|c| !c.is_whitespace()).collect();
    match dim.kind.as_str() {
        "point" => {
            let suffix = if clean_name.is_empty() {
                tail_id(&dim.id)
            } else {
                clean_name
            };
            format!("@Pt:{suffix}")
        }
        "datum" => {
            let suffix = if clean_name.is_empty() {
                tail_id(&dim.id)
            } else {
                clean_name
            };
            format!("@Datum:{suffix}")
        }
        "note" => {
            let suffix = if !clean_name.is_empty() {
                clean_name
            } else if dim.balloon_number > 0 {
                dim.balloon_number.to_string()
            } else {
                tail_id(&dim.id)
            };
            format!("@Note:{suffix}")
        }
        _ => {
            if !clean_name.is_empty() {
                if clean_name.starts_with('#') {
                    format!("@{clean_name}")
                } else {
                    format!("@#{clean_name}")
                }
            } else if dim.balloon_number > 0 {
                format!("@#{}", dim.balloon_number)
            } else {
                format!("@{}", tail_id(&dim.id))
            }
        }
    }
}

fn tail_id(id: &str) -> String {
    let len = id.chars().count();
    if len <= 4 {
        id.to_string()
    } else {
        id.chars().skip(len - 4).collect()
    }
}

fn is_mention_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '#' | '.' | '_' | ':' | '-')
}

fn is_trailing_punct(c: char) -> bool {
    matches!(c, '.' | ',' | ';' | ':' | '!' | '?')
}

fn infer_page_or_grid_mention(token: &str, page_count: u32) -> Option<DiscussionMention> {
    let rest = token.strip_prefix('@')?;
    let body = rest.strip_prefix('P').or_else(|| rest.strip_prefix('p'))?;
    if let Some((page_str, zone_str)) = body.split_once('-') {
        if !page_str.is_empty()
            && page_str.chars().all(|c| c.is_ascii_digit())
            && !zone_str.is_empty()
        {
            let alpha_count = zone_str.chars().take_while(|c| c.is_ascii_alphabetic()).count();
            let digit_part = &zone_str[alpha_count..];
            if alpha_count > 0
                && !digit_part.is_empty()
                && digit_part.chars().all(|c| c.is_ascii_digit())
            {
                let page: u32 = page_str.parse().ok()?;
                if page >= 1 && (page_count == 0 || page <= page_count) {
                    let zone = zone_str.to_uppercase();
                    return Some(DiscussionMention {
                        token: format!("@P{page}-{zone}"),
                        kind: "grid".to_string(),
                        page: Some(page),
                        zone: Some(zone.clone()),
                        dimension_id: None,
                        label: Some(format!("P{page}-{zone}")),
                    });
                }
            }
        }
    } else if !body.is_empty() && body.chars().all(|c| c.is_ascii_digit()) {
        let page: u32 = body.parse().ok()?;
        if page >= 1 && (page_count == 0 || page <= page_count) {
            return Some(DiscussionMention {
                token: format!("@P{page}"),
                kind: "page".to_string(),
                page: Some(page),
                zone: None,
                dimension_id: None,
                label: Some(format!("P{page}")),
            });
        }
    }
    None
}

/// Extracts structured `DiscussionMention` objects from free-form discussion content,
/// matching pages (`@P1`), grid cells (`@P1-A1`), and annotations (`@#101`, `@Pt:P1`, `@Datum:A`, `@Note:N1`).
pub fn extract_discussion_mentions(
    content: &str,
    page_count: u32,
    page_grids: &[PageGridConfig],
    dimensions: &[Dimension],
) -> Vec<DiscussionMention> {
    let mut by_token: HashMap<String, DiscussionMention> = HashMap::new();

    for p in 1..=page_count {
        let token = format!("@P{p}");
        by_token.insert(
            token.to_lowercase(),
            DiscussionMention {
                token,
                kind: "page".to_string(),
                page: Some(p),
                zone: None,
                dimension_id: None,
                label: Some(format!("P{p}")),
            },
        );
    }

    for grid in page_grids {
        let row_labels = get_effective_row_labels(grid);
        let col_labels = get_effective_col_labels(grid);
        for r in &row_labels {
            for c in &col_labels {
                let zone = format!("{r}{c}");
                let token = format!("@P{}-{zone}", grid.page);
                by_token.entry(token.to_lowercase()).or_insert(DiscussionMention {
                    token,
                    kind: "grid".to_string(),
                    page: Some(grid.page),
                    zone: Some(zone.clone()),
                    dimension_id: None,
                    label: Some(format!("P{}-{zone}", grid.page)),
                });
            }
        }
    }

    for dim in dimensions {
        let token = format_annotation_mention_token(dim);
        let page = dim.marker.as_ref().map(|m| m.page).or(dim.page);
        let label = token.strip_prefix('@').unwrap_or(&token).to_string();
        by_token.entry(token.to_lowercase()).or_insert(DiscussionMention {
            token,
            kind: "annotation".to_string(),
            page,
            zone: None,
            dimension_id: Some(dim.id.clone()),
            label: Some(label),
        });
    }

    let bytes = content.as_bytes();
    let mut out = Vec::new();
    let mut seen_tokens: HashSet<String> = HashSet::new();
    let mut i = 0usize;

    while i < bytes.len() {
        if bytes[i] == b'@' {
            if i > 0 && (bytes[i - 1] as char).is_ascii_alphanumeric() {
                i += 1;
                continue;
            }
            let mut end = i + 1;
            while end < bytes.len() && is_mention_char(bytes[end] as char) {
                end += 1;
            }
            if end > i + 1 {
                let raw = &content[i..end];
                let cleaned = raw.trim_end_matches(is_trailing_punct);
                if cleaned.len() > 1 {
                    let resolved = by_token
                        .get(&cleaned.to_lowercase())
                        .cloned()
                        .or_else(|| infer_page_or_grid_mention(cleaned, page_count));
                    if let Some(mention) = resolved {
                        let key = mention.token.to_lowercase();
                        if seen_tokens.insert(key) {
                            out.push(mention);
                        }
                    }
                    i = i + cleaned.len();
                    continue;
                }
            }
        }
        i += 1;
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_grid() -> PageGridConfig {
        PageGridConfig {
            page: 1,
            x_lines: vec![0.25, 0.5, 0.75],
            y_lines: vec![0.33, 0.66],
            bounds: None,
            row_direction: Some("top_to_bottom".to_string()),
            col_direction: Some("left_to_right".to_string()),
            row_labels: vec![],
            col_labels: vec![],
        }
    }

    #[test]
    fn resolves_zones_with_default_and_reversed_directions() {
        let grid = sample_grid();
        assert_eq!(resolve_point_zone(&grid, 0.1, 0.1).as_deref(), Some("A1"));
        assert_eq!(resolve_point_zone(&grid, 0.8, 0.8).as_deref(), Some("C4"));

        let rev = PageGridConfig {
            row_direction: Some("bottom_to_top".to_string()),
            col_direction: Some("right_to_left".to_string()),
            ..sample_grid()
        };
        assert_eq!(resolve_point_zone(&rev, 0.1, 0.1).as_deref(), Some("C4"));
        assert_eq!(resolve_point_zone(&rev, 0.8, 0.8).as_deref(), Some("A1"));
    }

    #[test]
    fn resolves_marker_location_and_custom_labels() {
        let mut grid = sample_grid();
        grid.row_labels = vec!["R1".to_string(), "R2".to_string(), "R3".to_string()];
        let marker = MarkerPosition {
            drawing_id: "drw-1".to_string(),
            page: 1,
            x: 0.28,
            y: 0.35,
            width: 0.05,
            height: 0.04,
        };
        assert_eq!(format_marker_location(&marker, &[grid]), "P1-R22");
    }

    #[test]
    fn extracts_mentions_and_skips_emails() {
        let dims = vec![
            Dimension {
                id: "dim-101".to_string(),
                drawing_id: Some("drw-1".to_string()),
                annotation_revision_id: Some("rev-1".to_string()),
                page: Some(1),
                kind: "linear".to_string(),
                balloon_number: 1,
                dimension_type: String::new(),
                name: "101".to_string(),
                quantity: 1,
                nominal: "10.0".to_string(),
                upper_tol: "+0.1".to_string(),
                lower_tol: "-0.1".to_string(),
                unit: "mm".to_string(),
                notes: String::new(),
                requirement_input_mode: None,
                gdt: None,
                point: None,
                linked_point_ids: vec![],
                linked_point_sets: vec![],
                linked_note_ids: vec![],
                marker: None,
            },
            Dimension {
                id: "dim-datum".to_string(),
                drawing_id: Some("drw-1".to_string()),
                annotation_revision_id: Some("rev-1".to_string()),
                page: None,
                kind: "datum".to_string(),
                balloon_number: 2,
                dimension_type: String::new(),
                name: "A".to_string(),
                quantity: 1,
                nominal: String::new(),
                upper_tol: String::new(),
                lower_tol: String::new(),
                unit: String::new(),
                notes: String::new(),
                requirement_input_mode: None,
                gdt: None,
                point: None,
                linked_point_ids: vec![],
                linked_point_sets: vec![],
                linked_note_ids: vec![],
                marker: None,
            },
        ];

        let mentions = extract_discussion_mentions(
            "Check @P1-A2 and @#101 against @Datum:A. Contact qa@example.com, see @P1.",
            2,
            &[sample_grid()],
            &dims,
        );
        let tokens: Vec<&str> = mentions.iter().map(|m| m.token.as_str()).collect();
        assert_eq!(tokens, vec!["@P1-A2", "@#101", "@Datum:A", "@P1"]);
        assert_eq!(mentions[1].dimension_id.as_deref(), Some("dim-101"));
        assert_eq!(mentions[2].dimension_id.as_deref(), Some("dim-datum"));
    }
}
