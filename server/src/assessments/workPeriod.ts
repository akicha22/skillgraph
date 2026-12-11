/**
 * Pure rules for a WORK_PERIOD attempt: which tasks belong to which day, and which day the
 * candidate may work on. Nothing here reads or writes the database.
 */

import { WORK_PERIOD_DAYS } from "./constants";

/** A task, reduced to the fields the day rules need. */
export type WorkPeriodTask = {
  position: number;
  dayNumber: number | null;
};

/** One stored AttemptDay row. A day with no row has never been opened. */
export type AttemptDayRow = {
  dayNumber: number;
  openedAt: Date;
  submittedAt: Date | null;
};

export type DayState = "LOCKED" | "OPEN" | "SUBMITTED";

export type DayTasks<T extends WorkPeriodTask> = {
  dayNumber: number;
  tasks: T[];
};

export type DayStatus = {
  dayNumber: number;
  state: DayState;
};

/** Every day 1..WORK_PERIOD_DAYS is present, even when it has no tasks. */
export function allDays(): number[] {
  return Array.from({ length: WORK_PERIOD_DAYS }, (_, index) => index + 1);
}

/**
 * Tasks grouped under days 1..WORK_PERIOD_DAYS, each group ordered by position. A task with no
 * day number belongs to no group, so it is left out here and reported by the validator.
 */
export function groupTasksByDay<T extends WorkPeriodTask>(tasks: T[]): DayTasks<T>[] {
  return allDays().map((dayNumber) => ({
    dayNumber,
    tasks: tasks
      .filter((task) => task.dayNumber === dayNumber)
      .sort((a, b) => a.position - b.position),
  }));
}

/** Human-readable problems with a WORK_PERIOD task list. An empty list means it is valid. */
export function validateWorkPeriodTasks(tasks: WorkPeriodTask[]): string[] {
  const problems: string[] = [];

  for (const dayNumber of allDays()) {
    if (!tasks.some((task) => task.dayNumber === dayNumber)) {
      problems.push(`Day ${dayNumber} has no tasks.`);
    }
  }

  const ordered = [...tasks].sort((a, b) => a.position - b.position);
  for (const task of ordered) {
    if (task.dayNumber === null) {
      problems.push(`Task at position ${task.position} has no day number.`);
    } else if (task.dayNumber < 1 || task.dayNumber > WORK_PERIOD_DAYS) {
      problems.push(
        `Task at position ${task.position} has day number ${task.dayNumber}; it must be 1 to ${WORK_PERIOD_DAYS}.`,
      );
    }
  }

  return problems;
}

function rowFor(days: AttemptDayRow[], dayNumber: number): AttemptDayRow | undefined {
  return days.find((day) => day.dayNumber === dayNumber);
}

/** For each day 1..WORK_PERIOD_DAYS: LOCKED, OPEN (opened, not submitted) or SUBMITTED. */
export function getDayStates(days: AttemptDayRow[]): DayStatus[] {
  return allDays().map((dayNumber) => {
    const row = rowFor(days, dayNumber);
    const state: DayState = !row ? "LOCKED" : row.submittedAt ? "SUBMITTED" : "OPEN";
    return { dayNumber, state };
  });
}

/**
 * The day the candidate has open, or null. Only one day is open at a time; if stored rows say
 * otherwise the lowest number wins.
 */
export function currentDay(days: AttemptDayRow[]): number | null {
  const open = getDayStates(days).filter((day) => day.state === "OPEN");
  return open.length === 0 ? null : open[0].dayNumber;
}

/** True only when that day is OPEN. */
export function canEditDay(days: AttemptDayRow[], dayNumber: number): boolean {
  const row = rowFor(days, dayNumber);
  return row !== undefined && row.submittedAt === null;
}

/**
 * The day to open next: day 1 when nothing is open yet, otherwise the day after a submitted day
 * that has not been opened. Null when a day is already open or every day is done.
 */
export function nextDayToOpen(days: AttemptDayRow[]): number | null {
  if (currentDay(days) !== null) return null;

  for (const dayNumber of allDays()) {
    const row = rowFor(days, dayNumber);
    if (row) continue;
    if (dayNumber === 1) return 1;
    const previous = rowFor(days, dayNumber - 1);
    if (previous && previous.submittedAt) return dayNumber;
  }

  return null;
}
