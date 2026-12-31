/**
 * Quiz Schedule Helper (WIB / Asia/Jakarta, UTC+7)
 * Format: "HH:MM" (24-hour)
 */

export type QuizScheduleStatus =
  | 'no_schedule'
  | 'scheduled_waiting'
  | 'scheduled_open'
  | 'scheduled_expired';

export interface QuizScheduleEvaluation {
  status: QuizScheduleStatus;
  hasSchedule: boolean;
  isCurrentlyOpen: boolean;
  shouldAutoPublish: boolean;
  shouldAutoArchive: boolean;
  currentWIB: string;
  label: string;
}

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidHHMM(value?: string | null): value is string {
  return typeof value === 'string' && HHMM_REGEX.test(value.trim());
}

export function parseHHMMToMinutes(value?: string | null): number | null {
  if (!isValidHHMM(value)) return null;
  const [h, m] = value.trim().split(':').map(Number);
  return h * 60 + m;
}

export function getCurrentWIBString(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = formatter.formatToParts(date);
    const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hour === '24' ? '00' : hour}:${minute}`;
  } catch {
    // Fallback UTC+7 calculation
    const wibMs = date.getTime() + 7 * 60 * 60 * 1000;
    const wibDate = new Date(wibMs);
    const hh = String(wibDate.getUTCHours()).padStart(2, '0');
    const mm = String(wibDate.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
}

export function getCurrentWIBMinutes(date: Date = new Date()): number {
  return parseHHMMToMinutes(getCurrentWIBString(date)) ?? 0;
}

export function evaluateQuizSchedule(
  quiz: {
    is_published?: boolean;
    start_time?: string | null;
    end_time?: string | null;
  },
  now: Date = new Date()
): QuizScheduleEvaluation {
  const currentWIB = getCurrentWIBString(now);
  const currentMin = parseHHMMToMinutes(currentWIB) ?? 0;
  const startMin = parseHHMMToMinutes(quiz.start_time);
  const endMin = parseHHMMToMinutes(quiz.end_time);

  if (startMin === null || endMin === null || startMin === endMin) {
    return {
      status: 'no_schedule',
      hasSchedule: false,
      isCurrentlyOpen: Boolean(quiz.is_published),
      shouldAutoPublish: false,
      shouldAutoArchive: false,
      currentWIB,
      label: quiz.is_published ? 'Online (Manual)' : 'Arsip (Manual)'
    };
  }

  let isInWindow = false;
  let status: QuizScheduleStatus = 'scheduled_waiting';

  if (startMin < endMin) {
    // Normal same-day window, e.g. 08:00 - 10:00
    isInWindow = currentMin >= startMin && currentMin < endMin;
    if (isInWindow) {
      status = 'scheduled_open';
    } else if (currentMin < startMin) {
      status = 'scheduled_waiting';
    } else {
      status = 'scheduled_expired';
    }
  } else {
    // Overnight window, e.g. 22:00 - 02:00
    isInWindow = currentMin >= startMin || currentMin < endMin;
    status = isInWindow ? 'scheduled_open' : 'scheduled_waiting';
  }

  const label =
    status === 'scheduled_open'
      ? `Berlangsung (${quiz.start_time}–${quiz.end_time} WIB)`
      : status === 'scheduled_waiting'
        ? `Terjadwal (${quiz.start_time}–${quiz.end_time} WIB)`
        : `Selesai / Arsip Otomatis (${quiz.start_time}–${quiz.end_time} WIB)`;

  return {
    status,
    hasSchedule: true,
    isCurrentlyOpen: isInWindow,
    shouldAutoPublish: isInWindow && !quiz.is_published,
    shouldAutoArchive: !isInWindow && Boolean(quiz.is_published),
    currentWIB,
    label
  };
}

/**
 * Compute remaining seconds until end_time (WIB / Asia/Jakarta).
 * Returns null if no valid schedule is configured.
 * Handles both same-day (08:00–10:00) and overnight (22:00–02:00) windows.
 */
export function getSecondsUntilWIBEnd(
  startTime?: string | null,
  endTime?: string | null,
  now: Date = new Date()
): number | null {
  const startMin = parseHHMMToMinutes(startTime);
  const endMin = parseHHMMToMinutes(endTime);
  if (endMin === null) return null;

  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const parts = formatter.formatToParts(now);
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const s = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
    const nowSec = (h === 24 ? 0 : h) * 3600 + m * 60 + s;
    const endSec = endMin * 60;

    if (startMin !== null && startMin > endMin) {
      // Overnight window: if currently >= startMin, end is next day
      if (nowSec >= startMin * 60) {
        return 24 * 3600 - nowSec + endSec;
      }
      return Math.max(0, endSec - nowSec);
    }

    return Math.max(0, endSec - nowSec);
  } catch {
    const wibDate = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const nowSec =
      wibDate.getUTCHours() * 3600 + wibDate.getUTCMinutes() * 60 + wibDate.getUTCSeconds();
    const endSec = endMin * 60;
    if (startMin !== null && startMin > endMin && nowSec >= startMin * 60) {
      return 24 * 3600 - nowSec + endSec;
    }
    return Math.max(0, endSec - nowSec);
  }
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}
