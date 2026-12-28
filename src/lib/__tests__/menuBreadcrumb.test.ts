import { describe, expect, it } from "vitest";
import { resolveMenuBarBreadcrumb } from "../menuBreadcrumb";

describe("resolveMenuBarBreadcrumb", () => {
  const drawing = {
    version: "A",
    filename: "housing.pdf",
  };
  const annotset = {
    name: "Annotset 2",
  };
  const metrologyDesign = {
    name: "CMM Fixture 01",
  };
  const measurementDataset = {
    name: "FAI Lot 12",
  };

  it("returns versioned drawing label and annotset review label in drawing module", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "drawing",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: "Version A",
      reviewLabel: "Annotset 2",
    });
  });

  it("falls back to filename and omits reviewLabel in drawing module when version or annotset is missing", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "drawing",
        activeDrawing: { version: "   ", filename: "housing.pdf" },
        activeAnnotset: null,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: "housing.pdf",
      reviewLabel: null,
    });

    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "drawing",
        activeDrawing: { version: "", filename: "   " },
        activeAnnotset: { name: "   " },
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });
  });

  it("returns null labels in drawing module when no active drawing", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "drawing",
        activeDrawing: null,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });
  });

  it("returns metrology design name and null reviewLabel in metrology module", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "metrology",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: { name: "  CMM Fixture 01  " },
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: "CMM Fixture 01",
      reviewLabel: null,
    });
  });

  it("returns null labels in metrology module when design is missing or name is empty", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "metrology",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: null,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });

    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "metrology",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: { name: "   " },
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });
  });

  it("returns measurement dataset name and null reviewLabel in measurement module", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "measurement",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: { name: "  FAI Lot 12  " },
      }),
    ).toEqual({
      drawingLabel: "FAI Lot 12",
      reviewLabel: null,
    });
  });

  it("returns null labels in measurement module when dataset is missing or name is empty", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "measurement",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: null,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });

    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "measurement",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: { name: "" },
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });
  });

  it("returns null labels in project module even when entities are active", () => {
    expect(
      resolveMenuBarBreadcrumb({
        activeModule: "project",
        activeDrawing: drawing,
        activeAnnotset: annotset,
        activeMetrologyDesign: metrologyDesign,
        activeMeasurementDataset: measurementDataset,
      }),
    ).toEqual({
      drawingLabel: null,
      reviewLabel: null,
    });
  });
});
