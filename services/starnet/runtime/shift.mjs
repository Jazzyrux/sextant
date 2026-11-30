/**
 * Shift windows.
 *
 * A team is not a room and a pause is not a state to animate: it is a wall
 * clock interval during which the scheduler may claim that team's jobs. The
 * evaluator is deliberately timezone-aware and dependency-free so the same
 * result is produced by the CLI, the server and the tests.
 *
 * Days are ISO weekdays: 1 = Monday ... 7 = Sunday. A window whose start is
 * greater than its end crosses midnight; the after-midnight part belongs to
 * the previous day's shift.
 */

const WEEKDAYS = Object.freeze({
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
});

const formatters = new Map();

function formatter(timeZone) {
  const key = String(timeZone || 'UTC');
  let cached = formatters.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat('en-GB', {
      timeZone: key,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(key, cached);
  }
  return cached;
}

/** Parse `09:30`, `9:30`, or a minute count into 0..1440. */
export function parseMinute(value, fallback = 0) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(1440, Math.round(value)));
  }
  const match = String(value ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 24 || minute > 59 || (hour === 24 && minute !== 0)) return fallback;
  return hour * 60 + minute;
}

export function formatMinute(value) {
  const minute = Math.max(0, Math.min(1440, Math.round(Number(value) || 0)));
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** Local weekday and minute-of-day for an instant in one timezone. */
export function localClock(at = Date.now(), timeZone = 'UTC') {
  const parts = formatter(timeZone).formatToParts(new Date(at));
  const get = (type) => parts.find((part) => part.type === type)?.value;
  const day = WEEKDAYS[get('weekday')] || 1;
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute')) || 0;
  return { day, minutes: hour * 60 + minute };
}

export function normalizeShift(shift = {}) {
  const days = Array.isArray(shift.days)
    ? shift.days
    : String(shift.days ?? '1,2,3,4,5,6,7')
        .split(',')
        .map((value) => Number(value.trim()));
  const cleanDays = [...new Set(days.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7))];
  const start = parseMinute(shift.start ?? shift.startMinute ?? 0, 0);
  const end = parseMinute(shift.end ?? shift.endMinute ?? 1440, 1440);
  return {
    days: cleanDays.length ? cleanDays.sort((a, b) => a - b) : [1, 2, 3, 4, 5, 6, 7],
    start,
    end,
    timeZone: String(shift.timeZone || shift.timezone || 'UTC'),
  };
}

/**
 * Is one normalized shift open at `at`?
 *
 * `start === end` means all day on the listed days, not a zero-length window.
 */
export function isShiftActive(shift, at = Date.now()) {
  const value = normalizeShift(shift);
  const { day, minutes } = localClock(at, value.timeZone);
  const on = (weekday) => value.days.includes(weekday);

  if (value.start === value.end) return on(day);
  if (value.start < value.end) {
    return on(day) && minutes >= value.start && minutes < value.end;
  }

  // Crosses midnight: the morning side belongs to the previous day's shift.
  if (minutes >= value.start) return on(day);
  if (minutes < value.end) return on(day === 1 ? 7 : day - 1);
  return false;
}

/** A team without a shift is always available; one with shifts needs an open one. */
export function isTeamActive(shifts, at = Date.now()) {
  if (!Array.isArray(shifts) || shifts.length === 0) return true;
  return shifts.some((shift) => isShiftActive(shift, at));
}

/** Human-readable windows, used by the CLI and the status route. */
export function describeShifts(shifts) {
  if (!Array.isArray(shifts) || shifts.length === 0) return ['24/7'];
  return shifts.map((raw) => {
    const shift = normalizeShift(raw);
    const days = shift.days.join(',');
    return `${days} ${formatMinute(shift.start)}–${formatMinute(shift.end)} ${shift.timeZone}`;
  });
}
