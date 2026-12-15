import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { activityByDay, reviewWeek, type ReviewTask } from "./workPeriodReview.js";

const marked = (day: number, id: string, scores: (number | null)[], max = 5): ReviewTask => ({
  id,
  dayNumber: day,
  criteria: scores.map((score) => ({ maxMarks: max, score })),
});

describe("reviewWeek", () => {
  it("always returns all five days, even with no tasks or rows", () => {
    const { days, trend } = reviewWeek([], []);
    assert.deepEqual(days.map((d) => d.dayNumber), [1, 2, 3, 4, 5]);
    assert.ok(days.every((d) => d.percent === null && !d.complete && d.criterionCount === 0));
    assert.equal(trend.status, "NOT_ENOUGH_MARKED_DAYS");
    assert.equal(trend.markedDays, 0);
  });

  it("gives a day a percentage only when every criterion is marked (unmarked is not zero)", () => {
    const { days } = reviewWeek(
      [marked(1, "t1", [5, 5]), marked(2, "t2", [4, null]), marked(3, "t3", [0, 0])],
      [],
    );
    assert.equal(days[0].percent, 100);
    assert.equal(days[0].complete, true);
    assert.equal(days[1].percent, null);
    assert.equal(days[1].complete, false);
    assert.equal(days[1].awarded, 4);
    assert.equal(days[1].scoredCriteria, 1);
    assert.equal(days[1].criterionCount, 2);
    assert.equal(days[2].percent, 0, "marked zeros are a real zero");
  });

  it("sums several tasks on one day and rounds the percentage", () => {
    const { days } = reviewWeek(
      [marked(2, "a", [3, 2], 4), marked(2, "b", [1], 4)],
      [],
    );
    // awarded 6 of 12 possible
    assert.equal(days[1].awarded, 6);
    assert.equal(days[1].possible, 12);
    assert.equal(days[1].percent, 50);
    assert.deepEqual(days[1].taskIds, ["a", "b"]);
    const odd = reviewWeek([marked(1, "x", [2], 3)], []);
    assert.equal(odd.days[0].percent, 67);
  });

  it("does not treat a day with no criteria as complete", () => {
    const { days } = reviewWeek([{ id: "t", dayNumber: 1, criteria: [] }], []);
    assert.equal(days[0].complete, false);
    assert.equal(days[0].percent, null);
  });

  it("ignores tasks with no valid day", () => {
    const { days } = reviewWeek(
      [
        { id: "none", dayNumber: null, criteria: [{ maxMarks: 5, score: 5 }] },
        { id: "six", dayNumber: 6, criteria: [{ maxMarks: 5, score: 5 }] },
        marked(1, "ok", [5]),
      ],
      [],
    );
    assert.equal(days.reduce((sum, d) => sum + d.criterionCount, 0), 1);
  });

  it("reports elapsed minutes only when the day was opened and submitted", () => {
    const opened = new Date("2026-12-15T09:00:00Z");
    const { days } = reviewWeek(
      [],
      [
        { dayNumber: 1, openedAt: opened, submittedAt: new Date("2026-12-15T10:30:20Z") },
        { dayNumber: 2, openedAt: opened, submittedAt: null },
        { dayNumber: 3, openedAt: null, submittedAt: null },
      ],
    );
    assert.equal(days[0].elapsedMinutes, 90);
    assert.equal(days[0].openedAt, "2026-12-15T09:00:00.000Z");
    assert.equal(days[1].elapsedMinutes, null);
    assert.equal(days[2].openedAt, null);
    assert.equal(days[3].elapsedMinutes, null);
  });

  it("is not ready with fewer than two completely marked days", () => {
    const one = reviewWeek([marked(1, "a", [5]), marked(2, "b", [3, null])], []);
    assert.equal(one.trend.status, "NOT_ENOUGH_MARKED_DAYS");
    assert.equal(one.trend.markedDays, 1);
    assert.equal(one.trend.change, null);
  });

  it("builds the trend from the earliest and latest marked days, skipping unmarked ones", () => {
    // day 1: 40%, day 2: 60%, day 3 unmarked, day 4: 100%, day 5: 80%
    const { trend } = reviewWeek(
      [
        marked(1, "a", [2], 5),
        marked(2, "b", [3], 5),
        marked(3, "c", [null], 5),
        marked(4, "d", [5], 5),
        marked(5, "e", [4], 5),
      ],
      [],
    );
    assert.equal(trend.status, "READY");
    assert.equal(trend.markedDays, 4);
    assert.equal(trend.firstPercent, 40);
    assert.equal(trend.lastPercent, 80);
    assert.equal(trend.change, 40);
    assert.equal(trend.best, 100);
    assert.equal(trend.worst, 40);
    assert.equal(trend.spread, 60);
  });

  it("allows a negative change", () => {
    const { trend } = reviewWeek([marked(1, "a", [5]), marked(5, "b", [2])], []);
    assert.equal(trend.status, "READY");
    assert.equal(trend.change, -60);
  });
});

describe("activityByDay", () => {
  const tasks = [
    { id: "a", dayNumber: 1 },
    { id: "b", dayNumber: 2 },
    { id: "c", dayNumber: 2 },
    { id: "x", dayNumber: null },
  ];

  it("returns every day with zeroes when there is no activity", () => {
    const days = activityByDay([], tasks);
    assert.deepEqual(days.map((d) => d.dayNumber), [1, 2, 3, 4, 5]);
    assert.ok(days.every((d) => d.saveCount + d.pasteCount + d.pastedChars + d.focusLostCount === 0));
  });

  it("sums the tasks of a day and ignores tasks without a day or unknown ids", () => {
    const days = activityByDay(
      [
        { taskId: "a", saveCount: 2, pasteCount: 1, pastedChars: 120, focusLostCount: 3 },
        { taskId: "b", saveCount: 1, pasteCount: 0, pastedChars: 0, focusLostCount: 1 },
        { taskId: "c", saveCount: 4, pasteCount: 2, pastedChars: 40, focusLostCount: 0 },
        { taskId: "x", saveCount: 9, pasteCount: 9, pastedChars: 999, focusLostCount: 9 },
        { taskId: "unknown", saveCount: 9, pasteCount: 9, pastedChars: 999, focusLostCount: 9 },
      ],
      tasks,
    );
    assert.deepEqual(days[0], { dayNumber: 1, saveCount: 2, pasteCount: 1, pastedChars: 120, focusLostCount: 3 });
    assert.deepEqual(days[1], { dayNumber: 2, saveCount: 5, pasteCount: 2, pastedChars: 40, focusLostCount: 1 });
    assert.equal(days[2].saveCount, 0);
  });
});
