"use client";

import { useSyncExternalStore } from "react";
import { prefersReducedMotion } from "@/lib/shakeMotion";

function subscribe(onChange: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const onServer = () => false;

/**
 * Whether this person has asked their system for less motion.
 *
 * Right from the first render in the browser, rather than corrected just
 * after it. That matters to Chart.js: a line chart whose animation is switched
 * off once it has started stays drawn at the height it had reached.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, prefersReducedMotion, onServer);
}
