import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import {
  DEFAULT_PDF_DISPLAY_SETTINGS,
  type PdfDisplaySettings,
} from "../lib/pdfDisplay";

export type PdfDisplaySettingsUpdater =
  | Partial<PdfDisplaySettings>
  | ((prev: PdfDisplaySettings) => PdfDisplaySettings);

export interface PdfDisplayContextValue {
  displaySettings: PdfDisplaySettings;
  updateDisplaySettings: (updater: PdfDisplaySettingsUpdater) => void;
  resetDisplaySettings: () => void;
}

const PdfDisplayContext = createContext<PdfDisplayContextValue>({
  displaySettings: DEFAULT_PDF_DISPLAY_SETTINGS,
  updateDisplaySettings: () => {},
  resetDisplaySettings: () => {},
});

export interface PdfDisplayProviderProps {
  displaySettings: PdfDisplaySettings;
  onUpdateDisplaySettings: (updater: PdfDisplaySettingsUpdater) => void;
  children: ReactNode;
}

export function PdfDisplayProvider({
  displaySettings,
  onUpdateDisplaySettings,
  children,
}: PdfDisplayProviderProps) {
  const updateDisplaySettings = useCallback(
    (updater: PdfDisplaySettingsUpdater) => {
      onUpdateDisplaySettings(updater);
    },
    [onUpdateDisplaySettings],
  );

  const resetDisplaySettings = useCallback(() => {
    onUpdateDisplaySettings({ ...DEFAULT_PDF_DISPLAY_SETTINGS });
  }, [onUpdateDisplaySettings]);

  const value = useMemo<PdfDisplayContextValue>(
    () => ({
      displaySettings,
      updateDisplaySettings,
      resetDisplaySettings,
    }),
    [displaySettings, updateDisplaySettings, resetDisplaySettings],
  );

  return (
    <PdfDisplayContext.Provider value={value}>
      {children}
    </PdfDisplayContext.Provider>
  );
}

export function usePdfDisplay(): PdfDisplayContextValue {
  return useContext(PdfDisplayContext);
}
