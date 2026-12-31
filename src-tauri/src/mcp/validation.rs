use crate::mcp::grid::extract_discussion_mentions;
use crate::project::{
    Annotset, Dimension, DiscussionComment, DiscussionMention, DiscussionThread,
    GdtDatumRef, GdtSpec, LinkedPointSet, MarkerPosition, PointGroup, PointSpec, ProjectData,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

pub const AI_ANNOTSET_PREFIX: &str = "AI Generate - ";

pub const VALID_ANNOTATION_KINDS: &[&str] = &[
    "linear",
    "gdt",
    "requirement",
    "note",
    "point",
    "datum",
];

pub const VALID_UNITS: &[&str] = &["", "mm", "in", "deg"];

pub const VALID_MATERIAL_CONDITIONS: &[&str] = &["", "MMC", "LMC", "RFS"];

pub const VALID_GDT_SYMBOLS: &[&str] = &[
    "flatness",
    "straightness",
    "circularity",
    "cylindricity",
    "profile_line",
    "profile_surface",
    "perpendicularity",
    "angularity",
    "parallelism",
    "position",
    "concentricity",
    "symmetry",
    "circular_runout",
    "total_runout",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct McpCreatedAnnotsetPayload {
    pub drawing_id: String,
    pub annotset: Annotset,
    pub dimensions: Vec<Dimension>,
    pub point_groups: Vec<PointGroup>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMarkerInput {
    pub x: f64,
    pub y: f64,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub page: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateLinkedPointSetInput {
    pub name: Option<String>,
    pub point_refs: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDimensionInput {
    pub temp_id: Option<String>,
    pub kind: String,
    pub name: String,
    pub page: Option<u32>,
    pub balloon_number: Option<u32>,
    #[serde(default)]
    pub dimension_type: String,
    pub quantity: Option<u32>,
    #[serde(default)]
    pub nominal: String,
    #[serde(default)]
    pub upper_tol: String,
    #[serde(default)]
    pub lower_tol: String,
    pub unit: Option<String>,
    #[serde(default)]
    pub notes: String,
    pub gdt: Option<GdtSpec>,
    pub point: Option<PointSpec>,
    #[serde(default)]
    pub linked_point_refs: Vec<String>,
    #[serde(default)]
    pub linked_point_sets: Vec<CreateLinkedPointSetInput>,
    #[serde(default)]
    pub linked_note_refs: Vec<String>,
    pub marker: Option<CreateMarkerInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePointGroupInput {
    pub page: u32,
    pub name: String,
    pub point_refs: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDiscussionInput {
    pub content: String,
    pub status: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddAnnotsetDiscussionsInput {
    pub drawing_id: String,
    pub base_annotset_id: Option<String>,
    pub base_annotset_name: Option<String>,
    pub title: Option<String>,
    pub discussions: Vec<CreateDiscussionInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAnnotsetInput {
    pub drawing_id: String,
    pub title: String,
    pub dimensions: Vec<CreateDimensionInput>,
    #[serde(default)]
    pub point_groups: Vec<CreatePointGroupInput>,
    #[serde(default)]
    pub discussions: Vec<CreateDiscussionInput>,
}

pub fn current_iso_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Howard Hinnant's civil-from-days algorithm (UTC)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub fn normalize_ai_annotset_title(raw_title: &str, existing: &[Annotset]) -> String {
    let trimmed = raw_title.trim();
    let lower = trimmed.to_lowercase();
    let prefix_lower = AI_ANNOTSET_PREFIX.to_lowercase();

    let stripped = if lower.starts_with(&prefix_lower) {
        trimmed[AI_ANNOTSET_PREFIX.len()..].trim()
    } else if lower == "ai generate" || lower == "ai generate -" {
        ""
    } else {
        trimmed
    };

    let base = if stripped.is_empty() {
        format!("{AI_ANNOTSET_PREFIX}Annotset {}", existing.len() + 1)
    } else {
        format!("{AI_ANNOTSET_PREFIX}{stripped}")
    };

    let taken: HashSet<String> = existing
        .iter()
        .map(|r| r.name.trim().to_lowercase())
        .collect();

    if !taken.contains(&base.to_lowercase()) {
        return base;
    }

    let mut suffix = 2usize;
    loop {
        let candidate = format!("{base} ({suffix})");
        if !taken.contains(&candidate.to_lowercase()) {
            return candidate;
        }
        suffix += 1;
    }
}

pub fn build_validated_annotset(
    project: &ProjectData,
    input: CreateAnnotsetInput,
) -> Result<(McpCreatedAnnotsetPayload, HashMap<String, String>), Vec<String>> {
    let mut errors: Vec<String> = Vec::new();

    let drawing = match project.drawings.iter().find(|d| d.id == input.drawing_id) {
        Some(d) => d,
        None => {
            return Err(vec![format!(
                "drawingId: drawing '{}' not found in the currently open project",
                input.drawing_id
            )]);
        }
    };
    if drawing.status == crate::project::DrawingStatus::Draft {
        return Err(vec![format!(
            "drawingId: drawing '{}' is a Draft drawing; promote it to Official before creating or modifying Annotsets",
            drawing.id
        )]);
    }

    let max_page = drawing.page_count.max(1);
    let revision_id = format!("rev-{}", Uuid::new_v4());
    let timestamp = current_iso_timestamp();
    let annotset_name = normalize_ai_annotset_title(&input.title, &drawing.annotsets);

    // First pass: validate per-dimension fields and build tempId -> (realId, kind, page) map
    let mut generated_ids: Vec<String> = Vec::with_capacity(input.dimensions.len());
    let mut temp_id_map: HashMap<String, String> = HashMap::new();
    let mut temp_id_meta: HashMap<String, (String, Option<u32>)> = HashMap::new();
    let mut seen_points_by_page: HashSet<(u32, String)> = HashSet::new();

    for (idx, dim) in input.dimensions.iter().enumerate() {
        let prefix = format!("dimensions[{idx}]");
        let real_id = format!("dim-{}", Uuid::new_v4());
        generated_ids.push(real_id.clone());

        let kind = dim.kind.trim();
        if !VALID_ANNOTATION_KINDS.contains(&kind) {
            errors.push(format!(
                "{prefix}.kind: invalid value '{}'; expected one of: {}",
                dim.kind,
                VALID_ANNOTATION_KINDS.join(", ")
            ));
        }

        let name = dim.name.trim();
        if name.is_empty() {
            errors.push(format!("{prefix}.name: must be a non-empty string"));
        }

        let resolved_page = if kind == "datum" {
            if let Some(p) = dim.page {
                if p < 1 || p > max_page {
                    errors.push(format!(
                        "{prefix}.page: value {p} out of range 1..={max_page}"
                    ));
                }
            }
            None
        } else {
            match dim.page.or_else(|| dim.marker.as_ref().and_then(|m| m.page)) {
                Some(p) if p >= 1 && p <= max_page => Some(p),
                Some(p) => {
                    errors.push(format!(
                        "{prefix}.page: value {p} out of range 1..={max_page}"
                    ));
                    None
                }
                None => {
                    errors.push(format!(
                        "{prefix}.page: required for kind '{kind}' (1..={max_page})"
                    ));
                    None
                }
            }
        };

        if let Some(qty) = dim.quantity {
            if qty < 1 {
                errors.push(format!("{prefix}.quantity: must be >= 1"));
            }
        }

        if let Some(unit) = dim.unit.as_deref() {
            if !VALID_UNITS.contains(&unit) {
                errors.push(format!(
                    "{prefix}.unit: invalid value '{unit}'; expected one of: \"\", \"mm\", \"in\", \"deg\""
                ));
            }
        }

        match kind {
            "linear" => {
                if dim.nominal.trim().is_empty() {
                    errors.push(format!(
                        "{prefix}.nominal: required non-empty value for kind 'linear'"
                    ));
                }
            }
            "gdt" => match &dim.gdt {
                None => errors.push(format!("{prefix}.gdt: required for kind 'gdt'")),
                Some(gdt) => {
                    if !VALID_GDT_SYMBOLS.contains(&gdt.symbol.as_str()) {
                        errors.push(format!(
                            "{prefix}.gdt.symbol: invalid value '{}'; expected one of: {}",
                            gdt.symbol,
                            VALID_GDT_SYMBOLS.join(", ")
                        ));
                    }
                    if gdt.tolerance.trim().is_empty() {
                        errors.push(format!(
                            "{prefix}.gdt.tolerance: required non-empty value for kind 'gdt'"
                        ));
                    }
                    if !VALID_MATERIAL_CONDITIONS.contains(&gdt.material_condition.as_str()) {
                        errors.push(format!(
                            "{prefix}.gdt.materialCondition: invalid value '{}'; expected one of: \"\", \"MMC\", \"LMC\", \"RFS\"",
                            gdt.material_condition
                        ));
                    }
                    for (d_idx, datum_ref) in gdt.datums.iter().enumerate() {
                        if datum_ref.datum.trim().is_empty() {
                            errors.push(format!(
                                "{prefix}.gdt.datums[{d_idx}].datum: must be non-empty"
                            ));
                        }
                        if !VALID_MATERIAL_CONDITIONS
                            .contains(&datum_ref.material_condition.as_str())
                        {
                            errors.push(format!(
                                "{prefix}.gdt.datums[{d_idx}].materialCondition: invalid value '{}'",
                                datum_ref.material_condition
                            ));
                        }
                    }
                }
            },
            "requirement" | "note" => {
                if dim.notes.trim().is_empty() {
                    errors.push(format!(
                        "{prefix}.notes: required non-empty text for kind '{kind}'"
                    ));
                }
            }
            "point" => {
                match &dim.point {
                    None => errors.push(format!("{prefix}.point: required for kind 'point'")),
                    Some(pt) => {
                        if pt.x.trim().is_empty()
                            && pt.y.trim().is_empty()
                            && pt.z.trim().is_empty()
                        {
                            errors.push(format!(
                                "{prefix}.point: at least one of x, y, or z must be non-empty"
                            ));
                        }
                    }
                }
                if let Some(page) = resolved_page {
                    if !name.is_empty() {
                        let key = (page, name.to_lowercase());
                        if !seen_points_by_page.insert(key) {
                            errors.push(format!(
                                "{prefix}.name: duplicate point name '{}' on page {page}",
                                name
                            ));
                        }
                    }
                }
            }
            _ => {}
        }

        if let Some(marker) = &dim.marker {
            if !marker.x.is_finite() || !(0.0..=1.0).contains(&marker.x) {
                errors.push(format!("{prefix}.marker.x: must be within [0, 1]"));
            }
            if !marker.y.is_finite() || !(0.0..=1.0).contains(&marker.y) {
                errors.push(format!("{prefix}.marker.y: must be within [0, 1]"));
            }
            if let Some(w) = marker.width {
                if !w.is_finite() || w <= 0.0 || w > 1.0 {
                    errors.push(format!("{prefix}.marker.width: must be within (0, 1]"));
                }
            }
            if let Some(h) = marker.height {
                if !h.is_finite() || h <= 0.0 || h > 1.0 {
                    errors.push(format!("{prefix}.marker.height: must be within (0, 1]"));
                }
            }
            if let Some(mp) = marker.page {
                if mp < 1 || mp > max_page {
                    errors.push(format!(
                        "{prefix}.marker.page: value {mp} out of range 1..={max_page}"
                    ));
                }
            }
        }

        if let Some(raw_tid) = &dim.temp_id {
            let tid = raw_tid.trim();
            if tid.is_empty() {
                errors.push(format!("{prefix}.tempId: must be non-empty when provided"));
            } else if temp_id_map.contains_key(tid) {
                errors.push(format!("{prefix}.tempId: duplicate tempId '{tid}'"));
            } else {
                temp_id_map.insert(tid.to_string(), real_id);
                temp_id_meta.insert(tid.to_string(), (kind.to_string(), resolved_page));
            }
        }
    }

    // Second pass: validate cross-references and construct final Dimension structs
    let mut dimensions: Vec<Dimension> = Vec::with_capacity(input.dimensions.len());

    for (idx, dim) in input.dimensions.into_iter().enumerate() {
        let prefix = format!("dimensions[{idx}]");
        let kind = dim.kind.trim().to_string();
        let resolved_page = if kind == "datum" {
            None
        } else {
            dim.page.or_else(|| dim.marker.as_ref().and_then(|m| m.page))
        };

        let mut linked_point_ids = Vec::new();
        for (r_idx, pref) in dim.linked_point_refs.iter().enumerate() {
            match temp_id_meta.get(pref) {
                Some((ref_kind, _)) if ref_kind == "point" => {
                    if let Some(real_id) = temp_id_map.get(pref) {
                        linked_point_ids.push(real_id.clone());
                    }
                }
                Some((ref_kind, _)) => errors.push(format!(
                    "{prefix}.linkedPointRefs[{r_idx}]: tempId '{pref}' has kind '{ref_kind}', expected 'point'"
                )),
                None => errors.push(format!(
                    "{prefix}.linkedPointRefs[{r_idx}]: unknown tempId '{pref}'"
                )),
            }
        }

        let mut linked_point_sets = Vec::new();
        for (s_idx, set_in) in dim.linked_point_sets.iter().enumerate() {
            if set_in.point_refs.is_empty() {
                errors.push(format!(
                    "{prefix}.linkedPointSets[{s_idx}].pointRefs: must contain at least one point tempId"
                ));
                continue;
            }
            let mut set_point_ids = Vec::new();
            for (r_idx, pref) in set_in.point_refs.iter().enumerate() {
                match temp_id_meta.get(pref) {
                    Some((ref_kind, _)) if ref_kind == "point" => {
                        if let Some(real_id) = temp_id_map.get(pref) {
                            set_point_ids.push(real_id.clone());
                            if !linked_point_ids.contains(real_id) {
                                linked_point_ids.push(real_id.clone());
                            }
                        }
                    }
                    Some((ref_kind, _)) => errors.push(format!(
                        "{prefix}.linkedPointSets[{s_idx}].pointRefs[{r_idx}]: tempId '{pref}' has kind '{ref_kind}', expected 'point'"
                    )),
                    None => errors.push(format!(
                        "{prefix}.linkedPointSets[{s_idx}].pointRefs[{r_idx}]: unknown tempId '{pref}'"
                    )),
                }
            }
            if !set_point_ids.is_empty() {
                linked_point_sets.push(LinkedPointSet {
                    id: format!("lps-{}", Uuid::new_v4()),
                    name: set_in
                        .name
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string),
                    point_ids: set_point_ids,
                });
            }
        }

        let mut linked_note_ids = Vec::new();
        for (r_idx, nref) in dim.linked_note_refs.iter().enumerate() {
            match temp_id_meta.get(nref) {
                Some((ref_kind, _)) if ref_kind == "note" => {
                    if let Some(real_id) = temp_id_map.get(nref) {
                        linked_note_ids.push(real_id.clone());
                    }
                }
                Some((ref_kind, _)) => errors.push(format!(
                    "{prefix}.linkedNoteRefs[{r_idx}]: tempId '{nref}' has kind '{ref_kind}', expected 'note'"
                )),
                None => errors.push(format!(
                    "{prefix}.linkedNoteRefs[{r_idx}]: unknown tempId '{nref}'"
                )),
            }
        }

        let unit = dim.unit.unwrap_or_else(|| {
            if kind == "linear" || kind == "gdt" {
                "mm".to_string()
            } else {
                String::new()
            }
        });

        let marker = dim.marker.map(|m| MarkerPosition {
            drawing_id: input.drawing_id.clone(),
            page: m.page.or(resolved_page).unwrap_or(1),
            x: m.x,
            y: m.y,
            width: m.width.unwrap_or(0.04),
            height: m.height.unwrap_or(0.025),
        });

        let gdt = if kind == "gdt" {
            dim.gdt.map(|g| GdtSpec {
                symbol: g.symbol,
                diameter_zone: g.diameter_zone,
                tolerance: g.tolerance.trim().to_string(),
                material_condition: g.material_condition,
                datums: g
                    .datums
                    .into_iter()
                    .map(|d| GdtDatumRef {
                        datum: d.datum.trim().to_string(),
                        material_condition: d.material_condition,
                    })
                    .collect(),
            })
        } else {
            None
        };

        let point = if kind == "point" {
            dim.point.map(|p| PointSpec {
                x: p.x.trim().to_string(),
                y: p.y.trim().to_string(),
                z: p.z.trim().to_string(),
                datums: p
                    .datums
                    .into_iter()
                    .map(|d| d.trim().to_string())
                    .filter(|d| !d.is_empty())
                    .collect(),
            })
        } else {
            None
        };

        dimensions.push(Dimension {
            id: generated_ids[idx].clone(),
            drawing_id: Some(input.drawing_id.clone()),
            annotset_id: Some(revision_id.clone()),
            page: resolved_page,
            kind,
            balloon_number: dim.balloon_number.unwrap_or((idx + 1) as u32),
            dimension_type: dim.dimension_type.trim().to_string(),
            name: dim.name.trim().to_string(),
            quantity: dim.quantity.unwrap_or(1),
            nominal: dim.nominal.trim().to_string(),
            upper_tol: dim.upper_tol.trim().to_string(),
            lower_tol: dim.lower_tol.trim().to_string(),
            unit,
            notes: dim.notes.trim().to_string(),
            requirement_input_mode: None,
            gdt,
            point,
            linked_point_ids,
            linked_point_sets,
            linked_note_ids,
            marker,
        });
    }

    // Validate point groups
    let mut point_groups: Vec<PointGroup> = Vec::with_capacity(input.point_groups.len());
    for (g_idx, grp) in input.point_groups.into_iter().enumerate() {
        let g_prefix = format!("pointGroups[{g_idx}]");
        if grp.page < 1 || grp.page > max_page {
            errors.push(format!(
                "{g_prefix}.page: value {} out of range 1..={max_page}",
                grp.page
            ));
        }
        if grp.name.trim().is_empty() {
            errors.push(format!("{g_prefix}.name: must be non-empty"));
        }
        if grp.point_refs.is_empty() {
            errors.push(format!(
                "{g_prefix}.pointRefs: must contain at least one point tempId"
            ));
        }
        let mut point_ids = Vec::new();
        for (r_idx, pref) in grp.point_refs.iter().enumerate() {
            match temp_id_meta.get(pref) {
                Some((ref_kind, ref_page)) if ref_kind == "point" => {
                    if *ref_page != Some(grp.page) {
                        errors.push(format!(
                            "{g_prefix}.pointRefs[{r_idx}]: tempId '{pref}' is on page {:?}, expected page {}",
                            ref_page, grp.page
                        ));
                    } else if let Some(real_id) = temp_id_map.get(pref) {
                        point_ids.push(real_id.clone());
                    }
                }
                Some((ref_kind, _)) => errors.push(format!(
                    "{g_prefix}.pointRefs[{r_idx}]: tempId '{pref}' has kind '{ref_kind}', expected 'point'"
                )),
                None => errors.push(format!(
                    "{g_prefix}.pointRefs[{r_idx}]: unknown tempId '{pref}'"
                )),
            }
        }
        point_groups.push(PointGroup {
            id: format!("pg-{}", Uuid::new_v4()),
            drawing_id: input.drawing_id.clone(),
            annotset_id: Some(revision_id.clone()),
            page: grp.page,
            name: grp.name.trim().to_string(),
            point_ids,
            collapsed: false,
            calibration: None,
        });
    }

    let mut discussions: Vec<DiscussionThread> = Vec::with_capacity(input.discussions.len());
    for (d_idx, disc_in) in input.discussions.iter().enumerate() {
        let trimmed = disc_in.content.trim();
        if trimmed.is_empty() {
            errors.push(format!(
                "discussions[{d_idx}].content: must be a non-empty string"
            ));
            continue;
        }
        let status = match disc_in.status.as_deref().map(str::trim) {
            None | Some("") | Some("open") => "open".to_string(),
            Some("resolved") => "resolved".to_string(),
            Some(other) => {
                errors.push(format!(
                    "discussions[{d_idx}].status: invalid value '{other}'; expected 'open' or 'resolved'"
                ));
                continue;
            }
        };
        let mentions = extract_discussion_mentions(trimmed, max_page, &[], &dimensions);
        let resolved_at = if status == "resolved" {
            Some(timestamp.clone())
        } else {
            None
        };
        discussions.push(DiscussionThread {
            id: format!("disc-{}", Uuid::new_v4()),
            content: trimmed.to_string(),
            mentions,
            status,
            created_at: timestamp.clone(),
            updated_at: Some(timestamp.clone()),
            resolved_at,
            comments: vec![],
        });
    }

    if !errors.is_empty() {
        return Err(errors);
    }

    let annotset = Annotset {
        id: revision_id,
        name: annotset_name,
        created_at: timestamp.clone(),
        updated_at: Some(timestamp),
        created_by: None,
        updated_by: None,
        locked: false,
        locked_at: None,
        review_results: HashMap::new(),
        page_grids: vec![],
        discussions,
        saved_views: vec![],
    };

    Ok((
        McpCreatedAnnotsetPayload {
            drawing_id: input.drawing_id,
            annotset,
            dimensions,
            point_groups,
        },
        temp_id_map,
    ))
}

fn clone_dim_belongs_to_annotset(
    dim: &Dimension,
    drawing: &crate::project::DrawingEntry,
    annotset_id: &str,
) -> bool {
    let did = dim
        .drawing_id
        .as_deref()
        .or_else(|| dim.marker.as_ref().map(|m| m.drawing_id.as_str()));
    if did != Some(drawing.id.as_str()) {
        return false;
    }
    match dim.annotset_id.as_deref() {
        Some(rid) => rid == annotset_id,
        None => {
            let fallback_rev_id = drawing.latest_annotset_id.as_deref().or_else(|| {
                drawing
                    .annotsets
                    .iter()
                    .find(|r| !r.name.starts_with(AI_ANNOTSET_PREFIX))
                    .map(|r| r.id.as_str())
            });
            fallback_rev_id == Some(annotset_id)
        }
    }
}

fn remap_mentions(
    mentions: &[DiscussionMention],
    dim_id_map: &HashMap<String, String>,
) -> Vec<DiscussionMention> {
    mentions
        .iter()
        .map(|m| {
            let mut cloned = m.clone();
            if let Some(ref old_id) = cloned.dimension_id {
                if let Some(new_id) = dim_id_map.get(old_id) {
                    cloned.dimension_id = Some(new_id.clone());
                }
            }
            cloned
        })
        .collect()
}

/// Strictly immutable Scheme A: clones `base_annotset` (whether locked or unlocked, user or AI)
/// into a brand-new `AI Generate - ` Annotset with fresh UUIDs and attaches the new
/// discussions to the cloned copy, leaving the original annotset 100% untouched.
pub fn build_cloned_annotset_with_discussions(
    project: &ProjectData,
    input: AddAnnotsetDiscussionsInput,
) -> Result<(McpCreatedAnnotsetPayload, String, usize), Vec<String>> {
    let mut errors: Vec<String> = Vec::new();

    let drawing = match project.drawings.iter().find(|d| d.id == input.drawing_id) {
        Some(d) => d,
        None => {
            return Err(vec![format!(
                "drawingId: drawing '{}' not found in the currently open project",
                input.drawing_id
            )]);
        }
    };
    if drawing.status == crate::project::DrawingStatus::Draft {
        return Err(vec![format!(
            "drawingId: drawing '{}' is a Draft drawing; promote it to Official before creating or modifying Annotsets",
            drawing.id
        )]);
    }

    let base_rev = if let Some(ref rid) = input.base_annotset_id {
        drawing.annotsets.iter().find(|r| r.id == *rid)
    } else if let Some(ref rname) = input.base_annotset_name {
        let needle = rname.trim().to_lowercase();
        drawing
            .annotsets
            .iter()
            .find(|r| r.name.trim().to_lowercase() == needle)
    } else {
        return Err(vec![
            "Provide either baseAnnotsetId or baseAnnotsetName.".to_string()
        ]);
    };

    let Some(base_rev) = base_rev else {
        return Err(vec![format!(
            "Base annotset not found on drawing '{}'.",
            drawing.id
        )]);
    };

    if input.discussions.is_empty() {
        errors.push("discussions: must contain at least one discussion".to_string());
    }

    let mut validated_new_inputs: Vec<(String, String)> = Vec::new();
    for (idx, d) in input.discussions.iter().enumerate() {
        let trimmed = d.content.trim();
        if trimmed.is_empty() {
            errors.push(format!(
                "discussions[{idx}].content: must be a non-empty string"
            ));
            continue;
        }
        let status = match d.status.as_deref().map(str::trim) {
            None | Some("") | Some("open") => "open".to_string(),
            Some("resolved") => "resolved".to_string(),
            Some(other) => {
                errors.push(format!(
                    "discussions[{idx}].status: invalid value '{other}'; expected 'open' or 'resolved'"
                ));
                continue;
            }
        };
        validated_new_inputs.push((trimmed.to_string(), status));
    }

    if !errors.is_empty() {
        return Err(errors);
    }

    let new_rev_id = format!("rev-{}", Uuid::new_v4());
    let timestamp = current_iso_timestamp();
    let raw_title = input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("{} - Discussion", base_rev.name));
    let annotset_name = normalize_ai_annotset_title(&raw_title, &drawing.annotsets);

    // Clone all dimensions belonging to base_rev with fresh UUIDs
    let base_dims: Vec<&Dimension> = project
        .dimensions
        .iter()
        .filter(|dim| clone_dim_belongs_to_annotset(dim, drawing, &base_rev.id))
        .collect();

    let mut dim_id_map: HashMap<String, String> = HashMap::with_capacity(base_dims.len());
    for dim in &base_dims {
        dim_id_map.insert(dim.id.clone(), format!("dim-{}", Uuid::new_v4()));
    }

    let cloned_dimensions: Vec<Dimension> = base_dims
        .iter()
        .map(|dim| {
            let mut cloned = (*dim).clone();
            cloned.id = dim_id_map[&dim.id].clone();
            cloned.drawing_id = Some(drawing.id.clone());
            cloned.annotset_id = Some(new_rev_id.clone());
            cloned.linked_point_ids = dim
                .linked_point_ids
                .iter()
                .map(|pid| dim_id_map.get(pid).cloned().unwrap_or_else(|| pid.clone()))
                .collect();
            cloned.linked_point_sets = dim
                .linked_point_sets
                .iter()
                .map(|lps| LinkedPointSet {
                    id: format!("lps-{}", Uuid::new_v4()),
                    name: lps.name.clone(),
                    point_ids: lps
                        .point_ids
                        .iter()
                        .map(|pid| dim_id_map.get(pid).cloned().unwrap_or_else(|| pid.clone()))
                        .collect(),
                })
                .collect();
            cloned.linked_note_ids = dim
                .linked_note_ids
                .iter()
                .map(|nid| dim_id_map.get(nid).cloned().unwrap_or_else(|| nid.clone()))
                .collect();
            cloned
        })
        .collect();

    let cloned_point_groups: Vec<PointGroup> = project
        .point_groups
        .iter()
        .filter(|g| {
            g.drawing_id == drawing.id
                && g.annotset_id.as_deref() == Some(base_rev.id.as_str())
        })
        .map(|g| {
            let mut cloned = g.clone();
            cloned.id = format!("pg-{}", Uuid::new_v4());
            cloned.annotset_id = Some(new_rev_id.clone());
            cloned.point_ids = g
                .point_ids
                .iter()
                .map(|pid| dim_id_map.get(pid).cloned().unwrap_or_else(|| pid.clone()))
                .collect();
            cloned
        })
        .collect();

    let cloned_review_results = base_rev
        .review_results
        .iter()
        .map(|(old_id, entry)| {
            let new_id = dim_id_map
                .get(old_id)
                .cloned()
                .unwrap_or_else(|| old_id.clone());
            let mut cloned_entry = entry.clone();
            cloned_entry.dimension_id = new_id.clone();
            (new_id, cloned_entry)
        })
        .collect();

    let cloned_page_grids = base_rev.page_grids.clone();

    let mut discussions: Vec<DiscussionThread> = base_rev
        .discussions
        .iter()
        .map(|t| DiscussionThread {
            id: format!("disc-{}", Uuid::new_v4()),
            content: t.content.clone(),
            mentions: remap_mentions(&t.mentions, &dim_id_map),
            status: t.status.clone(),
            created_at: t.created_at.clone(),
            updated_at: t.updated_at.clone(),
            resolved_at: t.resolved_at.clone(),
            comments: t
                .comments
                .iter()
                .map(|c| DiscussionComment {
                    id: format!("cmt-{}", Uuid::new_v4()),
                    content: c.content.clone(),
                    mentions: remap_mentions(&c.mentions, &dim_id_map),
                    created_at: c.created_at.clone(),
                })
                .collect(),
        })
        .collect();

    let max_page = drawing.page_count.max(1);
    let added_count = validated_new_inputs.len();
    for (content, status) in validated_new_inputs {
        let mentions = extract_discussion_mentions(
            &content,
            max_page,
            &cloned_page_grids,
            &cloned_dimensions,
        );
        let resolved_at = if status == "resolved" {
            Some(timestamp.clone())
        } else {
            None
        };
        discussions.push(DiscussionThread {
            id: format!("disc-{}", Uuid::new_v4()),
            content,
            mentions,
            status,
            created_at: timestamp.clone(),
            updated_at: Some(timestamp.clone()),
            resolved_at,
            comments: vec![],
        });
    }

    let cloned_saved_views = base_rev
        .saved_views
        .iter()
        .map(|v| {
            let mut cloned = v.clone();
            cloned.id = format!("view-{}", Uuid::new_v4());
            cloned
        })
        .collect();

    let annotset = Annotset {
        id: new_rev_id,
        name: annotset_name,
        created_at: timestamp.clone(),
        updated_at: Some(timestamp),
        created_by: None,
        updated_by: None,
        locked: false,
        locked_at: None,
        review_results: cloned_review_results,
        page_grids: cloned_page_grids,
        discussions,
        saved_views: cloned_saved_views,
    };

    Ok((
        McpCreatedAnnotsetPayload {
            drawing_id: drawing.id.clone(),
            annotset,
            dimensions: cloned_dimensions,
            point_groups: cloned_point_groups,
        },
        base_rev.id.clone(),
        added_count,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{DrawingEntry, Part, CURRENT_SCHEMA_VERSION};

    fn sample_project() -> ProjectData {
        ProjectData {
            schema_version: CURRENT_SCHEMA_VERSION,
            project_id: "proj-1".to_string(),
            name: "Housing".to_string(),
            created_at: "2026-11-30T00:00:00Z".to_string(),
            updated_at: "2026-11-30T00:00:00Z".to_string(),
            parts: vec![Part {
                id: "part-1".to_string(),
                parent_id: None,
                name: "Housing".to_string(),
                part_number: "PN-100".to_string(),
                notes: String::new(),
                drawing_ids: vec!["drw-1".to_string()],
                latest_drawing_id: Some("drw-1".to_string()),
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            drawings: vec![DrawingEntry {
                id: "drw-1".to_string(),
                version: "Rev A".to_string(),
                filename: "housing.pdf".to_string(),
                archive_path: "drawings/drw-1.pdf".to_string(),
                page_count: 3,
                status: crate::project::DrawingStatus::Official,
                draft_workspace: None,
                model3d: None,
                annotsets: vec![Annotset {
                    id: "rev-1".to_string(),
                    name: "Annotset 1".to_string(),
                    created_at: "2026-11-30T00:00:00Z".to_string(),
                    updated_at: Some("2026-11-30T00:00:00Z".to_string()),
                    created_by: None,
                    updated_by: None,
                    locked: false,
                    locked_at: None,
                    review_results: HashMap::new(),
                    page_grids: vec![],
                    discussions: vec![],
                    saved_views: vec![],
                }],
                latest_annotset_id: Some("rev-1".to_string()),
                created_by: None,
                created_at: None,
                updated_by: None,
                updated_at: None,
            }],
            dimensions: vec![],
            point_groups: vec![],
            measurements: vec![],
            assets: vec![],
            metrology_designs: vec![],
            tolerance_analyses: vec![],
            workspace_state: None,
        }
    }

    #[test]
    fn normalizes_ai_annotset_title_prefix_and_deduplicates() {
        let existing = vec![
            Annotset {
                id: "r1".to_string(),
                name: "Annotset 1".to_string(),
                created_at: String::new(),
                updated_at: None,
                created_by: None,
                updated_by: None,
                locked: false,
                locked_at: None,
                review_results: HashMap::new(),
                page_grids: vec![],
                discussions: vec![],
                saved_views: vec![],
            },
            Annotset {
                id: "r2".to_string(),
                name: "AI Generate - Pass 1".to_string(),
                created_at: String::new(),
                updated_at: None,
                created_by: None,
                updated_by: None,
                locked: false,
                locked_at: None,
                review_results: HashMap::new(),
                page_grids: vec![],
                discussions: vec![],
                saved_views: vec![],
            },
        ];

        assert_eq!(
            normalize_ai_annotset_title("Initial Draft", &existing),
            "AI Generate - Initial Draft"
        );
        assert_eq!(
            normalize_ai_annotset_title("AI Generate - Fresh", &existing),
            "AI Generate - Fresh"
        );
        assert_eq!(
            normalize_ai_annotset_title("ai generate - Pass 1", &existing),
            "AI Generate - Pass 1 (2)"
        );
        assert_eq!(
            normalize_ai_annotset_title("   ", &existing),
            "AI Generate - Annotset 3"
        );
    }

    #[test]
    fn builds_validated_annotset_with_all_six_kinds_and_remapped_links() {
        let project = sample_project();
        let input = CreateAnnotsetInput {
            drawing_id: "drw-1".to_string(),
            title: "Auto Pass".to_string(),
            dimensions: vec![
                CreateDimensionInput {
                    temp_id: Some("datum-a".to_string()),
                    kind: "datum".to_string(),
                    name: "A".to_string(),
                    page: None,
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: String::new(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
                CreateDimensionInput {
                    temp_id: Some("note-1".to_string()),
                    kind: "note".to_string(),
                    name: "N1".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: "Deburr all sharp edges".to_string(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
                CreateDimensionInput {
                    temp_id: Some("pt-1".to_string()),
                    kind: "point".to_string(),
                    name: "P1".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: String::new(),
                    gdt: None,
                    point: Some(PointSpec {
                        x: "10.0".to_string(),
                        y: "20.0".to_string(),
                        z: String::new(),
                        datums: vec!["A".to_string()],
                    }),
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: Some(CreateMarkerInput {
                        x: 0.25,
                        y: 0.5,
                        width: None,
                        height: None,
                        page: None,
                    }),
                },
                CreateDimensionInput {
                    temp_id: Some("lin-1".to_string()),
                    kind: "linear".to_string(),
                    name: "101".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: "CTQ".to_string(),
                    quantity: Some(2),
                    nominal: "25.00".to_string(),
                    upper_tol: "+0.05".to_string(),
                    lower_tol: "-0.05".to_string(),
                    unit: None,
                    notes: String::new(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec!["pt-1".to_string()],
                    linked_point_sets: vec![CreateLinkedPointSetInput {
                        name: Some("Plane A".to_string()),
                        point_refs: vec!["pt-1".to_string()],
                    }],
                    linked_note_refs: vec!["note-1".to_string()],
                    marker: Some(CreateMarkerInput {
                        x: 0.4,
                        y: 0.3,
                        width: Some(0.08),
                        height: Some(0.04),
                        page: Some(1),
                    }),
                },
                CreateDimensionInput {
                    temp_id: None,
                    kind: "gdt".to_string(),
                    name: "102".to_string(),
                    page: Some(2),
                    balloon_number: None,
                    dimension_type: "CTF".to_string(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: Some("mm".to_string()),
                    notes: String::new(),
                    gdt: Some(GdtSpec {
                        symbol: "position".to_string(),
                        diameter_zone: true,
                        tolerance: "0.05".to_string(),
                        material_condition: "MMC".to_string(),
                        datums: vec![GdtDatumRef {
                            datum: "A".to_string(),
                            material_condition: String::new(),
                        }],
                    }),
                    point: None,
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
                CreateDimensionInput {
                    temp_id: None,
                    kind: "requirement".to_string(),
                    name: "201".to_string(),
                    page: Some(2),
                    balloon_number: None,
                    dimension_type: "SPEC".to_string(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: "Anodize Type II black".to_string(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
            ],
            point_groups: vec![CreatePointGroupInput {
                page: 1,
                name: "P1".to_string(),
                point_refs: vec!["pt-1".to_string()],
            }],
            discussions: vec![],
        };

        let (payload, id_map) = build_validated_annotset(&project, input).unwrap();
        assert_eq!(payload.annotset.name, "AI Generate - Auto Pass");
        assert_eq!(payload.dimensions.len(), 6);
        assert_eq!(payload.point_groups.len(), 1);
        let pt_real_id = id_map.get("pt-1").unwrap();
        let note_real_id = id_map.get("note-1").unwrap();
        let lin = payload.dimensions.iter().find(|d| d.name == "101").unwrap();
        assert_eq!(lin.unit, "mm");
        assert_eq!(lin.linked_point_ids, vec![pt_real_id.clone()]);
        assert_eq!(lin.linked_note_ids, vec![note_real_id.clone()]);
        assert_eq!(lin.linked_point_sets.len(), 1);
        assert_eq!(lin.linked_point_sets[0].point_ids, vec![pt_real_id.clone()]);
        assert_eq!(payload.point_groups[0].point_ids, vec![pt_real_id.clone()]);
    }

    #[test]
    fn rejects_invalid_fields_and_invalid_temp_id_cross_references() {
        let project = sample_project();
        let input = CreateAnnotsetInput {
            drawing_id: "drw-1".to_string(),
            title: "Broken".to_string(),
            dimensions: vec![
                CreateDimensionInput {
                    temp_id: Some("dup".to_string()),
                    kind: "note".to_string(),
                    name: "N1".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: String::new(), // invalid: empty note
                    gdt: None,
                    point: None,
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
                CreateDimensionInput {
                    temp_id: Some("dup".to_string()), // invalid: duplicate tempId
                    kind: "linear".to_string(),
                    name: "101".to_string(),
                    page: Some(99), // invalid: page > pageCount
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: Some(0), // invalid: quantity < 1
                    nominal: String::new(), // invalid: linear requires nominal
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: Some("cm".to_string()), // invalid unit
                    notes: String::new(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec!["dup".to_string()], // invalid: not a point
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: Some(CreateMarkerInput {
                        x: 1.5,
                        y: -0.1,
                        width: Some(0.0),
                        height: Some(0.02),
                        page: None,
                    }),
                },
            ],
            point_groups: vec![CreatePointGroupInput {
                page: 2,
                name: "BadGroup".to_string(),
                point_refs: vec!["missing".to_string()],
            }],
            discussions: vec![],
        };

        let errs = build_validated_annotset(&project, input).unwrap_err();
        assert!(errs.iter().any(|e| e.contains("dimensions[0].notes")));
        assert!(errs.iter().any(|e| e.contains("dimensions[1].tempId")));
        assert!(errs.iter().any(|e| e.contains("dimensions[1].page")));
        assert!(errs.iter().any(|e| e.contains("dimensions[1].nominal")));
        assert!(errs.iter().any(|e| e.contains("dimensions[1].unit")));
        assert!(errs.iter().any(|e| e.contains("pointGroups[0].pointRefs[0]")));
    }

    #[test]
    fn linked_point_sets_propagate_into_linked_point_ids_and_reject_empty_sets() {
        let project = sample_project();
        let valid_input = CreateAnnotsetInput {
            drawing_id: "drw-1".to_string(),
            title: "Point Set Pass".to_string(),
            dimensions: vec![
                CreateDimensionInput {
                    temp_id: Some("p1".to_string()),
                    kind: "point".to_string(),
                    name: "P1".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: String::new(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: String::new(),
                    gdt: None,
                    point: Some(PointSpec {
                        x: "1".to_string(),
                        y: "2".to_string(),
                        z: String::new(),
                        datums: vec![],
                    }),
                    linked_point_refs: vec![],
                    linked_point_sets: vec![],
                    linked_note_refs: vec![],
                    marker: None,
                },
                CreateDimensionInput {
                    temp_id: None,
                    kind: "linear".to_string(),
                    name: "101".to_string(),
                    page: Some(1),
                    balloon_number: None,
                    dimension_type: String::new(),
                    quantity: None,
                    nominal: "10.0".to_string(),
                    upper_tol: String::new(),
                    lower_tol: String::new(),
                    unit: None,
                    notes: String::new(),
                    gdt: None,
                    point: None,
                    linked_point_refs: vec![], // intentionally omitted; provided only via linked_point_sets
                    linked_point_sets: vec![CreateLinkedPointSetInput {
                        name: Some("Set A".to_string()),
                        point_refs: vec!["p1".to_string()],
                    }],
                    linked_note_refs: vec![],
                    marker: None,
                },
            ],
            point_groups: vec![],
            discussions: vec![],
        };
        let (payload, id_map) = build_validated_annotset(&project, valid_input).unwrap();
        let p1_id = id_map.get("p1").unwrap();
        let lin = payload.dimensions.iter().find(|d| d.name == "101").unwrap();
        assert_eq!(lin.linked_point_ids, vec![p1_id.clone()]);

        let empty_set_input = CreateAnnotsetInput {
            drawing_id: "drw-1".to_string(),
            title: "Empty Set".to_string(),
            dimensions: vec![CreateDimensionInput {
                temp_id: None,
                kind: "linear".to_string(),
                name: "101".to_string(),
                page: Some(1),
                balloon_number: None,
                dimension_type: String::new(),
                quantity: None,
                nominal: "10.0".to_string(),
                upper_tol: String::new(),
                lower_tol: String::new(),
                unit: None,
                notes: String::new(),
                gdt: None,
                point: None,
                linked_point_refs: vec![],
                linked_point_sets: vec![CreateLinkedPointSetInput {
                    name: Some("Empty".to_string()),
                    point_refs: vec![],
                }],
                linked_note_refs: vec![],
                marker: None,
            }],
            point_groups: vec![],
            discussions: vec![],
        };
        let errs = build_validated_annotset(&project, empty_set_input).unwrap_err();
        assert!(errs
            .iter()
            .any(|e| e.contains("dimensions[0].linkedPointSets[0].pointRefs")));
    }

    #[test]
    fn cloned_annotset_with_discussions_never_mutates_source_even_when_locked_or_ai() {
        let mut project = sample_project();
        project.drawings[0].annotsets[0].locked = true;
        project.drawings[0].annotsets[0].locked_at =
            Some("2026-12-01T00:00:00Z".to_string());
        project.drawings[0].annotsets[0].page_grids = vec![crate::project::PageGridConfig {
            page: 1,
            x_lines: vec![0.5],
            y_lines: vec![0.5],
            bounds: None,
            row_direction: None,
            col_direction: None,
            row_labels: vec![],
            col_labels: vec![],
        }];
        project.dimensions.push(Dimension {
            id: "orig-dim-1".to_string(),
            drawing_id: Some("drw-1".to_string()),
            annotset_id: Some("rev-1".to_string()),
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
        });

        let (payload, base_id, added_count) = build_cloned_annotset_with_discussions(
            &project,
            AddAnnotsetDiscussionsInput {
                drawing_id: "drw-1".to_string(),
                base_annotset_id: Some("rev-1".to_string()),
                base_annotset_name: None,
                title: None,
                discussions: vec![CreateDiscussionInput {
                    content: "Check @P1-A1 and @#101 tolerance stack".to_string(),
                    status: None,
                }],
            },
        )
        .unwrap();

        assert_eq!(base_id, "rev-1");
        assert_eq!(added_count, 1);
        assert_ne!(payload.annotset.id, "rev-1");
        assert_eq!(payload.annotset.name, "AI Generate - Annotset 1 - Discussion");
        assert!(!payload.annotset.locked);
        assert_eq!(payload.annotset.page_grids.len(), 1);
        assert_eq!(payload.dimensions.len(), 1);
        assert_ne!(payload.dimensions[0].id, "orig-dim-1");
        assert_eq!(payload.annotset.discussions.len(), 1);
        let mentions = &payload.annotset.discussions[0].mentions;
        assert_eq!(mentions.len(), 2);
        assert_eq!(mentions[0].token, "@P1-A1");
        assert_eq!(
            mentions[1].dimension_id.as_deref(),
            Some(payload.dimensions[0].id.as_str())
        );

        // Original annotset in project remains completely untouched
        assert_eq!(project.drawings[0].annotsets.len(), 1);
        assert!(project.drawings[0].annotsets[0].discussions.is_empty());
        assert!(project.drawings[0].annotsets[0].locked);
    }

    #[test]
    fn cloned_annotset_rejects_empty_or_blank_discussions() {
        let project = sample_project();
        let errs = build_cloned_annotset_with_discussions(
            &project,
            AddAnnotsetDiscussionsInput {
                drawing_id: "drw-1".to_string(),
                base_annotset_id: Some("rev-1".to_string()),
                base_annotset_name: None,
                title: None,
                discussions: vec![],
            },
        )
        .unwrap_err();
        assert!(errs.iter().any(|e| e.contains("at least one discussion")));
    }
}
