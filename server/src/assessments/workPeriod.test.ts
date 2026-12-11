import test from "node:test";
import assert from "node:assert/strict";
import {
  canEditDay,
  currentDay,
  getDayStates,
  groupTasksByDay,
  nextDayToOpen,
  validateWorkPeriodTasks,
  type AttemptDayRow,
  type WorkPeriodTask,
} from "./workPeriod";

const start = new Date("2026-11-20T09:00:00Z");

function opened(dayNumber: number): AttemptDayRow {
  return { dayNumber, openedAt: start, submittedAt: null };
}

function submitted(dayNumber: number): AttemptDayRow {
  return { dayNumber, openedAt: start, submittedAt: new Date("2026-11-20T17:00:00Z") };
}

test("opens one day at a time from nothing opened to day 5 submitted", () => {
  const days: AttemptDayRow[] = [];

  assert.equal(nextDayToOpen(days), 1);
  assert.equal(currentDay(days), null);

  for (let dayNumber = 1; dayNumber <= 5; dayNumber += 1) {
    days.push(opened(dayNumber));
    assert.equal(currentDay(days), dayNumber);
    assert.equal(nextDayToOpen(days), null);
    assert.equal(canEditDay(days, dayNumber), true);

    days[days.length - 1] = submitted(dayNumber);
    assert.equal(currentDay(days), null);
    assert.equal(canEditDay(days, dayNumber), false);
    assert.equal(nextDayToOpen(days), dayNumber === 5 ? null : dayNumber + 1);
  }

  assert.deepEqual(
    getDayStates(days).map((day) => day.state),
    ["SUBMITTED", "SUBMITTED", "SUBMITTED", "SUBMITTED", "SUBMITTED"],
  );
});

test("blocks editing after the day is submitted", () => {
  const days = [submitted(1)];

  assert.equal(canEditDay(days, 1), false);
  assert.equal(currentDay(days), null);
});

test("blocks editing on a locked day", () => {
  const days = [opened(2)];

  assert.equal(canEditDay(days, 1), false);
  assert.equal(canEditDay(days, 3), false);
  assert.equal(canEditDay(days, 2), true);
  assert.equal(currentDay(days), 2);
});

test("day states cover every day, locked until opened", () => {
  const days = [submitted(1), opened(2)];

  assert.deepEqual(getDayStates(days), [
    { dayNumber: 1, state: "SUBMITTED" },
    { dayNumber: 2, state: "OPEN" },
    { dayNumber: 3, state: "LOCKED" },
    { dayNumber: 4, state: "LOCKED" },
    { dayNumber: 5, state: "LOCKED" },
  ]);
});

test("groups tasks by day in position order", () => {
  const tasks: WorkPeriodTask[] = [
    { position: 3, dayNumber: 2 },
    { position: 1, dayNumber: 1 },
    { position: 2, dayNumber: 1 },
  ];

  const grouped = groupTasksByDay(tasks);

  assert.deepEqual(
    grouped.map((day) => day.dayNumber),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    grouped[0].tasks.map((task) => task.position),
    [1, 2],
  );
  assert.deepEqual(
    grouped[1].tasks.map((task) => task.position),
    [3],
  );
  assert.deepEqual(grouped[4].tasks, []);
});

test("validation catches a missing day, a null day number and day 6", () => {
  const full: WorkPeriodTask[] = [
    { position: 1, dayNumber: 1 },
    { position: 2, dayNumber: 2 },
    { position: 3, dayNumber: 3 },
    { position: 4, dayNumber: 4 },
    { position: 5, dayNumber: 5 },
  ];
  assert.deepEqual(validateWorkPeriodTasks(full), []);

  assert.deepEqual(validateWorkPeriodTasks(full.filter((task) => task.dayNumber !== 4)), [
    "Day 4 has no tasks.",
  ]);

  assert.deepEqual(validateWorkPeriodTasks([...full, { position: 6, dayNumber: null }]), [
    "Task at position 6 has no day number.",
  ]);

  assert.deepEqual(
    validateWorkPeriodTasks([
      { position: 1, dayNumber: 1 },
      { position: 2, dayNumber: 2 },
      { position: 3, dayNumber: 3 },
      { position: 4, dayNumber: 4 },
      { position: 5, dayNumber: 6 },
    ]),
    ["Day 5 has no tasks.", "Task at position 5 has day number 6; it must be 1 to 5."],
  );
});
