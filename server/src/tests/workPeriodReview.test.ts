import "./testEnv.js"; // first: it sets the database and signing secret before the app loads
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import { app } from "../app.js";
import { prisma } from "../db.js";
import { hashPassword } from "../auth/password.js";
import { TEST_DATABASE_FILE } from "./testEnv.js";

/**
 * End-to-end tests for the recruiter's day-by-day review of a submitted work week.
 * They start the real Express app on an ephemeral port against a throwaway SQLite file in the OS
 * temp directory — never dev.db.
 */

const SERVER_DIR = fileURLToPath(new URL("../..", import.meta.url));
const PASSWORD = "WorkPeriodReview123";

let server: Server | undefined;
let baseUrl = "";

const fixture = {
  recruiterACookie: "",
  recruiterBCookie: "",
  workAttemptId: "",
  inProgressAttemptId: "",
  examAttemptId: "",
  examTaskId: "",
  taskByDay: {} as Record<number, string>,
  criteriaByDay: {} as Record<number, string[]>,
};

async function signIn(email: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `sign-in failed for ${email}`);
  const session = res.headers.getSetCookie().find((cookie) => cookie.startsWith("sg_session="));
  assert.ok(session, "expected a session cookie");
  return session.split(";")[0];
}

async function get(path: string, cookie: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { cookie } });
  const body: unknown = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function put(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

type TaskView = { id: string; dayNumber: number | null };
type DayReviewView = {
  dayNumber: number;
  openedAt: string | null;
  submittedAt: string | null;
  elapsedMinutes: number | null;
  taskIds: string[];
  scoredCriteria: number;
  criterionCount: number;
  complete: boolean;
  percent: number | null;
};
type TrendView = {
  status: string;
  markedDays: number;
  firstPercent: number | null;
  lastPercent: number | null;
  change: number | null;
  best: number | null;
  worst: number | null;
  spread: number | null;
};
type SubmissionView = {
  format: string;
  tasks: TaskView[];
  week: { days: DayReviewView[]; trend: TrendView } | null;
};
type DayActivityView = {
  dayNumber: number;
  saveCount: number;
  pasteCount: number;
  pastedChars: number;
  focusLostCount: number;
};
type ActivityView = { tasks: unknown[]; days: DayActivityView[] };

before(async () => {
  execSync("npx prisma migrate deploy", {
    cwd: SERVER_DIR,
    env: { ...process.env, DATABASE_URL: `file:${TEST_DATABASE_FILE}` },
    stdio: "pipe",
  });

  const passwordHash = await hashPassword(PASSWORD);
  const recruiterA = await prisma.user.create({
    data: { email: "recruiter.a@review.test", name: "Recruiter A", role: "RECRUITER", passwordHash },
  });
  await prisma.user.create({
    data: { email: "recruiter.b@review.test", name: "Recruiter B", role: "RECRUITER", passwordHash },
  });
  const candidate = await prisma.user.create({
    data: { email: "candidate@review.test", name: "Candidate", role: "CANDIDATE", passwordHash },
  });
  const otherCandidate = await prisma.user.create({
    data: { email: "candidate.other@review.test", name: "Other Candidate", role: "CANDIDATE", passwordHash },
  });

  const domain = await prisma.skillDomain.create({
    data: {
      slug: "work-period-review-domain",
      name: "Work period review domain",
      description: "Fixture domain used only by the work-period review tests",
    },
  });
  const skill = await prisma.skill.create({
    data: {
      slug: "work-period-review-skill",
      name: "Work period review skill",
      description: "Fixture skill used only by the work-period review tests",
      assessmentTypes: "STRUCTURED_RESPONSE",
      domainId: domain.id,
    },
  });

  // A published work week with one task per day and two criteria on every task.
  const workAssessment = await prisma.assessment.create({
    data: { ownerId: recruiterA.id, jobTitle: "Junior Site Engineer", companyName: "Review Co" },
  });
  const workVersion = await prisma.assessmentVersion.create({
    data: {
      assessmentId: workAssessment.id,
      versionNumber: 1,
      status: "PUBLISHED",
      format: "WORK_PERIOD",
      requirementsText: "A junior engineer who can handle a week of site work.",
      title: "Review work week",
      description: "A work week used only by the review tests.",
      jobContext: "You are joining Review Co for a trial week.",
      candidateInstructions: "Work on one day at a time.",
      targetLevel: "JUNIOR",
      difficulty: "INTERMEDIATE",
      durationMinutes: 195,
      aiPolicy: "NOT_ALLOWED",
      generationMethod: "TEMPLATE",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  await prisma.assessmentVersionSkill.create({
    data: { versionId: workVersion.id, skillId: skill.id, weight: 100 },
  });

  for (let dayNumber = 1; dayNumber <= 5; dayNumber += 1) {
    const task = await prisma.assessmentTask.create({
      data: {
        versionId: workVersion.id,
        position: dayNumber - 1,
        type: "STRUCTURED_RESPONSE",
        skillId: skill.id,
        title: `Day ${dayNumber} task`,
        prompt: `DAY_${dayNumber}_PROMPT`,
        marks: 10,
        timeMinutes: 30,
        dayNumber,
        publicData: "{}",
        privateData: JSON.stringify({ secret: "PRIVATE_MARKER" }),
      },
    });
    fixture.taskByDay[dayNumber] = task.id;
    fixture.criteriaByDay[dayNumber] = [];
    for (let position = 0; position < 2; position += 1) {
      const criterion = await prisma.assessmentRubricCriterion.create({
        data: {
          taskId: task.id,
          position,
          name: `Day ${dayNumber} criterion ${position + 1}`,
          description: `What day ${dayNumber} looks for`,
          maxMarks: 5,
          privateGuidance: "GUIDANCE_MARKER",
        },
      });
      fixture.criteriaByDay[dayNumber].push(criterion.id);
    }
  }

  // The submitted work week: days 1 and 2 fully scored, day 3 only half scored, 4 and 5 unscored.
  const workAttempt = await prisma.assessmentAttempt.create({
    data: {
      versionId: workVersion.id,
      candidateId: candidate.id,
      status: "SUBMITTED",
      startedAt: new Date("2026-11-02T09:00:00Z"),
      submittedAt: new Date("2026-11-06T11:00:00Z"),
    },
  });
  fixture.workAttemptId = workAttempt.id;

  const dayTimes: [number, string, string][] = [
    [1, "2026-11-02T09:00:00Z", "2026-11-02T10:30:00Z"],
    [2, "2026-11-03T11:00:00Z", "2026-11-03T11:45:00Z"],
    [3, "2026-11-04T09:00:00Z", "2026-11-04T10:00:00Z"],
    [4, "2026-11-05T09:00:00Z", "2026-11-05T09:30:00Z"],
    [5, "2026-11-06T09:00:00Z", "2026-11-06T11:00:00Z"],
  ];
  for (const [dayNumber, openedAt, submittedAt] of dayTimes) {
    await prisma.attemptDay.create({
      data: {
        attemptId: workAttempt.id,
        dayNumber,
        openedAt: new Date(openedAt),
        submittedAt: new Date(submittedAt),
      },
    });
    await prisma.assessmentResponse.create({
      data: {
        attemptId: workAttempt.id,
        taskId: fixture.taskByDay[dayNumber],
        answer: `ANSWER_DAY_${dayNumber}`,
      },
    });
  }

  const seededScores: [number, number[]][] = [
    [1, [4, 4]],
    [2, [5, 5]],
    [3, [4]],
  ];
  for (const [dayNumber, marks] of seededScores) {
    for (const [index, value] of marks.entries()) {
      await prisma.assessmentCriterionScore.create({
        data: {
          attemptId: workAttempt.id,
          criterionId: fixture.criteriaByDay[dayNumber][index],
          marks: value,
        },
      });
    }
  }

  // Activity signals: pastes and focus losses on known days.
  const events: { taskId: string; type: string; occurredAt: string; metadata: string | null }[] = [
    { taskId: fixture.taskByDay[1], type: "PASTE", occurredAt: "2026-11-02T09:10:00Z", metadata: JSON.stringify({ length: 50 }) },
    { taskId: fixture.taskByDay[1], type: "PASTE", occurredAt: "2026-11-02T09:20:00Z", metadata: JSON.stringify({ length: 30 }) },
    { taskId: fixture.taskByDay[1], type: "FOCUS_LOST", occurredAt: "2026-11-02T09:30:00Z", metadata: null },
    { taskId: fixture.taskByDay[2], type: "PASTE", occurredAt: "2026-11-03T11:05:00Z", metadata: JSON.stringify({ length: 20 }) },
    { taskId: fixture.taskByDay[2], type: "FOCUS_LOST", occurredAt: "2026-11-03T11:10:00Z", metadata: null },
    { taskId: fixture.taskByDay[2], type: "FOCUS_LOST", occurredAt: "2026-11-03T11:20:00Z", metadata: null },
    { taskId: fixture.taskByDay[3], type: "FOCUS_LOST", occurredAt: "2026-11-04T09:15:00Z", metadata: null },
  ];
  for (const event of events) {
    await prisma.attemptEvent.create({
      data: {
        attemptId: workAttempt.id,
        taskId: event.taskId,
        type: event.type,
        occurredAt: new Date(event.occurredAt),
        metadata: event.metadata,
      },
    });
  }

  // An open work week that has not been submitted yet.
  const inProgressAttempt = await prisma.assessmentAttempt.create({
    data: {
      versionId: workVersion.id,
      candidateId: otherCandidate.id,
      status: "IN_PROGRESS",
      startedAt: new Date("2026-11-09T09:00:00Z"),
    },
  });
  fixture.inProgressAttemptId = inProgressAttempt.id;

  // A submitted exam by the owner, to check that exam responses stay as they were.
  const examAssessment = await prisma.assessment.create({
    data: { ownerId: recruiterA.id, jobTitle: "Operations Associate", companyName: "Review Co" },
  });
  const examVersion = await prisma.assessmentVersion.create({
    data: {
      assessmentId: examAssessment.id,
      versionNumber: 1,
      status: "PUBLISHED",
      format: "EXAM",
      requirementsText: "A junior associate who can handle operational work.",
      title: "Review exam",
      description: "An exam used only by the review tests.",
      jobContext: "You are joining Review Co.",
      candidateInstructions: "Answer every task.",
      targetLevel: "JUNIOR",
      difficulty: "INTERMEDIATE",
      durationMinutes: 60,
      aiPolicy: "NOT_ALLOWED",
      generationMethod: "TEMPLATE",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  await prisma.assessmentVersionSkill.create({
    data: { versionId: examVersion.id, skillId: skill.id, weight: 100 },
  });
  const examTask = await prisma.assessmentTask.create({
    data: {
      versionId: examVersion.id,
      position: 0,
      type: "STRUCTURED_RESPONSE",
      skillId: skill.id,
      title: "Exam task",
      prompt: "EXAM_PROMPT",
      marks: 20,
      timeMinutes: 60,
      dayNumber: null,
      publicData: "{}",
      privateData: JSON.stringify({ secret: "PRIVATE_MARKER" }),
    },
  });
  fixture.examTaskId = examTask.id;
  await prisma.assessmentRubricCriterion.create({
    data: {
      taskId: examTask.id,
      position: 0,
      name: "Exam criterion",
      description: "What the exam looks for",
      maxMarks: 20,
      privateGuidance: "GUIDANCE_MARKER",
    },
  });
  const examAttempt = await prisma.assessmentAttempt.create({
    data: {
      versionId: examVersion.id,
      candidateId: candidate.id,
      status: "SUBMITTED",
      startedAt: new Date("2026-11-01T09:00:00Z"),
      submittedAt: new Date("2026-11-01T10:00:00Z"),
    },
  });
  fixture.examAttemptId = examAttempt.id;
  await prisma.assessmentResponse.create({
    data: { attemptId: examAttempt.id, taskId: examTask.id, answer: "EXAM ANSWER" },
  });

  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the test server has no port");
  baseUrl = `http://127.0.0.1:${address.port}`;

  fixture.recruiterACookie = await signIn("recruiter.a@review.test");
  fixture.recruiterBCookie = await signIn("recruiter.b@review.test");
});

after(async () => {
  await new Promise<void>((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.close(() => resolve());
  });
  await prisma.$disconnect();
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    try {
      rmSync(`${TEST_DATABASE_FILE}${suffix}`, { force: true });
    } catch {
      /* Windows can still hold the file for a moment; it lives in the temp directory. */
    }
  }
});

describe("work-period review for the recruiter", () => {
  it("returns the day-by-day review of a submitted work week", async () => {
    const res = await get(`/api/recruiter/attempts/${fixture.workAttemptId}`, fixture.recruiterACookie);
    assert.equal(res.status, 200);
    const body = res.body as SubmissionView;

    assert.equal(body.format, "WORK_PERIOD");
    assert.deepEqual(
      body.tasks.map((task) => task.dayNumber),
      [1, 2, 3, 4, 5],
    );

    assert.ok(body.week, "a work week carries a week review");
    const { days, trend } = body.week;
    assert.equal(days.length, 5);
    assert.deepEqual(
      days.map((day) => day.dayNumber),
      [1, 2, 3, 4, 5],
    );

    assert.equal(days[0].percent, 80);
    assert.equal(days[0].complete, true);
    assert.equal(days[1].percent, 100);
    assert.equal(days[1].complete, true);
    assert.equal(days[2].percent, null);
    assert.equal(days[2].complete, false);
    assert.ok(days[2].scoredCriteria < days[2].criterionCount);
    assert.equal(days[2].scoredCriteria, 1);
    assert.equal(days[2].criterionCount, 2);
    assert.equal(days[3].percent, null);
    assert.equal(days[4].percent, null);

    assert.equal(trend.status, "READY");
    assert.equal(trend.markedDays, 2);
    assert.equal(trend.firstPercent, 80);
    assert.equal(trend.lastPercent, 100);
    assert.equal(trend.change, 20);

    assert.deepEqual(
      days.map((day) => day.elapsedMinutes),
      [90, 45, 60, 30, 120],
    );

    const text = JSON.stringify(res.body);
    assert.equal(text.includes("privateData"), false, "privateData must never be sent");
    assert.equal(text.includes("PRIVATE_MARKER"), false, "private data must never be sent");
  });

  it("scores day 3 and day 5 fully and moves the trend", async () => {
    const scores = [
      { criterionId: fixture.criteriaByDay[1][0], marks: 4 },
      { criterionId: fixture.criteriaByDay[1][1], marks: 4 },
      { criterionId: fixture.criteriaByDay[2][0], marks: 5 },
      { criterionId: fixture.criteriaByDay[2][1], marks: 5 },
      { criterionId: fixture.criteriaByDay[3][0], marks: 3 },
      { criterionId: fixture.criteriaByDay[3][1], marks: 3 },
      { criterionId: fixture.criteriaByDay[5][0], marks: 5 },
      { criterionId: fixture.criteriaByDay[5][1], marks: 2 },
    ];
    const res = await put(
      `/api/recruiter/attempts/${fixture.workAttemptId}/scores`,
      fixture.recruiterACookie,
      { scores },
    );
    assert.equal(res.status, 200);
    const body = res.body as SubmissionView;
    assert.ok(body.week);
    const { days, trend } = body.week;

    assert.equal(days[2].percent, 60);
    assert.equal(days[2].complete, true);
    assert.equal(days[3].percent, null);
    assert.equal(days[3].complete, false);
    assert.equal(days[4].percent, 70);
    assert.equal(days[4].complete, true);

    assert.equal(trend.status, "READY");
    assert.equal(trend.markedDays, 4);
    assert.equal(trend.firstPercent, 80);
    assert.equal(trend.lastPercent, 70);
    assert.equal(trend.change, -10);
    assert.equal(trend.best, 100);
    assert.equal(trend.worst, 60);
    assert.equal(trend.spread, 40);
  });

  it("groups the activity of a work week by day", async () => {
    const res = await get(
      `/api/recruiter/attempts/${fixture.workAttemptId}/activity`,
      fixture.recruiterACookie,
    );
    assert.equal(res.status, 200);
    const body = res.body as ActivityView;

    assert.equal(body.days.length, 5);
    assert.deepEqual(
      body.days.map((day) => day.dayNumber),
      [1, 2, 3, 4, 5],
    );

    assert.equal(body.days[0].pasteCount, 2);
    assert.equal(body.days[0].pastedChars, 80);
    assert.equal(body.days[0].focusLostCount, 1);
    assert.equal(body.days[1].pasteCount, 1);
    assert.equal(body.days[1].pastedChars, 20);
    assert.equal(body.days[1].focusLostCount, 2);
    assert.equal(body.days[2].pasteCount, 0);
    assert.equal(body.days[2].focusLostCount, 1);
    for (const day of body.days.slice(3)) {
      assert.equal(day.pasteCount + day.focusLostCount + day.saveCount, 0);
      assert.equal(day.pastedChars, 0);
    }
    assert.equal(Array.isArray(body.tasks), true);
  });

  it("hides the work week from another recruiter", async () => {
    const detail = await get(
      `/api/recruiter/attempts/${fixture.workAttemptId}`,
      fixture.recruiterBCookie,
    );
    assert.equal(detail.status, 404);

    const activity = await get(
      `/api/recruiter/attempts/${fixture.workAttemptId}/activity`,
      fixture.recruiterBCookie,
    );
    assert.equal(activity.status, 404);
  });

  it("hides an in-progress work-week attempt", async () => {
    const detail = await get(
      `/api/recruiter/attempts/${fixture.inProgressAttemptId}`,
      fixture.recruiterACookie,
    );
    assert.equal(detail.status, 404);

    const activity = await get(
      `/api/recruiter/attempts/${fixture.inProgressAttemptId}/activity`,
      fixture.recruiterACookie,
    );
    assert.equal(activity.status, 404);
  });

  it("keeps an EXAM submission with no week review and no activity days", async () => {
    const res = await get(`/api/recruiter/attempts/${fixture.examAttemptId}`, fixture.recruiterACookie);
    assert.equal(res.status, 200);
    const body = res.body as SubmissionView;

    assert.equal(body.format, "EXAM");
    assert.equal(body.week, null);
    assert.equal(body.tasks.length, 1);
    assert.equal(body.tasks[0].dayNumber, null);

    const text = JSON.stringify(res.body);
    assert.equal(text.includes("privateData"), false, "privateData must never be sent");

    const activity = await get(
      `/api/recruiter/attempts/${fixture.examAttemptId}/activity`,
      fixture.recruiterACookie,
    );
    assert.equal(activity.status, 200);
    const activityBody = activity.body as ActivityView;
    assert.deepEqual(activityBody.days, []);
    assert.equal(activityBody.tasks.length, 1);
  });
});
