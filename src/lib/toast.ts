/**
 * Short messages that appear over the page, wherever it is scrolled to.
 *
 * For the result of something the person just did. An alert at the top of a
 * page is off screen by the time a phone has scrolled to the button that
 * caused it, so "Couldn't save that" was said where nobody was looking.
 * Messages that belong to a form stay beside the form.
 *
 * A module store rather than a context: a toast can be raised from anywhere
 * without the caller sitting under a provider. Drawn by components/ui/Toasts.
 */

export type ToastTone = "success" | "info" | "error";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
  action?: ToastAction;
  /** When it goes away by itself. */
  durationMs: number;
}

/** Longer for what needs reading or acting on. Hover and focus pause it. */
const DURATION_MS: Record<ToastTone, number> = { success: 6_000, info: 7_000, error: 10_000 };
const ACTION_DURATION_MS = 10_000;
/** More than this at once is a wall, not a message; the oldest goes first. */
export const MAX_TOASTS = 3;

let toasts: readonly Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function publish(next: readonly Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function subscribeToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function currentToasts(): readonly Toast[] {
  return toasts;
}

const NONE: readonly Toast[] = [];
/** The server draws none, and neither does the first client render. */
export function serverToasts(): readonly Toast[] {
  return NONE;
}

/**
 * Shows a message and returns its id. The same text twice replaces the first,
 * with its time started over: ten failed ticks in a row are one problem.
 */
export function showToast(tone: ToastTone, text: string, action?: ToastAction): number {
  const toast: Toast = {
    id: nextId++,
    tone,
    text,
    action,
    durationMs: action ? Math.max(ACTION_DURATION_MS, DURATION_MS[tone]) : DURATION_MS[tone],
  };
  const others = toasts.filter((t) => !(t.tone === tone && t.text === text));
  publish([...others, toast].slice(-MAX_TOASTS));
  return toast.id;
}

export function dismissToast(id: number) {
  if (toasts.some((t) => t.id === id)) publish(toasts.filter((t) => t.id !== id));
}

/** Clears earlier results when a new attempt starts, so an old error can't sit beside a new success. */
export function clearToasts() {
  if (toasts.length > 0) publish([]);
}
