import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore as store } from '../../store/useEditorStore';
import { cloneEditState } from '../../types/editor';
import {
  saveDevelopPreset,
  saveFile,
  toXmpSidecar,
  fromXmpDetailed,
  parseLightCraftPresets,
  validatePreset,
  type PresetImportReport,
} from '../../engine/presetFiles';
import {
  failure,
  getCopiedSettings,
  keepCurrent,
  known,
  setCopiedSettings,
  storage,
  type Entry,
} from './storage';

export function Versions() {
  const { meta, editState, commitState, showToast, photoBlob } = store(
    useShallow((s) => ({
      meta: s.meta,
      editState: s.editState,
      commitState: s.commitState,
      showToast: s.showToast,
      photoBlob: s.photoBlob,
    })),
  );
  const [title, set] = useState('');
  const [entry, update] = useState<Entry>();
  const [saved, refresh] = useState(!!getCopiedSettings());
  const [pendingPresets, setPendingPresets] = useState<PresetImportReport[] | null>(null);
  const [chosenPresetIdx, setChosenPresetIdx] = useState(0);
  useEffect(() => {
    storage()
      .then((items) =>
        update(items.find((e) => e.id === (known.get(photoBlob!) ?? meta?.libraryId))),
      )
      .catch(failure);
  }, [photoBlob, meta]);
  const activeReport = pendingPresets?.[chosenPresetIdx];
  return (
    <>
      <input
        placeholder="Version name"
        aria-label="Version name"
        value={title}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="btn-secondary"
        onClick={() =>
          keepCurrent(title.trim() || 'Version ' + ((entry?.versions.length ?? 0) + 1))
            .then((e) => {
              update(e);
              set('');
              showToast('Saved in Library');
            })
            .catch(failure)
        }
      >
        Save version
      </button>
      {entry?.versions.map((v, i) => (
        <button
          className="btn-secondary"
          key={i}
          onClick={() => commitState(v.state, 'Restore ' + v.name)}
        >
          {v.name}
        </button>
      ))}
      <h3 className="section-label">Settings</h3>
      <button
        className="btn-secondary"
        onClick={() => {
          setCopiedSettings(cloneEditState(editState));
          refresh(true);
          showToast('Settings copied');
        }}
      >
        Copy settings
      </button>
      <button
        className="btn-secondary"
        disabled={!saved}
        onClick={() => {
          const copied = getCopiedSettings();
          if (copied)
            commitState(
              {
                ...editState,
                adjust: copied.adjust,
                develop: copied.develop,
                filter: copied.filter,
              },
              'Paste settings',
            );
        }}
      >
        Paste settings
      </button>
      <button
        className="btn-secondary"
        onClick={() => {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(
            new Blob(
              [
                JSON.stringify({
                  version: 1,
                  develop: editState.develop,
                  adjust: editState.adjust,
                  filter: editState.filter,
                }),
              ],
              { type: 'application/json' },
            ),
          );
          link.download = 'photo-preset.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        }}
      >
        Export preset
      </button>
      <button className="btn-secondary" onClick={() => saveDevelopPreset(editState)}>
        Export LightCraft settings
      </button>
      <button
        className="btn-secondary"
        onClick={() => {
          const name = (meta?.name ?? 'photo').replace(/\.[^/.]+$/, '') + '.xmp';
          saveFile(
            new Blob([toXmpSidecar(editState.develop, meta?.name)], { type: 'application/xml' }),
            name,
          );
          showToast('Exported XMP sidecar');
        }}
      >
        Export XMP sidecar
      </button>
      <label className="field">
        Import JSON, LightCraft or XMP
        <input
          type="file"
          accept=".json,.lcpreset,.xmp"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              if (file.size > 2000000) throw Error();
              const text = await file.text();
              if (/\.xmp$/i.test(file.name)) {
                const report = fromXmpDetailed(text);
                if (report.unsupported.length > 0) {
                  setPendingPresets([report]);
                  setChosenPresetIdx(0);
                  return;
                }
                commitState(
                  { ...editState, develop: { ...editState.develop, ...report.settings } },
                  'Apply XMP settings',
                );
                showToast('Applied ' + report.name);
                return;
              }
              const preset = JSON.parse(text);
              if (preset.format === 'lightcraft.preset' || preset.settings) {
                const reports = parseLightCraftPresets(preset);
                if (reports.length > 1 || reports[0].unsupported.length > 0) {
                  setPendingPresets(reports);
                  setChosenPresetIdx(0);
                  return;
                }
                const chosen = reports[0];
                commitState(
                  {
                    ...editState,
                    develop: { ...editState.develop, ...chosen.settings },
                  },
                  'Apply LightCraft preset',
                );
                showToast('Applied ' + chosen.name);
                return;
              }
              validatePreset(preset);
              commitState(
                {
                  ...editState,
                  adjust: preset.adjust,
                  develop: preset.develop,
                  filter: preset.filter ?? null,
                },
                'Load preset',
              );
              setPendingPresets(null);
            } catch {
              showToast(
                'Choose an editor preset, LightCraft preset or supported XMP file.',
                'error',
              );
            } finally {
              e.target.value = '';
            }
          }}
        />
      </label>
      {pendingPresets && activeReport && (
        <div className="preset-review" role="region" aria-label="Review imported presets">
          {pendingPresets.length > 1 && (
            <label className="field">
              Select preset ({pendingPresets.length} found)
              <select
                value={chosenPresetIdx}
                onChange={(e) => setChosenPresetIdx(Number(e.target.value))}
              >
                {pendingPresets.map((rep, idx) => (
                  <option key={idx} value={idx}>
                    {rep.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <small>
            Ready to apply <strong>{activeReport.name}</strong> (
            {Object.keys(activeReport.settings).length} supported settings).
          </small>
          {activeReport.unsupported.length > 0 && (
            <small className="preset-warn">
              Skipped {activeReport.unsupported.length} unsupported:{' '}
              {activeReport.unsupported.slice(0, 6).join(', ')}
              {activeReport.unsupported.length > 6 ? '…' : ''}
            </small>
          )}
          <div className="preset-review-actions">
            <button
              className="btn-secondary"
              onClick={() => {
                commitState(
                  { ...editState, develop: { ...editState.develop, ...activeReport.settings } },
                  'Apply ' + activeReport.name,
                );
                showToast('Applied ' + activeReport.name);
                setPendingPresets(null);
              }}
            >
              Apply preset
            </button>
            <button className="btn-ghost" onClick={() => setPendingPresets(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
