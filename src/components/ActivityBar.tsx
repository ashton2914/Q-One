import { useEffect, useState } from "react";
import {
  DraftingCompass,
  ExternalLink,
  FileText,
  Minimize2,
  Network,
  Ruler,
  Table2,
} from "lucide-react";
import type { ActiveModule } from "../types/project";
import { useI18n } from "../contexts/I18nContext";
import {
  isDetachableModule,
  type DetachableModule,
} from "../lib/detachedModules";
import { FloatingMenu } from "./ui";

export interface ActivityBarProps {
  activeModule: ActiveModule;
  onSelectModule: (module: ActiveModule) => void;
  hasActiveDrawing: boolean;
  hasAnnotations?: boolean;
  hasMetrology?: boolean;
  hasMeasurements?: boolean;
  detachedModules?: ReadonlySet<DetachableModule>;
  canDetachModules?: boolean;
  detachDisabledReason?: string;
  onOpenInSeparateWindow?: (module: DetachableModule) => void;
  onFocusSeparateWindow?: (module: DetachableModule) => void;
  onDockBackToMain?: (module: DetachableModule) => void;
}

export function ActivityBar({
  activeModule,
  onSelectModule,
  hasActiveDrawing,
  hasAnnotations = false,
  hasMetrology = false,
  hasMeasurements = false,
  detachedModules,
  canDetachModules = false,
  detachDisabledReason,
  onOpenInSeparateWindow,
  onFocusSeparateWindow,
  onDockBackToMain,
}: ActivityBarProps) {
  const { t } = useI18n();
  const [contextMenu, setContextMenu] = useState<{
    module: DetachableModule;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-floating-menu="true"]')) return;
      setContextMenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContextMenu(null);
      }
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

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

  const isMenuModuleDetached = contextMenu
    ? Boolean(detachedModules?.has(contextMenu.module))
    : false;

  return (
    <nav
      aria-label={t("activity.modules")}
      className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-neutral-800 bg-neutral-950 py-2 select-none"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = activeModule === item.id;
        const isDetached =
          isDetachableModule(item.id) && Boolean(detachedModules?.has(item.id));
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelectModule(item.id)}
            onContextMenu={(e) => {
              if (!isDetachableModule(item.id)) return;
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({
                module: item.id,
                x: e.clientX,
                y: e.clientY,
              });
            }}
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
            {isDetached ? (
              <ExternalLink className="absolute right-1 top-1 h-2.5 w-2.5 text-accent-blue" />
            ) : (
              item.indicator &&
              !isActive && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )
            )}
          </button>
        );
      })}

      {contextMenu && (
        <FloatingMenu
          x={contextMenu.x}
          y={contextMenu.y}
          role="menu"
          className="min-w-[200px] rounded-md border border-border-default bg-surface-chrome py-1 text-xs text-ink-primary shadow-2xl"
        >
          {isMenuModuleDetached ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const mod = contextMenu.module;
                  setContextMenu(null);
                  onFocusSeparateWindow?.(mod);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5 text-accent-blue" />
                {t("activity.focusSeparateWindow")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const mod = contextMenu.module;
                  setContextMenu(null);
                  onDockBackToMain?.(mod);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white"
              >
                <Minimize2 className="h-3.5 w-3.5 text-ink-secondary" />
                {t("activity.dockBackToMain")}
              </button>
            </>
          ) : (
            <button
              type="button"
              role="menuitem"
              disabled={!canDetachModules}
              title={!canDetachModules ? detachDisabledReason : undefined}
              onClick={() => {
                if (!canDetachModules) return;
                const mod = contextMenu.module;
                setContextMenu(null);
                onOpenInSeparateWindow?.(mod);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-hover hover:text-white disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent"
            >
              <ExternalLink className="h-3.5 w-3.5 text-ink-secondary" />
              {t("activity.openInSeparateWindow")}
            </button>
          )}
        </FloatingMenu>
      )}
    </nav>
  );
}
