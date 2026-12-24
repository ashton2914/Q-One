export interface DragSelectionWindow {
  addEventListener: (
    type: "selectstart",
    listener: (event: Pick<Event, "preventDefault">) => void,
  ) => void;
  removeEventListener: (
    type: "selectstart",
    listener: (event: Pick<Event, "preventDefault">) => void,
  ) => void;
  getSelection?: () => Pick<Selection, "removeAllRanges"> | null;
}

export interface DragSelectionDocument {
  body?: {
    style: {
      userSelect: string;
      webkitUserSelect?: string;
    };
  } | null;
}

/**
 * Temporarily suppresses native browser/WebView text selection during
 * pointer-based drag-and-drop interactions and restores prior state on release.
 */
export function acquireDragSelectionGuard(
  targetWindow: DragSelectionWindow | undefined = typeof window !== "undefined"
    ? (window as unknown as DragSelectionWindow)
    : undefined,
  targetDocument: DragSelectionDocument | undefined = typeof document !== "undefined"
    ? (document as unknown as DragSelectionDocument)
    : undefined,
): () => void {
  const style = targetDocument?.body?.style;
  const prevUserSelect = style?.userSelect ?? "";
  const prevWebkitUserSelect = style?.webkitUserSelect ?? "";

  if (style) {
    style.userSelect = "none";
    style.webkitUserSelect = "none";
  }

  targetWindow?.getSelection?.()?.removeAllRanges();

  const onSelectStart = (event: Pick<Event, "preventDefault">) => {
    event.preventDefault();
  };

  targetWindow?.addEventListener("selectstart", onSelectStart);

  let released = false;
  return () => {
    if (released) return;
    released = true;

    targetWindow?.removeEventListener("selectstart", onSelectStart);
    if (style) {
      style.userSelect = prevUserSelect;
      style.webkitUserSelect = prevWebkitUserSelect;
    }
  };
}
