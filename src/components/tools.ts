import type { ToolId } from '../types/editor';
import {
  Spline,
  Palette,
  Aperture,
  ScanLine,
  ScanEye,
  Bandage,
  Layers,
  Crop,
  SlidersHorizontal,
  Blend,
  Type,
} from 'lucide-react';

export const TOOLS: Array<{ id: ToolId; label: string; icon: typeof Crop; shortcut: string }> = [
  { id: 'crop', label: 'Crop', icon: Crop, shortcut: 'C' },
  { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal, shortcut: 'A' },
  { id: 'tone', label: 'Tone', icon: Spline, shortcut: 'Q' },
  { id: 'color', label: 'Color', icon: Palette, shortcut: 'H' },
  { id: 'detail', label: 'Detail', icon: Aperture, shortcut: 'D' },
  { id: 'optics', label: 'Optics', icon: ScanLine, shortcut: 'O' },
  { id: 'mask', label: 'Masks', icon: ScanEye, shortcut: 'M' },
  { id: 'repair', label: 'Retouch', icon: Bandage, shortcut: 'R' },
  { id: 'filters', label: 'Filters', icon: Blend, shortcut: 'F' },
  { id: 'text', label: 'Text', icon: Type, shortcut: 'T' },
  { id: 'versions', label: 'Versions', icon: Layers, shortcut: 'V' },
];
