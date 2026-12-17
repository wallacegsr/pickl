"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The kitchen timers started from a recipe's steps.
 *
 * Several can run at once (the rice and the sauce), and they belong to the
 * recipe rather than to a step, so moving between steps — or in and out of
 * cook mode — never stops one. They are kept in sessionStorage per recipe as
 * END TIMES, not as a count of ticks: a reload, a phone that slept, or a tab
 * the browser throttled in the background all come back showing the right
 * time left, and a timer that ran out meanwhile shows as done.
 *
 * When one finishes: a short chime (Web Audio, so no sound file), a buzz where
 * the device can, and the tab's title flashes until it is dismissed — which is
 * what catches the eye when the recipe is in a background tab.
 */

export interface CookTimer {
  id: string;
  /** Which chip started it ("step:offset"), so the chip can show its countdown. */
  source: string;
  /** "Step 3 · 35 min". */
  label: string;
  totalMs: number;
  /** When it will ring, while running. Null while paused or done. */
  endsAt: number | null;
  /** Time left when paused. */
  remainingMs: number;
  done: boolean;
}

export interface CookTimers {
  timers: CookTimer[];
  /** The clock the countdowns are drawn against; ticks while any timer runs. */
  now: number;
  start: (source: string, label: string, seconds: number) => void;
  pause: (id: string) => void;
  resume: (id: string) => void;
  /** Stops and removes a timer, running or done. */
  remove: (id: string) => void;
  remainingMs: (timer: CookTimer) => number;
}

let audio: AudioContext | null = null;

/**
 * Creates or wakes the audio context. Browsers only let a page start audio
 * after the person has done something, so this runs from the tap that starts
 * or resumes a timer; the chime later plays on the context it unlocked.
 */
function primeAudio() {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;
  }
}

/** Three short rising beeps. Quiet enough not to startle, distinct enough to notice over a fan. */
function chime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    if (ctx.state === "suspended") void ctx.resume();
    [0, 0.25, 0.5].forEach((offset, i) => {
      const at = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = [660, 880, 1100][i];
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.22);
    });
  } catch {
    // No audio here: the buzz and the title still say it.
  }
  try {
    navigator.vibrate?.([200, 100, 200, 100, 400]);
  } catch {
    // Not a phone, or vibration is blocked.
  }
}

function remaining(timer: CookTimer, now: number): number {
  if (timer.done) return 0;
  return timer.endsAt !== null ? Math.max(0, timer.endsAt - now) : timer.remainingMs;
}

function isTimer(value: unknown): value is CookTimer {
  const t = value as CookTimer;
  return (
    Boolean(t) &&
    typeof t.id === "string" &&
    typeof t.source === "string" &&
    typeof t.label === "string" &&
    typeof t.totalMs === "number" &&
    (t.endsAt === null || typeof t.endsAt === "number") &&
    typeof t.remainingMs === "number" &&
    typeof t.done === "boolean"
  );
}

export function useCookTimers(recipeKey: string): CookTimers {
  const storageKey = `pickl-timers-${recipeKey}`;
  const [timers, setTimers] = useState<CookTimer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  // The source of truth for handlers and the ticker, so neither acts on a
  // stale render's list; state mirrors it for rendering.
  const ref = useRef<CookTimer[]>([]);

  const commit = useCallback(
    (next: CookTimer[]) => {
      ref.current = next;
      setTimers(next);
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the timers still run for this view.
      }
    },
    [storageKey]
  );

  /** Marks finished timers done and rings once for them. */
  const settle = useCallback(
    (at: number) => {
      const finished = ref.current.filter((t) => !t.done && t.endsAt !== null && t.endsAt <= at);
      if (finished.length === 0) return;
      const ids = new Set(finished.map((t) => t.id));
      commit(ref.current.map((t) => (ids.has(t.id) ? { ...t, done: true, endsAt: null, remainingMs: 0 } : t)));
      chime();
    },
    [commit]
  );

  // Restore after a reload. sessionStorage is only readable after mount.
  useEffect(() => {
    let saved: CookTimer[] = [];
    try {
      const parsed = JSON.parse(window.sessionStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(parsed)) saved = parsed.filter(isTimer);
    } catch {
      // Nothing usable saved.
    }
    ref.current = saved;
    // Restoring from storage is an external-system sync, as in RecipeCookingView.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimers(saved);
    setNow(Date.now());
    settle(Date.now());
  }, [storageKey, settle]);

  const running = timers.some((t) => !t.done && t.endsAt !== null);
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      settle(at);
    };
    const interval = window.setInterval(tick, 1000);
    // Coming back to the tab redraws at once rather than on the next tick.
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running, settle]);

  // Flash the tab title while anything has rung and not been dismissed.
  const ringing = timers.filter((t) => t.done);
  const ringingLabel = ringing.length === 1 ? ringing[0].label : ringing.length > 1 ? `${ringing.length} timers` : null;
  useEffect(() => {
    if (!ringingLabel) return;
    const original = document.title;
    let on = false;
    const flash = window.setInterval(() => {
      on = !on;
      document.title = on ? `⏰ Time's up · ${ringingLabel}` : original;
    }, 1000);
    return () => {
      window.clearInterval(flash);
      document.title = original;
    };
  }, [ringingLabel]);

  const start = useCallback(
    (source: string, label: string, seconds: number) => {
      primeAudio();
      const at = Date.now();
      setNow(at);
      commit([
        ...ref.current,
        {
          id: `${source}:${at}`,
          source,
          label,
          totalMs: seconds * 1000,
          endsAt: at + seconds * 1000,
          remainingMs: seconds * 1000,
          done: false,
        },
      ]);
    },
    [commit]
  );

  const pause = useCallback(
    (id: string) => {
      const at = Date.now();
      commit(
        ref.current.map((t) =>
          t.id === id && t.endsAt !== null && !t.done ? { ...t, remainingMs: Math.max(0, t.endsAt - at), endsAt: null } : t
        )
      );
    },
    [commit]
  );

  const resume = useCallback(
    (id: string) => {
      primeAudio();
      const at = Date.now();
      setNow(at);
      commit(ref.current.map((t) => (t.id === id && t.endsAt === null && !t.done ? { ...t, endsAt: at + t.remainingMs } : t)));
    },
    [commit]
  );

  const remove = useCallback((id: string) => commit(ref.current.filter((t) => t.id !== id)), [commit]);

  return { timers, now, start, pause, resume, remove, remainingMs: (t) => remaining(t, now) };
}
