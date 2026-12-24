import React, { useRef } from 'react';
import type { TextItem } from '../types/editor';

type TextOverlayProps = {
  texts: TextItem[];
  selectedTextId: string | null;
  displaySize: { width: number; height: number };
  stageRef: React.RefObject<HTMLDivElement | null>;
  selectText: (id: string) => void;
  updateText: (
    id: string,
    patch: Partial<TextItem>,
    recordHistory?: boolean,
    label?: string,
  ) => void;
  commitTextChange: (label?: string) => void;
};

export function TextOverlay({
  texts,
  selectedTextId,
  displaySize,
  stageRef,
  selectText,
  updateText,
  commitTextChange,
}: TextOverlayProps) {
  const textDragRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const startTextDrag = (id: string, x: number, y: number, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    selectText(id);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    textDragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      originX: x,
      originY: y,
    };
  };

  const moveTextDrag = (e: React.PointerEvent) => {
    const drag = textDragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const nx = Math.max(
      0.02,
      Math.min(0.98, drag.originX + (e.clientX - drag.startX) / rect.width),
    );
    const ny = Math.max(
      0.02,
      Math.min(0.98, drag.originY + (e.clientY - drag.startY) / rect.height),
    );
    updateText(drag.id, { x: nx, y: ny }, false);
  };

  const endTextDrag = () => {
    if (textDragRef.current) {
      textDragRef.current = null;
      commitTextChange('Move text');
    }
  };

  const handleTextKey = (id: string, x: number, y: number, e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;
    e.preventDefault();
    updateText(
      id,
      {
        x: Math.max(0.02, Math.min(0.98, x + dx)),
        y: Math.max(0.02, Math.min(0.98, y + dy)),
      },
      true,
      'Move text',
    );
  };

  return (
    <div
      className="text-overlay-layer"
      onPointerMove={moveTextDrag}
      onPointerUp={endTextDrag}
      onPointerCancel={endTextDrag}
    >
      {texts.map((item) => {
        const estWidth = Math.max(
          60,
          item.text.length * ((item.size / 100) * displaySize.height) * 0.56,
        );
        const estHeight = Math.max(
          36,
          item.text.split('\n').length * ((item.size / 100) * displaySize.height) * 1.25,
        );
        return (
          <button
            key={item.id}
            type="button"
            className={`text-handle-box${selectedTextId === item.id ? ' selected' : ''}`}
            aria-label={`Move text "${item.text.slice(0, 24)}". Use arrow keys to nudge.`}
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              width: Math.min(displaySize.width, estWidth + 20),
              height: Math.min(displaySize.height, estHeight + 12),
            }}
            onPointerDown={(e) => startTextDrag(item.id, item.x, item.y, e)}
            onKeyDown={(e) => handleTextKey(item.id, item.x, item.y, e)}
          />
        );
      })}
    </div>
  );
}
