import React, { useRef } from 'react';

/**
 * A drag handle between two panels. Reports the pointer position along its axis,
 * relative to the start of `containerRef`'s box; double-click resets.
 */
export const Splitter: React.FC<{
  direction: 'horizontal' | 'vertical';
  containerRef: React.RefObject<HTMLElement | null>;
  onDrag: (position: number, containerSize: number) => void;
  onReset: () => void;
  label: string;
}> = ({ direction, containerRef, onDrag, onReset, label }) => {
  const dragging = useRef(false);
  const horizontal = direction === 'horizontal';

  const report = (event: React.PointerEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (horizontal) onDrag(event.clientX - rect.left, rect.width);
    else onDrag(event.clientY - rect.top, rect.height);
  };

  return (
    <div
      role="separator"
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={`${label}. Drag to resize, double-click to reset.`}
      className={`group relative z-10 flex shrink-0 touch-none items-center justify-center ${
        horizontal ? 'w-4 cursor-col-resize self-stretch' : 'h-4 cursor-row-resize'
      }`}
      onPointerDown={event => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
      }}
      onPointerMove={event => dragging.current && report(event)}
      onPointerUp={() => { dragging.current = false; }}
      onPointerCancel={() => { dragging.current = false; }}
      onDoubleClick={onReset}
    >
      <span
        className={`rounded-full bg-rule transition-colors group-hover:bg-rule-2 group-active:bg-focus ${
          horizontal ? 'h-10 w-1' : 'h-1 w-10'
        }`}
      />
    </div>
  );
};
