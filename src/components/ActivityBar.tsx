import { DraftingCompass, FileText, Network, Ruler, Table2 } from "lucide-react";
import type { ActiveModule } from "../types/project";
import { useI18n } from "../contexts/I18nContext";

export interface ActivityBarProps {
  activeModule: ActiveModule;
  onSelectModule: (module: ActiveModule) => void;
  hasActiveDrawing: boolean;
  hasAnnotations?: boolean;
  hasMetrology?: boolean;
  hasMeasurements?: boolean;
}

export function ActivityBar({
  activeModule,
  onSelectModule,
  hasActiveDrawing,
  hasAnnotations = false,
  hasMetrology = false,
  hasMeasurements = false,
}: ActivityBarProps) {
  const { t } = useI18n();
  const items: Array<{
    id: ActiveModule;
    label: string;
    shortLabel?: string;
    icon: typeof Network;
    indicator?: boolean;
  }> = [
    { id: "project", label: t("activity.project"), icon: Network },
    {
      id: "drawing",
      label: t("activity.drawing"),
      icon: FileText,
      indicator: hasActiveDrawing,
    },
    {
      id: "annotations",
      label: t("activity.annotations"),
      shortLabel: t("activity.annotationsShort"),
      icon: Table2,
      indicator: hasAnnotations,
    },
    {
      id: "metrology",
      label: t("activity.metrology"),
      shortLabel: t("activity.metrologyShort"),
      icon: DraftingCompass,
      indicator: hasMetrology,
    },
    {
      id: "measurement",
      label: t("activity.measurement"),
      shortLabel: t("activity.measurementShort"),
      icon: Ruler,
      indicator: hasMeasurements,
    },
  ];

  return (
    <nav
      aria-label={t("activity.modules")}
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-neutral-800 bg-neutral-950 py-2 select-none"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeModule === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelectModule(item.id)}
            className={`group relative flex h-10 w-10 flex-col items-center justify-center rounded-md transition-colors ${
              isActive
                ? "bg-neutral-800 text-white"
                : "text-neutral-500 hover:bg-neutral-900 hover:text-neutral-200"
            }`}
          >
            {isActive && (
              <span className="absolute -left-1 top-2 bottom-2 w-0.5 rounded-r bg-blue-500" />
            )}
            <Icon className="h-4 w-4" />
            <span className="mt-0.5 text-[9px] font-medium leading-none">
              {item.shortLabel ?? item.label}
            </span>
            {item.indicator && !isActive && (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        );
      })}
    </nav>
  );
}
