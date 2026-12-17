"use client";

import { Pause, Play, Timer, X } from "lucide-react";
import { findDurations, formatCountdown, formatDuration } from "@/lib/stepDurations";
import type { CookTimers } from "./useCookTimers";

/**
 * The timer chips under a step, and the tray the running timers live in.
 * State is useCookTimers'; these only draw it.
 */

/**
 * One chip per wait the step mentions ("35 minutes" → "35 min"). Tapping
 * starts a countdown; while it runs the chip shows the time left instead, so
 * the same wait can't be started twice by a second tap.
 */
export function TimerChips({
  stepIndex,
  text,
  timers,
  large = false,
}: {
  stepIndex: number;
  text: string;
  timers: CookTimers;
  /** Cook mode's bigger touch targets. */
  large?: boolean;
}) {
  const durations = findDurations(text);
  if (durations.length === 0) return null;
  return (
    <div className={`pickl-timer-chips d-flex flex-wrap gap-2${large ? " is-large" : ""}`}>
      {durations.map((d) => {
        const source = `${stepIndex}:${d.start}`;
        const label = `Step ${stepIndex + 1} · ${formatDuration(d.seconds)}`;
        const existing = timers.timers.find((t) => t.source === source);
        const range = d.maxSeconds !== null ? `${formatDuration(d.seconds)}–${formatDuration(d.maxSeconds)}` : null;
        if (existing) {
          return (
            <span
              key={source}
              className={`pickl-timer-chip is-running${existing.done ? " is-done" : ""}`}
              aria-label={`${label} timer: ${existing.done ? "done" : `${formatCountdown(timers.remainingMs(existing))} left`}`}
            >
              <Timer size={large ? 20 : 16} aria-hidden="true" />
              {existing.done ? "Done!" : formatCountdown(timers.remainingMs(existing))}
              {existing.endsAt === null && !existing.done && <span className="small"> (paused)</span>}
            </span>
          );
        }
        return (
          <button
            key={source}
            type="button"
            className="pickl-timer-chip"
            onClick={() => timers.start(source, label, d.seconds)}
            title={
              range
                ? `The recipe says ${range}. The timer is set for the shorter time, so you can check early.`
                : `Start a ${formatDuration(d.seconds)} timer`
            }
          >
            <Timer size={large ? 20 : 16} aria-hidden="true" />
            <span>
              Start {formatDuration(d.seconds)}
              {range && <span className="pickl-timer-chip-note"> (low end of {range})</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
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
