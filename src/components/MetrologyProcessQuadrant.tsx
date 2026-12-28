import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  FlaskConical,
  Pencil,
  Plus,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type {
  MetrologyConstraintState,
  MetrologyGagePlan,
  MetrologyLabPlan,
  MetrologyOutputType,
  MetrologyStep,
  MetrologyStepMention,
} from "../types/project";
import {
  METROLOGY_CONSTRAINT_STATES,
  addMetrologyStep,
  insertMetrologyStepsAfter,
  moveMetrologyStep,
  nextMetrologyPlanName,
  removeMetrologyStep,
  splitPastedMetrologySteps,
  updateMetrologyStep,
} from "../lib/metrology";
import { confirmAction } from "../lib/confirm";
import {
  applyDirectMentionInsertion,
  applyMentionInsertion,
  candidateToStepMention,
  detectActiveMentionQuery,
  filterMetrologyMentionCandidates,
  insertStepMentionInOrder,
  parseMetrologyStepSegments,
  pruneMetrologyStepMentions,
  type MetrologyMentionCandidate,
} from "../lib/metrologyMentions";
import { useI18n } from "../contexts/I18nContext";
import { Button, FloatingMenu, IconButton, Input, Modal } from "./ui";

export interface MetrologyProcessQuadrantHandle {
  insertMentionCandidate: (candidate: MetrologyMentionCandidate) => boolean;
}

export type MetrologyProcessQuadrantProps = (
  | {
      mode: "lab";
      plans: readonly MetrologyLabPlan[];
      onChangePlans: (next: MetrologyLabPlan[]) => void;
    }
  | {
      mode: "gage";
      plans: readonly MetrologyGagePlan[];
      onChangePlans: (next: MetrologyGagePlan[]) => void;
    }
) & {
  readOnly?: boolean;
  activePlanId?: string | null;
  onActivePlanIdChange?: (planId: string | null) => void;
  mentionCandidates?: readonly MetrologyMentionCandidate[];
  onStepEditingChange?: (active: boolean) => void;
  onClickMtdMention?: (
    candidate: Extract<MetrologyMentionCandidate, { group: "mtd" }>,
  ) => void;
  onClickAnnotMention?: (
    candidate: Extract<MetrologyMentionCandidate, { group: "annot" }>,
  ) => void;
};

type MentionTarget =
  | { kind: "draft" }
  | { kind: "step"; stepId: string };

function mtdChipStyle(
  kind: Extract<MetrologyMentionCandidate, { group: "mtd" }>["elementKind"],
): string {
  switch (kind) {
    case "point":
      return "border-purple-500/50 bg-purple-950/60 text-purple-200 hover:border-purple-400";
    case "line":
      return "border-sky-500/50 bg-sky-950/60 text-sky-200 hover:border-sky-400";
    case "circle":
      return "border-emerald-500/50 bg-emerald-950/60 text-emerald-200 hover:border-emerald-400";
    case "ellipse":
      return "border-amber-500/50 bg-amber-950/60 text-amber-200 hover:border-amber-400";
    case "plane":
      return "border-teal-500/50 bg-teal-950/60 text-teal-200 hover:border-teal-400";
    case "figure":
      return "border-blue-500/50 bg-blue-950/60 text-blue-200 hover:border-blue-400";
  }
}

function annotChipStyle(
  targetKind: Extract<MetrologyMentionCandidate, { group: "annot" }>["annotTargetKind"],
): string {
  if (targetKind === "point" || targetKind === "pointGroup") {
    return "border-purple-500/50 bg-purple-950/60 text-purple-200 hover:border-purple-400";
  }
  return "border-blue-500/40 bg-blue-950/60 text-blue-300 hover:border-blue-400";
}

export const MetrologyProcessQuadrant = forwardRef<
  MetrologyProcessQuadrantHandle,
  MetrologyProcessQuadrantProps
>(function MetrologyProcessQuadrant(props, ref) {
  const { t } = useI18n();
  const [draftStep, setDraftStep] = useState("");
  const [draftMentions, setDraftMentions] = useState<MetrologyStepMention[]>([]);
  const draftInputRef = useRef<HTMLTextAreaElement>(null);
  const stepEditInputRef = useRef<HTMLTextAreaElement>(null);
  const focusedTargetRef = useRef<MentionTarget | null>(null);

  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepValue, setEditingStepValue] = useState("");
  const [editingStepMentions, setEditingStepMentions] = useState<
    MetrologyStepMention[]
  >([]);

  const [internalActivePlanId, setInternalActivePlanId] = useState<string | null>(() => {
    const firstSelected = props.plans.find((p) => p.selected);
    return firstSelected?.id ?? props.plans[0]?.id ?? null;
  });
  const activePlanId =
    props.activePlanId !== undefined ? props.activePlanId : internalActivePlanId;
  const setActivePlanId = (planId: string | null) => {
    if (props.onActivePlanIdChange) {
      props.onActivePlanIdChange(planId);
    } else {
      setInternalActivePlanId(planId);
    }
  };
  const [renamingPlanId, setRenamingPlanId] = useState<string | null>(null);
  const [renamingPlanValue, setRenamingPlanValue] = useState("");
  const renamePlanInputRef = useRef<HTMLInputElement>(null);

  const activePlan = useMemo(() => {
    return (
      props.plans.find((p) => p.id === activePlanId) ??
      props.plans.find((p) => p.selected) ??
      props.plans[0]
    );
  }, [activePlanId, props.plans]);

  useEffect(() => {
    if (activePlan && activePlan.id !== activePlanId) {
      setActivePlanId(activePlan.id);
    }
  }, [activePlan, activePlanId]);

  useEffect(() => {
    if (renamingPlanId) {
      renamePlanInputRef.current?.focus();
      renamePlanInputRef.current?.select();
    }
  }, [renamingPlanId]);

  const selectedPlanCount = useMemo(
    () => props.plans.filter((p) => p.selected).length,
    [props.plans],
  );

  const [constraintMenuPos, setConstraintMenuPos] = useState<{
    x: number;
    y: number;
    width: number;
  } | null>(null);

  const [outputTypeMenuPos, setOutputTypeMenuPos] = useState<{
    x: number;
    y: number;
    width: number;
  } | null>(null);

  const [pendingPaste, setPendingPaste] = useState<{
    target: MentionTarget;
    rawText: string;
    lines: string[];
    selectionStart: number;
    selectionEnd: number;
  } | null>(null);

  const [mentionPopup, setMentionPopup] = useState<{
    target: MentionTarget;
    range: { start: number; end: number };
    query: string;
    x: number;
    y: number;
    activeIndex: number;
  } | null>(null);

  const mentionCandidates = props.mentionCandidates ?? [];

  const filteredMentions = useMemo(() => {
    if (!mentionPopup) return [];
    return filterMetrologyMentionCandidates(
      mentionCandidates,
      mentionPopup.query,
      16,
    );
  }, [mentionCandidates, mentionPopup]);

  const mtdMatches = useMemo(
    () => filteredMentions.filter((c) => c.group === "mtd"),
    [filteredMentions],
  );
  const annotMatches = useMemo(
    () => filteredMentions.filter((c) => c.group === "annot"),
    [filteredMentions],
  );
  const orderedMatches = useMemo(
    () => [...mtdMatches, ...annotMatches],
    [annotMatches, mtdMatches],
  );

  useEffect(() => {
    if (!constraintMenuPos) return;
    const onPointerDown = () => setConstraintMenuPos(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConstraintMenuPos(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [constraintMenuPos]);

  useEffect(() => {
    if (!outputTypeMenuPos) return;
    const onPointerDown = () => setOutputTypeMenuPos(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOutputTypeMenuPos(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [outputTypeMenuPos]);

  useEffect(() => {
    if (!mentionPopup) return;
    const onPointerDown = () => setMentionPopup(null);
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [mentionPopup]);

  const steps: readonly MetrologyStep[] = activePlan?.steps ?? [];

  const updateActiveLabPlan = (updater: (plan: MetrologyLabPlan) => MetrologyLabPlan) => {
    if (props.mode !== "lab" || !activePlan) return;
    props.onChangePlans(
      props.plans.map((p) => (p.id === activePlan.id ? { ...updater(p), id: p.id } : p)),
    );
  };

  const updateActiveGagePlan = (updater: (plan: MetrologyGagePlan) => MetrologyGagePlan) => {
    if (props.mode !== "gage" || !activePlan) return;
    props.onChangePlans(
      props.plans.map((p) => (p.id === activePlan.id ? { ...updater(p), id: p.id } : p)),
    );
  };

  const updateSteps = (nextSteps: MetrologyStep[]) => {
    if (props.mode === "lab") {
      updateActiveLabPlan((p) => ({ ...p, steps: nextSteps }));
    } else {
      updateActiveGagePlan((p) => ({ ...p, steps: nextSteps }));
    }
  };

  const resetStepEditState = () => {
    setEditingStepId(null);
    setEditingStepMentions([]);
    setDraftStep("");
    setDraftMentions([]);
    setMentionPopup(null);
  };

  const handleSelectActivePlan = (planId: string) => {
    if (planId === activePlanId) return;
    resetStepEditState();
    setActivePlanId(planId);
  };

  const handleAddPlan = () => {
    if (props.readOnly) return;
    const prefix = props.mode === "lab" ? "lplan" : "gplan";
    const id =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `${prefix}-${crypto.randomUUID().slice(0, 8)}`
        : `${prefix}-${Date.now().toString(36)}`;
    const name = nextMetrologyPlanName(props.plans);
    if (props.mode === "lab") {
      const nextPlan: MetrologyLabPlan = {
        id,
        name,
        selected: false,
        equipmentName: "",
        fixtureName: "",
        steps: [],
        figures: [],
      };
      props.onChangePlans([...props.plans, nextPlan]);
    } else {
      const nextPlan: MetrologyGagePlan = {
        id,
        name,
        selected: false,
        gageName: "",
        fixtureName: "",
        inspectionFrequency: "",
        steps: [],
        figures: [],
      };
      props.onChangePlans([...props.plans, nextPlan]);
    }
    resetStepEditState();
    setActivePlanId(id);
  };

  const handleTogglePlanSelected = (planId: string) => {
    if (props.readOnly) return;
    const target = props.plans.find((p) => p.id === planId);
    if (!target) return;
    if (target.selected && selectedPlanCount <= 1) return;
    if (props.mode === "lab") {
      props.onChangePlans(
        props.plans.map((p) => (p.id === planId ? { ...p, selected: !p.selected } : p)),
      );
    } else {
      props.onChangePlans(
        props.plans.map((p) => (p.id === planId ? { ...p, selected: !p.selected } : p)),
      );
    }
  };

  const handleStartRenamePlan = (planId: string, currentName: string) => {
    if (props.readOnly) return;
    setRenamingPlanId(planId);
    setRenamingPlanValue(currentName);
  };

  const handleCommitRenamePlan = () => {
    if (!renamingPlanId) return;
    const trimmed = renamingPlanValue.trim();
    if (trimmed) {
      if (props.mode === "lab") {
        props.onChangePlans(
          props.plans.map((p) =>
            p.id === renamingPlanId ? { ...p, name: trimmed } : p,
          ),
        );
      } else {
        props.onChangePlans(
          props.plans.map((p) =>
            p.id === renamingPlanId ? { ...p, name: trimmed } : p,
          ),
        );
      }
    }
    setRenamingPlanId(null);
    setRenamingPlanValue("");
  };

  const handleCancelRenamePlan = () => {
    setRenamingPlanId(null);
    setRenamingPlanValue("");
  };

  const handleRemovePlan = async (planId: string) => {
    if (props.readOnly || props.plans.length <= 1) return;
    const target = props.plans.find((p) => p.id === planId);
    if (!target) return;
    const hasContent =
      target.steps.length > 0 ||
      (target.figures?.length ?? 0) > 0 ||
      (props.mode === "lab"
        ? (target as MetrologyLabPlan).equipmentName.trim().length > 0 ||
          (target as MetrologyLabPlan).fixtureName.trim().length > 0
        : (target as MetrologyGagePlan).gageName.trim().length > 0 ||
          ((target as MetrologyGagePlan).fixtureName ?? "").trim().length > 0 ||
          ((target as MetrologyGagePlan).inspectionFrequency ?? "").trim().length > 0);
    if (hasContent) {
      const ok = await confirmAction(
        t("metrology.planDeleteConfirm", { name: target.name }),
        {
          title: t("metrology.planDelete"),
          kind: "warning",
        },
      );
      if (!ok) return;
    }

    const applyRemoval = <T extends { id: string; selected: boolean }>(list: readonly T[]): T[] => {
      const filtered = list.filter((p) => p.id !== planId);
      if (filtered.length > 0 && !filtered.some((p) => p.selected)) {
        return filtered.map((p, idx) => (idx === 0 ? { ...p, selected: true } : p));
      }
      return filtered;
    };

    if (props.mode === "lab") {
      const next = applyRemoval(props.plans);
      props.onChangePlans(next);
      if (activePlanId === planId) {
        resetStepEditState();
        setActivePlanId(next[0]?.id ?? null);
      }
    } else {
      const next = applyRemoval(props.plans);
      props.onChangePlans(next);
      if (activePlanId === planId) {
        resetStepEditState();
        setActivePlanId(next[0]?.id ?? null);
      }
    }
  };

  const handleAddStep = () => {
    const trimmed = draftStep.trim();
    if (!trimmed) return;
    const prunedMentions = pruneMetrologyStepMentions(trimmed, draftMentions);
    updateSteps(addMetrologyStep(steps, trimmed, undefined, prunedMentions));
    setDraftStep("");
    setDraftMentions([]);
    setMentionPopup(null);
    draftInputRef.current?.focus();
  };

  const autoResizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el || el.clientWidth === 0) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.max(28, el.scrollHeight)}px`;
    }
  };

  const handleStepPaste = (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    target: MentionTarget,
  ) => {
    if (props.readOnly) return;
    const rawText = e.clipboardData.getData("text/plain");
    if (!rawText) return;
    const lines = splitPastedMetrologySteps(rawText);
    if (lines.length < 2) return;
    e.preventDefault();
    const el = e.currentTarget;
    setMentionPopup(null);
    setPendingPaste({
      target,
      rawText,
      lines,
      selectionStart: el.selectionStart ?? el.value.length,
      selectionEnd: el.selectionEnd ?? el.value.length,
    });
  };

  const handlePasteAsSingleStep = () => {
    if (!pendingPaste) return;
    const { target, rawText, selectionStart, selectionEnd } = pendingPaste;
    const singleLine = rawText.replace(/\r\n?/g, " ").replace(/\n+/g, " ");
    setPendingPaste(null);

    if (target.kind === "draft") {
      const nextText =
        draftStep.slice(0, selectionStart) +
        singleLine +
        draftStep.slice(selectionEnd);
      const nextCursor = selectionStart + singleLine.length;
      setDraftStep(nextText);
      requestAnimationFrame(() => {
        draftInputRef.current?.focus();
        draftInputRef.current?.setSelectionRange(nextCursor, nextCursor);
        autoResizeTextarea(draftInputRef.current);
      });
      return;
    }

    const nextText =
      editingStepValue.slice(0, selectionStart) +
      singleLine +
      editingStepValue.slice(selectionEnd);
    const nextCursor = selectionStart + singleLine.length;
    setEditingStepValue(nextText);
    requestAnimationFrame(() => {
      stepEditInputRef.current?.focus();
      stepEditInputRef.current?.setSelectionRange(nextCursor, nextCursor);
      autoResizeTextarea(stepEditInputRef.current);
    });
  };

  const handlePasteAsSplitSteps = () => {
    if (!pendingPaste) return;
    const { target, lines, selectionStart, selectionEnd } = pendingPaste;
    setPendingPaste(null);

    const buildSplitTexts = (currentText: string): string[] => {
      const before = currentText.slice(0, selectionStart);
      const after = currentText.slice(selectionEnd);
      const out = [...lines];
      if (out.length > 0) {
        out[0] = `${before}${out[0]}`;
        out[out.length - 1] = `${out[out.length - 1]}${after}`;
      }
      return out.map((s) => s.trim()).filter((s) => s.length > 0);
    };

    if (target.kind === "draft") {
      const finalLines = buildSplitTexts(draftStep);
      let nextSteps = [...steps];
      for (const line of finalLines) {
        nextSteps = addMetrologyStep(nextSteps, line);
      }
      updateSteps(nextSteps);
      setDraftStep("");
      setDraftMentions([]);
      requestAnimationFrame(() => {
        draftInputRef.current?.focus();
        autoResizeTextarea(draftInputRef.current);
      });
      return;
    }

    const finalLines = buildSplitTexts(editingStepValue);
    if (finalLines.length > 0) {
      const [first, ...rest] = finalLines;
      const pruned = pruneMetrologyStepMentions(first, editingStepMentions);
      let nextSteps = updateMetrologyStep(steps, target.stepId, first, pruned);
      if (rest.length > 0) {
        nextSteps = insertMetrologyStepsAfter(nextSteps, target.stepId, rest);
      }
      updateSteps(nextSteps);
    }
    setEditingStepId(null);
    setEditingStepMentions([]);
  };

  const handleCancelPendingPaste = () => {
    const target = pendingPaste?.target ?? null;
    setPendingPaste(null);
    requestAnimationFrame(() => {
      if (target?.kind === "draft") {
        draftInputRef.current?.focus();
      } else if (target?.kind === "step") {
        stepEditInputRef.current?.focus();
      }
    });
  };

  const syncMentionState = (
    inputEl: HTMLTextAreaElement | null,
    text: string,
    target: MentionTarget,
  ) => {
    if (!inputEl || mentionCandidates.length === 0) {
      setMentionPopup(null);
      return;
    }
    const cursor = inputEl.selectionStart ?? text.length;
    const active = detectActiveMentionQuery(text, cursor);
    if (!active) {
      setMentionPopup(null);
      return;
    }
    const rect = inputEl.getBoundingClientRect();
    setMentionPopup({
      target,
      range: { start: active.start, end: active.end },
      query: active.query,
      x: rect.left,
      y: rect.bottom + 4,
      activeIndex: 0,
    });
  };

  const commitMentionChoice = (candidate: MetrologyMentionCandidate) => {
    if (!mentionPopup) return;
    const mentionRecord = candidateToStepMention(candidate);

    if (mentionPopup.target.kind === "draft") {
      const { nextText, nextCursor } = applyMentionInsertion(
        draftStep,
        mentionPopup.range,
        candidate.token,
      );
      setDraftMentions((prev) =>
        insertStepMentionInOrder(
          prev,
          draftStep,
          mentionPopup.range.start,
          mentionRecord,
        ),
      );
      setDraftStep(nextText);
      setMentionPopup(null);
      requestAnimationFrame(() => {
        draftInputRef.current?.focus();
        draftInputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    } else {
      const { nextText, nextCursor } = applyMentionInsertion(
        editingStepValue,
        mentionPopup.range,
        candidate.token,
      );
      setEditingStepMentions((prev) =>
        insertStepMentionInOrder(
          prev,
          editingStepValue,
          mentionPopup.range.start,
          mentionRecord,
        ),
      );
      setEditingStepValue(nextText);
      setMentionPopup(null);
      requestAnimationFrame(() => {
        stepEditInputRef.current?.focus();
        stepEditInputRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
    }
  };

  const handleMentionKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
  ): boolean => {
    if (!mentionPopup || orderedMatches.length === 0) return false;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setMentionPopup((prev) =>
        prev
          ? {
              ...prev,
              activeIndex: (prev.activeIndex + 1) % orderedMatches.length,
            }
          : null,
      );
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setMentionPopup((prev) =>
        prev
          ? {
              ...prev,
              activeIndex:
                (prev.activeIndex - 1 + orderedMatches.length) %
                orderedMatches.length,
            }
          : null,
      );
      return true;
    }
    if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      const chosen =
        orderedMatches[mentionPopup.activeIndex] ?? orderedMatches[0];
      if (chosen) commitMentionChoice(chosen);
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setMentionPopup(null);
      return true;
    }
    return false;
  };

  const onStepEditingChangeRef = useRef(props.onStepEditingChange);
  onStepEditingChangeRef.current = props.onStepEditingChange;

  useEffect(() => {
    return () => {
      onStepEditingChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (editingStepId === null && focusedTargetRef.current?.kind === "step") {
      focusedTargetRef.current = null;
      onStepEditingChangeRef.current?.(false);
    }
  }, [editingStepId]);

  useEffect(() => {
    autoResizeTextarea(draftInputRef.current);
  }, [draftStep]);

  useEffect(() => {
    autoResizeTextarea(stepEditInputRef.current);
  }, [editingStepId, editingStepValue]);

  useImperativeHandle(
    ref,
    () => ({
      insertMentionCandidate(candidate) {
        if (props.readOnly) return false;
        const target = focusedTargetRef.current;
        if (!target) return false;

        const mentionRecord = candidateToStepMention(candidate);
        if (target.kind === "draft") {
          const inputEl = draftInputRef.current;
          const start = inputEl?.selectionStart ?? draftStep.length;
          const end = inputEl?.selectionEnd ?? start;
          const { nextText, nextCursor, insertAt } = applyDirectMentionInsertion(
            draftStep,
            { start, end },
            candidate.token,
          );
          setDraftMentions((prev) =>
            insertStepMentionInOrder(prev, draftStep, insertAt, mentionRecord),
          );
          setDraftStep(nextText);
          setMentionPopup(null);
          requestAnimationFrame(() => {
            draftInputRef.current?.focus();
            draftInputRef.current?.setSelectionRange(nextCursor, nextCursor);
          });
          return true;
        }

        if (editingStepId !== target.stepId) return false;
        const inputEl = stepEditInputRef.current;
        const start = inputEl?.selectionStart ?? editingStepValue.length;
        const end = inputEl?.selectionEnd ?? start;
        const { nextText, nextCursor, insertAt } = applyDirectMentionInsertion(
          editingStepValue,
          { start, end },
          candidate.token,
        );
        setEditingStepMentions((prev) =>
          insertStepMentionInOrder(
            prev,
            editingStepValue,
            insertAt,
            mentionRecord,
          ),
        );
        setEditingStepValue(nextText);
        setMentionPopup(null);
        requestAnimationFrame(() => {
          stepEditInputRef.current?.focus();
          stepEditInputRef.current?.setSelectionRange(nextCursor, nextCursor);
        });
        return true;
      },
    }),
    [draftStep, editingStepId, editingStepValue, props.readOnly],
  );

  const commitInlineStepEdit = () => {
    if (!editingStepId) return;
    const trimmed = editingStepValue.trim();
    if (trimmed) {
      const prunedMentions = pruneMetrologyStepMentions(
        trimmed,
        editingStepMentions,
      );
      updateSteps(
        updateMetrologyStep(steps, editingStepId, trimmed, prunedMentions),
      );
    }
    setEditingStepId(null);
    setEditingStepMentions([]);
    setMentionPopup(null);
  };

  const currentOutputType: MetrologyOutputType =
    activePlan?.outputType === "attribute" ? "attribute" : "variable";

  const handleSetOutputType = (nextType: MetrologyOutputType) => {
    if (props.readOnly || currentOutputType === nextType) {
      setOutputTypeMenuPos(null);
      return;
    }
    if (props.mode === "lab") {
      updateActiveLabPlan((p) => ({ ...p, outputType: nextType }));
    } else {
      updateActiveGagePlan((p) => ({ ...p, outputType: nextType }));
    }
    setOutputTypeMenuPos(null);
  };

  const constraintStateLabel = (state: MetrologyConstraintState): string => {
    switch (state) {
      case "free":
        return t("metrology.constraintFree");
      case "restrict":
        return t("metrology.constraintRestrict");
      case "constraint":
        return t("metrology.constraintConstraint");
    }
  };

  const handleSetConstraintState = (next: MetrologyConstraintState | undefined) => {
    if (props.mode === "lab") {
      updateActiveLabPlan((p) => {
        const rest = { ...p };
        if (next) {
          rest.constraintState = next;
        } else {
          delete rest.constraintState;
        }
        return rest;
      });
    } else {
      updateActiveGagePlan((p) => {
        const rest = { ...p };
        if (next) {
          rest.constraintState = next;
        } else {
          delete rest.constraintState;
        }
        return rest;
      });
    }
    setConstraintMenuPos(null);
  };

  return (
    <section className="flex min-h-0 min-w-0 flex-col bg-surface-chrome">
      {/* Quadrant Header */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3">
        <div className="flex items-center gap-2">
          {props.mode === "lab" ? (
            <FlaskConical className="h-3.5 w-3.5 text-ink-muted" />
          ) : (
            <Wrench className="h-3.5 w-3.5 text-ink-muted" />
          )}
          <span className="text-[11px] font-semibold tracking-wider text-ink-secondary uppercase">
            {props.mode === "lab"
              ? t("metrology.labProcessTitle")
              : t("metrology.gageProcessTitle")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
            {t("metrology.planSelectedCount", {
              selected: selectedPlanCount,
              total: props.plans.length,
            })}
          </span>
          <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
            {steps.length} {t("metrology.stepsCount")}
          </span>
        </div>
      </div>

      {/* Measurement Plans Strip */}
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border-subtle bg-surface-canvas/50 px-3 py-1.5">
        {props.plans.map((plan) => {
          const isViewing = activePlan?.id === plan.id;
          const isRenaming = renamingPlanId === plan.id;
          const isOnlySelected = plan.selected && selectedPlanCount <= 1;
          return (
            <div
              key={plan.id}
              className={`group flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors ${
                isViewing
                  ? "border-blue-500/60 bg-blue-950/30 text-ink-primary"
                  : "border-border-subtle bg-surface-chrome text-ink-muted hover:border-border-control hover:text-ink-secondary"
              }`}
            >
              <button
                type="button"
                disabled={props.readOnly}
                aria-pressed={plan.selected}
                title={
                  isOnlySelected
                    ? t("metrology.planAtLeastOneSelected")
                    : t("metrology.planSelectToggle")
                }
                onClick={(e) => {
                  e.stopPropagation();
                  handleTogglePlanSelected(plan.id);
                }}
                className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  plan.selected
                    ? "border-emerald-500/70 bg-emerald-950/70 text-emerald-300"
                    : "border-border-control bg-surface-canvas text-transparent hover:border-ink-muted"
                }`}
              >
                <Check className="h-2.5 w-2.5" />
              </button>

              {isRenaming ? (
                <input
                  ref={renamePlanInputRef}
                  type="text"
                  value={renamingPlanValue}
                  onChange={(e) => setRenamingPlanValue(e.target.value)}
                  onBlur={handleCommitRenamePlan}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleCommitRenamePlan();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      handleCancelRenamePlan();
                    }
                  }}
                  className="w-20 rounded border border-border-focus bg-surface-canvas px-1 py-0 text-[11px] text-ink-primary focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectActivePlan(plan.id)}
                  onDoubleClick={() => handleStartRenamePlan(plan.id, plan.name)}
                  className="max-w-[120px] truncate px-0.5 text-left font-medium"
                  title={plan.name}
                >
                  {plan.name}
                </button>
              )}

              {!props.readOnly && !isRenaming && isViewing && (
                <button
                  type="button"
                  title={t("metrology.planRename")}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStartRenamePlan(plan.id, plan.name);
                  }}
                  className="rounded p-0.5 text-ink-subtle opacity-70 hover:bg-surface-raised hover:text-ink-primary hover:opacity-100"
                >
                  <Pencil className="h-2.5 w-2.5" />
                </button>
              )}

              {!props.readOnly && props.plans.length > 1 && !isRenaming && (
                <button
                  type="button"
                  title={t("metrology.planDelete")}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleRemovePlan(plan.id);
                  }}
                  className="rounded p-0.5 text-ink-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-rose-950/60 hover:text-rose-300"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          );
        })}

        {!props.readOnly && (
          <button
            type="button"
            onClick={handleAddPlan}
            className="flex shrink-0 items-center gap-0.5 rounded border border-dashed border-border-control px-1.5 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-border-focus hover:bg-surface-raised hover:text-ink-primary"
          >
            <Plus className="h-3 w-3" />
            <span>{t("metrology.addPlan")}</span>
          </button>
        )}
      </div>

      {/* Metadata Fields */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-border-subtle px-3 py-2.5">
        {/* Row 1: Equipment / Gage Name + Output Type */}
        <div className="grid grid-cols-2 gap-2.5">
          {props.mode === "lab" ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.equipmentName")}
              </span>
              <Input
                surface="on-chrome"
                disabled={props.readOnly}
                value={(activePlan as MetrologyLabPlan | undefined)?.equipmentName ?? ""}
                placeholder={t("metrology.equipmentPlaceholder")}
                onChange={(e) =>
                  updateActiveLabPlan((p) => ({
                    ...p,
                    equipmentName: e.target.value,
                  }))
                }
              />
            </label>
          ) : (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.gageName")}
              </span>
              <Input
                surface="on-chrome"
                disabled={props.readOnly}
                value={(activePlan as MetrologyGagePlan | undefined)?.gageName ?? ""}
                placeholder={t("metrology.gageNamePlaceholder")}
                onChange={(e) =>
                  updateActiveGagePlan((p) => ({
                    ...p,
                    gageName: e.target.value,
                  }))
                }
              />
            </label>
          )}

          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.outputTypeLabel")}
            </span>
            <button
              type="button"
              disabled={props.readOnly}
              aria-haspopup="menu"
              aria-expanded={Boolean(outputTypeMenuPos)}
              onClick={(e) => {
                e.stopPropagation();
                setConstraintMenuPos(null);
                if (outputTypeMenuPos) {
                  setOutputTypeMenuPos(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                setOutputTypeMenuPos({
                  x: rect.left,
                  y: rect.bottom + 4,
                  width: rect.width,
                });
              }}
              className="flex w-full items-center justify-between gap-1 rounded border border-border-control bg-surface-canvas px-2 py-1 text-left text-xs focus:border-border-focus focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="truncate text-ink-primary">
                {currentOutputType === "variable"
                  ? t("metrology.outputVariable")
                  : t("metrology.outputAttribute")}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            </button>
            {!props.readOnly && outputTypeMenuPos && (
              <FloatingMenu
                x={outputTypeMenuPos.x}
                y={outputTypeMenuPos.y}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-44 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
              >
                {(["variable", "attribute"] as const).map((kind) => {
                  const active = currentOutputType === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => handleSetOutputType(kind)}
                      className={`flex w-full items-center px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? "bg-blue-950/50 text-blue-300"
                          : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                      }`}
                    >
                      {kind === "variable"
                        ? t("metrology.outputVariable")
                        : t("metrology.outputAttribute")}
                    </button>
                  );
                })}
              </FloatingMenu>
            )}
          </div>
        </div>

        {/* Row 2: Fixture Name (+ Inspection Frequency for Gage) + Constraint State */}
        <div
          className={`grid gap-2.5 ${
            props.mode === "lab" ? "grid-cols-2" : "grid-cols-3"
          }`}
        >
          {props.mode === "lab" ? (
            <label className="flex min-w-0 flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.fixtureName")}
              </span>
              <Input
                surface="on-chrome"
                disabled={props.readOnly}
                value={(activePlan as MetrologyLabPlan | undefined)?.fixtureName ?? ""}
                placeholder={t("metrology.fixturePlaceholder")}
                onChange={(e) =>
                  updateActiveLabPlan((p) => ({
                    ...p,
                    fixtureName: e.target.value,
                  }))
                }
              />
            </label>
          ) : (
            <>
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.fixtureName")}
                </span>
                <Input
                  surface="on-chrome"
                  disabled={props.readOnly}
                  value={(activePlan as MetrologyGagePlan | undefined)?.fixtureName ?? ""}
                  placeholder={t("metrology.fixturePlaceholder")}
                  onChange={(e) =>
                    updateActiveGagePlan((p) => ({
                      ...p,
                      fixtureName: e.target.value,
                    }))
                  }
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] text-ink-muted">
                  {t("metrology.inspectionFrequency")}
                </span>
                <Input
                  surface="on-chrome"
                  disabled={props.readOnly}
                  value={
                    (activePlan as MetrologyGagePlan | undefined)
                      ?.inspectionFrequency ?? ""
                  }
                  placeholder={t("metrology.inspectionFrequencyPlaceholder")}
                  onChange={(e) =>
                    updateActiveGagePlan((p) => ({
                      ...p,
                      inspectionFrequency: e.target.value,
                    }))
                  }
                />
              </label>
            </>
          )}

          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] text-ink-muted">
              {t("metrology.constraintState")}
            </span>
            <button
              type="button"
              disabled={props.readOnly}
              aria-haspopup="menu"
              aria-expanded={Boolean(constraintMenuPos)}
              onClick={(e) => {
                e.stopPropagation();
                setOutputTypeMenuPos(null);
                if (constraintMenuPos) {
                  setConstraintMenuPos(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                setConstraintMenuPos({
                  x: rect.left,
                  y: rect.bottom + 4,
                  width: rect.width,
                });
              }}
              className="flex w-full items-center justify-between gap-1 rounded border border-border-control bg-surface-canvas px-2 py-1 text-left text-xs focus:border-border-focus focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span
                className={
                  activePlan?.constraintState
                    ? "truncate text-ink-primary"
                    : "truncate text-ink-disabled"
                }
              >
                {activePlan?.constraintState
                  ? constraintStateLabel(activePlan.constraintState)
                  : t("metrology.constraintStatePlaceholder")}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            </button>
            {!props.readOnly && constraintMenuPos && (
              <FloatingMenu
                x={constraintMenuPos.x}
                y={constraintMenuPos.y}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-40 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
              >
                {METROLOGY_CONSTRAINT_STATES.map((state) => {
                  const active = activePlan?.constraintState === state;
                  return (
                    <button
                      key={state}
                      type="button"
                      onClick={() => handleSetConstraintState(state)}
                      className={`flex w-full items-center px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? "bg-blue-950/50 text-blue-300"
                          : "text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                      }`}
                    >
                      {constraintStateLabel(state)}
                    </button>
                  );
                })}
                {activePlan?.constraintState && (
                  <>
                    <div className="my-1 border-t border-border-subtle" />
                    <button
                      type="button"
                      onClick={() => handleSetConstraintState(undefined)}
                      className="flex w-full items-center px-2.5 py-1.5 text-left text-xs text-ink-muted hover:bg-surface-raised hover:text-ink-primary"
                    >
                      {t("metrology.constraintStateClear")}
                    </button>
                  </>
                )}
              </FloatingMenu>
            )}
          </div>
        </div>
      </div>

      {/* Measurement Steps List */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink-muted">
          <span>{t("metrology.measurementSteps")}</span>
          <span className="font-mono text-[10px] text-ink-subtle">
            {t("metrology.mentionHint")}
          </span>
        </div>

        <div className="flex shrink-0 flex-col gap-1.5">
          {steps.map((step, index) => {
            const isEditing = editingStepId === step.id;
            const segments = parseMetrologyStepSegments(
              step.text,
              mentionCandidates,
              step.mentions,
            );
            return (
              <div
                key={step.id}
                className="group flex w-full shrink-0 items-center gap-1.5 rounded border border-border-subtle bg-surface-canvas/50 px-2 py-1"
              >
                <span
                  aria-hidden="true"
                  data-step-number={String(index + 1).padStart(2, "0")}
                  className="w-5 shrink-0 select-none font-mono text-[10px] text-ink-subtle before:content-[attr(data-step-number)]"
                />

                {isEditing ? (
                  <textarea
                    ref={stepEditInputRef}
                    autoFocus
                    rows={1}
                    value={editingStepValue}
                    onFocus={() => {
                      focusedTargetRef.current = { kind: "step", stepId: step.id };
                      props.onStepEditingChange?.(true);
                    }}
                    onPaste={(e) =>
                      handleStepPaste(e, { kind: "step", stepId: step.id })
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditingStepValue(val);
                      autoResizeTextarea(e.currentTarget);
                      syncMentionState(e.currentTarget, val, {
                        kind: "step",
                        stepId: step.id,
                      });
                    }}
                    onBlur={() => {
                      if (focusedTargetRef.current?.kind === "step") {
                        focusedTargetRef.current = null;
                        props.onStepEditingChange?.(false);
                      }
                      if (!mentionPopup && !pendingPaste) {
                        commitInlineStepEdit();
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (handleMentionKeyDown(e)) return;
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        commitInlineStepEdit();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setEditingStepId(null);
                        setEditingStepMentions([]);
                        setMentionPopup(null);
                      }
                    }}
                    className="min-h-[28px] w-full min-w-0 flex-1 resize-none overflow-hidden rounded border border-border-focus bg-surface-chrome px-1.5 py-1 text-xs leading-4 text-ink-primary outline-none"
                  />
                ) : (
                  <div
                    onClick={() => {
                      if (props.readOnly) return;
                      const sel = window.getSelection();
                      if (sel && !sel.isCollapsed && sel.toString().length > 0) {
                        return;
                      }
                      setEditingStepId(step.id);
                      setEditingStepValue(step.text);
                      setEditingStepMentions(step.mentions ?? []);
                    }}
                    className={`flex min-w-0 flex-1 flex-wrap items-center gap-1 text-xs text-ink-primary ${
                      props.readOnly ? "cursor-default" : "cursor-text"
                    }`}
                  >
                    {segments.map((seg, sIdx) => {
                      if (seg.type === "text") {
                        return (
                          <span key={sIdx} className="whitespace-pre-wrap">
                            {seg.text}
                          </span>
                        );
                      }
                      const cand = seg.candidate;
                      if (cand.group === "mtd") {
                        return (
                          <button
                            key={sIdx}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              props.onClickMtdMention?.(cand);
                            }}
                            title={`${cand.subtitle} — ${cand.label}`}
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.2 font-mono text-[11px] transition-colors ${mtdChipStyle(cand.elementKind)}`}
                          >
                            <span className="text-[9px] font-semibold opacity-75">
                              MTD
                            </span>
                            <span>{cand.token}</span>
                          </button>
                        );
                      }
                      return (
                        <button
                          key={sIdx}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            props.onClickAnnotMention?.(cand);
                          }}
                          title={`${cand.label} (${cand.subtitle})`}
                          className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.2 font-mono text-[11px] transition-colors ${annotChipStyle(cand.annotTargetKind)}`}
                        >
                          <span>{cand.token}</span>
                          <ArrowUpRight className="h-3 w-3 opacity-80" />
                        </button>
                      );
                    })}
                  </div>
                )}

                {!props.readOnly && !isEditing && (
                  <div className="flex shrink-0 select-none items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <IconButton
                      variant="ghost"
                      size="xs"
                      aria-label={t("common.edit")}
                      onClick={() => {
                        setEditingStepId(step.id);
                        setEditingStepValue(step.text);
                        setEditingStepMentions(step.mentions ?? []);
                      }}
                    >
                      <Pencil className="h-3 w-3" />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="xs"
                      aria-label={t("metrology.moveStepUp")}
                      disabled={index === 0}
                      onClick={() =>
                        updateSteps(moveMetrologyStep(steps, step.id, "up"))
                      }
                    >
                      <ArrowUp className="h-3 w-3" />
                    </IconButton>
                    <IconButton
                      variant="ghost"
                      size="xs"
                      aria-label={t("metrology.moveStepDown")}
                      disabled={index === steps.length - 1}
                      onClick={() =>
                        updateSteps(moveMetrologyStep(steps, step.id, "down"))
                      }
                    >
                      <ArrowDown className="h-3 w-3" />
                    </IconButton>
                    <IconButton
                      variant="danger"
                      size="xs"
                      aria-label={t("metrology.deleteStep")}
                      onClick={() =>
                        updateSteps(removeMetrologyStep(steps, step.id))
                      }
                    >
                      <Trash2 className="h-3 w-3" />
                    </IconButton>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Add Next Step Input */}
        {!props.readOnly && (
          <div className="mt-2 flex w-full shrink-0 items-start gap-1.5">
            <textarea
              ref={draftInputRef}
              rows={1}
              value={draftStep}
              placeholder={t("metrology.addStepPlaceholder")}
              onFocus={() => {
                focusedTargetRef.current = { kind: "draft" };
                props.onStepEditingChange?.(true);
              }}
              onBlur={() => {
                if (focusedTargetRef.current?.kind === "draft") {
                  focusedTargetRef.current = null;
                  props.onStepEditingChange?.(false);
                }
              }}
              onPaste={(e) => handleStepPaste(e, { kind: "draft" })}
              onChange={(e) => {
                const val = e.target.value;
                setDraftStep(val);
                autoResizeTextarea(e.currentTarget);
                syncMentionState(e.currentTarget, val, { kind: "draft" });
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (handleMentionKeyDown(e)) return;
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  handleAddStep();
                }
              }}
              className="min-h-[28px] w-full min-w-0 flex-1 resize-none overflow-hidden rounded border border-border-control bg-surface-canvas px-2 py-1 text-xs leading-4 text-ink-primary placeholder:text-ink-disabled focus:border-border-focus focus:outline-none"
            />
            <Button
              variant="secondary"
              size="xs"
              className="shrink-0"
              disabled={!draftStep.trim()}
              onClick={handleAddStep}
            >
              <Plus className="h-3.5 w-3.5" />
              {t("metrology.addStep")}
            </Button>
          </div>
        )}
      </div>

      {/* Portal @Mention Autocomplete Menu */}
      {mentionPopup && orderedMatches.length > 0 && (
        <FloatingMenu
          x={mentionPopup.x}
          y={mentionPopup.y}
          maxHeight={260}
          onPointerDown={(e) => e.stopPropagation()}
          className="w-72 rounded-md border border-border-control bg-surface-chrome py-1 shadow-2xl"
        >
          {mtdMatches.length > 0 && (
            <>
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                {t("metrology.mentionGroupMtd")}
              </div>
              {mtdMatches.map((cand) => {
                const idx = orderedMatches.indexOf(cand);
                const isActive = idx === mentionPopup.activeIndex;
                return (
                  <button
                    key={`mtd-${cand.elementId}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitMentionChoice(cand);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs ${
                      isActive
                        ? "bg-surface-raised text-ink-primary"
                        : "text-ink-secondary hover:bg-surface-raised"
                    }`}
                  >
                    <span
                      className={`rounded border px-1 py-0.2 font-mono text-[10px] ${mtdChipStyle(cand.elementKind)}`}
                    >
                      {cand.token}
                    </span>
                    <span className="truncate font-mono text-[10px] text-ink-subtle">
                      {cand.subtitle}
                    </span>
                  </button>
                );
              })}
            </>
          )}

          {mtdMatches.length > 0 && annotMatches.length > 0 && (
            <div className="my-1 border-t border-border-subtle" />
          )}

          {annotMatches.length > 0 && (
            <>
              <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-blue-400 uppercase">
                {t("metrology.mentionGroupAnnot")}
              </div>
              {annotMatches.map((cand) => {
                const idx = orderedMatches.indexOf(cand);
                const isActive = idx === mentionPopup.activeIndex;
                const isPointLike =
                  cand.annotTargetKind === "point" ||
                  cand.annotTargetKind === "pointGroup";
                return (
                  <button
                    key={`annot-${cand.annotTargetKind ?? "dim"}-${cand.pointGroupId ?? cand.dimensionId ?? cand.token}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitMentionChoice(cand);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs ${
                      isActive
                        ? "bg-surface-raised text-ink-primary"
                        : "text-ink-secondary hover:bg-surface-raised"
                    }`}
                  >
                    <span
                      className={`font-mono text-[11px] ${
                        isPointLike ? "text-purple-300" : "text-blue-300"
                      }`}
                    >
                      {cand.token}
                    </span>
                    <span className="truncate font-mono text-[10px] text-ink-subtle">
                      {cand.subtitle || cand.label}
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </FloatingMenu>
      )}
      {/* Multi-line Paste Confirmation Modal */}
      <Modal
        open={Boolean(pendingPaste)}
        onClose={handleCancelPendingPaste}
        title={t("metrology.multiLinePasteTitle")}
        size="sm"
      >
        {pendingPaste && (
          <div className="flex flex-col gap-3 p-4">
            <p className="text-xs leading-relaxed text-ink-secondary">
              {t("metrology.multiLinePasteDesc", {
                count: pendingPaste.lines.length,
              })}
            </p>
            <div className="flex max-h-36 flex-col gap-1 overflow-y-auto rounded border border-border-subtle bg-surface-canvas p-2 font-mono text-[11px] text-ink-secondary">
              {pendingPaste.lines.slice(0, 5).map((line, idx) => (
                <div key={idx} className="flex items-baseline gap-2 truncate">
                  <span
                    aria-hidden="true"
                    data-step-number={String(idx + 1).padStart(2, "0")}
                    className="shrink-0 select-none text-ink-subtle before:content-[attr(data-step-number)]"
                  />
                  <span className="truncate">{line}</span>
                </div>
              ))}
              {pendingPaste.lines.length > 5 && (
                <div className="text-[10px] text-ink-subtle">
                  {t("metrology.multiLinePasteMore", {
                    count: pendingPaste.lines.length - 5,
                  })}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCancelPendingPaste}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handlePasteAsSingleStep}
              >
                {t("metrology.multiLinePasteSingle")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handlePasteAsSplitSteps}
              >
                {t("metrology.multiLinePasteSplit", {
                  count: pendingPaste.lines.length,
                })}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
});
