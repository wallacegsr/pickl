"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Keeps the screen on while `wanted`, with the Screen Wake Lock API.
 *
 * The browser drops the lock whenever the page is hidden (another app, the
 * screen switched off by hand), and does not take it back on its own, so this
 * asks again each time the page becomes visible while it is still wanted.
 *
 * `supported` is false on the server and in browsers without the API (older
 * Firefox, some in-app browsers); the caller hides its control then rather
 * than offering a switch that does nothing. A request can still be refused
 * (low battery mode, say); `active` says whether the lock is actually held.
 */

const subscribeNever = () => () => undefined;
const hasWakeLock = () => typeof navigator !== "undefined" && "wakeLock" in navigator;
const onServer = () => false;

export function useWakeLock(wanted: boolean): { supported: boolean; active: boolean } {
  const supported = useSyncExternalStore(subscribeNever, hasWakeLock, onServer);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!wanted || !supported) return;
    let sentinel: WakeLockSentinel | null = null;
    let stopped = false;

    async function acquire() {
      if (stopped || sentinel || document.visibilityState !== "visible") return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (stopped) {
          void lock.release();
          return;
        }
        sentinel = lock;
        setHeld(true);
        lock.addEventListener("release", () => {
          if (sentinel === lock) sentinel = null;
          setHeld(false);
        });
      } catch {
        // Refused: the screen just behaves as it normally would.
        setHeld(false);
      }
    }

    const onVisibility = () => void acquire();
    document.addEventListener("visibilitychange", onVisibility);
    void acquire();
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisibility);
      // Its "release" listener clears `held`.
      void sentinel?.release();
      sentinel = null;
    };
  }, [wanted, supported]);

  return { supported, active: supported && wanted && held };
}
