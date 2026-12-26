import { useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Plus, Trash2, Upload } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import type { TextAlign, TextFont } from '../types/editor';
import {
  addCustomFontFile,
  MAX_CUSTOM_FONTS,
  removeCustomFont,
  useCustomFontStore,
} from '../engine/customFonts';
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
  const texts = useEditorStore((s) => s.editState.texts);
  const selectedTextId = useEditorStore((s) => s.selectedTextId);
  const addText = useEditorStore((s) => s.addText);
  const selectText = useEditorStore((s) => s.selectText);
  const updateText = useEditorStore((s) => s.updateText);
  const commitTextChange = useEditorStore((s) => s.commitTextChange);
  const deleteText = useEditorStore((s) => s.deleteText);
  const showToast = useEditorStore((s) => s.showToast);

  const customFonts = useCustomFontStore((s) => s.fonts);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const [fontBusy, setFontBusy] = useState(false);

  const activeText = texts.find((t) => t.id === selectedTextId) ?? texts[0] ?? null;
  const activeCustomFont = activeText
    ? (customFonts.find((f) => f.name === activeText.font) ?? null)
    : null;

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    setFontBusy(true);
    try {
      let lastAddedName: string | null = null;
      for (const file of files) {
        try {
          const added = await addCustomFontFile(file);
          lastAddedName = added.name;
          showToast(`Added font "${added.name}"`);
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Could not load font file.', 'error');
        }
      }
      if (lastAddedName && activeText) {
        updateText(activeText.id, { font: lastAddedName }, true, 'Change font');
      }
    } finally {
      setFontBusy(false);
    }
  };

  const handleRemoveFont = async (id: string, name: string) => {
    const removed = await removeCustomFont(id);
    if (!removed) return;
    for (const item of texts) {
      if (item.font === name) {
        updateText(item.id, { font: 'Inter' }, true, 'Remove custom font');
      }
    }
    showToast(`Removed font "${name}"`);
  };

  return (
    <>
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
        multiple
        hidden
        aria-label="Add custom font files"
        onChange={(e) => void handleFontUpload(e)}
      />

      <div className="inspector-section">
        <button type="button" className="btn-secondary" onClick={addText}>
          <Plus size={16} strokeWidth={1.75} />
          <span>Add text</span>
        </button>

        {texts.length > 0 && (
          <div className="text-item-list" role="group" aria-label="Text layers">
            {texts.map((t) => (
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
                  updateText(activeText.id, { font: e.target.value }, true, 'Change font')
                }
              >
                <optgroup label="Built-in">
                  {TEXT_FONTS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                {customFonts.length > 0 && (
                  <optgroup label="Custom fonts">
                    {customFonts.map((f) => (
                      <option key={f.id} value={f.name}>
                        {f.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              {activeCustomFont ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ flex: 1, whiteSpace: 'nowrap' }}
                    disabled={fontBusy || customFonts.length >= MAX_CUSTOM_FONTS}
                    onClick={() => fontInputRef.current?.click()}
                  >
                    <Upload size={15} strokeWidth={1.75} />
                    <span>{fontBusy ? 'Loading…' : 'Add font'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                    aria-label={`Remove font ${activeCustomFont.name}`}
                    onClick={() =>
                      void handleRemoveFont(activeCustomFont.id, activeCustomFont.name)
                    }
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                    <span>Remove</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={fontBusy || customFonts.length >= MAX_CUSTOM_FONTS}
                  onClick={() => fontInputRef.current?.click()}
                >
                  <Upload size={15} strokeWidth={1.75} />
                  <span>{fontBusy ? 'Loading…' : 'Add font'}</span>
                </button>
              )}
              <span className="inspector-hint">
                .ttf, .otf, .woff or .woff2 · saved locally in this browser.
              </span>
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
        <div className="inspector-section">
          <button
            type="button"
            className="btn-secondary"
            disabled={fontBusy || customFonts.length >= MAX_CUSTOM_FONTS}
            onClick={() => fontInputRef.current?.click()}
          >
            <Upload size={15} strokeWidth={1.75} />
            <span>{fontBusy ? 'Loading…' : 'Add custom font'}</span>
          </button>
          <p className="inspector-hint">
            Add text to place a caption, title, or watermark on your photo. Custom .ttf, .otf,
            .woff, or .woff2 fonts stay in this browser.
          </p>
          {customFonts.length > 0 && (
            <div className="text-item-list" aria-label="Custom fonts">
              {customFonts.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="text-item-row"
                  aria-label={`Remove font ${f.name}`}
                  title={`Click to remove ${f.name}`}
                  onClick={() => void handleRemoveFont(f.id, f.name)}
                >
                  <span>{f.name}</span>
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
