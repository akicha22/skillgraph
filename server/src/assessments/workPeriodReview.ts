/**
 * What a recruiter sees of a finished work week: marks and timing for each day, the day-by-day
 * trend, and the activity signals grouped by day. Pure functions, no database.
 *
 * Two rules keep the numbers honest:
 *  - A day only gets a percentage once every one of its criteria is marked. Unmarked is
 *    pending, never zero, so a half-marked day cannot drag the trend down.
 *  - The trend is descriptive. Each day has different tasks, so the day-to-day change says how
 *    the marks moved, not how much the candidate improved. Screens must word it that way.
 */

import { WORK_PERIOD_DAYS } from "./constants";

export type ReviewTask = {
  id: string;
  dayNumber: number | null;
  criteria: { maxMarks: number; score: number | null }[];
};

export type ReviewDayRow = {
  dayNumber: number;
  openedAt: Date | null;
  submittedAt: Date | null;
};

/** The per-task signals already produced by summariseActivity. */
export type ReviewTaskActivity = {
  taskId: string;
  saveCount: number;
  pasteCount: number;
  pastedChars: number;
  focusLostCount: number;
};

export type DayReview = {
  dayNumber: number;
  openedAt: string | null;
  submittedAt: string | null;
  /** Wall-clock minutes from the day opening to its submission. It includes time away. */
  elapsedMinutes: number | null;
  taskIds: string[];
  awarded: number;
  possible: number;
  scoredCriteria: number;
  criterionCount: number;
  /** Every criterion of the day is marked. */
  complete: boolean;
  /** Whole percentage, only when the day is complete. */
  percent: number | null;
};

export type WeekTrend = {
  status: "READY" | "NOT_ENOUGH_MARKED_DAYS";
  /** Days that are completely marked. */
  markedDays: number;
  /** Percent of the earliest and the latest completely marked day. Null until READY. */
  firstPercent: number | null;
  lastPercent: number | null;
  /** lastPercent minus firstPercent, in percentage points. */
  change: number | null;
  best: number | null;
  worst: number | null;
  /** best minus worst: how far apart the marked days were. */
  spread: number | null;
};

export type WeekReview = { days: DayReview[]; trend: WeekTrend };

export type DayActivity = {
  dayNumber: number;
  saveCount: number;
  pasteCount: number;
  pastedChars: number;
  focusLostCount: number;
};

const MINUTE_MS = 60 * 1000;

function elapsedMinutes(openedAt: Date | null, submittedAt: Date | null): number | null {
  if (!openedAt || !submittedAt) return null;
  return Math.max(0, Math.round((submittedAt.getTime() - openedAt.getTime()) / MINUTE_MS));
}

/** Days 1..WORK_PERIOD_DAYS, always all of them. Tasks without a valid day are left out. */
export function reviewWeek(tasks: ReviewTask[], dayRows: ReviewDayRow[]): WeekReview {
  const rowByDay = new Map(dayRows.map((row) => [row.dayNumber, row]));

  const days: DayReview[] = [];
  for (let dayNumber = 1; dayNumber <= WORK_PERIOD_DAYS; dayNumber += 1) {
    const dayTasks = tasks.filter((task) => task.dayNumber === dayNumber);
    let awarded = 0;
    let possible = 0;
    let scoredCriteria = 0;
    let criterionCount = 0;

    for (const task of dayTasks) {
      for (const criterion of task.criteria) {
        criterionCount += 1;
        possible += criterion.maxMarks;
        if (criterion.score !== null) {
          scoredCriteria += 1;
          awarded += criterion.score;
        }
      }
    }

    const complete = criterionCount > 0 && scoredCriteria === criterionCount;
    const row = rowByDay.get(dayNumber);
    days.push({
      dayNumber,
      openedAt: row?.openedAt ? row.openedAt.toISOString() : null,
      submittedAt: row?.submittedAt ? row.submittedAt.toISOString() : null,
      elapsedMinutes: elapsedMinutes(row?.openedAt ?? null, row?.submittedAt ?? null),
      taskIds: dayTasks.map((task) => task.id),
      awarded,
      possible,
      scoredCriteria,
      criterionCount,
      complete,
      percent: complete && possible > 0 ? Math.round((awarded / possible) * 100) : null,
    });
  }

  const marked = days.filter((day): day is DayReview & { percent: number } => day.percent !== null);
  if (marked.length < 2) {
    return {
      days,
      trend: {
        status: "NOT_ENOUGH_MARKED_DAYS",
        markedDays: marked.length,
        firstPercent: null,
        lastPercent: null,
        change: null,
        best: null,
        worst: null,
        spread: null,
      },
    };
  }

  const percents = marked.map((day) => day.percent);
  const first = marked[0].percent;
  const last = marked[marked.length - 1].percent;
  const best = Math.max(...percents);
  const worst = Math.min(...percents);
  return {
    days,
    trend: {
      status: "READY",
      markedDays: marked.length,
      firstPercent: first,
      lastPercent: last,
      change: last - first,
      best,
      worst,
      spread: best - worst,
    },
  };
}

/** Sums the per-task activity into days. Every day is returned, with zeroes when nothing happened. */
export function activityByDay(
  taskActivity: ReviewTaskActivity[],
  tasks: { id: string; dayNumber: number | null }[],
): DayActivity[] {
  const dayOfTask = new Map(tasks.map((task) => [task.id, task.dayNumber]));
  const days: DayActivity[] = [];
  for (let dayNumber = 1; dayNumber <= WORK_PERIOD_DAYS; dayNumber += 1) {
    days.push({ dayNumber, saveCount: 0, pasteCount: 0, pastedChars: 0, focusLostCount: 0 });
  }

  for (const row of taskActivity) {
    const dayNumber = dayOfTask.get(row.taskId);
    if (dayNumber === null || dayNumber === undefined) continue;
    const day = days[dayNumber - 1];
    if (!day) continue;
    day.saveCount += row.saveCount;
    day.pasteCount += row.pasteCount;
    day.pastedChars += row.pastedChars;
    day.focusLostCount += row.focusLostCount;
  }
  return days;
}
