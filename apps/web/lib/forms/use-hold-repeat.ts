"use client";

import { useCallback, useEffect, useRef } from "react";

/** Delay before a held button starts repeating, then the first and fastest repeat intervals (ms). */
const HOLD_DELAY = 400;
const FIRST_INTERVAL = 120;
const MIN_INTERVAL = 25;
/** Each repeat comes this much sooner than the last, so a long hold speeds up. */
const ACCELERATION = 0.85;

/**
 * Press-and-hold for stepper buttons: one step on press, then repeating steps that speed up while
 * the pointer stays down. Keyboard activation (Enter / Space, which fire click with detail 0) steps
 * once per press; the OS key repeat covers holding a key.
 */
export function useHoldRepeat(step: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });

  const stop = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault(); // keep focus in the field and stop text selection on a long press
      stop();
      stepRef.current();
      let interval = FIRST_INTERVAL;
      const tick = () => {
        stepRef.current();
        interval = Math.max(MIN_INTERVAL, interval * ACCELERATION);
        timer.current = setTimeout(tick, interval);
      };
      timer.current = setTimeout(tick, HOLD_DELAY);
    },
    [stop],
  );

  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onBlur: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(), // long press on touch screens
    onClick: (e: React.MouseEvent) => {
      if (e.detail === 0) stepRef.current(); // keyboard activation; pointer presses already stepped
    },
  };
}
