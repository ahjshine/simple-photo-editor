import { useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { FilterDetails } from './FilterStrip';
import { CropTab } from './CropTab';
import { TextTab } from './TextTab';
import { useEditorStore } from '../store/useEditorStore';
import { AdjustmentSlider } from './AdjustmentSlider';
import { DEFAULT_ADJUST, type AdjustKey } from '../types/editor';
import { getPresetById } from '../data/presets';

const LIGHT_SLIDERS: Array<{ key: AdjustKey; label: string }> = [
  { key: 'exposure', label: 'Exposure' },
  { key: 'brightness', label: 'Brightness' },
  { key: 'contrast', label: 'Contrast' },
  { key: 'highlights', label: 'Highlights' },
  { key: 'shadows', label: 'Shadows' },
  { key: 'whites', label: 'Whites' },
  { key: 'blacks', label: 'Blacks' },
];

const COLOR_SLIDERS: Array<{ key: AdjustKey; label: string }> = [
  { key: 'saturation', label: 'Saturation' },
  { key: 'vibrance', label: 'Vibrance' },
  { key: 'warmth', label: 'Warmth' },
  { key: 'tint', label: 'Tint' },
];

const DETAIL_SLIDERS: Array<{ key: AdjustKey; label: string }> = [
  { key: 'sharpness', label: 'Sharpness' },
  { key: 'vignette', label: 'Vignette' },
];

const groups = ['Light', 'Color', 'Detail', 'Effects', 'Lens blur'];
export function RightPanel() {
  const [group, setGroup] = useState('Light');

  function autoTone() {
    const { previewSource: src, editState, commitState } = useEditorStore.getState();
    if (!src) return;
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(src, 0, 0, 128, 128);
    const data = ctx.getImageData(0, 0, 128, 128).data;
    const pixels: number[] = [];
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3]) pixels.push(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722);
    if (!pixels.length) return;
    pixels.sort((a, b) => a - b);
    const percentile = (n: number) => pixels[Math.floor(n * pixels.length)];
    const clamp100 = (n: number) => Math.max(-100, Math.min(100, Math.round(n)));
    const exposure = Math.max(-40, Math.min(40, Math.round((115 - percentile(0.5)) * 0.45)));
    const contrast = clamp100((210 - percentile(0.98) + percentile(0.02)) * 0.15);
    commitState(
      {
        ...editState,
        adjust: {
          ...editState.adjust,
          exposure,
          contrast,
          shadows: clamp100((38 - percentile(0.08)) * 0.26),
          highlights: clamp100((210 - percentile(0.92)) * 0.35),
        },
      },
      'Auto light',
    );
  }
  const meta = useEditorStore((s) => s.meta);
  const activeTool = useEditorStore((s) => s.activeTool);
  const editState = useEditorStore((s) => s.editState);
  const cropDraft = useEditorStore((s) => s.cropDraft);
  const mobileSheetOpen = useEditorStore((s) => s.mobileSheetOpen);
  const setMobileSheetOpen = useEditorStore((s) => s.setMobileSheetOpen);

  const previewAdjust = useEditorStore((s) => s.previewAdjust);
  const commitAdjust = useEditorStore((s) => s.commitAdjust);
  const resetAdjust = useEditorStore((s) => s.resetAdjust);

  const previewFilterIntensity = useEditorStore((s) => s.previewFilterIntensity);
  const commitFilterIntensity = useEditorStore((s) => s.commitFilterIntensity);
  const resetFilters = useEditorStore((s) => s.resetFilters);
  const setCatalogueOpen = useEditorStore((s) => s.setCatalogueOpen);

  const resetCrop = useEditorStore((s) => s.resetCrop);
  const resetTexts = useEditorStore((s) => s.resetTexts);

  const toolTitle =
    activeTool === 'crop'
      ? 'Crop'
      : activeTool === 'adjust'
        ? 'Adjust'
        : activeTool === 'filters'
          ? 'Filters'
          : 'Text';

  const canReset = (() => {
    if (!meta) return false;
    if (activeTool === 'crop') {
      const c = cropDraft ?? editState;
      return c.crop !== null || c.rotation !== 0 || c.straighten !== 0 || c.flip.x || c.flip.y;
    }
    if (activeTool === 'adjust') {
      return Object.keys(DEFAULT_ADJUST).some((k) => editState.adjust[k as AdjustKey] !== 0);
    }
    if (activeTool === 'filters') return editState.filter !== null;
    return editState.texts.length > 0;
  })();

  const handleReset = () => {
    if (activeTool === 'crop') resetCrop();
    else if (activeTool === 'adjust') resetAdjust();
    else if (activeTool === 'filters') resetFilters();
    else resetTexts();
  };

  const activePreset = getPresetById(editState.filter?.id);

  return (
    <>
      <div
        className={`mobile-sheet-backdrop${mobileSheetOpen ? ' visible' : ''}`}
        onClick={() => setMobileSheetOpen(false)}
        aria-hidden="true"
      />
      <aside
        className={`panel right-panel${mobileSheetOpen ? ' sheet-open' : ''}`}
        aria-label={`${toolTitle} inspector`}
      >
        <div className="inspector-header">
          <h2 className="inspector-title">{toolTitle}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {activeTool === 'filters' && (
              <button
                className="tb-btn"
                title="Full catalogue"
                onClick={() => setCatalogueOpen(true)}
              >
                <BookOpen />
              </button>
            )}
            <button type="button" className="btn-ghost" disabled={!canReset} onClick={handleReset}>
              Reset
            </button>
            <button
              type="button"
              className="btn-ghost mobile-sheet-close"
              aria-label="Close panel"
              onClick={() => setMobileSheetOpen(false)}
            >
              <X size={16} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="inspector-scroll">
          {!meta ? (
            activeTool === 'filters' ? (
              <div className="inspector-section">
                <p className="inspector-hint">Open a photo to preview all 209 filters on it.</p>
                <button className="btn-secondary" onClick={() => setCatalogueOpen(true)}>
                  Browse catalogue
                </button>
                <p className="inspector-hint">
                  111 captured recipes and 98 interpretations from the @ayitsphotography catalogue.
                </p>
              </div>
            ) : (
              <p className="inspector-hint">
                Open a photo to start editing with {toolTitle.toLowerCase()}.
              </p>
            )
          ) : activeTool === 'adjust' ? (
            <>
              <div className="auto-actions">
                <button className="btn-secondary" onClick={autoTone}>
                  Auto light
                </button>
                <button
                  className="btn-secondary"
                  aria-pressed={editState.adjust.saturation === -100}
                  onClick={() => {
                    previewAdjust('saturation', editState.adjust.saturation === -100 ? 0 : -100);
                    commitAdjust('Black and white');
                  }}
                >
                  B&W
                </button>
              </div>
              <select
                className="mobile-group filter-select"
                aria-label="Adjustment group"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                {groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <div className="inspector-section" data-hidden={group !== 'Light'}>
                <h3 className="section-label">Light</h3>
                {LIGHT_SLIDERS.map(({ key, label }) => (
                  <AdjustmentSlider
                    key={key}
                    id={`adj-${key}`}
                    label={label}
                    value={editState.adjust[key]}
                    onChange={(v) => previewAdjust(key, v)}
                    onCommit={() => commitAdjust(label)}
                    onReset={() => {
                      previewAdjust(key, 0);
                      commitAdjust(`Reset ${label.toLowerCase()}`);
                    }}
                  />
                ))}
              </div>

              <div className="inspector-section" data-hidden={group !== 'Color'}>
                <h3 className="section-label">Color</h3>
                {COLOR_SLIDERS.map(({ key, label }) => (
                  <AdjustmentSlider
                    key={key}
                    id={`adj-${key}`}
                    label={label}
                    value={editState.adjust[key]}
                    onChange={(v) => previewAdjust(key, v)}
                    onCommit={() => commitAdjust(label)}
                    onReset={() => {
                      previewAdjust(key, 0);
                      commitAdjust(`Reset ${label.toLowerCase()}`);
                    }}
                  />
                ))}
              </div>

              <div className="inspector-section" data-hidden={group !== 'Detail'}>
                <h3 className="section-label">Detail</h3>
                {DETAIL_SLIDERS.map(({ key, label }) => (
                  <AdjustmentSlider
                    key={key}
                    id={`adj-${key}`}
                    label={label}
                    min={0}
                    max={100}
                    value={editState.adjust[key]}
                    onChange={(v) => previewAdjust(key, v)}
                    onCommit={() => commitAdjust(label)}
                    onReset={() => {
                      previewAdjust(key, 0);
                      commitAdjust(`Reset ${label.toLowerCase()}`);
                    }}
                  />
                ))}
              </div>

              {['Effects', 'Lens blur'].map((name) => (
                <div className="inspector-section" key={name} data-hidden={group !== name}>
                  <h3 className="section-label">{name}</h3>
                  {name === 'Lens blur' && (
                    <label className="aperture">
                      Aperture
                      <select
                        className="filter-select"
                        value={editState.adjust.aperture}
                        onChange={(e) => {
                          previewAdjust('aperture', Number(e.target.value));
                          commitAdjust('Aperture');
                        }}
                      >
                        {['Circle', 'Bubble', 'Five blades', 'Ring', 'Oval', 'Cat eye'].map(
                          (v, i) => (
                            <option value={i} key={v}>
                              {v}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  )}
                  {Object.entries(
                    name === 'Effects'
                      ? { texture: 'Texture', clarity: 'Clarity', dehaze: 'Dehaze', grain: 'Grain' }
                      : {
                          blur: 'Blur',
                          focusX: 'Focus X',
                          focusY: 'Focus Y',
                          focusSize: 'Focus size',
                        },
                  ).map(([id, label]) => {
                    const key = id as AdjustKey;
                    return (
                      <AdjustmentSlider
                        key={key}
                        id={'adj-' + key}
                        label={label}
                        min={['grain', 'blur'].includes(id) ? 0 : -100}
                        value={editState.adjust[key]}
                        onChange={(v) => previewAdjust(key, v)}
                        onCommit={() => commitAdjust(label)}
                      />
                    );
                  })}
                  {name === 'Lens blur' && (
                    <p className="inspector-hint">
                      Increase blur, then position the circular focus area.
                    </p>
                  )}
                </div>
              ))}
              <p className="inspector-hint">
                Double-click a label to reset. Hold \ to compare with the original.
              </p>
            </>
          ) : activeTool === 'crop' ? (
            <CropTab />
          ) : activeTool === 'filters' ? (
            <>
              <FilterDetails />
              {!activePreset && (
                <p className="inspector-hint">
                  Choose a filter below the photo to adjust its intensity.
                </p>
              )}
              {activePreset && (
                <div className="strength inspector-section">
                  <AdjustmentSlider
                    id="filter-intensity"
                    label="Intensity"
                    min={0}
                    max={100}
                    defaultValue={100}
                    unit="%"
                    disabled={!activePreset}
                    value={activePreset ? (editState.filter?.intensity ?? 100) : 0}
                    onChange={(v) => previewFilterIntensity(v)}
                    onCommit={() => commitFilterIntensity()}
                    onReset={() => {
                      previewFilterIntensity(100);
                      commitFilterIntensity();
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <TextTab />
          )}
        </div>
      </aside>
    </>
  );
}
