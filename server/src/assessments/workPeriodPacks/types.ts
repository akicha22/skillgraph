/**
 * A Work Period pack is a complete, code-owned five-day assessment for one job: the week's
 * context, and every task with its day, rubric and evaluator-only notes. It is pure data, so a
 * new job is a new file and no new behaviour.
 */

import type { AiPolicy, Difficulty, Level } from "../constants";

export type PackCriterion = {
  /** Candidate-visible. */
  name: string;
  /** Candidate-visible. */
  description: string;
  /** Candidate-visible. */
  maxMarks: number;
  /** Evaluator-only: what earns the marks. Never sent to candidates. */
  privateGuidance: string;
};

export type PackTaskType = "STRUCTURED_RESPONSE" | "DATA_ANALYTICAL" | "FILE_SUBMISSION";

export type PackTask = {
  /** 1 to WORK_PERIOD_DAYS. */
  dayNumber: number;
  type: PackTaskType;
  /** Must be the slug of a skill in the seeded skill library. */
  skillSlug: string;
  title: string;
  prompt: string;
  marks: number;
  timeMinutes: number;
  /** Candidate-visible. */
  publicData: Record<string, unknown>;
  /** Evaluator-only. Never sent to candidates. */
  privateData: Record<string, unknown>;
  rubric: PackCriterion[];
};

export type WorkPeriodPack = {
  id: string;
  jobTitle: string;
  title: string;
  description: string;
  jobContext: string;
  candidateInstructions: string;
  targetLevel: Level;
  difficulty: Difficulty;
  aiPolicy: AiPolicy;
  tasks: PackTask[];
};
