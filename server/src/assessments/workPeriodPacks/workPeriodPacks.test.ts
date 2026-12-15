import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getWorkPeriodPack, listWorkPeriodPacks } from "./index.js";
import { siteQuantities } from "./juniorSiteEngineer.js";
import { MAX_DURATION, MAX_TASKS, MIN_DURATION, WORK_PERIOD_DAYS } from "../constants.js";
import { validateWorkPeriodTasks } from "../workPeriod.js";
import { skillLibrary } from "../../../prisma/seedData/skills.js";
import { slugify } from "../../utils/slugify.js";

const seededSkillSlugs = new Set(
  skillLibrary.flatMap((domain) => domain.skills.map((skill) => slugify(skill.name))),
);

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("every Work Period pack", () => {
  const packs = listWorkPeriodPacks();

  it("has at least one pack, with unique ids", () => {
    assert.ok(packs.length >= 1);
    assert.equal(new Set(packs.map((pack) => pack.id)).size, packs.length);
    assert.equal(getWorkPeriodPack("no-such-pack"), null);
  });

  for (const pack of packs) {
    describe(pack.id, () => {
      it("fits the limits the draft editor and publish checks enforce", () => {
        assert.ok(pack.title.length >= 5 && pack.title.length <= 150);
        assert.ok(pack.description.length >= 10 && pack.description.length <= 600);
        assert.ok(pack.jobContext.length >= 10 && pack.jobContext.length <= 1200);
        assert.ok(pack.candidateInstructions.length >= 10 && pack.candidateInstructions.length <= 2000);
        assert.ok(pack.tasks.length >= WORK_PERIOD_DAYS && pack.tasks.length <= MAX_TASKS);

        for (const task of pack.tasks) {
          assert.ok(task.title.length >= 3 && task.title.length <= 120, task.title);
          assert.ok(task.prompt.length >= 20 && task.prompt.length <= 4000, task.title);
          assert.ok(task.rubric.length >= 1 && task.rubric.length <= 8, task.title);
          for (const criterion of task.rubric) {
            assert.ok(criterion.name.length >= 2 && criterion.name.length <= 100);
            assert.ok(criterion.description.length >= 5 && criterion.description.length <= 500);
            assert.ok(criterion.privateGuidance.length >= 5 && criterion.privateGuidance.length <= 1500, `${task.title} / ${criterion.name}`);
          }
        }
      });

      it("covers every day and passes the Work Period task validation", () => {
        const tasks = pack.tasks.map((task, position) => ({ position, dayNumber: task.dayNumber }));
        assert.deepEqual(validateWorkPeriodTasks(tasks), []);
      });

      it("has marks summing to 100 and each rubric summing to its task marks", () => {
        assert.equal(pack.tasks.reduce((sum, task) => sum + task.marks, 0), 100);
        for (const task of pack.tasks) {
          assert.equal(
            task.rubric.reduce((sum, criterion) => sum + criterion.maxMarks, 0),
            task.marks,
            task.title,
          );
        }
      });

      it("has a total time within the allowed range", () => {
        const minutes = pack.tasks.reduce((sum, task) => sum + task.timeMinutes, 0);
        assert.ok(minutes >= MIN_DURATION && minutes <= MAX_DURATION, `minutes: ${minutes}`);
      });

      it("only uses skills that exist in the seeded skill library", () => {
        for (const task of pack.tasks) {
          assert.ok(seededSkillSlugs.has(task.skillSlug), `unknown skill ${task.skillSlug}`);
        }
      });

      it("keeps evaluator-only text out of everything a candidate can see", () => {
        for (const task of pack.tasks) {
          const visible = JSON.stringify([task.title, task.prompt, task.publicData, task.rubric.map((c) => [c.name, c.description, c.maxMarks])]);
          for (const secret of [...strings(task.privateData), ...task.rubric.map((c) => c.privateGuidance)]) {
            if (secret.length < 25) continue;
            assert.equal(visible.includes(secret), false, `leaks: ${secret.slice(0, 50)}`);
          }
          assert.equal(visible.includes("privateGuidance"), false);
        }
      });

      it("has rubric-reviewed private data on every task", () => {
        for (const task of pack.tasks) {
          assert.equal((task.privateData as { evaluation?: string }).evaluation, "RUBRIC_REVIEW", task.title);
        }
      });
    });
  }
});

describe("Junior Site Engineer pack: figures and story", () => {
  const pack = getWorkPeriodPack("junior-site-engineer");

  it("exists, and has a week of the expected shape", () => {
    assert.ok(pack);
    assert.deepEqual(pack.tasks.map((task) => task.dayNumber), [1, 2, 2, 3, 4, 4, 5, 5]);
  });

  it("computes the quantities independently verified by hand", () => {
    const q = siteQuantities;
    const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
    close(q.original.perMark[0].volume, 4.05);
    close(q.original.perMark[1].volume, 12.96);
    close(q.original.perMark[2].volume, 9.702);
    close(q.original.total, 26.712);
    close(q.original.pcc, 6.156);
    close(q.original.withWastage, 28.0476);
    assert.equal(q.original.bags, 225);
    close(q.revised.total, 33.282);
    assert.equal(q.revised.bags, 280);
    assert.equal(q.revised.bags - q.original.bags, 55);
    close(q.originalF3Pcc, 2.025);
    close(q.revised.f3Pcc, 2.601);
    assert.equal(q.pourDays, 4);
  });

  it("quotes the same figures in the evaluator notes", () => {
    const day2 = JSON.stringify(pack!.tasks[1].privateData);
    assert.ok(day2.includes("26.712") && day2.includes("225 bags") && day2.includes("6.156"));
    const day4 = JSON.stringify(pack!.tasks[4].privateData);
    assert.ok(day4.includes("33.282") && day4.includes("280") && day4.includes("55 more bags"));
  });

  it("never shows a candidate the answers to the quantity tasks", () => {
    const day2Visible = JSON.stringify([pack!.tasks[1].prompt, pack!.tasks[1].publicData, pack!.tasks[2].prompt, pack!.tasks[2].publicData]);
    for (const answer of ["26.7", "6.156", "28.04", "225"]) {
      assert.equal(day2Visible.includes(answer), false, `Day 2 shows ${answer}`);
    }
    const day4Visible = JSON.stringify([pack!.tasks[4].prompt, pack!.tasks[4].publicData]);
    for (const answer of ["33.28", "6.57", "280", "55 more"]) {
      assert.equal(day4Visible.includes(answer), false, `Day 4 shows ${answer}`);
    }
  });

  it("makes later days depend on earlier ones", () => {
    assert.ok(pack!.tasks[4].prompt.includes("Day 2 tab"));
    assert.ok(pack!.tasks[7].prompt.includes("Day 1 tab"));
    assert.ok(pack!.tasks[6].prompt.includes("day tabs"));
  });

  it("plants the three Day 1 conflicts and the Day 5 spacing conflict", () => {
    const day1 = JSON.stringify(pack!.tasks[0].publicData);
    assert.ok(day1.includes("1.8 m below existing ground level") && day1.includes("1.5 m below EGL"));
    assert.ok(day1.includes("150 kN/m2") && day1.includes('"Design SBC (kN/m2)":120'));
    assert.ok(day1.includes("F2 x 8") && day1.includes('"Mark":"F2","Nos":6'));
    assert.ok(JSON.stringify(pack!.tasks[4].publicData).includes("Y16 @ 150"));
    assert.ok(JSON.stringify(pack!.tasks[7].publicData).includes("Y16 @ 125"));
  });
});
