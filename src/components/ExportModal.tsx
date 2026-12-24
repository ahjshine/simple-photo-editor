import {
  avif,
  dng,
  encode,
  extension,
  gainMapJpeg,
  hdrMime,
  jxl,
  psd,
  tiff,
  tiff16,
  tiff32f,
  watermark,
} from '../engine/encoders';
import { detectHdrDisplay, type HdrTransfer } from '../engine/colorOutput';
import { exportSource } from '../engine/develop';
import { useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useEditorStore } from '../store/useEditorStore';
import { getCroppedSize, getRotatedSize } from '../engine/geometry';
import { getMaxExportLongEdge, renderPhoto } from '../engine/renderer';
import { getSuggestedExportName } from '../engine/imageLoader';
import { AdjustmentSlider } from './AdjustmentSlider';
import { useDialogA11y } from './useDialogA11y';
import { applyOutputSharpening, formatExportTemplate } from '../engine/enhance';

function stripInvalidFileChars(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) continue;
    const ch = raw[i];
    if ('/\\:*?"<>|'.includes(ch)) continue;
    out += ch;
  }
  return out;
}

export function sanitizeDownloadName(raw: string, extWithDot: string): string {
  const cleaned = stripInvalidFileChars(raw)
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();
  const base =
    cleaned
      .replace(/\.[^/.]+$/, '')
      .trim()
      .slice(0, 120) || 'photo-edited';
  return `${base}${extWithDot}`;
}

type ExportFormat =
  | typeof psd
  | typeof tiff
  | typeof tiff16
  | typeof tiff32f
  | typeof dng
  | typeof hdrMime
  | typeof avif
  | typeof jxl
  | typeof gainMapJpeg
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp';

export function ExportModal() {
  const open = useEditorStore((s) => s.exportOpen);
  const setOpen = useEditorStore((s) => s.setExportOpen);
  const bitmap = useEditorStore((s) => s.bitmap);
  const meta = useEditorStore((s) => s.meta);
  const editState = useEditorStore((s) => s.editState);
  const markExported = useEditorStore((s) => s.markExported);
  const showToast = useEditorStore((s) => s.showToast);

  const [format, setFormat] = useState<ExportFormat>('image/jpeg');
  const [transfer, setTransfer] = useState<HdrTransfer>('srgb');
  const [mark, setMark] = useState('');
  const [sharpen, setSharpen] = useState<'none' | 'low' | 'standard' | 'high'>('none');
  const [limit, setLimit] = useState('');
  const [quality, setQuality] = useState(90);
  const [sizeMode, setSizeMode] = useState<'original' | 'custom'>('original');
  const [customLongEdge, setCustomLongEdge] = useState(2048);
  const [fileName, setFileName] = useState('photo-edited.jpg');
  const [exportingText, setExportingText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const maxLongEdge = useMemo(() => getMaxExportLongEdge(), []);
  const hdrCaps = useMemo(() => detectHdrDisplay(), []);

  const naturalOut = useMemo(() => {
    if (!meta) return { width: 0, height: 0 };
    const rotated = getRotatedSize(meta.width, meta.height, editState.rotation);
    return getCroppedSize(rotated.width, rotated.height, editState.crop);
  }, [meta, editState.rotation, editState.crop]);

  const exceedsLimit = naturalOut.width > maxLongEdge || naturalOut.height > maxLongEdge;

  const initKey = open && meta ? `${meta.name}:${naturalOut.width}:${naturalOut.height}` : '';
  const [prevInitKey, setPrevInitKey] = useState('');
  if (initKey && initKey !== prevInitKey && meta) {
    setPrevInitKey(initKey);
    setErrorMsg(null);
    setExportingText(null);
    const defaultMime: ExportFormat = meta.hasTransparency ? 'image/png' : 'image/jpeg';
    setFormat(defaultMime);
    setFileName(getSuggestedExportName(meta.name, defaultMime));
    const longEdge = Math.max(naturalOut.width, naturalOut.height);
    if (longEdge > maxLongEdge) {
      setSizeMode('custom');
      setCustomLongEdge(maxLongEdge);
    } else {
      setSizeMode('original');
      setCustomLongEdge(Math.min(longEdge, 2048));
    }
  } else if (!open && prevInitKey) {
    setPrevInitKey('');
  }

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(
    open && Boolean(meta && bitmap),
    dialogRef,
    exportingText ? undefined : () => setOpen(false),
  );

  if (!open || !meta || !bitmap) return null;

  const targetDims = (() => {
    if (sizeMode === 'original' && !exceedsLimit) return naturalOut;
    const longEdge = Math.max(naturalOut.width, naturalOut.height);
    const capped = Math.max(64, Math.min(maxLongEdge, customLongEdge || longEdge));
    if (longEdge <= capped) return naturalOut;
    const scale = capped / longEdge;
    return {
      width: Math.max(1, Math.round(naturalOut.width * scale)),
      height: Math.max(1, Math.round(naturalOut.height * scale)),
    };
  })();

  const handleFormatChange = (nextFormat: ExportFormat) => {
    setFormat(nextFormat);
    const ext = extension(nextFormat);
    const base = fileName.replace(/\.[^/.]+$/, '').trim() || 'photo-edited';
    setFileName(`${base}${ext}`);
  };

  const handleExport = async () => {
    setErrorMsg(null);
    setExportingText('Exporting… 20%');
    const snap = useEditorStore.getState();
    const snapBlob = snap.photoBlob;
    const snapMeta = snap.meta ?? meta;
    const snapBitmap = snap.bitmap ?? bitmap;
    const snapState = snap.editState;
    if (!snapBlob) {
      setExportingText(null);
      setErrorMsg('No photo is currently open.');
      return;
    }
    await new Promise((r) => window.setTimeout(r, 20));
    try {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetDims.width;
      outCanvas.height = targetDims.height;

      // Full-resolution render using the exact same pipeline as preview
      renderPhoto({
        source: await exportSource(snapBlob, snapMeta, snapState, snapBitmap),
        target: outCanvas,
        editState: snapState,
        width: targetDims.width,
        height: targetDims.height,
        includeCrop: true,
        includeText: true,
        fillBackground: format === 'image/jpeg' || format === gainMapJpeg ? '#FFFFFF' : undefined,
      });

      setExportingText('Exporting… 70%');

      applyOutputSharpening(outCanvas, sharpen);
      watermark(outCanvas, mark);
      let blob = await encode(outCanvas, format, quality, { transfer });
      const maxKb = Number(limit);
      if (
        Number.isFinite(maxKb) &&
        maxKb > 0 &&
        (format === 'image/jpeg' ||
          format === gainMapJpeg ||
          format === 'image/webp' ||
          format === avif ||
          format === jxl)
      ) {
        const max = maxKb * 1024;
        for (let q = quality - 5; blob && blob.size > max && q >= 5; q -= 5)
          blob = await encode(outCanvas, format, q, { transfer });
        if (blob && blob.size > max) {
          setExportingText(null);
          setErrorMsg('Reduce the dimensions or increase the file size limit.');
          return;
        }
      }
      if (!blob) {
        setExportingText(null);
        setErrorMsg(
          "Couldn't encode the image at this size. Try choosing a smaller long edge or another format.",
        );
        return;
      }

      // Check the file type the browser actually produced (e.g. WebP / AVIF / JXL fallback to PNG)
      const actualMime = blob.type;
      let fallbackNotice = '';
      let expectedExt = extension(format);
      if ((format === 'image/webp' || format === avif || format === jxl) && actualMime !== format) {
        const ext = actualMime === 'image/png' ? 'png' : 'jpg';
        const wanted = format === avif ? 'AVIF' : format === jxl ? 'JXL' : 'WebP';
        expectedExt = `.${ext}`;
        fallbackNotice = `This browser couldn't encode ${wanted}, so it saved as ${ext.toUpperCase()}.`;
      }
      const expandedName = formatExportTemplate(
        fileName.trim() || getSuggestedExportName(meta.name, actualMime),
        { name: snapMeta.name, filter: snapState.filter?.id ?? 'original' },
      );
      const finalName = sanitizeDownloadName(expandedName, expectedExt);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = finalName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);

      setExportingText(null);
      markExported();
      setOpen(false);
      showToast(fallbackNotice || 'Photo saved');
    } catch {
      setExportingText(null);
      setErrorMsg(
        "Couldn't export this photo. It may exceed your browser's canvas limit — try a smaller custom size.",
      );
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exportingText) setOpen(false);
      }}
    >
      <div className="modal" ref={dialogRef}>
        <div className="modal-header">
          <h2 id="export-title" className="modal-title">
            Export photo
          </h2>
          <button
            type="button"
            className="tb-btn"
            aria-label="Close export dialog"
            disabled={Boolean(exportingText)}
            onClick={() => setOpen(false)}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="modal-body">
          <div className="form-field">
            <label className="form-label" htmlFor="exp-name">
              File name
            </label>
            <input
              id="exp-name"
              type="text"
              className="text-field"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
            />
            <span className="inspector-hint">
              Tokens: <code>{'{name}'}</code>, <code>{'{date}'}</code>, <code>{'{filter}'}</code>
            </span>
          </div>
          <label className="field">
            Output sharpening
            <select
              className="select-field"
              value={sharpen}
              onChange={(e) => setSharpen(e.target.value as typeof sharpen)}
            >
              <option value="none">None</option>
              <option value="low">Low (screen)</option>
              <option value="standard">Standard</option>
              <option value="high">High (print)</option>
            </select>
          </label>

          <div className="form-field">
            <span className="form-label">Format</span>
            <div className="ratio-grid export-format-grid" role="group" aria-label="Export format">
              {(
                [
                  { id: 'image/jpeg', label: 'JPEG' },
                  { id: gainMapJpeg, label: 'HDR JPEG' },
                  { id: 'image/png', label: 'PNG' },
                  { id: 'image/webp', label: 'WebP' },
                  { id: avif, label: 'AVIF' },
                  { id: jxl, label: 'JXL' },
                  { id: tiff, label: 'TIFF' },
                  { id: tiff16, label: 'TIFF 16' },
                  { id: tiff32f, label: 'Float TIFF' },
                  { id: dng, label: 'DNG' },
                  { id: hdrMime, label: 'HDR' },
                  { id: psd, label: 'Flat PSD' },
                ] as Array<{ id: ExportFormat; label: string }>
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="seg-btn"
                  aria-pressed={format === f.id}
                  onClick={() => handleFormatChange(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {(format === 'image/jpeg' ||
            format === gainMapJpeg ||
            format === 'image/webp' ||
            format === avif ||
            format === jxl) && (
            <AdjustmentSlider
              id="exp-quality"
              label="Quality"
              min={10}
              max={100}
              defaultValue={90}
              unit="%"
              value={quality}
              onChange={setQuality}
              onCommit={() => {}}
              onReset={() => setQuality(90)}
            />
          )}

          {(format === 'image/jpeg' ||
            format === gainMapJpeg ||
            format === 'image/webp' ||
            format === avif ||
            format === jxl) && (
            <label className="field">
              Maximum size in KB
              <input
                className="text-field"
                type="number"
                min="1"
                placeholder="No limit"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </label>
          )}
          <label className="field">
            Transfer function
            <select
              className="select-field"
              value={transfer}
              onChange={(e) => setTransfer(e.target.value as HdrTransfer)}
              disabled={
                format === dng || format === hdrMime || format === tiff32f || format === gainMapJpeg
              }
            >
              <option value="srgb">SDR · sRGB</option>
              <option value="pq">HDR · BT.2100 PQ (ST 2084)</option>
              <option value="hlg">HDR · BT.2100 HLG</option>
            </select>
            <span className="inspector-hint">
              Display: {hdrCaps.summary}
              {format === gainMapJpeg ? ' · embeds ISO 21496-1 + MPF gain map' : ''}
            </span>
          </label>
          <label className="field">
            Watermark
            <input
              className="text-field"
              placeholder="Optional text at bottom right"
              value={mark}
              onChange={(e) => setMark(e.target.value)}
            />
          </label>
          {(format === 'image/jpeg' || format === gainMapJpeg) && meta.hasTransparency && (
            <div className="warning-banner">
              JPEG doesn't support transparency. Transparent areas will be filled with white.
            </div>
          )}

          <div className="form-field">
            <span className="form-label">Size</span>
            <div className="action-row" role="group" aria-label="Export size">
              <button
                type="button"
                className="seg-btn"
                disabled={exceedsLimit}
                aria-pressed={sizeMode === 'original' && !exceedsLimit}
                onClick={() => setSizeMode('original')}
              >
                Original
              </button>
              <button
                type="button"
                className="seg-btn"
                aria-pressed={sizeMode === 'custom' || exceedsLimit}
                onClick={() => setSizeMode('custom')}
              >
                Custom long edge
              </button>
            </div>
            {(sizeMode === 'custom' || exceedsLimit) && (
              <input
                type="number"
                className="text-field"
                min={64}
                max={maxLongEdge}
                value={customLongEdge}
                aria-label="Custom long edge in pixels"
                onChange={(e) => setCustomLongEdge(Number(e.target.value))}
              />
            )}
          </div>

          {exceedsLimit && (
            <div className="warning-banner">
              This photo exceeds your browser's canvas limit ({maxLongEdge} px). Exporting at a
              smaller long edge prevents a blank file.
            </div>
          )}

          <div className="inspector-hint">
            Output dimensions:{' '}
            <strong>
              {targetDims.width} × {targetDims.height} px
            </strong>
            . Camera and location metadata are stripped on export.
          </div>

          {errorMsg && <div className="error-banner">{errorMsg}</div>}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn-secondary"
            disabled={Boolean(exportingText)}
            onClick={() => setOpen(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={Boolean(exportingText)}
            onClick={() => void handleExport()}
          >
            {exportingText ?? 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
