export type ToolId =
  | 'tone'
  | 'color'
  | 'detail'
  | 'optics'
  | 'mask'
  | 'repair'
  | 'versions'
  | 'crop'
  | 'adjust'
  | 'filters'
  | 'text';

export type AdjustKey =
  | 'exposure'
  | 'brightness'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'saturation'
  | 'warmth'
  | 'tint'
  | 'sharpness'
  | 'whites'
  | 'blacks'
  | 'vibrance'
  | 'texture'
  | 'clarity'
  | 'dehaze'
  | 'grain'
  | 'blur'
  | 'aperture'
  | 'focusX'
  | 'focusY'
  | 'focusSize'
  | 'vignette';

export type AdjustValues = Record<AdjustKey, number>;

export type CropRect = {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
};

export type TextAlign = 'left' | 'center' | 'right';

export type TextFont = 'Inter' | 'Georgia' | 'Courier New' | 'Impact' | 'system-ui';

export type TextItem = {
  id: string;
  text: string;
  x: number; // 0..1 normalized in final cropped image
  y: number; // 0..1 normalized in final cropped image
  font: TextFont;
  size: number; // % of image height (2..25), default 6
  color: string;
  align: TextAlign;
  opacity: number; // 0..100
};

export type FilterState = {
  id: string;
  intensity: number; // 0..100
};

export type EditState = {
  develop: Record<string, unknown>;
  crop: CropRect | null;
  rotation: 0 | 90 | 180 | 270;
  straighten: number; // -45..45 degrees
  flip: { x: boolean; y: boolean };
  adjust: AdjustValues;
  filter: FilterState | null;
  texts: TextItem[];
};

export type PresetValues = {
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  whites?: number;
  blacks?: number;
  temp?: number;
  tint?: number;
  vibrance?: number;
  saturation?: number;
  texture?: number;
  clarity?: number;
  dehaze?: number;
  grain?: number;
  vignette?: number;
};

export type HslChannel =
  'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta';

export type HslAdjust = {
  h: number;
  s: number;
  l: number;
};

export type PresetCategory =
  'warm' | 'cool' | 'film' | 'vivid' | 'moody' | 'cinematic' | 'reference';

export type Preset = {
  id: string;
  number: number;
  name: string;
  date: string;
  views: number;
  reelUrl: string;
  tier: 1;
  runnable: boolean;
  category: PresetCategory;
  values: PresetValues | null;
  hsl: Partial<Record<HslChannel, HslAdjust>> | null;
  curve: { liftedBlacks: boolean; sCurve: boolean } | null;
  panels: string[];
  notes: string[];
  rawSettings: string;
};

export type Tier2Demo = {
  date: string;
  caption: string;
  reelUrl: string;
};

export type PhotoMeta = {
  sample?: boolean;
  libraryId?: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  hasTransparency: boolean;
  sizeBytes: number;
};

export const DEFAULT_ADJUST: AdjustValues = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  warmth: 0,
  tint: 0,
  sharpness: 0,
  whites: 0,
  blacks: 0,
  vibrance: 0,
  texture: 0,
  clarity: 0,
  dehaze: 0,
  grain: 0,
  blur: 0,
  aperture: 0,
  focusX: 0,
  focusY: 0,
  focusSize: 0,
  vignette: 0,
};

export function createDefaultEditState(): EditState {
  return {
    develop: {},
    crop: null,
    rotation: 0,
    straighten: 0,
    flip: { x: false, y: false },
    adjust: { ...DEFAULT_ADJUST },
    filter: null,
    texts: [],
  };
}

export function cloneEditState(state: EditState): EditState {
  return {
    develop: structuredClone(state.develop ?? {}),
    crop: state.crop ? { ...state.crop } : null,
    rotation: state.rotation,
    straighten: state.straighten,
    flip: { ...state.flip },
    adjust: { ...DEFAULT_ADJUST, ...state.adjust },
    filter: state.filter ? { ...state.filter } : null,
    texts: state.texts.map((t) => ({ ...t })),
  };
}

export function editStatesEqual(a: EditState, b: EditState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function isEditStateDirty(state: EditState): boolean {
  return !editStatesEqual(state, createDefaultEditState());
}
