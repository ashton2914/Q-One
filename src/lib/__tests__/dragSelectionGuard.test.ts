import { describe, expect, it, vi } from "vitest";
import {
  acquireDragSelectionGuard,
  type DragSelectionDocument,
  type DragSelectionWindow,
} from "../dragSelectionGuard";

function createMockEnv(initialUserSelect = "auto", initialWebkitUserSelect = "text") {
  const listeners = new Set<(event: Pick<Event, "preventDefault">) => void>();
  const removeAllRanges = vi.fn();

  const mockWindow: DragSelectionWindow = {
    addEventListener: vi.fn((type, listener) => {
      if (type === "selectstart") listeners.add(listener);
    }),
    removeEventListener: vi.fn((type, listener) => {
      if (type === "selectstart") listeners.delete(listener);
    }),
    getSelection: vi.fn(() => ({ removeAllRanges })),
  };

  const mockDocument: DragSelectionDocument = {
    body: {
      style: {
        userSelect: initialUserSelect,
        webkitUserSelect: initialWebkitUserSelect,
      },
    },
  };

  const dispatchSelectStart = () => {
    const preventDefault = vi.fn();
    for (const listener of listeners) {
      listener({ preventDefault });
    }
    return preventDefault;
  };

  return {
    mockWindow,
    mockDocument,
    removeAllRanges,
    dispatchSelectStart,
    listenerCount: () => listeners.size,
  };
}

describe("acquireDragSelectionGuard", () => {
  it("locks user-select styles, clears active selection, and blocks selectstart", () => {
    const {
      mockWindow,
      mockDocument,
      removeAllRanges,
      dispatchSelectStart,
      listenerCount,
    } = createMockEnv("text", "auto");

    const release = acquireDragSelectionGuard(mockWindow, mockDocument);

    expect(mockDocument.body?.style.userSelect).toBe("none");
    expect(mockDocument.body?.style.webkitUserSelect).toBe("none");
    expect(removeAllRanges).toHaveBeenCalledTimes(1);
    expect(listenerCount()).toBe(1);

    const preventDefault = dispatchSelectStart();
    expect(preventDefault).toHaveBeenCalledTimes(1);

    release();

    expect(mockDocument.body?.style.userSelect).toBe("text");
    expect(mockDocument.body?.style.webkitUserSelect).toBe("auto");
    expect(listenerCount()).toBe(0);

    const afterReleasePreventDefault = dispatchSelectStart();
    expect(afterReleasePreventDefault).not.toHaveBeenCalled();
  });

  it("is idempotent when release is called multiple times", () => {
    const { mockWindow, mockDocument } = createMockEnv("", "");

    const release = acquireDragSelectionGuard(mockWindow, mockDocument);
    release();

    // Mutate style after release to ensure a second release does not clobber it
    if (mockDocument.body) {
      mockDocument.body.style.userSelect = "all";
    }
    release();

    expect(mockDocument.body?.style.userSelect).toBe("all");
    expect(mockWindow.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it("handles missing window/document gracefully", () => {
    const release = acquireDragSelectionGuard(undefined, undefined);
    expect(() => release()).not.toThrow();
  });
});
