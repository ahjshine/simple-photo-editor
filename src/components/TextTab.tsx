import { AlignCenter, AlignLeft, AlignRight, Plus, Trash2 } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { TextAlign, TextFont } from '../types/editor';
import { AdjustmentSlider } from './AdjustmentSlider';

const TEXT_SWATCHES = ['#FFFFFF', '#0B0B0F', '#F5D08A', '#2563EB', '#EF4444', '#10B981'];
const TEXT_FONTS: Array<{ id: TextFont; label: string }> = [
  { id: 'Inter', label: 'Inter' },
  { id: 'Georgia', label: 'Georgia' },
  { id: 'Courier New', label: 'Courier New' },
  { id: 'Impact', label: 'Impact' },
  { id: 'system-ui', label: 'System UI' },
];

export function TextTab() {
  const editState = useEditorStore((s) => s.editState);
  const selectedTextId = useEditorStore((s) => s.selectedTextId);
  const addText = useEditorStore((s) => s.addText);
  const selectText = useEditorStore((s) => s.selectText);
  const updateText = useEditorStore((s) => s.updateText);
  const commitTextChange = useEditorStore((s) => s.commitTextChange);
  const deleteText = useEditorStore((s) => s.deleteText);

  const activeText =
    editState.texts.find((t) => t.id === selectedTextId) ?? editState.texts[0] ?? null;

  return (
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
              onReset={() => updateText(activeText.id, { size: 7 }, true, 'Reset text size')}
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
                    onClick={() => updateText(activeText.id, { color: hex }, true, 'Text color')}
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
                    onClick={() => updateText(activeText.id, { align: id }, true, 'Text alignment')}
                  >
                    <Icon size={16} strokeWidth={1.75} style={{ verticalAlign: 'middle' }} />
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
  );
}
