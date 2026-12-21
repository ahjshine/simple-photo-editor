import React, { useRef } from 'react';

type AdjustmentSliderProps = {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  defaultValue?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
  onCommit: () => void;
  onReset?: () => void;
};

export function AdjustmentSlider({
  id,
  label,
  value,
  min = -100,
  max = 100,
  defaultValue = 0,
  step = 1,
  unit = '',
  disabled = false,
  onChange,
  onCommit,
  onReset,
}: AdjustmentSliderProps) {
  const dirtyRef = useRef(false);

  const range = Math.max(1, max - min);
  const pct = ((value - min) / range) * 100;
  const zeroVal = min < 0 && max > 0 ? 0 : min;
  const zeroPct = ((zeroVal - min) / range) * 100;

  const fillLeft = Math.min(pct, zeroPct);
  const fillWidth = Math.abs(pct - zeroPct);
  const isChanged = value !== defaultValue;

  const displayValue = min < 0 && value > 0 ? `+${value}${unit}` : `${value}${unit}`;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp'
    ) {
      const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1;
      const mult = e.shiftKey ? 10 : 1;
      e.preventDefault();
      const next = Math.max(min, Math.min(max, value + dir * step * mult));
      if (next !== value) {
        onChange(Number(next.toFixed(4)));
        onCommit();
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
      onCommit();
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
      onCommit();
    }
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    if (onReset) {
      onReset();
    } else {
      onChange(defaultValue);
      onCommit();
    }
  };

  return (
    <div className="slider-row">
      <div className="slider-top">
        <label
          htmlFor={id}
          className={`slider-label${isChanged ? ' changed' : ''}`}
          title="Double-click to reset"
          onDoubleClick={handleDoubleClick}
        >
          {label}
        </label>
        <span className="slider-value" aria-hidden="true">
          {displayValue}
        </span>
      </div>
      <div className="slider-track-wrap">
        <div className="slider-track" aria-hidden="true">
          <div
            className="slider-fill"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
            }}
          />
        </div>
        {min < 0 && max > 0 && (
          <span className="slider-zero-tick" style={{ left: `${zeroPct}%` }} aria-hidden="true" />
        )}
        <input
          id={id}
          type="range"
          className="slider-input"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={displayValue}
          onChange={(e) => {
            dirtyRef.current = true;
            onChange(Number(e.target.value));
          }}
          onPointerCancel={() => {
            if (dirtyRef.current) {
              dirtyRef.current = false;
              onCommit();
            }
          }}
          onPointerUp={() => {
            if (dirtyRef.current) {
              dirtyRef.current = false;
              onCommit();
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (dirtyRef.current) {
              dirtyRef.current = false;
              onCommit();
            }
          }}
        />
      </div>
    </div>
  );
}
