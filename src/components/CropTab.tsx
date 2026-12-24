import { FlipHorizontal2, FlipVertical2, RotateCw } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { useUiExtras, type CropOverlay } from '../store/useUiExtras';
import { detectAutoStraightenAngle } from '../engine/enhance';
import { fitAspectCrop, getRotatedSize } from '../engine/geometry';
import { AdjustmentSlider } from './AdjustmentSlider';

type RatioId = 'free' | 'original' | '1:1' | '4:5' | '5:7' | '2:3' | '4:3' | '16:9' | '16:10';

const RATIOS: Array<{
  id: RatioId;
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

export function CropTab() {
  const meta = useEditorStore((s) => s.meta);
  const editState = useEditorStore((s) => s.editState);
  const cropDraft = useEditorStore((s) => s.cropDraft);
  const updateCropDraft = useEditorStore((s) => s.updateCropDraft);
  const applyCropDraft = useEditorStore((s) => s.applyCropDraft);
  const cancelCropDraft = useEditorStore((s) => s.cancelCropDraft);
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

  const handleRatioSelect = (ratioId: RatioId, aspect: number | null) => {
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
  );
}
