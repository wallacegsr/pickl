/**
 * Finds the waits in a method step — "simmer for 35 minutes", "rest 1 hr 20
 * min", "bake 1–2 hours" — so the cooking view can offer each as a timer.
 *
 * Pure and client-safe. Deliberately conservative: a timer that starts on a
 * number that wasn't a duration is worse than no chip at all, so only a
 * number (or a small number word) directly followed by a spelt-out unit
 * counts. Bare letters are not units here except "h" ("2h"); "m" and "s" are
 * too often something else (metres, sizes) to guess at.
 *
 * A range ("10–15 minutes", "1 to 2 hours") becomes a timer for the LOWER
 * bound, and says so: checking early costs a glance, checking late costs the
 * dinner.
 */

export interface StepDuration {
  /** Where the phrase sits in the step text, for highlighting. */
  start: number;
  end: number;
  /** The phrase as the recipe wrote it: "1 hr 20 min". */
  text: string;
  /** How long the timer runs for, in seconds. The lower bound of a range. */
  seconds: number;
  /** For a range, the upper bound in seconds; otherwise null. */
  maxSeconds: number | null;
}

/** The longest wait offered as a timer. Past this it is "overnight", not a timer. */
export const MAX_TIMER_SECONDS = 24 * 60 * 60;

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

const FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };

// A number: "35", "1.5", "1,5", "1½", "1 1/2", "1/2", "½", or a word above.
// Longest alternatives first so "1 1/2" is not read as "1".
const NUM =
  "(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔]|" +
  Object.keys(WORD_NUMBERS)
    .sort((a, b) => b.length - a.length)
    .join("|") +
  ")";

const UNITS = {
  hour: "hours?|hrs?|h",
  minute: "minutes?|mins?",
  second: "seconds?|secs?",
} as const;
const UNIT_SECONDS = { hour: 3600, minute: 60, second: 1 } as const;
type Unit = keyof typeof UNITS;

// One amount and its unit, optionally a range: "10-15 minutes", "1 to 2 hours",
// "10-minute" (as in "a 10-minute rest"). "half an hour" is its own case.
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\d.,/])(?:(half\\s+an?|half\\s+(?=hour))\\s*(hour)|(${NUM})(?:\\s*(?:–|—|-|to|or)\\s*(${NUM}))?[\\s-]*(${UNITS.hour}|${UNITS.minute}|${UNITS.second}))(?![\\p{L}])`,
  "giu"
);

function unitOf(word: string): Unit {
  const w = word.toLowerCase();
  if (new RegExp(`^(?:${UNITS.hour})$`).test(w)) return "hour";
  if (new RegExp(`^(?:${UNITS.minute})$`).test(w)) return "minute";
  return "second";
}

function numberOf(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(",", ".");
  if (s in WORD_NUMBERS) return WORD_NUMBERS[s];
  let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : null;
  m = s.match(/^(\d+)\/(\d+)$/);
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
  m = s.match(/^(\d+(?:\.\d+)?)?\s*([½¼¾⅓⅔])?$/);
  if (m && (m[1] || m[2])) return (m[1] ? Number(m[1]) : 0) + (m[2] ? FRACTIONS[m[2]] : 0);
  return null;
}

interface Piece {
  start: number;
  end: number;
  unit: Unit;
  low: number;
  high: number | null;
}

/**
 * Every duration in the text, in order. Adjacent pieces in falling units join
 * into one ("1 hour 20 minutes", "1 hr and 20 min", "2 minutes, 30 seconds").
 */
export function findDurations(text: string): StepDuration[] {
  const pieces: Piece[] = [];
  for (const m of text.matchAll(AMOUNT)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (m[1]) {
      pieces.push({ start, end, unit: "hour", low: 0.5, high: null });
      continue;
    }
    const low = numberOf(m[3]);
    const high = m[4] ? numberOf(m[4]) : null;
    if (low === null || low <= 0) continue;
    const unit = unitOf(m[5]);
    // "2-3 minutes" is a range; "1 to 2" only when the upper bound is bigger,
    // so "step 3 to 5 minutes" style mis-reads at least come out sensible.
    pieces.push({ start, end, unit, low, high: high !== null && high > low ? high : null });
  }

  const found: StepDuration[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const first = pieces[i];
    let end = first.end;
    let low = first.low * UNIT_SECONDS[first.unit];
    let high = first.high !== null ? first.high * UNIT_SECONDS[first.unit] : null;
    let unit = first.unit;
    // Join "1 hr" + "20 min": only a single amount (no range) followed by a
    // smaller unit, with nothing but "and" or a comma between them.
    while (high === null && i + 1 < pieces.length) {
      const next = pieces[i + 1];
      const gap = text.slice(end, next.start);
      if (next.high !== null || UNIT_SECONDS[next.unit] >= UNIT_SECONDS[unit] || !/^\s*(?:,|and|&)?\s*$/i.test(gap)) break;
      low += next.low * UNIT_SECONDS[next.unit];
      end = next.end;
      unit = next.unit;
      i++;
    }
    const seconds = Math.round(low);
    if (seconds < 1 || seconds > MAX_TIMER_SECONDS) continue;
    found.push({
      start: first.start,
      end,
      text: text.slice(first.start, end),
      seconds,
      maxSeconds: high !== null ? Math.round(high) : null,
    });
  }
  return found;
}

/** "1 hr 20 min", "35 min", "30 sec" — short enough for a chip. */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} hr`);
  if (m) parts.push(`${m} min`);
  if (s || parts.length === 0) parts.push(`${s} sec`);
  return parts.join(" ");
}

/** A countdown as a clock: "1:05:09", "34:12", "0:09". */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
