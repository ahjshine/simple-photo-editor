import { create } from 'zustand';

export type CropOverlay = 'thirds' | 'grid' | 'golden' | 'diagonal' | 'none';
export type ViewCompareMode = 'none' | 'split' | 'side';

type UiExtras = {
  cropOverlay: CropOverlay;
  visualizeSpots: boolean;
  wbPickerActive: boolean;
  sideBySide: boolean;
  commandOpen: boolean;
  brushFlow: number;
  brushDensity: number;
  brushErase: boolean;
  presetAmount: number;
  setCropOverlay: (v: CropOverlay) => void;
  setVisualizeSpots: (v: boolean) => void;
  setWbPickerActive: (v: boolean) => void;
  setSideBySide: (v: boolean) => void;
  setCommandOpen: (v: boolean) => void;
  setBrushFlow: (v: number) => void;
  setBrushDensity: (v: number) => void;
  setBrushErase: (v: boolean) => void;
  setPresetAmount: (v: number) => void;
};

export const useUiExtras = create<UiExtras>((set) => ({
  cropOverlay: 'thirds',
  visualizeSpots: false,
  wbPickerActive: false,
  sideBySide: false,
  commandOpen: false,
  brushFlow: 100,
  brushDensity: 100,
  brushErase: false,
  presetAmount: 100,
  setCropOverlay: (cropOverlay) => set({ cropOverlay }),
  setVisualizeSpots: (visualizeSpots) => set({ visualizeSpots }),
  setWbPickerActive: (wbPickerActive) => set({ wbPickerActive }),
  setSideBySide: (sideBySide) => set({ sideBySide }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setBrushFlow: (brushFlow) => set({ brushFlow }),
  setBrushDensity: (brushDensity) => set({ brushDensity }),
  setBrushErase: (brushErase) => set({ brushErase }),
  setPresetAmount: (presetAmount) => set({ presetAmount }),
}));
