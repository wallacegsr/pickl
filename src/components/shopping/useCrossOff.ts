"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Long enough to see the tick land before the row leaves; short enough not to wait for. */
const LINGER_MS = 450;
/** A tick from someone else's phone: nobody here was looking at it, so it gets longer to be seen. */
const LINGER_THEIRS_MS = 1_500;
/** How long a row that has just moved carries its arrival animation. */
const ARRIVE_MS = 700;

/** Every row on the list, by key, and whether it is ticked. */
export type Ticks = ReadonlyMap<string, boolean>;

const without = (set: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> => {
  if (!keys.some((k) => set.has(k))) return set;
  const next = new Set(set);
  for (const key of keys) next.delete(key);
  return next;
};
const withKeys = (set: ReadonlySet<string>, keys: readonly string[]): ReadonlySet<string> =>
  keys.length === 0 ? set : new Set([...set, ...keys]);

/**
 * Ticked rows drop to "Crossed off" at the bottom of the list, as in a
 * shopping app. Moving them the instant the box is ticked read as the row
 * vanishing, so a ticked row first lingers in place, struck through, and then
 * moves; wherever it lands it fades in, so the eye can follow it.
 *
 * It goes by the ticks changing rather than by the box being pressed, so a
 * tick made on another phone looks the same, and the list doesn't jump just
 * as a thumb comes down on it.
 *
 * A row is unmounted when it moves, which would drop keyboard focus on the
 * page body. So focus goes to the next row of the list it left (or the one
 * before), and failing that to the "Crossed off" heading.
 */
export function useCrossOff(ticks: Ticks) {
  const [seen, setSeen] = useState(ticks);
  const [lingering, setLingering] = useState<ReadonlySet<string>>(() => new Set());
  const [arriving, setArriving] = useState<ReadonlySet<string>>(() => new Set());
  const leaving = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const landing = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** Rows whose box was pressed here. */
  const ours = useRef(new Set<string>());

  // During render, not after it: a row that moved for one frame and came back
  // would flicker.
  const on: string[] = [];
  const off: string[] = [];
  let sameRows = ticks.size === seen.size;
  for (const [key, ticked] of ticks) {
    const before = seen.get(key);
    if (before === undefined) sameRows = false;
    else if (before !== ticked) (ticked ? on : off).push(key);
  }
  if (!sameRows || on.length > 0 || off.length > 0) {
    setSeen(ticks);
    setLingering(withKeys(without(lingering, off), on));
    // Still in its place when it was unticked: nothing moved, nothing to animate.
    setArriving(withKeys(arriving, off.filter((key) => !lingering.has(key))));
  }

  useEffect(() => {
    const timers = leaving.current;
    for (const [key, timer] of timers) {
      if (lingering.has(key)) continue;
      clearTimeout(timer);
      timers.delete(key);
    }
    for (const key of lingering) {
      if (timers.has(key)) continue;
      const wait = ours.current.delete(key) ? LINGER_MS : LINGER_THEIRS_MS;
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          const focused = document.activeElement;
          if (focused instanceof HTMLInputElement && focused.dataset.row === key) moveFocusFrom(focused, "open");
          setLingering((prev) => without(prev, [key]));
          setArriving((prev) => withKeys(prev, [key]));
        }, wait)
      );
    }
  }, [lingering]);

  useEffect(() => {
    const timers = landing.current;
    for (const key of arriving) {
      if (timers.has(key)) continue;
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          setArriving((prev) => without(prev, [key]));
        }, ARRIVE_MS)
      );
    }
  }, [arriving]);

  useEffect(() => {
    const [a, b] = [leaving.current, landing.current];
    return () => {
      for (const timers of [a, b]) {
        timers.forEach((timer) => clearTimeout(timer));
        timers.clear();
      }
    };
  }, []);

  /** This row's box was just pressed here. Call it before the tick changes. */
  const pressed = useCallback(
    (key: string, input: HTMLInputElement, checked: boolean) => {
      if (checked) ours.current.add(key);
      else if (!lingering.has(key) && document.activeElement === input) moveFocusFrom(input, "done");
    },
    [lingering]
  );

  return {
    isLingering: (key: string) => lingering.has(key),
    isArriving: (key: string) => arriving.has(key),
    pressed,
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
