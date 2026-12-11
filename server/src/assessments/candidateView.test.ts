import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { serializeCandidateVersion } from "./candidateView.js";

// The stored record as the database holds it, private columns included.
const version = {
  title: "Junior Operations Associate Assessment",
  description: "A practical assessment covering sales analysis and vendor negotiation.",
  jobContext: "You are joining Northline Trading as a junior operations associate.",
  candidateInstructions: "Answer every task. AI assistants are not allowed.",
  targetLevel: "JUNIOR",
  difficulty: "INTERMEDIATE",
  aiPolicy: "NOT_ALLOWED",
  durationMinutes: 45,
  // Recruiter-only columns that must never be forwarded.
  requirementsText: "We need someone who can analyse sales data and negotiate with suppliers.",
  generationModel: "gemini-test",
  assessment: { jobTitle: "Junior Operations Associate", companyName: "Northline Trading" },
  tasks: [
    {
      id: "task_1",
      position: 0,
      type: "DATA_ANALYTICAL",
      title: "Sales Analysis — Retail",
      prompt: "Answer the four questions using the table. Show your workings.",
      marks: 40,
      timeMinutes: 18,
      publicData: JSON.stringify({ table: { columns: ["month", "revenue"] } }),
      privateData: JSON.stringify({ answerKey: { total_revenue: 987654 } }),
      skill: { name: "Excel" },
      rubric: [
        {
          position: 0,
          name: "Total revenue",
          description: "Correct total revenue",
          maxMarks: 20,
          privateGuidance: "Expected 987654",
        },
      ],
    },
  ],
};

describe("serializeCandidateVersion — before the candidate starts", () => {
  const view = serializeCandidateVersion(version, false);

  it("describes each task by topic only, with no title, prompt, data or criteria", () => {
    assert.equal(view.started, false);
    assert.equal(view.tasks.length, 1);
    assert.equal(view.tasks[0].title, null);
    assert.equal(view.tasks[0].prompt, null);
    assert.deepEqual(view.tasks[0].publicData, {});
    assert.deepEqual(view.tasks[0].rubric, []);
    // What the candidate needs to decide whether to begin is still there.
    assert.equal(view.tasks[0].type, "DATA_ANALYTICAL");
    assert.equal(view.tasks[0].skillName, "Excel");
    assert.equal(view.tasks[0].marks, 40);
    assert.equal(view.tasks[0].timeMinutes, 18);
  });
});

describe("serializeCandidateVersion — after the candidate starts", () => {
  const view = serializeCandidateVersion(version, true);

  it("sends the question and the data the task publishes", () => {
    assert.equal(view.started, true);
    assert.equal(view.tasks[0].title, "Sales Analysis — Retail");
    assert.equal(view.tasks[0].prompt, version.tasks[0].prompt);
    assert.deepEqual(view.tasks[0].publicData, { table: { columns: ["month", "revenue"] } });
  });

  it("sends only the candidate-facing rubric fields", () => {
    assert.deepEqual(Object.keys(view.tasks[0].rubric[0]).sort(), [
      "description",
      "maxMarks",
      "name",
      "position",
    ]);
    assert.deepEqual(view.tasks[0].rubric[0], {
      position: 0,
      name: "Total revenue",
      description: "Correct total revenue",
      maxMarks: 20,
    });
  });
});

describe("serializeCandidateVersion — privacy", () => {
  for (const started of [false, true]) {
    it(`never carries privateData, answerKey or privateGuidance (started: ${started})`, () => {
      const json = JSON.stringify(serializeCandidateVersion(version, started));
      assert.equal(json.includes("privateData"), false);
      assert.equal(json.includes("answerKey"), false);
      assert.equal(json.includes("privateGuidance"), false);
      // The expected value itself must not leak through either.
      assert.equal(json.includes("987654"), false);
    });
  }

  it("keeps recruiter-only bookkeeping out of the view", () => {
    const json = JSON.stringify(serializeCandidateVersion(version, true));
    assert.equal(json.includes("requirementsText"), false);
    assert.equal(json.includes("generationModel"), false);
    assert.equal("requirementsText" in serializeCandidateVersion(version, true), false);
  });

  it("survives a malformed publicData column instead of throwing", () => {
    const broken = {
      ...version,
      tasks: [{ ...version.tasks[0], publicData: "not json" }],
    };
    assert.deepEqual(serializeCandidateVersion(broken, true).tasks[0].publicData, {});
  });
});

// A WORK_PERIOD version: one task per day, each day marked so a leak is easy to spot.
function workPeriodTask(dayNumber: number | null) {
  const tag = dayNumber === null ? "NODAY" : `DAY${dayNumber}`;
  return {
    id: `task_${tag}`,
    position: dayNumber ?? 9,
    type: "STRUCTURED_RESPONSE",
    dayNumber,
    title: `TITLE_${tag}_MARKER`,
    prompt: `PROMPT_${tag}_MARKER`,
    marks: 20,
    timeMinutes: 60,
    publicData: JSON.stringify({ data: `DATA_${tag}_MARKER` }),
    privateData: JSON.stringify({ answerKey: `KEY_${tag}_MARKER` }),
    skill: { name: "Negotiation" },
    rubric: [
      {
        position: 0,
        name: `CRITERION_${tag}`,
        description: `RUBRIC_${tag}_MARKER`,
        maxMarks: 20,
        privateGuidance: `GUIDANCE_${tag}_MARKER`,
      },
    ],
  };
}

const workPeriodVersion = {
  format: "WORK_PERIOD",
  title: "Five-day operations trial",
  description: "One task each day for five days.",
  jobContext: "You are joining a small trading team for a week.",
  candidateInstructions: "Work on one day at a time. AI assistants are not allowed.",
  targetLevel: "JUNIOR",
  difficulty: "INTERMEDIATE",
  aiPolicy: "NOT_ALLOWED",
  durationMinutes: 300,
  assessment: { jobTitle: "Operations Associate", companyName: "Northline Trading" },
  tasks: [
    workPeriodTask(1),
    workPeriodTask(2),
    workPeriodTask(3),
    workPeriodTask(4),
    workPeriodTask(5),
    workPeriodTask(null),
  ],
};

describe("serializeCandidateVersion — a WORK_PERIOD attempt", () => {
  it("reports the format and each task's day", () => {
    const view = serializeCandidateVersion(workPeriodVersion, true, [1]);
    assert.equal(view.format, "WORK_PERIOD");
    assert.deepEqual(
      view.tasks.map((task) => task.dayNumber),
      [1, 2, 3, 4, 5, null],
    );
  });

  it("reveals nothing before the candidate starts", () => {
    const view = serializeCandidateVersion(workPeriodVersion, false, [1, 2, 3, 4, 5]);
    assert.equal(view.started, false);
    for (const task of view.tasks) {
      assert.equal(task.title, null);
      assert.equal(task.prompt, null);
      assert.deepEqual(task.publicData, {});
      assert.deepEqual(task.rubric, []);
    }
  });

  it("reveals day 1 only while day 1 is open", () => {
    const view = serializeCandidateVersion(workPeriodVersion, true, [1]);
    assert.equal(view.tasks[0].title, "TITLE_DAY1_MARKER");
    assert.equal(view.tasks[0].prompt, "PROMPT_DAY1_MARKER");
    assert.deepEqual(view.tasks[0].publicData, { data: "DATA_DAY1_MARKER" });
    assert.equal(view.tasks[0].rubric[0].description, "RUBRIC_DAY1_MARKER");

    for (const task of view.tasks.slice(1)) {
      assert.equal(task.title, null);
      assert.equal(task.prompt, null);
      assert.deepEqual(task.publicData, {});
      assert.deepEqual(task.rubric, []);
      // The topic-only fields are still there so the candidate sees the plan.
      assert.equal(typeof task.skillName, "string");
      assert.equal(task.marks, 20);
      assert.equal(task.timeMinutes, 60);
    }
  });

  it("reveals days 1 and 2 once both are open", () => {
    const view = serializeCandidateVersion(workPeriodVersion, true, [1, 2]);
    assert.equal(view.tasks[0].prompt, "PROMPT_DAY1_MARKER");
    assert.equal(view.tasks[1].prompt, "PROMPT_DAY2_MARKER");
    assert.deepEqual(view.tasks[1].publicData, { data: "DATA_DAY2_MARKER" });
    assert.equal(view.tasks[1].rubric[0].description, "RUBRIC_DAY2_MARKER");
    assert.equal(view.tasks[2].prompt, null);
    assert.deepEqual(view.tasks[2].rubric, []);
  });

  it("never reveals a task with no day number, even if 1 to 5 are open", () => {
    const view = serializeCandidateVersion(workPeriodVersion, true, [1, 2, 3, 4, 5]);
    const last = view.tasks[view.tasks.length - 1];
    assert.equal(last.dayNumber, null);
    assert.equal(last.title, null);
    assert.equal(last.prompt, null);
    assert.deepEqual(last.publicData, {});
    assert.deepEqual(last.rubric, []);
  });

  it("never carries private material or an unopened day's question", () => {
    const json = JSON.stringify(serializeCandidateVersion(workPeriodVersion, true, [1]));
    for (const forbidden of ["privateData", "privateGuidance", "KEY_DAY1_MARKER", "GUIDANCE_DAY1_MARKER"]) {
      assert.equal(json.includes(forbidden), false, `${forbidden} must not reach the candidate`);
    }
    for (const day of [2, 3, 4, 5]) {
      for (const tag of [`PROMPT_DAY${day}_MARKER`, `DATA_DAY${day}_MARKER`, `RUBRIC_DAY${day}_MARKER`, `TITLE_DAY${day}_MARKER`]) {
        assert.equal(json.includes(tag), false, `${tag} belongs to a day that is not open`);
      }
    }
  });
});
