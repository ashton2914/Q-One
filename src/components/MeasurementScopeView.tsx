import { memo, useEffect, useMemo, useState } from "react";
import {
  Check,
  Filter,
  Minus,
  RotateCcw,
  Ruler,
  Search,
} from "lucide-react";
import { useI18n } from "../contexts/I18nContext";
import { compareAnnotationId } from "../lib/dimensions";
import {
  PRIMARY_MEASURABLE_KINDS,
  SCOPE_UNASSIGNED_PAGE,
  applyScopeMutation,
  filterScopeItems,
  type MeasurementScopeItem,
  type PrimaryMeasurableKind,
  type ScopeStatusFilter,
} from "../lib/measurementScope";
import { Badge, Button, EmptyState, Input } from "./ui";

export interface MeasurementScopeViewProps {
  datasetId: string;
  readOnly?: boolean;
  items: readonly MeasurementScopeItem[];
  excludedIds: ReadonlySet<string>;
  scopedDimensionColCount: number;
  scopedSupplementalColCount: number;
  onChangeExcludedIds: (nextExcludedIds: string[]) => void;
}

function toggleSetValue<T>(prev: Set<T>, value: T): Set<T> {
  const next = new Set(prev);
  if (next.has(value)) {
    next.delete(value);
  } else {
    next.add(value);
  }
  return next;
}

export const MeasurementScopeView = memo(function MeasurementScopeView({
  datasetId,
  readOnly = false,
  items,
  excludedIds,
  scopedDimensionColCount,
  scopedSupplementalColCount,
  onChangeExcludedIds,
}: MeasurementScopeViewProps) {
  const { t } = useI18n();
  const [draftExcludedIds, setDraftExcludedIds] = useState<Set<string>>(
    () => new Set(excludedIds),
  );
  useEffect(() => {
    setDraftExcludedIds(new Set(excludedIds));
  }, [datasetId, excludedIds]);

  const [selectedKinds, setSelectedKinds] = useState<Set<PrimaryMeasurableKind>>(
    () => new Set(),
  );
  const [selectedDimTypes, setSelectedDimTypes] = useState<Set<string>>(
    () => new Set(),
  );
  const [selectedPages, setSelectedPages] = useState<Set<number>>(
    () => new Set(),
  );
  const [statusFilter, setStatusFilter] = useState<ScopeStatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const allColumnKeys = useMemo(
    () => items.map((item) => item.key),
    [items],
  );

  const committedExcludedList = useMemo(
    () => allColumnKeys.filter((key) => excludedIds.has(key)),
    [allColumnKeys, excludedIds],
  );

  const draftExcludedList = useMemo(
    () => allColumnKeys.filter((key) => draftExcludedIds.has(key)),
    [allColumnKeys, draftExcludedIds],
  );

  const hasUnsavedScopeChanges =
    draftExcludedList.length !== committedExcludedList.length ||
    draftExcludedList.some((id, idx) => id !== committedExcludedList[idx]);

  const availableDimTypes = useMemo(() => {
    const counts = new Map<string, { total: number; inScope: number }>();
    for (const item of items) {
      const entry = counts.get(item.dimensionType) ?? { total: 0, inScope: 0 };
      entry.total += 1;
      if (!draftExcludedIds.has(item.key)) {
        entry.inScope += 1;
      }
      counts.set(item.dimensionType, entry);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => {
      if (a === "" && b !== "") return 1;
      if (a !== "" && b === "") return -1;
      return compareAnnotationId(a, b);
    });
  }, [items, draftExcludedIds]);

  const availablePages = useMemo(() => {
    const counts = new Map<number, { total: number; inScope: number }>();
    for (const item of items) {
      const pageKey = item.page ?? SCOPE_UNASSIGNED_PAGE;
      const entry = counts.get(pageKey) ?? { total: 0, inScope: 0 };
      entry.total += 1;
      if (!draftExcludedIds.has(item.key)) {
        entry.inScope += 1;
      }
      counts.set(pageKey, entry);
    }
    return Array.from(counts.entries()).sort(([a], [b]) => {
      if (a === SCOPE_UNASSIGNED_PAGE && b !== SCOPE_UNASSIGNED_PAGE) return 1;
      if (a !== SCOPE_UNASSIGNED_PAGE && b === SCOPE_UNASSIGNED_PAGE) return -1;
      return a - b;
    });
  }, [items, draftExcludedIds]);

  const kindCounts = useMemo(() => {
    const counts: Record<
      PrimaryMeasurableKind,
      { total: number; inScope: number }
    > = {
      linear: { total: 0, inScope: 0 },
      gdt: { total: 0, inScope: 0 },
      requirement: { total: 0, inScope: 0 },
    };
    for (const item of items) {
      counts[item.kind].total += 1;
      if (!draftExcludedIds.has(item.key)) {
        counts[item.kind].inScope += 1;
      }
    }
    return counts;
  }, [items, draftExcludedIds]);

  const filteredItems = useMemo(
    () =>
      filterScopeItems(items, draftExcludedIds, {
        kinds: selectedKinds,
        dimensionTypes: selectedDimTypes,
        pages: selectedPages,
        status: statusFilter,
        query: searchQuery,
      }),
    [
      items,
      draftExcludedIds,
      selectedKinds,
      selectedDimTypes,
      selectedPages,
      statusFilter,
      searchQuery,
    ],
  );

  const filteredIds = useMemo(
    () => filteredItems.map((item) => item.key),
    [filteredItems],
  );

  const hasActiveFilter =
    selectedKinds.size > 0 ||
    selectedDimTypes.size > 0 ||
    selectedPages.size > 0 ||
    statusFilter !== "all" ||
    searchQuery.trim().length > 0;

  const inScopeCount = items.length - draftExcludedList.length;

  const filteredInScopeCount = useMemo(
    () =>
      filteredItems.filter((item) => !draftExcludedIds.has(item.key)).length,
    [filteredItems, draftExcludedIds],
  );

  const allFilteredIncluded =
    filteredItems.length > 0 && filteredInScopeCount === filteredItems.length;
  const someFilteredIncluded =
    filteredInScopeCount > 0 && filteredInScopeCount < filteredItems.length;

  const handleResetFilters = () => {
    setSelectedKinds(new Set());
    setSelectedDimTypes(new Set());
    setSelectedPages(new Set());
    setStatusFilter("all");
    setSearchQuery("");
  };

  const handleToggleItem = (columnKey: string) => {
    if (readOnly) return;
    setDraftExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(columnKey)) {
        next.delete(columnKey);
      } else {
        next.add(columnKey);
      }
      return next;
    });
  };

  const handleToggleAllFiltered = () => {
    if (readOnly || filteredIds.length === 0) return;
    setDraftExcludedIds((prev) => {
      const current = allColumnKeys.filter((key) => prev.has(key));
      const nextList = applyScopeMutation(
        current,
        allColumnKeys,
        filteredIds,
        allFilteredIncluded ? "exclude" : "include",
      );
      return new Set(nextList);
    });
  };

  const getKindLabel = (kind: PrimaryMeasurableKind): string => {
    switch (kind) {
      case "linear":
        return t("annotations.kindLinear");
      case "gdt":
        return "GD&T";
      case "requirement":
        return t("annotations.kindRequirement");
    }
  };

  const renderKindBadge = (kind: PrimaryMeasurableKind) => {
    switch (kind) {
      case "linear":
        return (
          <Badge tone="active" className="text-[10px]">
            {getKindLabel(kind)}
          </Badge>
        );
      case "gdt":
        return (
          <Badge
            tone="neutral"
            className="border-cyan-500/35 bg-cyan-500/10 text-[10px] text-cyan-200"
          >
            {getKindLabel(kind)}
          </Badge>
        );
      case "requirement":
        return (
          <Badge tone="neutral" className="text-[10px]">
            {getKindLabel(kind)}
          </Badge>
        );
    }
  };

  if (items.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6">
        <EmptyState
          size="sm"
          icon={<Ruler className="h-5 w-5" />}
          title={t("measurement.scopeEmptyTitle")}
          description={t("measurement.scopeEmptyDesc")}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-canvas">
      {/* Scope Controls Header */}
      <div className="shrink-0 space-y-2.5 border-b border-border-subtle bg-surface-chrome/60 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 shrink-0 text-blue-400" />
              <h3 className="text-xs font-semibold text-ink-primary">
                {t("measurement.scopeTitle")}
              </h3>
              <span className="font-mono text-[11px] text-ink-subtle">
                {t("measurement.scopeStats", {
                  selected: inScopeCount,
                  total: items.length,
                  dimCols: scopedDimensionColCount,
                  suppCols: scopedSupplementalColCount,
                })}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              {t("measurement.scopeHint")}
            </p>
          </div>
        </div>

        {/* Facet Filter Strips */}
        <div className="space-y-1.5">
          {/* Annotation Kind */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
              {t("measurement.scopeFacetKind")}
            </span>
            {PRIMARY_MEASURABLE_KINDS.map((kind) => {
              const info = kindCounts[kind];
              if (info.total === 0) return null;
              const active = selectedKinds.has(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() =>
                    setSelectedKinds((prev) => toggleSetValue(prev, kind))
                  }
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    active
                      ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                      : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                  }`}
                >
                  <span>{getKindLabel(kind)}</span>
                  <span className="font-mono text-[10px] text-ink-subtle">
                    {info.inScope}/{info.total}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Dimension Type */}
          {availableDimTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
                {t("measurement.scopeFacetDimType")}
              </span>
              {availableDimTypes.map(([dimType, info]) => {
                const active = selectedDimTypes.has(dimType);
                const label = dimType || t("measurement.scopeUntyped");
                return (
                  <button
                    key={dimType || "__untyped__"}
                    type="button"
                    onClick={() =>
                      setSelectedDimTypes((prev) =>
                        toggleSetValue(prev, dimType),
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      active
                        ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                        : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="text-[10px] text-ink-subtle">
                      {info.inScope}/{info.total}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Page */}
          {availablePages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="w-16 shrink-0 text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
                {t("measurement.scopeFacetPage")}
              </span>
              {availablePages.map(([pageKey, info]) => {
                const active = selectedPages.has(pageKey);
                const label =
                  pageKey === SCOPE_UNASSIGNED_PAGE
                    ? t("measurement.scopeUnassignedPage")
                    : `P${pageKey}`;
                return (
                  <button
                    key={pageKey}
                    type="button"
                    onClick={() =>
                      setSelectedPages((prev) => toggleSetValue(prev, pageKey))
                    }
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                      active
                        ? "border-blue-500/60 bg-blue-500/15 text-blue-200"
                        : "border-border-subtle bg-surface-canvas/60 text-ink-secondary hover:border-border-control hover:bg-surface-raised/60"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="text-[10px] text-ink-subtle">
                      {info.inScope}/{info.total}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Search, Status & Bulk Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("measurement.scopeSearchPlaceholder")}
                className="h-7 pl-7 text-xs"
              />
            </div>

            <div className="flex items-center rounded border border-border-subtle bg-surface-canvas/60 p-0.5">
              {(
                [
                  ["all", t("annotations.tabAll")],
                  ["included", t("measurement.scopeStatusInScope")],
                  ["excluded", t("measurement.scopeStatusExcluded")],
                  ["has_data", t("measurement.scopeStatusHasData")],
                ] as const
              ).map(([status, label]) => {
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? "bg-surface-raised text-ink-primary"
                        : "text-ink-muted hover:text-ink-secondary"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {hasActiveFilter && (
              <Button variant="ghost" size="xs" onClick={handleResetFilters}>
                <RotateCcw className="h-3 w-3" />
                {t("measurement.scopeResetFilters")}
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] text-ink-subtle">
              {t("measurement.scopeMatchingCount", {
                count: filteredItems.length,
              })}
            </span>
            {hasUnsavedScopeChanges && !readOnly && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setDraftExcludedIds(new Set(excludedIds))}
              >
                <RotateCcw className="h-3 w-3" />
                {t("common.reset")}
              </Button>
            )}
            <Button
              variant="primary"
              size="xs"
              disabled={readOnly || !hasUnsavedScopeChanges}
              onClick={() => onChangeExcludedIds(draftExcludedList)}
            >
              <Check className="h-3.5 w-3.5" />
              {t("measurement.scopeSetMatching")}
            </Button>
          </div>
        </div>
      </div>

      {/* Checklist Table */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-px right-0 left-0 z-20 h-[3px] border-t border-border-subtle bg-surface-chrome"
        />
        <div className="min-h-0 flex-1 overflow-auto">
        {filteredItems.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6">
            <EmptyState
              size="sm"
              icon={<Search className="h-5 w-5" />}
              title={t("measurement.scopeNoMatchTitle")}
              description={t("measurement.scopeNoMatchDesc")}
              actions={
                <Button variant="secondary" size="xs" onClick={handleResetFilters}>
                  <RotateCcw className="h-3 w-3" />
                  {t("measurement.scopeResetFilters")}
                </Button>
              }
            />
          </div>
        ) : (
          <table className="w-full border-separate border-spacing-0 text-left text-xs">
            <thead className="text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
              <tr>
                <th className="sticky top-0 z-10 w-10 border-b border-border-subtle bg-surface-chrome px-3 py-2">
                  <button
                    type="button"
                    disabled={readOnly}
                    role="checkbox"
                    aria-checked={
                      allFilteredIncluded
                        ? "true"
                        : someFilteredIncluded
                          ? "mixed"
                          : "false"
                    }
                    aria-label={t("measurement.scopeToggleMatchingAria")}
                    onClick={handleToggleAllFiltered}
                    className={`flex h-4 w-4 items-center justify-center rounded border transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                      allFilteredIncluded || someFilteredIncluded
                        ? "border-blue-500 bg-blue-500 text-white"
                        : "border-border-control bg-surface-canvas text-transparent hover:border-ink-muted"
                    }`}
                  >
                    {allFilteredIncluded ? (
                      <Check className="h-3 w-3" />
                    ) : someFilteredIncluded ? (
                      <Minus className="h-3 w-3" />
                    ) : null}
                  </button>
                </th>
                <th className="sticky top-0 z-10 w-36 border-b border-border-subtle bg-surface-chrome px-2 py-2">ID</th>
                <th className="sticky top-0 z-10 w-28 border-b border-border-subtle bg-surface-chrome px-2 py-2">{t("measurement.scopeFacetKind")}</th>
                <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-2 py-2">{t("annotations.colType")}</th>
                <th className="sticky top-0 z-10 w-16 border-b border-border-subtle bg-surface-chrome px-2 py-2">{t("annotations.colPage")}</th>
                <th className="sticky top-0 z-10 border-b border-border-subtle bg-surface-chrome px-2 py-2">{t("measurement.scopeColSpec")}</th>
                <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-2 py-2 text-right">
                  {t("measurement.kindSupplemental")}
                </th>
                <th className="sticky top-0 z-10 w-24 border-b border-border-subtle bg-surface-chrome px-3 py-2 text-right">
                  {t("measurement.scopeColData")}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const included = !draftExcludedIds.has(item.key);
                return (
                  <tr
                    key={item.key}
                    onClick={readOnly ? undefined : () => handleToggleItem(item.key)}
                    className={`transition-colors ${
                      readOnly
                        ? "cursor-default opacity-60"
                        : "cursor-pointer hover:bg-surface-raised/50"
                    } ${
                      included ? "text-ink-primary" : "opacity-55 text-ink-muted"
                    }`}
                  >
                    <td className="border-b border-border-subtle/60 px-3 py-1.5">
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-4 w-4 items-center justify-center rounded border transition-colors ${
                          readOnly ? "opacity-55" : ""
                        } ${
                          included
                            ? "border-blue-500 bg-blue-500 text-white"
                            : "border-border-control bg-surface-canvas text-transparent"
                        }`}
                      >
                        {included ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </td>
                    <td className="border-b border-border-subtle/60 px-2 py-1.5 font-mono text-xs font-medium text-ink-primary">
                      <div className="flex items-center gap-1.5">
                        <span title={item.headerId} className="truncate">
                          {item.headerId}
                        </span>
                        {item.instanceLabel && (
                          <span
                            title={item.instanceLabel}
                            className="min-w-0 max-w-[160px] truncate rounded border border-border-subtle bg-surface-chrome px-1 py-[1px] text-[10px] font-normal text-ink-subtle"
                          >
                            {item.instanceLabel}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="border-b border-border-subtle/60 px-2 py-1.5">{renderKindBadge(item.kind)}</td>
                    <td className="border-b border-border-subtle/60 px-2 py-1.5">
                      {item.dimensionType ? (
                        <span className="inline-flex items-center rounded border border-border-control bg-surface-chrome px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-primary">
                          {item.dimensionType}
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-ink-subtle">
                          —
                        </span>
                      )}
                    </td>
                    <td className="border-b border-border-subtle/60 px-2 py-1.5 font-mono text-[11px] text-ink-secondary">
                      {item.page !== null ? `P${item.page}` : "—"}
                    </td>
                    <td
                      className="max-w-[360px] truncate border-b border-border-subtle/60 px-2 py-1.5 font-mono text-[11px] text-ink-secondary"
                      title={item.specSummary}
                    >
                      {item.specSummary}
                    </td>
                    <td className="border-b border-border-subtle/60 px-2 py-1.5 text-right font-mono text-[11px] text-ink-secondary">
                      {item.supplementalCount > 0 ? (
                        <span className="rounded border border-border-subtle bg-surface-chrome px-1.5 py-0.5 text-[10px] text-ink-subtle">
                          +{item.supplementalCount} pts
                        </span>
                      ) : (
                        <span className="text-ink-subtle">—</span>
                      )}
                    </td>
                    <td className="border-b border-border-subtle/60 px-3 py-1.5 text-right">
                      {item.hasData ? (
                        <Badge tone="active" className="text-[10px]">
                          {t("measurement.scopeRecorded")}
                        </Badge>
                      ) : (
                        <span className="font-mono text-[11px] text-ink-subtle">
                          —
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        </div>
      </div>
    </div>
  );
});
