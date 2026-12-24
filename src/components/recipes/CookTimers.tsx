"use client";

import type { ReactNode } from "react";
import { Pause, Play, Timer, X } from "lucide-react";
import { convertText } from "@/lib/recipeAmounts";
import { findDurations, formatCountdown, formatDuration } from "@/lib/stepDurations";
import type { UnitSystem } from "@/lib/unitSystem";
import type { CookTimers } from "./useCookTimers";

/**
 * A step's text with its waits as timers, and the tray the running timers
 * live in. State is useCookTimers'; these only draw it.
 */

/**
 * The step, in the reader's units, with each wait it mentions ("simmer for 35
 * minutes") turned into the control that times it, in place. A separate "Start 35 min"
 * button under the step said the same thing twice and pushed the next step
 * down; the words themselves are where the eye already is.
 *
 * Tapping starts a countdown; while it runs the words carry the time left
 * and stop being a button, so the same wait can't be started twice. A timer
 * is known by where its words are in the recipe as written, so changing units
 * doesn't lose one that is running.
 */
export function StepText({
  stepIndex,
  text,
  units,
  timers,
}: {
  stepIndex: number;
  text: string;
  units: UnitSystem;
  timers: CookTimers;
}) {
  const durations = findDurations(text);
  if (durations.length === 0) return <>{convertText(text, units)}</>;

  const parts: ReactNode[] = [];
  let at = 0;
  for (const d of durations) {
    if (d.start > at) parts.push(convertText(text.slice(at, d.start), units));
    at = d.end;
    const source = `${stepIndex}:${d.start}`;
    const label = `Step ${stepIndex + 1} · ${formatDuration(d.seconds)}`;
    const existing = timers.timers.find((t) => t.source === source);
    const range = d.maxSeconds !== null ? `${formatDuration(d.seconds)}–${formatDuration(d.maxSeconds)}` : null;

    if (existing) {
      const paused = existing.endsAt === null && !existing.done;
      const left = formatCountdown(timers.remainingMs(existing));
      parts.push(
        <span
          key={source}
          role="timer"
          className={`pickl-step-timer is-running${existing.done ? " is-done" : ""}`}
          aria-label={`${label} timer: ${existing.done ? "done" : `${left} left${paused ? ", paused" : ""}`}`}
        >
          {d.text}
          <span className="pickl-step-timer-count" aria-hidden="true">
            <Timer size="1em" />
            {existing.done ? "Done!" : left}
            {paused && " paused"}
          </span>
        </span>
      );
      continue;
    }

    parts.push(
      <button
        key={source}
        type="button"
        className="pickl-step-timer"
        // A step can also be tapped to mark your place; starting a timer
        // shouldn't move it.
        onClick={(e) => {
          e.stopPropagation();
          timers.start(source, label, d.seconds);
        }}
        aria-label={
          range
            ? `Start ${timerPhrase(d.seconds)}, the low end of ${range}`
            : `Start ${timerPhrase(d.seconds)}`
        }
        title={
          range
            ? `The recipe says ${range}. The timer is set for the shorter time, so you can check early.`
            : `Start ${timerPhrase(d.seconds)}`
        }
      >
        <Timer size="1em" className="pickl-step-timer-icon" aria-hidden="true" />
        {d.text}
      </button>
    );
  }
  if (at < text.length) parts.push(convertText(text.slice(at), units));
  return <>{parts}</>;
}

/** "a 5-minute timer", "an 8-minute timer", "a timer for 1 hour 20 minutes". */
function timerPhrase(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const units = [
    [h, "hour"],
    [m, "minute"],
    [s, "second"],
  ].filter(([n]) => n) as [number, string][];
  if (units.length === 1) {
    const [n, unit] = units[0];
    // Said aloud, 8, 11, 18 and 80-odd start with a vowel sound.
    const article = /^8/.test(String(n)) || n === 11 || n === 18 ? "an" : "a";
    return `${article} ${n}-${unit} timer`;
  }
  return `a timer for ${units.map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`).join(" ")}`;
}

/**
 * The running timers, floating at the bottom corner of the screen (or of cook
 * mode, which renders its own copy because it traps focus inside itself).
 * Hidden when there are none.
 */
export function CookTimerTray({ timers, inCookMode = false }: { timers: CookTimers; inCookMode?: boolean }) {
  const done = timers.timers.filter((t) => t.done);
  return (
    <>
      {/* Spoken once when something rings, for anyone not looking at the tray. */}
      <div className="visually-hidden" aria-live="assertive" aria-atomic="true">
        {done.length > 0 ? `Time's up: ${done.map((t) => t.label).join(", ")}` : ""}
      </div>
      {timers.timers.length > 0 && (
        <aside className={`pickl-timer-tray${inCookMode ? " is-cook-mode" : ""}`} aria-label="Timers">
          <ul className="list-unstyled mb-0">
            {timers.timers.map((t) => {
              const paused = !t.done && t.endsAt === null;
              return (
                <li key={t.id} className={`pickl-timer-row${t.done ? " is-done" : ""}`}>
                  <div className="pickl-timer-info">
                    <span className="pickl-timer-label">{t.label}</span>
                    <span className="pickl-timer-time" aria-hidden={t.done}>
                      {t.done ? "Time's up!" : formatCountdown(timers.remainingMs(t))}
                      {paused && <span className="pickl-timer-paused"> paused</span>}
                    </span>
                  </div>
                  {t.done ? (
                    <button type="button" className="btn btn-sm btn-light" onClick={() => timers.remove(t.id)}>
                      OK
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="pickl-timer-btn"
                        onClick={() => (paused ? timers.resume(t.id) : timers.pause(t.id))}
                        aria-label={paused ? `Resume ${t.label}` : `Pause ${t.label}`}
                        title={paused ? "Resume" : "Pause"}
                      >
                        {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
                      </button>
                      <button
                        type="button"
                        className="pickl-timer-btn"
                        onClick={() => timers.remove(t.id)}
                        aria-label={`Cancel ${t.label}`}
                        title="Cancel"
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </aside>
      )}
    </>
  );
}
