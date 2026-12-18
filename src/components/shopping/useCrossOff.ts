"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Long enough to see the tick land before the row leaves; short enough not to wait for. */
const LINGER_MS = 450;
/** How long a row that has just moved carries its arrival animation. */
const ARRIVE_MS = 700;

/**
 * Ticked rows drop to "Crossed off" at the bottom of the list, as in a
 * shopping app. Moving them the instant the box is ticked read as the row
 * vanishing, so a ticked row first lingers in place, struck through, and then
 * moves; wherever it lands it fades in, so the eye can follow it.
 *
 * A row is unmounted when it moves, which would drop keyboard focus on the
 * page body. So focus goes to the next row of the list it left (or the one
 * before), and failing that to the "Crossed off" heading.
 */
export function useCrossOff() {
  const [lingering, setLingering] = useState<ReadonlySet<string>>(() => new Set());
  const [arriving, setArriving] = useState<ReadonlySet<string>>(() => new Set());
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((t) => clearTimeout(t));
  }, []);

  const later = useCallback((id: string, ms: number, fn: () => void) => {
    const prev = timers.current.get(id);
    if (prev) clearTimeout(prev);
    timers.current.set(
      id,
      setTimeout(() => {
        timers.current.delete(id);
        fn();
      }, ms)
    );
  }, []);

  const arrive = useCallback(
    (key: string) => {
      setArriving((prev) => new Set(prev).add(key));
      later(`arrive:${key}`, ARRIVE_MS, () =>
        setArriving((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        })
      );
    },
    [later]
  );

  /** The row's box was just ticked: keep it in place a moment, then move it. */
  const tick = useCallback(
    (key: string, input: HTMLInputElement | null) => {
      setLingering((prev) => new Set(prev).add(key));
      later(`linger:${key}`, LINGER_MS, () => {
        if (input && document.activeElement === input) moveFocusFrom(input, "open");
        setLingering((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        arrive(key);
      });
    },
    [later, arrive]
  );

  /** Unticked: straight back to its place, whether it had moved yet or not. */
  const untick = useCallback(
    (key: string, input: HTMLInputElement | null) => {
      const waiting = timers.current.get(`linger:${key}`);
      if (waiting) {
        // Still in place: nothing moves, so nothing to animate either.
        clearTimeout(waiting);
        timers.current.delete(`linger:${key}`);
        setLingering((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        return;
      }
      if (input && document.activeElement === input) moveFocusFrom(input, "done");
      arrive(key);
    },
    [arrive]
  );

  return {
    isLingering: (key: string) => lingering.has(key),
    isArriving: (key: string) => arriving.has(key),
    tick,
    untick,
  };
}

/** Before `input`'s row is unmounted from the open list or Crossed off, hand focus on. */
function moveFocusFrom(input: HTMLInputElement, from: "open" | "done") {
  const panel = input.closest(".pickl-shop-panel");
  if (!panel) return;
  const boxes = [
    ...panel.querySelectorAll<HTMLInputElement>(
      from === "open" ? ".pickl-shop-open .pickl-shop-check:not(:disabled)" : ".pickl-shop-done .pickl-shop-check"
    ),
  ];
  const i = boxes.indexOf(input);
  const next = i >= 0 ? (boxes[i + 1] ?? boxes[i - 1]) : undefined;
  if (next) {
    next.focus();
    return;
  }
  panel.querySelector<HTMLElement>(from === "open" ? ".pickl-shop-done-toggle" : ".pickl-shop-add input")?.focus();
}
