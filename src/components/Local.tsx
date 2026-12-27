import { useEffect, useState, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditorStore as store } from '../store/useEditorStore';
import { change } from '../engine/developHelpers';
import { AdjustmentSlider as Slider } from './AdjustmentSlider';
import { inspectLocalOnnxHeader, OPTIONAL_AI_MODELS } from '../engine/aiModels';
import { useUiExtras } from '../store/useUiExtras';
import { Drawing } from './LocalDrawing';
import { addShape, draw, masks, patch, retouch, type Mask } from './localTools';

export { Drawing };

export function LocalPanel() {
  const [threshold, setThreshold] = useState(50);
  const [modelNote, setModelNote] = useState('');
  const onnxRef = useRef<HTMLInputElement>(null);
  const { tool, d, commitAdjust } = store(
    useShallow((s) => ({
      tool: s.activeTool,
      d: s.editState.develop,
      commitAdjust: s.commitAdjust,
    })),
  );
  const { mode, size, feather, index, op, sample } = draw();
  const brushFlow = useUiExtras((s) => s.brushFlow);
  const brushDensity = useUiExtras((s) => s.brushDensity);
  const brushErase = useUiExtras((s) => s.brushErase);
  const visualizeSpots = useUiExtras((s) => s.visualizeSpots);
  const setBrushFlow = useUiExtras((s) => s.setBrushFlow);
  const setBrushDensity = useUiExtras((s) => s.setBrushDensity);
  const setBrushErase = useUiExtras((s) => s.setBrushErase);
  const setVisualizeSpots = useUiExtras((s) => s.setVisualizeSpots);
  const options = tool === 'mask' ? masks : tool === 'repair' ? retouch : ['Point color'];
  const firstOption = options[0];
  useEffect(() => {
    patch({ enabled: true, mode: firstOption, index: 0, op: 'New', sample: null });
    setBrushErase(false);
    return () => {
      patch({ enabled: false });
      setVisualizeSpots(false);
    };
  }, [tool, firstOption, setBrushErase, setVisualizeSpots]);
  const list = (d.masks ?? []) as Mask[];
  const active = list[index];
  const point = tool === 'color';
  const samples = (d.point_colors ?? []) as Record<string, number>[];
  const values = point ? samples[index] : active?.adjust;
  const auto = ['Sky', 'Subject', 'Background', 'Luminance range'].includes(mode);
  const fields = point
    ? 'hue_shift sat_shift lum_shift variance range hue_range sat_range lum_range'
    : 'exposure contrast highlights shadows whites blacks temp tint texture clarity dehaze hue saturation sharpness noise moire defringe lens_blur';
  function remove(key: string, i: number) {
    const arr = Array.isArray(d[key]) ? (d[key] as object[]) : [];
    const next = arr.filter((_, j) => j !== i);
    patch({ index: Math.max(0, i - 1), op: 'New' });
    change({ [key]: next.length ? next : undefined }, 'Delete correction');
  }
  return (
    <>
      {!point && (
        <select
          aria-label="Method"
          value={mode}
          onChange={(e) => patch({ mode: e.target.value, sample: null, op: 'New' })}
        >
          {options.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      {tool === 'mask' && list.length > 0 && (
        <select
          aria-label="Combine mask"
          value={op}
          onChange={(e) => patch({ op: e.target.value })}
        >
          {['New', 'Add', 'Subtract', 'Intersect'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
      {mode === 'Luminance range' && (
        <Slider
          id="threshold"
          label="Minimum luminance"
          min={0}
          defaultValue={50}
          value={threshold}
          onChange={setThreshold}
          onCommit={() => {}}
        />
      )}
      {auto ? (
        <>
          <button
            className="btn-secondary"
            onClick={() =>
              addShape(
                mode === 'Luminance range'
                  ? {
                      kind: 'luminanceRange',
                      lo: threshold / 100,
                      hi: 1,
                      lo_feather: 0.15,
                      hi_feather: 0,
                    }
                  : { kind: mode.toLowerCase() },
              )
            }
          >
            Apply {mode.toLowerCase()}
          </button>
          {mode !== 'Luminance range' && (
            <div className="note-box">
              {OPTIONAL_AI_MODELS[0].name} weights (~{OPTIONAL_AI_MODELS[0].approxSizeMb} MB) are
              not bundled. Using built-in local mask engine; supply a local <code>.onnx</code> to
              inspect compatibility.
              <input
                ref={onnxRef}
                type="file"
                accept=".onnx"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const head = new Uint8Array(await f.slice(0, 64).arrayBuffer());
                  const check = inspectLocalOnnxHeader(head);
                  setModelNote(
                    check.valid
                      ? `Valid ONNX header (${(f.size / 1048576).toFixed(1)} MB). Runtime execution requires WebGPU ONNX backend.`
                      : (check.reason ?? 'Unrecognized model file.'),
                  );
                }}
              />
              <button className="btn-ghost" type="button" onClick={() => onnxRef.current?.click()}>
                Check local .onnx
              </button>
              {modelNote && <small role="status">{modelNote}</small>}
            </div>
          )}
        </>
      ) : (
        <p className="inspector-hint">
          {mode === 'Clone'
            ? sample
              ? 'Paint the destination.'
              : 'Click the source first.'
            : mode === 'Radial'
              ? 'Drag from the center to the edge.'
              : point || mode === 'Color range'
                ? 'Click a color in the photo.'
                : 'Click or drag on the photo.'}
        </p>
      )}
      {mode === 'Clone' && sample && (
        <button className="btn-ghost" onClick={() => patch({ sample: null })}>
          Pick new source
        </button>
      )}
      {tool === 'repair' && (
        <label className="toggle">
          <input
            type="checkbox"
            checked={visualizeSpots}
            onChange={(e) => setVisualizeSpots(e.target.checked)}
          />
          Visualize spots
        </label>
      )}
      {tool === 'mask' && mode === 'Brush' && list.length > 0 && (
        <label className="toggle">
          <input
            type="checkbox"
            checked={brushErase}
            onChange={(e) => setBrushErase(e.target.checked)}
          />
          Erase from active mask
        </label>
      )}
      {!auto && !point && mode !== 'Color range' && mode !== 'Linear' && (
        <>
          <Slider
            id="radius"
            label="Size"
            value={size}
            min={1}
            max={30}
            defaultValue={5}
            onChange={(size) => patch({ size })}
            onCommit={() => {}}
          />
          {!mode.endsWith('eye') && (
            <Slider
              id="feather"
              label="Feather"
              min={0}
              value={feather}
              defaultValue={60}
              onChange={(feather) => patch({ feather })}
              onCommit={() => {}}
            />
          )}
          {tool === 'mask' && mode === 'Brush' && (
            <>
              <Slider
                id="brush-flow"
                label="Flow"
                min={1}
                max={100}
                defaultValue={100}
                unit="%"
                value={brushFlow}
                onChange={setBrushFlow}
                onCommit={() => {}}
              />
              <Slider
                id="brush-density"
                label="Density"
                min={1}
                max={100}
                defaultValue={100}
                unit="%"
                value={brushDensity}
                onChange={setBrushDensity}
                onCommit={() => {}}
              />
            </>
          )}
        </>
      )}
      {tool === 'repair' ? (
        ['spots', 'red_eye'].map((key) =>
          ((d[key] ?? []) as { mode?: string }[]).map((s, i) => (
            <button className="btn-secondary" key={key + i} onClick={() => remove(key, i)}>
              Delete {s.mode ?? 'eye'} {i + 1}
            </button>
          )),
        )
      ) : (
        <>
          {(point ? samples : list).length > 0 && (
            <select
              aria-label="Selection"
              value={index}
              onChange={(e) => patch({ index: +e.target.value })}
            >
              {(point ? samples : list).map((_, i) => (
                <option key={i} value={i}>
                  {point ? 'Sample ' + (i + 1) : list[i].name}
                </option>
              ))}
            </select>
          )}
          {!point && active && (
            <div className="band">
              {(['visible', 'invert'] as const).map((k) => (
                <button
                  className="btn-ghost"
                  key={k}
                  aria-pressed={active[k]}
                  onClick={() => {
                    const next = structuredClone(list);
                    next[index][k] = !active[k];
                    change({ masks: next }, 'Mask ' + k);
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
          {values && (
            <>
              <button
                className="btn-ghost"
                onClick={() => remove(point ? 'point_colors' : 'masks', index)}
              >
                Delete selection
              </button>
              {fields.split(' ').map((key) => {
                const range = key.includes('range'),
                  ev = key === 'exposure',
                  label = key.replaceAll('_', ' ');
                return (
                  <Slider
                    key={key}
                    id={'local-' + key}
                    label={label[0].toUpperCase() + label.slice(1)}
                    min={range || key === 'lens_blur' ? 0 : ev ? -5 : -100}
                    max={ev ? 5 : 100}
                    step={ev ? 0.05 : 1}
                    defaultValue={range ? 50 : 0}
                    value={values[key] ?? (range ? 50 : 0)}
                    onChange={(v) => {
                      if (point) {
                        const next = structuredClone(samples);
                        next[index][key] = v;
                        change({ point_colors: next });
                      } else {
                        const next = structuredClone(list);
                        next[index].adjust[key] = v;
                        change({ masks: next });
                      }
                    }}
                    onCommit={() => commitAdjust('Local ' + label)}
                  />
                );
              })}
            </>
          )}
        </>
      )}
    </>
  );
}
