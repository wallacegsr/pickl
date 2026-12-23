"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import {
  currentToasts,
  dismissToast,
  serverToasts,
  subscribeToasts,
  type Toast,
  type ToastTone,
} from "@/lib/toast";

const ICONS: Record<ToastTone, typeof Info> = {
  success: CircleCheck,
  info: Info,
  error: CircleAlert,
};

const noopSubscribe = () => () => {};

/**
 * Draws the messages raised through src/lib/toast.ts, above everything else
 * on the page, sheets included. Mounted once, in the app layout.
 *
 * Two live regions, always present and usually empty: a screen reader only
 * announces what is added to a region it already knows about, and an error
 * should interrupt where "Saved" should wait its turn.
 */
export default function Toasts() {
  const toasts = useSyncExternalStore(subscribeToasts, currentToasts, serverToasts);
  // Portalled to <body>, which does not exist while rendering on the server.
  const body = useSyncExternalStore(noopSubscribe, () => document.body, () => null);
  if (!body) return null;

  const errors = toasts.filter((t) => t.tone === "error");
  const others = toasts.filter((t) => t.tone !== "error");
  return createPortal(
    <div className="pickl-toasts">
      <div role="status" aria-live="polite">
        {others.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </div>
      <div role="alert" aria-live="assertive">
        {errors.map((toast) => (
          <ToastCard key={toast.id} toast={toast} />
        ))}
      </div>
    </div>,
    body
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const Icon = ICONS[toast.tone];
  // Reading it, or reaching for its button, stops the clock.
  const [held, setHeld] = useState(false);
  const remaining = useRef(toast.durationMs);

  useEffect(() => {
    if (held) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => dismissToast(toast.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      // Never less than a moment, or letting go would dismiss it at once.
      remaining.current = Math.max(1_500, remaining.current - (Date.now() - startedAt));
    };
  }, [held, toast.id]);

  return (
    <div
      className={`pickl-toast pickl-toast-${toast.tone}`}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <Icon size={18} aria-hidden="true" className="pickl-toast-icon" />
      <span className="pickl-toast-text">{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          className="pickl-toast-action"
          onClick={() => {
            toast.action?.run();
            dismissToast(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className="pickl-toast-close" aria-label="Dismiss" onClick={() => dismissToast(toast.id)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
