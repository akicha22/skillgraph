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
import { getWorkPeriodPack } from "../assessments/workPeriodPacks/index.js";

/**
 * End-to-end tests for creating a WORK_PERIOD draft from a pack, publishing it and copying it.
 * They start the real Express app on an ephemeral port against a throwaway SQLite file in the OS
 * temp directory — never dev.db.
 */

const SERVER_DIR = fileURLToPath(new URL("../..", import.meta.url));
const PASSWORD = "WorkPeriodRecruiter123";
const PACK_ID = "junior-site-engineer";

let server: Server | undefined;
let baseUrl = "";

const fixture = {
  recruiterACookie: "",
  recruiterBCookie: "",
  candidateCookie: "",
  assessmentId: "",
  versionId: "",
  copyVersionId: "",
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

async function post(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function patch(path: string, cookie: string, body: unknown) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "PATCH",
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

before(async () => {
  // A fresh schema in a temporary file, so the tests never touch the development database.
  execSync("npx prisma migrate deploy", {
    cwd: SERVER_DIR,
    env: { ...process.env, DATABASE_URL: `file:${TEST_DATABASE_FILE}` },
    stdio: "pipe",
  });

  const pack = getWorkPeriodPack(PACK_ID);
  assert.ok(pack, "the junior-site-engineer pack must exist");

  // The skill rows the pack needs, one per slug in its tasks.
  const domain = await prisma.skillDomain.create({
    data: {
      slug: "work-period-recruiter-domain",
      name: "Work Period Recruiter domain",
      description: "Fixture domain used only by the work-period recruiter tests",
    },
  });
  const slugs = [...new Set(pack.tasks.map((task) => task.skillSlug))];
  for (const slug of slugs) {
    await prisma.skill.create({
      data: {
        slug,
        name: slug,
        description: `Fixture skill ${slug}`,
        assessmentTypes: "STRUCTURED_RESPONSE",
        domainId: domain.id,
      },
    });
  }

  const passwordHash = await hashPassword(PASSWORD);
  await prisma.user.create({
    data: { email: "recruiter.a@workperiod.test", name: "Recruiter A", role: "RECRUITER", passwordHash },
  });
  await prisma.user.create({
    data: { email: "recruiter.b@workperiod.test", name: "Recruiter B", role: "RECRUITER", passwordHash },
  });
  await prisma.user.create({
    data: { email: "candidate@workperiod.test", name: "Candidate", role: "CANDIDATE", passwordHash },
  });

  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once("listening", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("the test server has no port");
  baseUrl = `http://127.0.0.1:${address.port}`;

  fixture.recruiterACookie = await signIn("recruiter.a@workperiod.test");
  fixture.recruiterBCookie = await signIn("recruiter.b@workperiod.test");
  fixture.candidateCookie = await signIn("candidate@workperiod.test");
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

describe("work period packs and drafts", () => {
  it("lists the pack with summary fields only and no answers or rubric", async () => {
    const res = await get("/api/recruiter/assessments/work-period-packs", fixture.recruiterACookie);
    assert.equal(res.status, 200);

    const packs = (res.body as { packs: Record<string, unknown>[] }).packs;
    const listed = packs.find((pack) => pack.id === PACK_ID);
    assert.ok(listed, "the pack list must include the Junior Site Engineer pack");
    assert.equal(listed.jobTitle, "Junior Site Engineer");
    assert.equal(listed.taskCount, 8);
    assert.equal(listed.days, 5);
    assert.equal(listed.totalMinutes, 195);
    assert.deepEqual(
      Object.keys(listed).sort(),
      ["days", "description", "id", "jobTitle", "taskCount", "title", "totalMinutes"],
    );

    const text = JSON.stringify(res.body);
    for (const forbidden of ["privateGuidance", "keyFacts", "privateData", "publicData"]) {
      assert.equal(text.includes(forbidden), false, `${forbidden} must not be in the pack list`);
    }
    const pack = getWorkPeriodPack(PACK_ID);
    assert.ok(pack);
    for (const task of pack.tasks) {
      for (const criterion of task.rubric) {
        for (const rubricText of [criterion.name, criterion.description, criterion.privateGuidance]) {
          assert.equal(text.includes(rubricText), false, `rubric text leaked: ${rubricText.slice(0, 40)}`);
        }
      }
    }
  });

  it("creates a WORK_PERIOD draft from the pack", async () => {
    const created = await post("/api/recruiter/assessments/work-period", fixture.recruiterACookie, {
      packId: PACK_ID,
      companyName: "Kaveri Builders & Developers",
    });
    assert.equal(created.status, 201, errorOf(created.body));
    const body = created.body as {
      id: string;
      versionId: string;
      versionNumber: number;
      status: string;
      format: string;
    };
    assert.equal(body.versionNumber, 1);
    assert.equal(body.status, "DRAFT");
    assert.equal(body.format, "WORK_PERIOD");
    fixture.assessmentId = body.id;
    fixture.versionId = body.versionId;

    const audit = await prisma.auditLog.findFirst({
      where: { action: "CREATE_WORK_PERIOD", entityId: body.id },
      select: { id: true },
    });
    assert.ok(audit, "the creation must be written to the audit log");
  });

  it("returns a draft with eight day-tagged tasks, weights of 100 and 195 minutes", async () => {
    const res = await get(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.versionId}`,
      fixture.recruiterACookie,
    );
    assert.equal(res.status, 200);

    const draft = res.body as {
      format: string;
      durationMinutes: number;
      requirementsText: string;
      assessment: { jobTitle: string; companyName: string };
      skills: { skillSlug: string; weight: number; source: string; subskills: unknown[] }[];
      tasks: { position: number; dayNumber: number | null; title: string }[];
    };

    assert.equal(draft.format, "WORK_PERIOD");
    assert.equal(draft.durationMinutes, 195);
    assert.equal(draft.requirementsText, `Work Period pack: ${PACK_ID}`);
    assert.equal(draft.assessment.jobTitle, "Junior Site Engineer");
    assert.equal(draft.assessment.companyName, "Kaveri Builders & Developers");

    assert.equal(draft.tasks.length, 8);
    assert.deepEqual(draft.tasks.map((task) => task.dayNumber), [1, 2, 2, 3, 4, 4, 5, 5]);
    assert.deepEqual(draft.tasks.map((task) => task.position), [0, 1, 2, 3, 4, 5, 6, 7]);

    const weights = Object.fromEntries(draft.skills.map((skill) => [skill.skillSlug, skill.weight]));
    assert.deepEqual(weights, {
      "technical-drawing-interpretation": 22,
      "quantity-estimation": 16,
      "construction-planning": 12,
      "risk-assessment": 14,
      "decision-making": 14,
      "client-communication": 10,
      "written-communication": 12,
    });
    assert.equal(draft.skills.reduce((sum, skill) => sum + skill.weight, 0), 100);
    assert.equal(draft.skills.every((skill) => skill.source === "REQUESTED"), true);
    assert.equal(draft.skills.every((skill) => skill.subskills.length === 0), true);
  });

  it("rejects an unknown pack, a bad body and a candidate", async () => {
    const unknown = await post("/api/recruiter/assessments/work-period", fixture.recruiterACookie, {
      packId: "no-such-pack",
      companyName: "Kaveri Builders & Developers",
    });
    assert.equal(unknown.status, 404);
    assert.equal(errorOf(unknown.body), "Unknown work period pack");

    const missingCompany = await post("/api/recruiter/assessments/work-period", fixture.recruiterACookie, {
      packId: PACK_ID,
    });
    assert.equal(missingCompany.status, 400);

    const extraField = await post("/api/recruiter/assessments/work-period", fixture.recruiterACookie, {
      packId: PACK_ID,
      companyName: "Kaveri Builders & Developers",
      format: "EXAM",
    });
    assert.equal(extraField.status, 400);

    const candidate = await post("/api/recruiter/assessments/work-period", fixture.candidateCookie, {
      packId: PACK_ID,
      companyName: "Kaveri Builders & Developers",
    });
    assert.equal(candidate.status, 403);
  });

  it("hides the draft from another recruiter", async () => {
    const res = await get(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.versionId}`,
      fixture.recruiterBCookie,
    );
    assert.equal(res.status, 404);
  });

  it("publishes the week", async () => {
    const res = await post(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.versionId}/publish`,
      fixture.recruiterACookie,
      {},
    );
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((res.body as { status: string }).status, "PUBLISHED");
  });

  it("shows the candidate a WORK_PERIOD assessment with no prompts before starting", async () => {
    const res = await get(`/api/candidate/assessments/${fixture.versionId}`, fixture.candidateCookie);
    assert.equal(res.status, 200);

    const body = res.body as {
      format: string;
      started: boolean;
      tasks: { title: string | null; prompt: string | null; publicData: Record<string, unknown>; rubric: unknown[] }[];
    };
    assert.equal(body.format, "WORK_PERIOD");
    assert.equal(body.started, false);
    assert.equal(body.tasks.length, 8);
    for (const task of body.tasks) {
      assert.equal(task.title, null);
      assert.equal(task.prompt, null);
      assert.deepEqual(task.publicData, {});
      assert.deepEqual(task.rubric, []);
    }

    const text = JSON.stringify(res.body);
    for (const forbidden of ["keyFacts", "privateGuidance", "privateData"]) {
      assert.equal(text.includes(forbidden), false, `${forbidden} must not reach the candidate`);
    }
  });

  it("copies the published week into a new WORK_PERIOD draft with the same days", async () => {
    const res = await post(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.versionId}/new-version`,
      fixture.recruiterACookie,
      {},
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));

    const copy = res.body as {
      id: string;
      versionNumber: number;
      status: string;
      format: string;
      tasks: { dayNumber: number | null }[];
    };
    assert.equal(copy.versionNumber, 2);
    assert.equal(copy.status, "DRAFT");
    assert.equal(copy.format, "WORK_PERIOD");
    assert.deepEqual(copy.tasks.map((task) => task.dayNumber), [1, 2, 2, 3, 4, 4, 5, 5]);
    fixture.copyVersionId = copy.id;
  });

  it("keeps every dayNumber when a recruiter edits one task prompt", async () => {
    const before = await get(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.copyVersionId}`,
      fixture.recruiterACookie,
    );
    assert.equal(before.status, 200);
    const draft = before.body as {
      tasks: { id: string; title: string; prompt: string; marks: number; timeMinutes: number; dayNumber: number | null }[];
    };

    const newPrompt =
      "Read the drawing notes and the footing schedule again, then list every conflict you find and the sheets involved.";
    const updated = await patch(
      `/api/recruiter/assessments/${fixture.assessmentId}/versions/${fixture.copyVersionId}`,
      fixture.recruiterACookie,
      {
        tasks: draft.tasks.map((task, index) => ({
          id: task.id,
          title: task.title,
          prompt: index === 0 ? newPrompt : task.prompt,
          marks: task.marks,
          timeMinutes: task.timeMinutes,
        })),
      },
    );
    assert.equal(updated.status, 200, JSON.stringify(updated.body));

    const after = updated.body as { format: string; tasks: { prompt: string; dayNumber: number | null }[] };
    assert.equal(after.format, "WORK_PERIOD");
    assert.equal(after.tasks[0].prompt, newPrompt);
    assert.deepEqual(after.tasks.map((task) => task.dayNumber), [1, 2, 2, 3, 4, 4, 5, 5]);
  });
});
