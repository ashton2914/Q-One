import { describe, expect, it } from "vitest";
import {
  isEditableElementTarget,
  resolveDimensionEnterEditId,
  resolveEditModeShortcut,
} from "../annotations";

describe("isEditableElementTarget", () => {
  it("returns true for form input tags and contentEditable elements", () => {
    expect(isEditableElementTarget("INPUT", false)).toBe(true);
    expect(isEditableElementTarget("textarea", false)).toBe(true);
    expect(isEditableElementTarget("Select", false)).toBe(true);
    expect(isEditableElementTarget("DIV", true)).toBe(true);
  });

  it("returns false for non-editable elements and missing targets", () => {
    expect(isEditableElementTarget("BODY", false)).toBe(false);
    expect(isEditableElementTarget("DIV", false)).toBe(false);
    expect(isEditableElementTarget("BUTTON", false)).toBe(false);
    expect(isEditableElementTarget(undefined, false)).toBe(false);
    expect(isEditableElementTarget(null, undefined)).toBe(false);
  });
});

describe("resolveEditModeShortcut", () => {
  it("maps keys 1-6 to annotation kinds when focus is outside inputs", () => {
    const base = {
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "BODY",
      isContentEditable: false,
    };
    expect(resolveEditModeShortcut({ ...base, key: "1" }, "note", false)).toEqual({
      type: "kind",
      kind: "linear",
    });
    expect(resolveEditModeShortcut({ ...base, key: "2" }, "linear", false)).toEqual({
      type: "kind",
      kind: "gdt",
    });
    expect(resolveEditModeShortcut({ ...base, key: "3" }, "linear", false)).toEqual({
      type: "kind",
      kind: "non_dimensional",
    });
    expect(resolveEditModeShortcut({ ...base, key: "4" }, "linear", false)).toEqual({
      type: "kind",
      kind: "note",
    });
    expect(resolveEditModeShortcut({ ...base, key: "5" }, "linear", false)).toEqual({
      type: "kind",
      kind: "point",
    });
    expect(resolveEditModeShortcut({ ...base, key: "6" }, "linear", false)).toEqual({
      type: "kind",
      kind: "datum",
    });
  });

  it("maps G to auto-recognize for non-point annotations with a marker", () => {
    const base = {
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "DIV",
      isContentEditable: false,
    };
    expect(resolveEditModeShortcut({ ...base, key: "g" }, "linear", true)).toEqual({
      type: "recognize",
    });
    expect(resolveEditModeShortcut({ ...base, key: "G" }, "gdt", true)).toEqual({
      type: "recognize",
    });
    expect(resolveEditModeShortcut({ ...base, key: "g" }, "linear", false)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, key: "g" }, "point", true)).toEqual({
      type: "recognize",
    });
    expect(resolveEditModeShortcut({ ...base, key: "g" }, "point", false)).toBeNull();
  });

  it("maps Tab to focusFirstInput when outside inputs, and ignores Tab inside inputs", () => {
    const base = {
      key: "Tab",
      shiftKey: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "BODY",
      isContentEditable: false,
    };
    expect(resolveEditModeShortcut(base, "linear", false)).toEqual({
      type: "focusFirstInput",
    });
    expect(resolveEditModeShortcut({ ...base, shiftKey: true }, "linear", false)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, targetTagName: "INPUT" }, "linear", false)).toBeNull();
  });

  it("ignores shortcuts inside form inputs, IME composition, or with modifiers", () => {
    const base = {
      key: "1",
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      isComposing: false,
      targetTagName: "BODY",
      isContentEditable: false,
    };
    expect(resolveEditModeShortcut({ ...base, targetTagName: "INPUT" }, "linear", true)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, targetTagName: "TEXTAREA", key: "g" }, "linear", true)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, isContentEditable: true }, "linear", true)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, isComposing: true }, "linear", true)).toBeNull();
    expect(resolveEditModeShortcut({ ...base, metaKey: true }, "linear", true)).toBeNull();
  });
});

describe("resolveDimensionEnterEditId", () => {
  const base = {
    key: "Enter",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    isComposing: false,
    targetTagName: "DIV",
    isContentEditable: false,
    isInsideModalOrMenu: false,
    isReadOnly: false,
    isEditing: false,
    isPlacing: false,
    isPointCapturing: false,
    isPointEntryActive: false,
    isComparing: false,
    hasOpenModal: false,
    selectedDimensionId: "dim-1",
    selectedDimensionIds: ["dim-1"],
    availableDimensionIds: ["dim-1", "dim-2"],
  };

  it("returns the selected dimension ID on plain Enter when a single valid annotation is selected", () => {
    expect(resolveDimensionEnterEditId(base)).toBe("dim-1");
    expect(
      resolveDimensionEnterEditId({
        ...base,
        targetTagName: "BODY",
        selectedDimensionIds: [],
      }),
    ).toBe("dim-1");
  });

  it("ignores Enter when multiple annotations are selected or none is selected", () => {
    expect(
      resolveDimensionEnterEditId({
        ...base,
        selectedDimensionIds: ["dim-1", "dim-2"],
      }),
    ).toBeNull();
    expect(
      resolveDimensionEnterEditId({
        ...base,
        selectedDimensionId: null,
        selectedDimensionIds: [],
      }),
    ).toBeNull();
    expect(
      resolveDimensionEnterEditId({
        ...base,
        selectedDimensionId: "dim-stale",
        selectedDimensionIds: ["dim-stale"],
      }),
    ).toBeNull();
  });

  it("ignores non-Enter keys, modifier keys, and IME composition", () => {
    expect(resolveDimensionEnterEditId({ ...base, key: "Space" })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, shiftKey: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, metaKey: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, ctrlKey: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, altKey: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, isComposing: true })).toBeNull();
  });

  it("ignores Enter when focus is on interactive form/button elements or inside dialogs/menus", () => {
    for (const tag of ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"]) {
      expect(
        resolveDimensionEnterEditId({ ...base, targetTagName: tag }),
      ).toBeNull();
    }
    expect(
      resolveDimensionEnterEditId({ ...base, isContentEditable: true }),
    ).toBeNull();
    expect(
      resolveDimensionEnterEditId({ ...base, isInsideModalOrMenu: true }),
    ).toBeNull();
  });

  it("ignores Enter in read-only or conflicting interactive modes", () => {
    expect(resolveDimensionEnterEditId({ ...base, isReadOnly: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, isEditing: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, isPlacing: true })).toBeNull();
    expect(
      resolveDimensionEnterEditId({ ...base, isPointCapturing: true }),
    ).toBeNull();
    expect(
      resolveDimensionEnterEditId({ ...base, isPointEntryActive: true }),
    ).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, isComparing: true })).toBeNull();
    expect(resolveDimensionEnterEditId({ ...base, hasOpenModal: true })).toBeNull();
  });
});
