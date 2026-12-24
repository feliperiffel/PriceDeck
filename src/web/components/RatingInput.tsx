import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { locale, t } from '../i18n.ts';

const PX_PER_STEP = 8;
const DRAG_START_PX = 5;
const STAR = 'm12 3 2.800 5.700 6.200.9-4.500 4.400 1.100 6.200L12 17.300l-5.600 2.900 1.100-6.200L3 9.600l6.200-.9z';

interface Drag {
  x: number;
  /** The star that was touched. */
  star: number;
  before: number | null;
  moved: boolean;
}

/** Touching a star chooses it, and sliding without letting go adjusts by 0.1. The number accepts two decimals. */
export function RatingInput({ value, onChange }: { value: number | null; onChange: (value: number | null) => void }) {
  /** Text being typed. Null while the field shows the value. */
  const [typed, setTyped] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const shown = value === null ? '' : value.toLocaleString(locale, { maximumFractionDigits: 2 });

  function set(next: number | null) {
    setTyped(null);
    onChange(next === null ? null : Math.round(Math.max(0, Math.min(5, next)) * 100) / 100);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    const star = Math.max(1, Math.min(5, Math.ceil(((event.clientX - box.left) / box.width) * 5)));
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, star, before: value, moved: false };
    set(star);
  }

  function onPointerMove(event: PointerEvent) {
    const current = drag.current;
    if (!current) return;
    const distance = event.clientX - current.x;
    current.moved ||= Math.abs(distance) > DRAG_START_PX;
    if (current.moved) set(Math.round(current.star * 10 + distance / PX_PER_STEP) / 10);
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 0.1, ArrowUp: 0.1, ArrowLeft: -0.1, ArrowDown: -0.1 }[event.key];
    if (!step) return;
    event.preventDefault();
    set((value ?? 0) + step);
  }

  function type(text: string) {
    setTyped(text);
    const number = Number(text.replace(',', '.'));
    onChange(/^\d([.,]\d{1,2})?$/.test(text.trim()) && number <= 5 ? number : null);
  }

  return (
    <div className="rating">
      <div
        className="stars"
        role="slider"
        tabIndex={0}
        aria-label={t.yourRating}
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={value ?? 0}
        aria-valuetext={value === null ? t.chooseRating : `${shown}/5`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        // The finger was scrolling the page, not rating.
        onPointerCancel={() => {
          if (drag.current) set(drag.current.before);
          drag.current = null;
        }}
        onKeyDown={onKeyDown}
      >
        <Stars />
        <Stars filled={value ?? 0} />
      </div>
      <input
        className="mono"
        inputMode="decimal"
        aria-label={t.exactRating}
        aria-invalid={(!!typed?.trim() && value === null) || undefined}
        placeholder="0–5"
        value={typed ?? shown}
        onChange={(event) => type(event.target.value)}
        onBlur={() => {
          if (value !== null) setTyped(null);
        }}
      />
    </div>
  );
}

/** Five stars, or only the part of them given by filled. */
function Stars({ filled }: { filled?: number }) {
  return (
    <svg
      viewBox="0 0 120 24"
      aria-hidden="true"
      className={filled === undefined ? undefined : 'filled'}
      style={filled === undefined ? undefined : { clipPath: `inset(0 ${100 - filled * 20}% 0 0)` }}
    >
      {[0, 1, 2, 3, 4].map((index) => <path key={index} d={STAR} transform={`translate(${index * 24} 0)`} />)}
    </svg>
  );
}
