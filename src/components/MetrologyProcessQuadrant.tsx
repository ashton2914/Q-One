import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FlaskConical,
  Plus,
  Trash2,
  Wrench,
} from "lucide-react";
import type {
  MetrologyGageSpec,
  MetrologyLabSpec,
  MetrologyStep,
} from "../types/project";
import {
  GAGE_TYPE_PRESETS,
  addMetrologyStep,
  moveMetrologyStep,
  removeMetrologyStep,
  updateMetrologyStep,
} from "../lib/metrology";
import { useI18n } from "../contexts/I18nContext";
import { Button, FloatingMenu, IconButton, Input } from "./ui";

export type MetrologyProcessQuadrantProps =
  | {
      mode: "lab";
      value: MetrologyLabSpec;
      onChange: (next: MetrologyLabSpec) => void;
    }
  | {
      mode: "gage";
      value: MetrologyGageSpec;
      onChange: (next: MetrologyGageSpec) => void;
    };

export function MetrologyProcessQuadrant(props: MetrologyProcessQuadrantProps) {
  const { t } = useI18n();
  const [draftStep, setDraftStep] = useState("");
  const draftInputRef = useRef<HTMLInputElement>(null);
  const [presetMenuPos, setPresetMenuPos] = useState<{
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!presetMenuPos) return;
    const onPointerDown = () => setPresetMenuPos(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPresetMenuPos(null);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [presetMenuPos]);

  const steps: readonly MetrologyStep[] = props.value.steps;

  const updateSteps = (nextSteps: MetrologyStep[]) => {
    if (props.mode === "lab") {
      props.onChange({ ...props.value, steps: nextSteps });
    } else {
      props.onChange({ ...props.value, steps: nextSteps });
    }
  };

  const handleAddStep = () => {
    if (!draftStep.trim()) return;
    updateSteps(addMetrologyStep(steps, draftStep));
    setDraftStep("");
    draftInputRef.current?.focus();
  };

  return (
    <section className="flex min-h-0 flex-col bg-surface-chrome">
      {/* Quadrant Header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-border-subtle px-3">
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
        <span className="rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
          {steps.length} {t("metrology.stepsCount")}
        </span>
      </div>

      {/* Metadata Fields */}
      <div className="grid shrink-0 grid-cols-2 gap-2.5 border-b border-border-subtle px-3 py-2.5">
        {props.mode === "lab" ? (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.equipmentName")}
              </span>
              <Input
                surface="on-chrome"
                value={props.value.equipmentName}
                placeholder={t("metrology.equipmentPlaceholder")}
                onChange={(e) =>
                  props.onChange({
                    ...props.value,
                    equipmentName: e.target.value,
                  })
                }
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.fixtureName")}
              </span>
              <Input
                surface="on-chrome"
                value={props.value.fixtureName}
                placeholder={t("metrology.fixturePlaceholder")}
                onChange={(e) =>
                  props.onChange({
                    ...props.value,
                    fixtureName: e.target.value,
                  })
                }
              />
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.gageName")}
              </span>
              <Input
                surface="on-chrome"
                value={props.value.gageName}
                placeholder={t("metrology.gageNamePlaceholder")}
                onChange={(e) =>
                  props.onChange({
                    ...props.value,
                    gageName: e.target.value,
                  })
                }
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-ink-muted">
                {t("metrology.gageType")}
              </span>
              <div className="flex items-center gap-1">
                <Input
                  surface="on-chrome"
                  value={props.value.gageType}
                  placeholder={t("metrology.gageTypePlaceholder")}
                  onChange={(e) =>
                    props.onChange({
                      ...props.value,
                      gageType: e.target.value,
                    })
                  }
                />
                <IconButton
                  variant="subtle"
                  size="sm"
                  aria-label={t("metrology.gageTypePresets")}
                  title={t("metrology.gageTypePresets")}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (presetMenuPos) {
                      setPresetMenuPos(null);
                      return;
                    }
                    const rect = e.currentTarget.getBoundingClientRect();
                    setPresetMenuPos({ x: rect.left, y: rect.bottom + 4 });
                  }}
                  className="shrink-0 border border-border-control"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </IconButton>
                {presetMenuPos && (
                  <FloatingMenu
                    x={presetMenuPos.x}
                    y={presetMenuPos.y}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="w-44 py-1"
                  >
                    {GAGE_TYPE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          props.onChange({ ...props.value, gageType: preset });
                          setPresetMenuPos(null);
                        }}
                        className="flex w-full items-center px-2.5 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-raised hover:text-ink-primary"
                      >
                        {preset}
                      </button>
                    ))}
                  </FloatingMenu>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Measurement Steps List */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2">
        <div className="mb-1.5 text-[11px] text-ink-muted">
          {t("metrology.measurementSteps")}
        </div>
        <div className="flex flex-col gap-1.5">
          {steps.map((step, index) => (
            <div
              key={step.id}
              className="group flex items-center gap-1.5 rounded border border-border-subtle bg-surface-canvas/50 px-2 py-1"
            >
              <span className="w-5 shrink-0 font-mono text-[10px] text-ink-subtle">
                {String(index + 1).padStart(2, "0")}
              </span>
              <input
                type="text"
                value={step.text}
                onChange={(e) =>
                  updateSteps(updateMetrologyStep(steps, step.id, e.target.value))
                }
                className="min-w-0 flex-1 bg-transparent text-xs text-ink-primary outline-none placeholder:text-ink-disabled"
              />
              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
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
            </div>
          ))}
        </div>

        {/* Add Next Step Input */}
        <div className="mt-2 flex items-center gap-1.5">
          <Input
            ref={draftInputRef}
            surface="on-chrome"
            value={draftStep}
            placeholder={t("metrology.addStepPlaceholder")}
            onChange={(e) => setDraftStep(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddStep();
              }
            }}
          />
          <Button
            variant="secondary"
            size="xs"
            disabled={!draftStep.trim()}
            onClick={handleAddStep}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("metrology.addStep")}
          </Button>
        </div>
      </div>
    </section>
  );
}
