use crate::project::{Dimension, GdtDatumRef};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CompareDiffStatus {
    Same,
    Modified,
    Added,
    Removed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareDiffRow {
    pub row_key: String,
    pub section_page: i32,
    pub status: CompareDiffStatus,
    pub base: Option<Dimension>,
    pub current: Option<Dimension>,
    pub changed_fields: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompareDiffSummary {
    pub total: usize,
    pub same: usize,
    pub modified: usize,
    pub added: usize,
    pub removed: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnnotsetCompareResult {
    pub rows: Vec<CompareDiffRow>,
    pub summary: CompareDiffSummary,
}

fn replace_dashes(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '–' | '—' | '−' => '-',
            other => other,
        })
        .collect()
}

pub fn norm_id(val: &str) -> String {
    replace_dashes(val)
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_uppercase()
}

fn norm_text(val: &str) -> String {
    replace_dashes(val)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn norm_num(val: &str) -> String {
    let replaced = replace_dashes(val);
    let trimmed = replaced.trim();
    let cleaned = trimmed.strip_prefix('+').unwrap_or(trimmed);
    if cleaned.is_empty() {
        return String::new();
    }
    if let Ok(parsed) = cleaned.parse::<f64>() {
        if parsed.is_finite() {
            let normalized = if parsed == 0.0 { 0.0 } else { parsed };
            return normalized.to_string();
        }
    }
    cleaned.to_lowercase()
}

fn norm_datums(datums: &[GdtDatumRef]) -> String {
    datums
        .iter()
        .filter_map(|d| {
            let l = norm_id(&d.datum);
            if l.is_empty() {
                return None;
            }
            let mc = d.material_condition.trim().to_uppercase();
            if mc.is_empty() {
                Some(l)
            } else {
                Some(format!("{l}({mc})"))
            }
        })
        .collect::<Vec<_>>()
        .join("|")
}

fn effective_page(dim: &Dimension) -> Option<u32> {
    if dim.kind == "datum" {
        return None;
    }
    dim.marker.as_ref().map(|m| m.page).or(dim.page)
}

fn get_section_page(dim: &Dimension) -> i32 {
    if dim.kind == "datum" {
        0
    } else {
        effective_page(dim).map(|p| p as i32).unwrap_or(-1)
    }
}

fn get_page_category_rank(kind: &str) -> i32 {
    match kind {
        "note" => 0,
        "linear" | "gdt" | "non_dimensional" => 1,
        "point" => 2,
        "datum" => -1,
        _ => 1,
    }
}

fn natural_cmp(a: &str, b: &str) -> Ordering {
    let ta = a.trim();
    let tb = b.trim();
    let primary = natural_cmp_case(ta, tb, true);
    if primary != Ordering::Equal {
        primary
    } else {
        natural_cmp_case(ta, tb, false)
    }
}

fn natural_cmp_case(a: &str, b: &str, case_insensitive: bool) -> Ordering {
    let mut ia = a.chars().peekable();
    let mut ib = b.chars().peekable();

    loop {
        match (ia.peek(), ib.peek()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(&ca), Some(&cb)) => {
                if ca.is_ascii_digit() && cb.is_ascii_digit() {
                    let mut sa = String::new();
                    while let Some(&c) = ia.peek() {
                        if c.is_ascii_digit() {
                            sa.push(c);
                            ia.next();
                        } else {
                            break;
                        }
                    }
                    let mut sb = String::new();
                    while let Some(&c) = ib.peek() {
                        if c.is_ascii_digit() {
                            sb.push(c);
                            ib.next();
                        } else {
                            break;
                        }
                    }
                    let na: u64 = sa.parse().unwrap_or(0);
                    let nb: u64 = sb.parse().unwrap_or(0);
                    if na != nb {
                        return na.cmp(&nb);
                    }
                    if sa.len() != sb.len() {
                        return sa.len().cmp(&sb.len());
                    }
                } else {
                    ia.next();
                    ib.next();
                    let ord = if case_insensitive {
                        ca.to_lowercase().cmp(cb.to_lowercase())
                    } else {
                        ca.cmp(&cb)
                    };
                    if ord != Ordering::Equal {
                        return ord;
                    }
                }
            }
        }
    }
}

pub fn sort_drawing_annotations(dimensions: &[Dimension]) -> Vec<Dimension> {
    let mut sorted = dimensions.to_vec();
    sorted.sort_by(compare_dimensions_order);
    sorted
}

fn compare_dimensions_order(a: &Dimension, b: &Dimension) -> Ordering {
    let is_datum_a = a.kind == "datum";
    let is_datum_b = b.kind == "datum";
    if is_datum_a != is_datum_b {
        return if is_datum_a {
            Ordering::Less
        } else {
            Ordering::Greater
        };
    }
    if is_datum_a && is_datum_b {
        return natural_cmp(&a.name, &b.name);
    }

    let page_a = effective_page(a).unwrap_or(u32::MAX);
    let page_b = effective_page(b).unwrap_or(u32::MAX);
    if page_a != page_b {
        return page_a.cmp(&page_b);
    }

    let cat_a = get_page_category_rank(&a.kind);
    let cat_b = get_page_category_rank(&b.kind);
    if cat_a != cat_b {
        return cat_a.cmp(&cat_b);
    }

    natural_cmp(&a.name, &b.name)
}

fn build_primary_key(dim: &Dimension) -> String {
    let id_norm = norm_id(&dim.name);
    let id = if id_norm.is_empty() {
        format!("__anon_{}", dim.id)
    } else {
        id_norm
    };
    if dim.kind == "datum" {
        return format!("datum::{id}");
    }
    let page = effective_page(dim).map(|p| p as i32).unwrap_or(-1);
    if dim.kind == "note" {
        return format!("note::p{page}::{id}");
    }
    if dim.kind == "point" {
        return format!("point::p{page}::{id}");
    }
    format!("dim::p{page}::{id}")
}

fn resolve_linked_names(ids: &[String], by_id: &HashMap<&str, &Dimension>) -> String {
    if ids.is_empty() {
        return String::new();
    }
    let mut names: BTreeSet<String> = BTreeSet::new();
    for id in ids {
        let label = match by_id.get(id.as_str()) {
            Some(dim) => norm_id(&dim.name),
            None => String::new(),
        };
        if !label.is_empty() {
            names.insert(label);
        }
    }
    let mut vec: Vec<String> = names.into_iter().collect();
    vec.sort_by(|a, b| natural_cmp(a, b));
    vec.join("|")
}

fn resolve_linked_point_sets_signature(
    dim: &Dimension,
    by_id: &HashMap<&str, &Dimension>,
) -> String {
    if dim.linked_point_sets.is_empty() {
        return String::new();
    }
    let mut sigs: Vec<String> = dim
        .linked_point_sets
        .iter()
        .map(|s| resolve_linked_names(&s.point_ids, by_id))
        .filter(|s| !s.is_empty())
        .collect();
    sigs.sort();
    sigs.join(";")
}

pub fn diff_dimension_pair(
    base: &Dimension,
    current: &Dimension,
    base_by_id: &HashMap<&str, &Dimension>,
    current_by_id: &HashMap<&str, &Dimension>,
) -> Vec<String> {
    let mut changes = Vec::new();
    if base.kind != current.kind {
        changes.push("Kind".to_string());
    }
    if norm_id(&base.dimension_type) != norm_id(&current.dimension_type) {
        changes.push("Type".to_string());
    }
    if norm_id(&base.name) != norm_id(&current.name) {
        changes.push("ID".to_string());
    }
    if effective_page(base) != effective_page(current) {
        changes.push("Page".to_string());
    }

    match (base.kind.as_str(), current.kind.as_str()) {
        ("linear", "linear") => {
            if base.quantity.max(1) != current.quantity.max(1) {
                changes.push("Qty".to_string());
            }
            if norm_num(&base.nominal) != norm_num(&current.nominal) {
                changes.push("Nominal".to_string());
            }
            if norm_num(&base.upper_tol) != norm_num(&current.upper_tol)
                || norm_num(&base.lower_tol) != norm_num(&current.lower_tol)
            {
                changes.push("Tol".to_string());
            }
            if base.unit != current.unit {
                changes.push("Unit".to_string());
            }
            if norm_text(&base.notes) != norm_text(&current.notes) {
                changes.push("Desc".to_string());
            }
        }
        ("gdt", "gdt") => {
            if base.quantity.max(1) != current.quantity.max(1) {
                changes.push("Qty".to_string());
            }
            let gdt_changed = match (&base.gdt, &current.gdt) {
                (Some(bg), Some(cg)) => {
                    bg.symbol != cg.symbol
                        || bg.diameter_zone != cg.diameter_zone
                        || norm_num(&bg.tolerance) != norm_num(&cg.tolerance)
                        || bg.material_condition != cg.material_condition
                        || norm_datums(&bg.datums) != norm_datums(&cg.datums)
                }
                _ => true,
            };
            if gdt_changed {
                changes.push("GD&T".to_string());
            }
            if norm_text(&base.notes) != norm_text(&current.notes) {
                changes.push("Desc".to_string());
            }
        }
        ("note", "note") | ("non_dimensional", "non_dimensional") => {
            if base.kind == "non_dimensional"
                && base.quantity.max(1) != current.quantity.max(1)
            {
                changes.push("Qty".to_string());
            }
            if norm_text(&base.notes) != norm_text(&current.notes) {
                changes.push("Text".to_string());
            }
        }
        ("point", "point") => {
            let bp = base.point.as_ref();
            let cp = current.point.as_ref();
            let bx = bp.map(|p| norm_num(&p.x)).unwrap_or_default();
            let by = bp.map(|p| norm_num(&p.y)).unwrap_or_default();
            let bz = bp.map(|p| norm_num(&p.z)).unwrap_or_default();
            let cx = cp.map(|p| norm_num(&p.x)).unwrap_or_default();
            let cy = cp.map(|p| norm_num(&p.y)).unwrap_or_default();
            let cz = cp.map(|p| norm_num(&p.z)).unwrap_or_default();
            let bd = bp
                .map(|p| p.datums.iter().map(|d| norm_id(d)).collect::<Vec<_>>().join("|"))
                .unwrap_or_default();
            let cd = cp
                .map(|p| p.datums.iter().map(|d| norm_id(d)).collect::<Vec<_>>().join("|"))
                .unwrap_or_default();
            if bx != cx || by != cy || bz != cz || bd != cd {
                changes.push("Coords".to_string());
            }
            if norm_text(&base.notes) != norm_text(&current.notes) {
                changes.push("Desc".to_string());
            }
        }
        ("datum", "datum") => {
            if norm_text(&base.notes) != norm_text(&current.notes) {
                changes.push("Desc".to_string());
            }
        }
        _ => {}
    }

    if resolve_linked_names(&base.linked_point_ids, base_by_id)
        != resolve_linked_names(&current.linked_point_ids, current_by_id)
        || resolve_linked_point_sets_signature(base, base_by_id)
            != resolve_linked_point_sets_signature(current, current_by_id)
    {
        changes.push("Points".to_string());
    }
    if resolve_linked_names(&base.linked_note_ids, base_by_id)
        != resolve_linked_names(&current.linked_note_ids, current_by_id)
    {
        changes.push("Notes".to_string());
    }

    changes
}

pub fn build_annotset_comparison(
    base_dimensions: &[Dimension],
    current_dimensions: &[Dimension],
) -> AnnotsetCompareResult {
    let sorted_base = sort_drawing_annotations(base_dimensions);
    let sorted_current = sort_drawing_annotations(current_dimensions);

    let index_with_keys = |list: &[Dimension]| -> Vec<(usize, String)> {
        let mut counts: HashMap<String, usize> = HashMap::new();
        list.iter()
            .enumerate()
            .map(|(idx, dim)| {
                let base_key = build_primary_key(dim);
                let occ = counts.get(&base_key).copied().unwrap_or(0) + 1;
                counts.insert(base_key.clone(), occ);
                let unique_key = if occ == 1 {
                    base_key
                } else {
                    format!("{base_key}#{occ}")
                };
                (idx, unique_key)
            })
            .collect()
    };

    let indexed_base = index_with_keys(&sorted_base);
    let indexed_current = index_with_keys(&sorted_current);

    let base_by_id: HashMap<&str, &Dimension> =
        base_dimensions.iter().map(|d| (d.id.as_str(), d)).collect();
    let current_by_id: HashMap<&str, &Dimension> =
        current_dimensions.iter().map(|d| (d.id.as_str(), d)).collect();

    let base_by_key: HashMap<&str, &Dimension> = indexed_base
        .iter()
        .map(|(idx, k)| (k.as_str(), &sorted_base[*idx]))
        .collect();
    let mut matched_base_keys: BTreeSet<String> = BTreeSet::new();

    struct RawRow<'a> {
        row_key: String,
        sort_anchor: &'a Dimension,
        section_page: i32,
        status: CompareDiffStatus,
        base: Option<Dimension>,
        current: Option<Dimension>,
        changed_fields: Vec<String>,
    }

    let mut raw_rows: Vec<RawRow<'_>> = Vec::new();

    for (cur_idx, key) in &indexed_current {
        let cur_dim = &sorted_current[*cur_idx];
        if let Some(&matched_base) = base_by_key.get(key.as_str()) {
            matched_base_keys.insert(key.clone());
            let changed_fields =
                diff_dimension_pair(matched_base, cur_dim, &base_by_id, &current_by_id);
            let status = if changed_fields.is_empty() {
                CompareDiffStatus::Same
            } else {
                CompareDiffStatus::Modified
            };
            raw_rows.push(RawRow {
                row_key: key.clone(),
                sort_anchor: cur_dim,
                section_page: get_section_page(cur_dim),
                status,
                base: Some(matched_base.clone()),
                current: Some(cur_dim.clone()),
                changed_fields,
            });
        } else {
            raw_rows.push(RawRow {
                row_key: format!("add::{key}"),
                sort_anchor: cur_dim,
                section_page: get_section_page(cur_dim),
                status: CompareDiffStatus::Added,
                base: None,
                current: Some(cur_dim.clone()),
                changed_fields: Vec::new(),
            });
        }
    }

    for (base_idx, key) in &indexed_base {
        if matched_base_keys.contains(key) {
            continue;
        }
        let base_dim = &sorted_base[*base_idx];
        raw_rows.push(RawRow {
            row_key: format!("rem::{key}"),
            sort_anchor: base_dim,
            section_page: get_section_page(base_dim),
            status: CompareDiffStatus::Removed,
            base: Some(base_dim.clone()),
            current: None,
            changed_fields: Vec::new(),
        });
    }

    raw_rows.sort_by(|a, b| compare_dimensions_order(a.sort_anchor, b.sort_anchor));

    let mut summary = CompareDiffSummary::default();
    let mut rows = Vec::with_capacity(raw_rows.len());
    for r in raw_rows {
        summary.total += 1;
        match r.status {
            CompareDiffStatus::Same => summary.same += 1,
            CompareDiffStatus::Modified => summary.modified += 1,
            CompareDiffStatus::Added => summary.added += 1,
            CompareDiffStatus::Removed => summary.removed += 1,
        }
        rows.push(CompareDiffRow {
            row_key: r.row_key,
            section_page: r.section_page,
            status: r.status,
            base: r.base,
            current: r.current,
            changed_fields: r.changed_fields,
        });
    }

    AnnotsetCompareResult { rows, summary }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_dim(id: &str, kind: &str, name: &str, page: Option<u32>, nominal: &str) -> Dimension {
        Dimension {
            id: id.to_string(),
            drawing_id: Some("drw-1".to_string()),
            annotset_id: Some("rev-1".to_string()),
            page,
            kind: kind.to_string(),
            balloon_number: 1,
            dimension_type: String::new(),
            name: name.to_string(),
            quantity: 1,
            nominal: nominal.to_string(),
            upper_tol: "+0.05".to_string(),
            lower_tol: "-0.05".to_string(),
            unit: "mm".to_string(),
            notes: String::new(),
            non_dim_input_mode: None,
            gdt: None,
            point: None,
            linked_point_ids: vec![],
            linked_point_sets: vec![],
            linked_note_ids: vec![],
            marker: None,
        }
    }

    #[test]
    fn compares_same_modified_added_and_removed_annotations() {
        let base = vec![
            make_dim("b-1", "linear", "101", Some(1), "12.50"),
            make_dim("b-2", "linear", "102", Some(1), "20.00"),
            make_dim("b-3", "datum", "A", None, ""),
        ];
        let mut cur_102 = make_dim("c-2", "linear", "102", Some(1), "21.00");
        cur_102.upper_tol = "+0.10".to_string();
        let current = vec![
            make_dim("c-1", "linear", "101", Some(1), "12.5"),
            cur_102,
            make_dim("c-4", "linear", "103", Some(2), "8.00"),
        ];

        let result = build_annotset_comparison(&base, &current);
        assert_eq!(result.summary.total, 4);
        assert_eq!(result.summary.same, 1);
        assert_eq!(result.summary.modified, 1);
        assert_eq!(result.summary.added, 1);
        assert_eq!(result.summary.removed, 1);

        // Datum A comes first (removed)
        assert_eq!(result.rows[0].status, CompareDiffStatus::Removed);
        assert_eq!(result.rows[0].section_page, 0);
        // 102 is modified with Nominal and Tol
        let row_102 = result
            .rows
            .iter()
            .find(|r| r.current.as_ref().is_some_and(|d| d.name == "102"))
            .unwrap();
        assert_eq!(row_102.status, CompareDiffStatus::Modified);
        assert_eq!(row_102.changed_fields, vec!["Nominal", "Tol"]);
    }

    #[test]
    fn compares_linked_points_by_name_across_different_uuids() {
        let mut b_pt = make_dim("b-pt", "point", "P1", Some(1), "");
        b_pt.upper_tol.clear();
        b_pt.lower_tol.clear();
        let mut b_dim = make_dim("b-dim", "linear", "101", Some(1), "10.0");
        b_dim.linked_point_ids = vec!["b-pt".to_string()];

        let mut c_pt = make_dim("c-pt", "point", "P1", Some(1), "");
        c_pt.upper_tol.clear();
        c_pt.lower_tol.clear();
        let mut c_dim = make_dim("c-dim", "linear", "101", Some(1), "10.0");
        c_dim.linked_point_ids = vec!["c-pt".to_string()];

        let res = build_annotset_comparison(&[b_pt, b_dim], &[c_pt, c_dim]);
        assert_eq!(res.summary.same, 2);
        assert_eq!(res.summary.modified, 0);
    }
}
