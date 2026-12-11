import { Router } from "express";
import { z } from "zod";
import { formatZodIssues } from "../auth/schemas";
import { buildFollowUpQuestions } from "../assessments/followUps";
import { WORK_PERIOD_DAYS } from "../assessments/constants";
import { currentDay, getDayStates } from "../assessments/workPeriod";
import {
  attemptEventBatchSchema,
  buildAnswerSavedMetadata,
  type AttemptEventType,
  type ServerEventType,
} from "../assessments/attemptEvents";
import { prisma } from "../db";
import { currentUser, requireAuth, requireRole } from "../middleware/auth";
import { asyncHandler } from "../utils/asyncHandler";

export const candidateAttemptsRouter = Router();
candidateAttemptsRouter.use(requireAuth, requireRole("CANDIDATE"));

// Express 5 types route params as string | string[]; these routes only ever take one value.
function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

const MAX_ANSWER_CHARS = 20000;

const startSchema = z.object({ versionId: z.string().min(1, "Choose an assessment") });
const answerSchema = z.object({
  answer: z
    .string()
    .max(MAX_ANSWER_CHARS, `Please keep an answer under ${MAX_ANSWER_CHARS} characters`),
});

/**
 * The candidate reads their own attempt, its answers and — once scored — the marks per criterion.
 * Only criterion names, limits and awarded marks are selected: privateGuidance (the marking notes
 * and answer key) and privateData are never loaded here.
 */
function findAttempt(attemptId: string, candidateId: string) {
  return prisma.assessmentAttempt.findFirst({
    where: { id: attemptId, candidateId },
    select: {
      id: true,
      versionId: true,
      status: true,
      startedAt: true,
      submittedAt: true,
      reviewedAt: true,
      // The days this attempt has opened, so the page knows which day is open and which are done.
      days: {
        orderBy: { dayNumber: "asc" },
        select: { dayNumber: true, openedAt: true, submittedAt: true },
      },
      responses: {
        orderBy: { savedAt: "asc" },
        select: { taskId: true, answer: true, savedAt: true },
      },
      criterionScores: { select: { criterionId: true, marks: true } },
      version: {
        select: {
          format: true,
          tasks: {
            orderBy: { position: "asc" },
            select: {
              id: true,
              position: true,
              marks: true,
              rubric: {
                orderBy: { position: "asc" },
                select: { id: true, position: true, name: true, maxMarks: true },
              },
            },
          },
        },
      },
    },
  });
}

type AttemptRecord = NonNullable<Awaited<ReturnType<typeof findAttempt>>>;

/** The rubric's marks for this attempt, per criterion and summed over the assessment. */
function buildResult(attempt: AttemptRecord) {
  const scoreByCriterion = new Map(
    attempt.criterionScores.map((score) => [score.criterionId, score.marks]),
  );

  let awarded = 0;
  let possible = 0;
  let scoredCriteria = 0;
  let criterionCount = 0;

  const criteria = attempt.version.tasks.flatMap((task) => {
    possible += task.marks;
    return task.rubric.map((criterion) => {
      const marks = scoreByCriterion.get(criterion.id) ?? null;
      criterionCount += 1;
      if (marks !== null) {
        scoredCriteria += 1;
        awarded += marks;
      }
      return {
        criterionId: criterion.id,
        taskId: task.id,
        position: criterion.position,
        name: criterion.name,
        maxMarks: criterion.maxMarks,
        awarded: marks,
        taskMarks: task.marks,
      };
    });
  });

  return {
    awarded,
    possible,
    scoredCriteria,
    criterionCount,
    reviewedAt: attempt.reviewedAt,
    criteria,
  };
}

/** The attempt's own fields, its saved answers, and its result once it is submitted. */
function serializeAttempt(attempt: AttemptRecord) {
  const isWorkPeriod = attempt.version.format === "WORK_PERIOD";
  const states = isWorkPeriod ? getDayStates(attempt.days) : [];

  return {
    id: attempt.id,
    versionId: attempt.versionId,
    format: attempt.version.format,
    // EXAM attempts have no days, so both day fields stay empty for them.
    currentDay: isWorkPeriod ? currentDay(attempt.days) : null,
    days: states.map(({ dayNumber, state }) => {
      const row = attempt.days.find((day) => day.dayNumber === dayNumber);
      return {
        dayNumber,
        state,
        openedAt: row?.openedAt ?? null,
        submittedAt: row?.submittedAt ?? null,
      };
    }),
    status: attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    reviewedAt: attempt.reviewedAt,
    responses: attempt.responses.map((response) => ({
      taskId: response.taskId,
      answer: response.answer,
      savedAt: response.savedAt,
    })),
    // A half-marked attempt still reports the marks that exist; the page says marking continues.
    result: attempt.status === "SUBMITTED" ? buildResult(attempt) : null,
  };
}

/** Reads a known attempt and serializes it; every caller passes an id it just resolved itself. */
async function attemptDetail(attemptId: string, candidateId: string) {
  const attempt = await findAttempt(attemptId, candidateId);
  if (!attempt) throw new Error("Attempt disappeared while it was being read");
  return serializeAttempt(attempt);
}

/**
 * Day 1 opens when a WORK_PERIOD attempt starts. The upsert on (attemptId, dayNumber) means a
 * second start, or a race between two tabs, still leaves exactly one day-1 row.
 */
async function ensureFirstDay(attemptId: string): Promise<void> {
  await prisma.attemptDay.upsert({
    where: { attemptId_dayNumber: { attemptId, dayNumber: 1 } },
    create: { attemptId, dayNumber: 1 },
    update: {},
  });
}

function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === "P2002";
}

type AttemptEventInput = {
  attemptId: string;
  taskId?: string;
  type: AttemptEventType | ServerEventType;
  metadata?: Record<string, number | string>;
};

/** Events are diagnostic: a logging failure must never fail the candidate's save or submit. */
async function recordAttemptEvent(input: AttemptEventInput): Promise<void> {
  try {
    await prisma.attemptEvent.create({
      data: {
        attemptId: input.attemptId,
        taskId: input.taskId ?? null,
        type: input.type,
        metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      },
    });
  } catch (err) {
    console.error(
      `[attempt events] failed to record ${input.type} for attempt ${input.attemptId}:`,
      err instanceof Error ? err.message : err,
    );
  }
}

// Starts the candidate's attempt on a published version, or resumes the one they already have.
candidateAttemptsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: formatZodIssues(parsed.error) });
      return;
    }

    const versionId = parsed.data.versionId;
    const version = await prisma.assessmentVersion.findFirst({
      where: { id: versionId, status: "PUBLISHED" },
      select: { id: true, format: true },
    });
    if (!version) {
      res.status(404).json({ error: "Assessment not found" });
      return;
    }

    const candidateId = currentUser(res).id;
    const existing = await prisma.assessmentAttempt.findUnique({
      where: { versionId_candidateId: { versionId, candidateId } },
      select: { id: true, status: true },
    });
    if (existing) {
      if (version.format === "WORK_PERIOD" && existing.status === "IN_PROGRESS") {
        await ensureFirstDay(existing.id);
      }
      res.json(await attemptDetail(existing.id, candidateId));
      return;
    }

    const candidate = await prisma.user.findUnique({
      where: { id: candidateId },
      select: { consentAt: true },
    });
    if (!candidate?.consentAt) {
      res.status(403).json({ error: "Consent required" });
      return;
    }

    try {
      const created = await prisma.assessmentAttempt.create({
        data: { versionId, candidateId },
        select: { id: true },
      });
      if (version.format === "WORK_PERIOD") {
        await ensureFirstDay(created.id);
      }
      res.status(200).json(await attemptDetail(created.id, candidateId));
    } catch (err) {
      // Two tabs can start at once; the unique pair means one wins and the other resumes it.
      if (!isUniqueConstraintError(err)) throw err;
      const attempt = await prisma.assessmentAttempt.findUnique({
        where: { versionId_candidateId: { versionId, candidateId } },
        select: { id: true, status: true },
      });
      if (!attempt) throw err;
      if (version.format === "WORK_PERIOD" && attempt.status === "IN_PROGRESS") {
        await ensureFirstDay(attempt.id);
      }
      res.json(await attemptDetail(attempt.id, candidateId));
    }
  }),
);

// The candidate's own attempt on a version, so the page can open in its real state.
// `attempt: null` means they have not started it yet, which is not an error.
candidateAttemptsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const versionId = typeof req.query.versionId === "string" ? req.query.versionId : "";
    if (!versionId) {
      res.status(400).json({ error: "versionId is required" });
      return;
    }

    const candidateId = currentUser(res).id;
    const found = await prisma.assessmentAttempt.findUnique({
      where: { versionId_candidateId: { versionId, candidateId } },
      select: { id: true },
    });
    const attempt = found ? await findAttempt(found.id, candidateId) : null;

    res.json({ attempt: attempt ? serializeAttempt(attempt) : null });
  }),
);

candidateAttemptsRouter.get(
  "/:attemptId",
  asyncHandler(async (req, res) => {
    const attempt = await findAttempt(routeParam(req.params.attemptId), currentUser(res).id);
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    res.json(serializeAttempt(attempt));
  }),
);

// Submits the attempt and locks it: answers can no longer be saved afterwards.
candidateAttemptsRouter.post(
  "/:attemptId/submit",
  asyncHandler(async (req, res) => {
    const attemptId = routeParam(req.params.attemptId);
    const candidateId = currentUser(res).id;
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, candidateId },
      select: { id: true, version: { select: { format: true } } },
    });
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    // A work period is closed one day at a time, so the whole-attempt submit does not apply.
    if (attempt.version.format === "WORK_PERIOD") {
      res.status(409).json({ error: "Submit each day instead" });
      return;
    }

    // The status filter makes the first submit win; a second one changes nothing.
    const locked = await prisma.assessmentAttempt.updateMany({
      where: { id: attempt.id, status: "IN_PROGRESS" },
      data: { status: "SUBMITTED", submittedAt: new Date() },
    });
    if (locked.count === 0) {
      res.status(409).json({ error: "This attempt has already been submitted" });
      return;
    }

    await recordAttemptEvent({ attemptId: attempt.id, type: "SUBMITTED" });

    const submitted = await findAttempt(attempt.id, candidateId);
    if (!submitted) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    res.json(serializeAttempt(submitted));
  }),
);

// Submits one day of a work period and opens the next day, in one transaction.
candidateAttemptsRouter.post(
  "/:attemptId/days/:day/submit",
  asyncHandler(async (req, res) => {
    const attemptId = routeParam(req.params.attemptId);
    const candidateId = currentUser(res).id;

    const dayText = routeParam(req.params.day);
    const dayNumber = Number(dayText);
    if (!/^\d+$/.test(dayText) || dayNumber < 1 || dayNumber > WORK_PERIOD_DAYS) {
      res.status(400).json({ error: `A day must be a whole number from 1 to ${WORK_PERIOD_DAYS}` });
      return;
    }

    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, candidateId },
      select: { id: true, status: true, version: { select: { format: true } } },
    });
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.version.format !== "WORK_PERIOD") {
      res.status(409).json({ error: "This assessment has no work days" });
      return;
    }
    if (attempt.status !== "IN_PROGRESS") {
      res.status(409).json({ error: "This attempt has already been submitted" });
      return;
    }

    // One transaction closes the day, opens the next and, on day 5, closes the attempt.
    const outcome = await prisma.$transaction(async (tx) => {
      const closed = await tx.attemptDay.updateMany({
        where: { attemptId: attempt.id, dayNumber, submittedAt: null },
        data: { submittedAt: new Date() },
      });
      if (closed.count === 0) return { kind: "not-open" } as const;

      if (dayNumber < WORK_PERIOD_DAYS) {
        const nextDayNumber = dayNumber + 1;
        const alreadyOpen = await tx.attemptDay.findUnique({
          where: { attemptId_dayNumber: { attemptId: attempt.id, dayNumber: nextDayNumber } },
          select: { id: true },
        });
        await tx.attemptDay.upsert({
          where: { attemptId_dayNumber: { attemptId: attempt.id, dayNumber: nextDayNumber } },
          create: { attemptId: attempt.id, dayNumber: nextDayNumber },
          update: {},
        });
        return { kind: "day", nextOpened: alreadyOpen === null } as const;
      }

      await tx.assessmentAttempt.updateMany({
        where: { id: attempt.id, status: "IN_PROGRESS" },
        data: { status: "SUBMITTED", submittedAt: new Date() },
      });
      return { kind: "week" } as const;
    });

    if (outcome.kind === "not-open") {
      res.status(409).json({ error: "That day is not open" });
      return;
    }

    await recordAttemptEvent({
      attemptId: attempt.id,
      type: "DAY_SUBMITTED",
      metadata: { day: dayNumber },
    });
    if (outcome.kind === "day" && outcome.nextOpened) {
      await recordAttemptEvent({
        attemptId: attempt.id,
        type: "DAY_OPENED",
        metadata: { day: dayNumber + 1 },
      });
    } else if (outcome.kind === "week") {
      await recordAttemptEvent({ attemptId: attempt.id, type: "SUBMITTED" });
    }

    const fresh = await findAttempt(attempt.id, candidateId);
    if (!fresh) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    res.json(serializeAttempt(fresh));
  }),
);

// Saves one task's answer, replacing any earlier draft of it.
candidateAttemptsRouter.put(
  "/:attemptId/responses/:taskId",
  asyncHandler(async (req, res) => {
    const parsed = answerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid answer", details: formatZodIssues(parsed.error) });
      return;
    }

    const attemptId = routeParam(req.params.attemptId);
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, candidateId: currentUser(res).id },
      select: {
        id: true,
        versionId: true,
        status: true,
        days: { select: { dayNumber: true, openedAt: true, submittedAt: true } },
        version: { select: { format: true } },
      },
    });
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.status !== "IN_PROGRESS") {
      res.status(409).json({ error: "This attempt has already been submitted" });
      return;
    }

    const taskId = routeParam(req.params.taskId);
    // Only tasks of this attempt's own version can be answered.
    const task = await prisma.assessmentTask.findFirst({
      where: { id: taskId, versionId: attempt.versionId },
      select: { id: true, dayNumber: true },
    });
    if (!task) {
      res.status(404).json({ error: "Task not found in this assessment" });
      return;
    }

    // A work-period answer is only accepted while its own day is open. Checked before any write.
    if (attempt.version.format === "WORK_PERIOD") {
      if (task.dayNumber === null) {
        res.status(409).json({ error: "That task is not part of a work day" });
        return;
      }
      const dayState = getDayStates(attempt.days).find(
        (day) => day.dayNumber === task.dayNumber,
      )?.state;
      if (dayState !== "OPEN") {
        res.status(409).json({
          error:
            dayState === "SUBMITTED"
              ? "That day has already been submitted"
              : "That day is not open yet",
        });
        return;
      }
    }

    const previous = await prisma.assessmentResponse.findUnique({
      where: { attemptId_taskId: { attemptId, taskId } },
      select: { answer: true },
    });

    const response = await prisma.assessmentResponse.upsert({
      where: { attemptId_taskId: { attemptId, taskId } },
      update: { answer: parsed.data.answer },
      create: { attemptId, taskId, answer: parsed.data.answer },
    });

    await recordAttemptEvent({
      attemptId,
      taskId,
      type: "ANSWER_SAVED",
      metadata: buildAnswerSavedMetadata(previous?.answer, parsed.data.answer),
    });

    res.json({
      taskId: response.taskId,
      answer: response.answer,
      savedAt: response.savedAt,
    });
  }),
);

// Records a client-side batch (task opens, pastes, focus changes) for a live attempt.
candidateAttemptsRouter.post(
  "/:attemptId/events",
  asyncHandler(async (req, res) => {
    const parsed = attemptEventBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid events", details: formatZodIssues(parsed.error) });
      return;
    }

    const attemptId = routeParam(req.params.attemptId);
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, candidateId: currentUser(res).id },
      select: { id: true, versionId: true, status: true },
    });
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.status !== "IN_PROGRESS") {
      res.status(409).json({ error: "This attempt has already been submitted" });
      return;
    }

    const taskIds = [
      ...new Set(
        parsed.data.events
          .map((event) => event.taskId)
          .filter((taskId): taskId is string => taskId !== undefined),
      ),
    ];
    if (taskIds.length > 0) {
      const tasks = await prisma.assessmentTask.findMany({
        where: { id: { in: taskIds }, versionId: attempt.versionId },
        select: { id: true },
      });
      if (tasks.length !== taskIds.length) {
        res.status(400).json({ error: "A task in this batch is not part of this assessment" });
        return;
      }
    }

    if (parsed.data.events.length > 0) {
      await prisma.attemptEvent.createMany({
        data: parsed.data.events.map((event) => ({
          attemptId: attempt.id,
          taskId: event.taskId ?? null,
          type: event.type,
          metadata: event.metadata === undefined ? null : JSON.stringify(event.metadata),
        })),
      });
    }

    res.status(201).json({ recorded: parsed.data.events.length });
  }),
);

// ---------- interview follow-up questions (after submission) ----------

type FollowUpContext = NonNullable<Awaited<ReturnType<typeof followUpContext>>>;

/** The task titles and marks the follow-up questions are derived from. */
function followUpContext(attemptId: string, candidateId: string) {
  return prisma.assessmentAttempt.findFirst({
    where: { id: attemptId, candidateId },
    select: {
      id: true,
      status: true,
      submittedAt: true,
      criterionScores: { select: { criterionId: true, marks: true } },
      followUps: { select: { criterionId: true, answer: true, updatedAt: true } },
      version: {
        select: {
          tasks: {
            orderBy: { position: "asc" },
            select: {
              id: true,
              title: true,
              rubric: {
                orderBy: { position: "asc" },
                select: { id: true, name: true, maxMarks: true },
              },
            },
          },
        },
      },
    },
  });
}

/**
 * The same follow-up questions the recruiter sees, plus any answer the candidate already wrote.
 * Answers to criteria that have since dropped out of the question set are kept, so marking later
 * never silently deletes what the candidate wrote.
 */
function serializeFollowUps(attempt: FollowUpContext) {
  const scoreByCriterion = new Map(
    attempt.criterionScores.map((score) => [score.criterionId, score.marks]),
  );
  const questions = buildFollowUpQuestions(
    attempt.version.tasks.map((task) => ({
      id: task.id,
      title: task.title,
      rubric: task.rubric.map((criterion) => ({
        id: criterion.id,
        name: criterion.name,
        maxMarks: criterion.maxMarks,
        score: scoreByCriterion.get(criterion.id) ?? null,
      })),
    })),
  );

  const answerByCriterion = new Map(attempt.followUps.map((row) => [row.criterionId, row]));
  const asked = new Set(questions.map((question) => question.criterionId));

  const rows = questions.map((question) => {
    const saved = answerByCriterion.get(question.criterionId);
    return {
      criterionId: question.criterionId,
      criterion: question.criterion,
      taskTitle: question.taskTitle,
      reason: question.reason,
      question: question.question,
      answer: saved?.answer ?? "",
      savedAt: saved?.updatedAt ?? null,
    };
  });

  // Earlier answers whose criterion is no longer among the derived questions.
  for (const task of attempt.version.tasks) {
    for (const criterion of task.rubric) {
      if (asked.has(criterion.id)) continue;
      const saved = answerByCriterion.get(criterion.id);
      if (!saved || saved.answer.trim().length === 0) continue;
      rows.push({
        criterionId: criterion.id,
        criterion: criterion.name,
        taskTitle: task.title,
        reason: "Answered earlier",
        question: `On "${task.title}", walk me through how you handled "${criterion.name}".`,
        answer: saved.answer,
        savedAt: saved.updatedAt,
      });
    }
  }

  return {
    submittedAt: attempt.submittedAt,
    questions: rows,
    answeredCount: rows.filter((row) => row.answer.trim().length > 0).length,
    total: rows.length,
  };
}

// Follow-up questions open only after submission: before that there is nothing to follow up on.
candidateAttemptsRouter.get(
  "/:attemptId/follow-ups",
  asyncHandler(async (req, res) => {
    const attempt = await followUpContext(routeParam(req.params.attemptId), currentUser(res).id);
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.status !== "SUBMITTED") {
      res.status(409).json({ error: "Follow-up questions open after you submit this attempt" });
      return;
    }
    res.json(serializeFollowUps(attempt));
  }),
);

const REFLECTION_MAX = 4000;
const followUpSchema = z.object({
  answer: z
    .string()
    .max(REFLECTION_MAX, `Keep your answer under ${REFLECTION_MAX} characters`),
});

// Saves one follow-up answer. Only a criterion that belongs to this attempt's version is accepted.
candidateAttemptsRouter.put(
  "/:attemptId/follow-ups/:criterionId",
  asyncHandler(async (req, res) => {
    const parsed = followUpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid answer", details: formatZodIssues(parsed.error) });
      return;
    }

    const attemptId = routeParam(req.params.attemptId);
    const criterionId = routeParam(req.params.criterionId);
    const candidateId = currentUser(res).id;

    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, candidateId },
      select: { id: true, status: true, versionId: true },
    });
    if (!attempt) {
      res.status(404).json({ error: "Attempt not found" });
      return;
    }
    if (attempt.status !== "SUBMITTED") {
      res.status(409).json({ error: "Submit this attempt before answering follow-up questions" });
      return;
    }

    const criterion = await prisma.assessmentRubricCriterion.findFirst({
      where: { id: criterionId, task: { versionId: attempt.versionId } },
      select: { id: true },
    });
    if (!criterion) {
      res.status(404).json({ error: "That question is not part of this assessment" });
      return;
    }

    const saved = await prisma.attemptFollowUp.upsert({
      where: { attemptId_criterionId: { attemptId, criterionId } },
      update: { answer: parsed.data.answer },
      create: { attemptId, criterionId, answer: parsed.data.answer },
      select: { criterionId: true, answer: true, updatedAt: true },
    });

    res.json({ criterionId: saved.criterionId, answer: saved.answer, savedAt: saved.updatedAt });
  }),
);
