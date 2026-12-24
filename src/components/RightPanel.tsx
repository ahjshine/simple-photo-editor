import { useState } from 'react';
import {
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Plus,
  Trash2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  BookOpen,
  X,
} from 'lucide-react';
import { FilterDetails } from './FilterStrip';
import { useEditorStore } from '../store/useEditorStore';
import { useUiExtras, type CropOverlay } from '../store/useUiExtras';
import { detectAutoStraightenAngle } from '../engine/enhance';
import { AdjustmentSlider } from './AdjustmentSlider';
import { DEFAULT_ADJUST, type AdjustKey, type TextAlign, type TextFont } from '../types/editor';
import { fitAspectCrop, getRotatedSize } from '../engine/geometry';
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

const TEXT_SWATCHES = ['#FFFFFF', '#0B0B0F', '#F5D08A', '#2563EB', '#EF4444', '#10B981'];
const TEXT_FONTS: Array<{ id: TextFont; label: string }> = [
  { id: 'Inter', label: 'Inter' },
  { id: 'Georgia', label: 'Georgia' },
  { id: 'Courier New', label: 'Courier New' },
  { id: 'Impact', label: 'Impact' },
  { id: 'system-ui', label: 'System UI' },
];

const RATIOS: Array<{
  id: 'free' | 'original' | '1:1' | '4:5' | '5:7' | '2:3' | '4:3' | '16:9' | '16:10';
  label: string;
  aspect: number | null;
}> = [
  { id: 'free', label: 'Free', aspect: null },
  { id: 'original', label: 'Original', aspect: -1 },
  { id: '1:1', label: '1:1', aspect: 1 },
  { id: '4:5', label: '4:5', aspect: 4 / 5 },
  { id: '5:7', label: '5:7', aspect: 5 / 7 },
  { id: '2:3', label: '2:3', aspect: 2 / 3 },
  { id: '4:3', label: '4:3', aspect: 4 / 3 },
  { id: '16:9', label: '16:9', aspect: 16 / 9 },
  { id: '16:10', label: '16:10', aspect: 16 / 10 },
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
  const selectedTextId = useEditorStore((s) => s.selectedTextId);
  const mobileSheetOpen = useEditorStore((s) => s.mobileSheetOpen);
  const setMobileSheetOpen = useEditorStore((s) => s.setMobileSheetOpen);

  const previewAdjust = useEditorStore((s) => s.previewAdjust);
  const commitAdjust = useEditorStore((s) => s.commitAdjust);
  const resetAdjust = useEditorStore((s) => s.resetAdjust);

  const previewFilterIntensity = useEditorStore((s) => s.previewFilterIntensity);
  const commitFilterIntensity = useEditorStore((s) => s.commitFilterIntensity);
  const resetFilters = useEditorStore((s) => s.resetFilters);
  const setCatalogueOpen = useEditorStore((s) => s.setCatalogueOpen);

  const updateCropDraft = useEditorStore((s) => s.updateCropDraft);
  const applyCropDraft = useEditorStore((s) => s.applyCropDraft);
  const cancelCropDraft = useEditorStore((s) => s.cancelCropDraft);
  const resetCrop = useEditorStore((s) => s.resetCrop);

  const addText = useEditorStore((s) => s.addText);
  const selectText = useEditorStore((s) => s.selectText);
  const updateText = useEditorStore((s) => s.updateText);
  const commitTextChange = useEditorStore((s) => s.commitTextChange);
  const deleteText = useEditorStore((s) => s.deleteText);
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
  const activeText =
    editState.texts.find((t) => t.id === selectedTextId) ?? editState.texts[0] ?? null;
  const cropOverlay = useUiExtras((s) => s.cropOverlay);
  const setCropOverlay = useUiExtras((s) => s.setCropOverlay);

  const handleAutoStraighten = () => {
    const src = useEditorStore.getState().previewSource;
    if (!src) return;
    const c = document.createElement('canvas');
    const maxEdge = 240;
    const scale = Math.min(1, maxEdge / Math.max(src.width, src.height));
    c.width = Math.max(8, Math.round(src.width * scale));
    c.height = Math.max(8, Math.round(src.height * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    const angle = detectAutoStraightenAngle(
      ctx.getImageData(0, 0, c.width, c.height).data,
      c.width,
      c.height,
      15,
    );
    updateCropDraft({ straighten: angle });
    useEditorStore
      .getState()
      .showToast(
        angle === 0 ? 'Horizon already level' : `Straightened ${angle > 0 ? '+' : ''}${angle}°`,
      );
  };

  const handleRatioSelect = (
    ratioId: 'free' | 'original' | '1:1' | '4:5' | '5:7' | '2:3' | '4:3' | '16:9' | '16:10',
    aspect: number | null,
  ) => {
    if (!meta) return;
    const rot = cropDraft?.rotation ?? editState.rotation;
    const rotated = getRotatedSize(meta.width, meta.height, rot);
    if (aspect === null) {
      updateCropDraft({ ratio: ratioId });
      return;
    }
    const targetAspect = aspect === -1 ? rotated.width / Math.max(1, rotated.height) : aspect;
    updateCropDraft({
      ratio: ratioId,
      crop: fitAspectCrop(rotated.width, rotated.height, targetAspect),
    });
  };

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
            <>
              <div className="inspector-section">
                <h3 className="section-label">Ratio</h3>
                <div className="ratio-grid" role="group" aria-label="Crop aspect ratio">
                  {RATIOS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="seg-btn"
                      aria-pressed={(cropDraft?.ratio ?? 'free') === r.id}
                      onClick={() => handleRatioSelect(r.id, r.aspect)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="inspector-section">
                <AdjustmentSlider
                  id="crop-straighten"
                  label="Straighten"
                  min={-45}
                  max={45}
                  step={0.5}
                  unit="°"
                  value={cropDraft?.straighten ?? 0}
                  onChange={(v) => updateCropDraft({ straighten: v })}
                  onCommit={() => {}}
                  onReset={() => updateCropDraft({ straighten: 0 })}
                />
                <button type="button" className="btn-secondary" onClick={handleAutoStraighten}>
                  Auto straighten
                </button>
                <label className="field">
                  Guide overlay
                  <select
                    className="select-field"
                    value={cropOverlay}
                    onChange={(e) => setCropOverlay(e.target.value as CropOverlay)}
                  >
                    <option value="thirds">Rule of thirds</option>
                    <option value="grid">Grid</option>
                    <option value="golden">Golden ratio</option>
                    <option value="diagonal">Diagonal</option>
                    <option value="none">None</option>
                  </select>
                </label>

                <div className="action-row">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() =>
                      updateCropDraft({
                        rotation: (((cropDraft?.rotation ?? 0) + 90) % 360) as 0 | 90 | 180 | 270,
                        crop: null,
                      })
                    }
                  >
                    <RotateCw size={16} strokeWidth={1.75} />
                    <span>Rotate</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    aria-pressed={cropDraft?.flip.x ?? false}
                    onClick={() =>
                      updateCropDraft({
                        flip: {
                          x: !(cropDraft?.flip.x ?? false),
                          y: cropDraft?.flip.y ?? false,
                        },
                      })
                    }
                  >
                    <FlipHorizontal2 size={16} strokeWidth={1.75} />
                    <span>Flip H</span>
                  </button>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  aria-pressed={cropDraft?.flip.y ?? false}
                  onClick={() =>
                    updateCropDraft({
                      flip: {
                        x: cropDraft?.flip.x ?? false,
                        y: !(cropDraft?.flip.y ?? false),
                      },
                    })
                  }
                >
                  <FlipVertical2 size={16} strokeWidth={1.75} />
                  <span>Flip vertical</span>
                </button>
              </div>

              <div className="inspector-section">
                <div className="action-row">
                  <button type="button" className="btn-secondary" onClick={cancelCropDraft}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                      background: 'var(--accent-tint)',
                      fontWeight: 600,
                    }}
                    onClick={applyCropDraft}
                  >
                    Apply
                  </button>
                </div>
                <p className="inspector-hint">Nothing is changed until you select Apply.</p>
              </div>
            </>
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
            <>
              <div className="inspector-section">
                <button type="button" className="btn-secondary" onClick={addText}>
                  <Plus size={16} strokeWidth={1.75} />
                  <span>Add text</span>
                </button>

                {editState.texts.length > 0 && (
                  <div className="text-item-list" role="listbox" aria-label="Text layers">
                    {editState.texts.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="text-item-row"
                        aria-pressed={activeText?.id === t.id}
                        onClick={() => selectText(t.id)}
                      >
                        {t.text.trim() || 'Empty text'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeText ? (
                <>
                  <div className="inspector-section">
                    <div className="form-field">
                      <label className="form-label" htmlFor="txt-content">
                        Content
                      </label>
                      <textarea
                        id="txt-content"
                        className="text-field"
                        value={activeText.text}
                        onChange={(e) => updateText(activeText.id, { text: e.target.value }, false)}
                        onBlur={() => commitTextChange('Edit text')}
                      />
                    </div>

                    <div className="form-field">
                      <label className="form-label" htmlFor="txt-font">
                        Font
                      </label>
                      <select
                        id="txt-font"
                        className="select-field"
                        value={activeText.font}
                        onChange={(e) =>
                          updateText(
                            activeText.id,
                            { font: e.target.value as TextFont },
                            true,
                            'Change font',
                          )
                        }
                      >
                        {TEXT_FONTS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <AdjustmentSlider
                      id="txt-size"
                      label="Size"
                      min={2}
                      max={24}
                      defaultValue={7}
                      value={activeText.size}
                      onChange={(v) => updateText(activeText.id, { size: v }, false)}
                      onCommit={() => commitTextChange('Text size')}
                      onReset={() =>
                        updateText(activeText.id, { size: 7 }, true, 'Reset text size')
                      }
                    />

                    <AdjustmentSlider
                      id="txt-opacity"
                      label="Opacity"
                      min={0}
                      max={100}
                      defaultValue={100}
                      unit="%"
                      value={activeText.opacity}
                      onChange={(v) => updateText(activeText.id, { opacity: v }, false)}
                      onCommit={() => commitTextChange('Text opacity')}
                      onReset={() =>
                        updateText(activeText.id, { opacity: 100 }, true, 'Reset text opacity')
                      }
                    />
                  </div>

                  <div className="inspector-section">
                    <div className="form-field">
                      <span className="form-label">Color</span>
                      <div className="swatch-row">
                        {TEXT_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className="swatch"
                            style={{ backgroundColor: hex }}
                            aria-label={`Color ${hex}`}
                            aria-pressed={activeText.color.toUpperCase() === hex}
                            onClick={() =>
                              updateText(activeText.id, { color: hex }, true, 'Text color')
                            }
                          />
                        ))}
                        <input
                          type="color"
                          className="color-input"
                          aria-label="Custom text color"
                          value={activeText.color}
                          onChange={(e) =>
                            updateText(activeText.id, { color: e.target.value }, true, 'Text color')
                          }
                        />
                      </div>
                    </div>

                    <div className="form-field">
                      <span className="form-label">Alignment</span>
                      <div className="ratio-grid" role="group" aria-label="Text alignment">
                        {(
                          [
                            { id: 'left', icon: AlignLeft, label: 'Align left' },
                            { id: 'center', icon: AlignCenter, label: 'Align center' },
                            { id: 'right', icon: AlignRight, label: 'Align right' },
                          ] as Array<{ id: TextAlign; icon: typeof AlignLeft; label: string }>
                        ).map(({ id, icon: Icon, label }) => (
                          <button
                            key={id}
                            type="button"
                            className="seg-btn"
                            aria-label={label}
                            aria-pressed={activeText.align === id}
                            onClick={() =>
                              updateText(activeText.id, { align: id }, true, 'Text alignment')
                            }
                          >
                            <Icon
                              size={16}
                              strokeWidth={1.75}
                              style={{ verticalAlign: 'middle' }}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn-danger-ghost"
                      onClick={() => deleteText(activeText.id)}
                    >
                      <Trash2 size={16} strokeWidth={1.75} />
                      <span>Delete text</span>
                    </button>
                    <p className="inspector-hint">
                      Drag text directly on the photo, or focus its box and use arrow keys.
                    </p>
                  </div>
                </>
              ) : (
                <p className="inspector-hint">
                  Add text to place a caption, title, or watermark on your photo.
                </p>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
