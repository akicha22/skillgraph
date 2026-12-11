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
 * End-to-end tests for starting a WORK_PERIOD attempt and for the per-day gate on the candidate's
 * view. They start the real Express app on an ephemeral port against a throwaway SQLite file in the
 * OS temp directory — never dev.db.
 */

const SERVER_DIR = fileURLToPath(new URL("../..", import.meta.url));
const PASSWORD = "WorkPeriodTest123";
const RECRUITER_EMAIL = "recruiter@workperiod.test";
const CANDIDATE_EMAIL = "candidate@workperiod.test";
const OTHER_CANDIDATE_EMAIL = "candidate.other@workperiod.test";

let server: Server | undefined;
let baseUrl = "";
let candidateCookie = "";
let otherCandidateCookie = "";
let workPeriodVersionId = "";
let examVersionId = "";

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

async function post(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function put(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

function errorOf(body: unknown): string {
  return typeof body === "object" && body !== null && "error" in body
    ? String((body as { error: unknown }).error)
    : "";
}

type TaskView = { dayNumber: number | null; title: string | null; prompt: string | null };
type VersionView = { format: string; started: boolean; tasks: TaskView[] };
type DayView = { dayNumber: number; state: string; openedAt: string | null; submittedAt: string | null };
type AttemptView = {
  id: string;
  format: string;
  currentDay: number | null;
  days: DayView[];
  status: string;
  submittedAt: string | null;
};

/** A published version with the given tasks; every task carries private material. */
async function createVersion(
  ownerId: string,
  skillId: string,
  format: "EXAM" | "WORK_PERIOD",
  days: number[],
  title: string,
) {
  const assessment = await prisma.assessment.create({
    data: { ownerId, jobTitle: "Operations Associate", companyName: "Work Period Co" },
  });
  const version = await prisma.assessmentVersion.create({
    data: {
      assessmentId: assessment.id,
      versionNumber: 1,
      status: "PUBLISHED",
      format,
      requirementsText: "A junior associate who can handle a week of operational work.",
      title,
      description: "An assessment used only by the work-period view tests.",
      jobContext: "You are joining Work Period Co for a trial week.",
      candidateInstructions: "Work on one day at a time.",
      targetLevel: "JUNIOR",
      difficulty: "INTERMEDIATE",
      durationMinutes: 300,
      aiPolicy: "NOT_ALLOWED",
      generationMethod: "TEMPLATE",
      publishedAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  await prisma.assessmentVersionSkill.create({
    data: { versionId: version.id, skillId, weight: 100 },
  });

  for (const [index, dayNumber] of days.entries()) {
    const tag = dayNumber === 0 ? "EXAM" : `DAY${dayNumber}`;
    const task = await prisma.assessmentTask.create({
      data: {
        versionId: version.id,
        position: index,
        type: "STRUCTURED_RESPONSE",
        skillId,
        title: `Task ${tag}`,
        prompt: `PROMPT_${tag}_MARKER`,
        marks: 20,
        timeMinutes: 60,
        dayNumber: dayNumber === 0 ? null : dayNumber,
        publicData: JSON.stringify({ data: `DATA_${tag}_MARKER` }),
        privateData: JSON.stringify({ answerKey: `KEY_${tag}_MARKER` }),
      },
    });
    await prisma.assessmentRubricCriterion.create({
      data: {
        taskId: task.id,
        position: 0,
        name: `Criterion ${tag}`,
        description: `RUBRIC_${tag}_MARKER`,
        maxMarks: 20,
        privateGuidance: `GUIDANCE_${tag}_MARKER`,
      },
    });
  }

  return version.id;
}

async function dayRowCount(attemptId: string): Promise<number> {
  return prisma.attemptDay.count({ where: { attemptId } });
}

/** The id of the single task on a given day of the work-period fixture. */
async function taskForDay(dayNumber: number): Promise<string> {
  const task = await prisma.assessmentTask.findFirst({
    where: { versionId: workPeriodVersionId, dayNumber },
    select: { id: true },
  });
  assert.ok(task, `the fixture needs a task on day ${dayNumber}`);
  return task.id;
}

before(async () => {
  execSync("npx prisma migrate deploy", {
    cwd: SERVER_DIR,
    env: { ...process.env, DATABASE_URL: `file:${TEST_DATABASE_FILE}` },
    stdio: "pipe",
  });

  const passwordHash = await hashPassword(PASSWORD);
  const recruiter = await prisma.user.create({
    data: { email: RECRUITER_EMAIL, name: "Work Period Recruiter", role: "RECRUITER", passwordHash },
  });
  await prisma.user.create({
    data: {
      email: CANDIDATE_EMAIL,
      name: "Work Period Candidate",
      role: "CANDIDATE",
      passwordHash,
      consentVersion: "v1",
      consentAt: new Date("2026-01-01T00:00:00Z"),
    },
  });
  await prisma.user.create({
    data: {
      email: OTHER_CANDIDATE_EMAIL,
      name: "Other Work Period Candidate",
      role: "CANDIDATE",
      passwordHash,
      consentVersion: "v1",
      consentAt: new Date("2026-01-01T00:00:00Z"),
    },
  });

  const domain = await prisma.skillDomain.create({
    data: {
      slug: "work-period-domain",
      name: "Work period domain",
      description: "Fixture domain used only by the work-period view tests",
    },
  });
  const skill = await prisma.skill.create({
    data: {
      slug: "work-period-skill",
      name: "Work period skill",
      description: "Fixture skill used only by the work-period view tests",
      assessmentTypes: "STRUCTURED_RESPONSE",
      domainId: domain.id,
    },
  });

  workPeriodVersionId = await createVersion(
    recruiter.id,
    skill.id,
    "WORK_PERIOD",
    [1, 2, 3, 4, 5],
    "Five-day work period",
  );
  examVersionId = await createVersion(recruiter.id, skill.id, "EXAM", [0, 0], "Exam version");

  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the test server has no port");
  baseUrl = `http://127.0.0.1:${address.port}`;

  candidateCookie = await signIn(CANDIDATE_EMAIL);
  otherCandidateCookie = await signIn(OTHER_CANDIDATE_EMAIL);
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

describe("work-period attempt start and per-day view", () => {
  let attemptId = "";

  it("shows no prompt before the candidate starts", async () => {
    const res = await get(`/api/candidate/assessments/${workPeriodVersionId}`, candidateCookie);
    assert.equal(res.status, 200);
    const body = res.body as VersionView;
    assert.equal(body.format, "WORK_PERIOD");
    assert.equal(body.started, false);
    assert.equal(body.tasks.length, 5);
    for (const task of body.tasks) {
      assert.equal(task.prompt, null);
      assert.equal(task.title, null);
    }
  });

  it("opens day 1 when the attempt starts", async () => {
    const res = await post("/api/candidate/attempts", candidateCookie, {
      versionId: workPeriodVersionId,
    });
    assert.equal(res.status, 200);
    const body = res.body as AttemptView;
    assert.equal(body.format, "WORK_PERIOD");
    assert.equal(body.status, "IN_PROGRESS");
    assert.equal(body.currentDay, 1);
    assert.deepEqual(
      body.days.map((day) => [day.dayNumber, day.state]),
      [
        [1, "OPEN"],
        [2, "LOCKED"],
        [3, "LOCKED"],
        [4, "LOCKED"],
        [5, "LOCKED"],
      ],
    );
    assert.ok(body.days[0].openedAt, "day 1 records when it opened");
    assert.equal(body.days[0].submittedAt, null);
    assert.equal(body.days[1].openedAt, null);
    attemptId = body.id;
  });

  it("reveals the day-1 task only, without private material", async () => {
    const res = await get(`/api/candidate/assessments/${workPeriodVersionId}`, candidateCookie);
    assert.equal(res.status, 200);
    const body = res.body as VersionView;
    assert.equal(body.started, true);
    assert.equal(body.tasks[0].prompt, "PROMPT_DAY1_MARKER");

    for (const task of body.tasks.slice(1)) {
      assert.equal(task.prompt, null);
      assert.equal(task.title, null);
    }

    const json = JSON.stringify(res.body);
    for (const forbidden of [
      "privateData",
      "privateGuidance",
      "KEY_DAY1_MARKER",
      "GUIDANCE_DAY1_MARKER",
    ]) {
      assert.equal(json.includes(forbidden), false, `${forbidden} must not reach the candidate`);
    }
    for (const day of [2, 3, 4, 5]) {
      for (const tag of [
        `PROMPT_DAY${day}_MARKER`,
        `DATA_DAY${day}_MARKER`,
        `RUBRIC_DAY${day}_MARKER`,
      ]) {
        assert.equal(json.includes(tag), false, `${tag} belongs to a day that is not open`);
      }
    }
  });

  it("returns the same attempt when started again, with one day row", async () => {
    const res = await post("/api/candidate/attempts", candidateCookie, {
      versionId: workPeriodVersionId,
    });
    assert.equal(res.status, 200);
    const body = res.body as AttemptView;
    assert.equal(body.id, attemptId);
    assert.equal(body.currentDay, 1);
    assert.equal(await dayRowCount(attemptId), 1);
    assert.equal(
      await prisma.assessmentAttempt.count({
        where: { versionId: workPeriodVersionId },
      }),
      1,
    );
  });

  it("saves a day-1 answer and refuses a day-2 answer", async () => {
    const day1Task = await taskForDay(1);
    const day2Task = await taskForDay(2);

    const saved = await put(`/api/candidate/attempts/${attemptId}/responses/${day1Task}`, candidateCookie, {
      answer: "DAY1 ANSWER",
    });
    assert.equal(saved.status, 200);
    assert.equal((saved.body as { answer: string }).answer, "DAY1 ANSWER");

    const blocked = await put(
      `/api/candidate/attempts/${attemptId}/responses/${day2Task}`,
      candidateCookie,
      { answer: "DAY2 ANSWER" },
    );
    assert.equal(blocked.status, 409);
    assert.match(errorOf(blocked.body), /not open yet/i);
  });

  it("refuses to submit day 2 before day 1", async () => {
    const res = await post(`/api/candidate/attempts/${attemptId}/days/2/submit`, candidateCookie, {});
    assert.equal(res.status, 409);
    assert.match(errorOf(res.body), /not open/i);
  });

  it("submits day 1 and opens day 2", async () => {
    const res = await post(`/api/candidate/attempts/${attemptId}/days/1/submit`, candidateCookie, {});
    assert.equal(res.status, 200);
    const body = res.body as AttemptView;
    assert.equal(body.status, "IN_PROGRESS");
    assert.equal(body.currentDay, 2);
    assert.deepEqual(
      body.days.map((day) => day.state),
      ["SUBMITTED", "OPEN", "LOCKED", "LOCKED", "LOCKED"],
    );
    assert.ok(body.days[0].submittedAt, "day 1 records when it was submitted");
  });

  it("refuses a second submit of day 1", async () => {
    const res = await post(`/api/candidate/attempts/${attemptId}/days/1/submit`, candidateCookie, {});
    assert.equal(res.status, 409);
  });

  it("refuses a save to the closed day and keeps the stored answer", async () => {
    const day1Task = await taskForDay(1);
    const res = await put(
      `/api/candidate/attempts/${attemptId}/responses/${day1Task}`,
      candidateCookie,
      { answer: "LATE OVERWRITE" },
    );
    assert.equal(res.status, 409);
    assert.match(errorOf(res.body), /already been submitted/i);

    const stored = await prisma.assessmentResponse.findUnique({
      where: { attemptId_taskId: { attemptId, taskId: day1Task } },
      select: { answer: true },
    });
    assert.equal(stored?.answer, "DAY1 ANSWER");
  });

  it("reveals day 2 and keeps days 3 to 5 closed", async () => {
    const res = await get(`/api/candidate/assessments/${workPeriodVersionId}`, candidateCookie);
    assert.equal(res.status, 200);
    const body = res.body as VersionView;
    assert.equal(body.tasks[1].prompt, "PROMPT_DAY2_MARKER");
    for (const task of body.tasks.slice(2)) {
      assert.equal(task.prompt, null);
    }
  });

  it("refuses the whole-attempt submit and leaves the attempt open", async () => {
    const res = await post(`/api/candidate/attempts/${attemptId}/submit`, candidateCookie, {});
    assert.equal(res.status, 409);
    assert.match(errorOf(res.body), /each day/i);

    const stored = await prisma.assessmentAttempt.findUnique({
      where: { id: attemptId },
      select: { status: true, submittedAt: true },
    });
    assert.equal(stored?.status, "IN_PROGRESS");
    assert.equal(stored?.submittedAt, null);
  });

  it("closes the week when day 5 is submitted", async () => {
    for (let dayNumber = 2; dayNumber <= 5; dayNumber += 1) {
      const res = await post(
        `/api/candidate/attempts/${attemptId}/days/${dayNumber}/submit`,
        candidateCookie,
        {},
      );
      assert.equal(res.status, 200, `day ${dayNumber} should submit`);
    }

    const read = await get(`/api/candidate/attempts/${attemptId}`, candidateCookie);
    assert.equal(read.status, 200);
    const body = read.body as AttemptView;
    assert.equal(body.status, "SUBMITTED");
    assert.ok(body.submittedAt, "the attempt records when the week closed");
    assert.equal(body.currentDay, null);
    assert.deepEqual(
      body.days.map((day) => day.state),
      ["SUBMITTED", "SUBMITTED", "SUBMITTED", "SUBMITTED", "SUBMITTED"],
    );

    const day5Task = await taskForDay(5);
    const later = await put(
      `/api/candidate/attempts/${attemptId}/responses/${day5Task}`,
      candidateCookie,
      { answer: "TOO LATE" },
    );
    assert.equal(later.status, 409);
  });

  it("records one day event per day and rejects a client day event", async () => {
    const events = await prisma.attemptEvent.findMany({
      where: { attemptId },
      select: { type: true, metadata: true },
    });
    const submittedDays = events
      .filter((event) => event.type === "DAY_SUBMITTED")
      .map((event) => JSON.parse(event.metadata ?? "{}") as { day?: number })
      .map((metadata) => metadata.day);
    assert.deepEqual(submittedDays.sort(), [1, 2, 3, 4, 5]);

    const openedDays = events
      .filter((event) => event.type === "DAY_OPENED")
      .map((event) => JSON.parse(event.metadata ?? "{}") as { day?: number })
      .map((metadata) => metadata.day);
    assert.deepEqual(openedDays.sort(), [2, 3, 4, 5]);

    const rejected = await post(`/api/candidate/attempts/${attemptId}/events`, candidateCookie, {
      events: [{ type: "DAY_SUBMITTED" }],
    });
    assert.equal(rejected.status, 400);
  });

  it("hides this attempt's days from another candidate", async () => {
    const res = await post(
      `/api/candidate/attempts/${attemptId}/days/1/submit`,
      otherCandidateCookie,
      {},
    );
    assert.equal(res.status, 404);
  });

  it("keeps an EXAM attempt unchanged, with no days and every task revealed", async () => {
    const res = await post("/api/candidate/attempts", candidateCookie, {
      versionId: examVersionId,
    });
    assert.equal(res.status, 200);
    const body = res.body as AttemptView;
    assert.equal(body.format, "EXAM");
    assert.equal(body.currentDay, null);
    assert.deepEqual(body.days, []);
    assert.equal(await dayRowCount(body.id), 0);

    const version = await get(`/api/candidate/assessments/${examVersionId}`, candidateCookie);
    assert.equal(version.status, 200);
    const view = version.body as VersionView;
    assert.equal(view.format, "EXAM");
    assert.equal(view.tasks.length, 2);
    for (const task of view.tasks) {
      assert.equal(task.prompt, "PROMPT_EXAM_MARKER");
      assert.equal(task.dayNumber, null);
    }

    // The whole-attempt submit still closes an exam, and a day submit does not apply to it.
    const submitted = await post(`/api/candidate/attempts/${body.id}/submit`, candidateCookie, {});
    assert.equal(submitted.status, 200);
    assert.equal((submitted.body as AttemptView).status, "SUBMITTED");

    const daySubmit = await post(
      `/api/candidate/attempts/${body.id}/days/1/submit`,
      candidateCookie,
      {},
    );
    assert.equal(daySubmit.status, 409);
    assert.match(errorOf(daySubmit.body), /no work days/i);
  });
});
