/**
 * The candidate's view of a published assessment, built from an allowlist.
 *
 * Nothing here reads or copies private material: privateData, the answer key, privateGuidance and
 * the recruiter's brief are not part of CandidateVersionRecord, so they cannot be spread into the
 * view by accident. Until the candidate starts, each task is described by its topic alone — title,
 * prompt, data and criteria stay on the server so a question cannot be read before it is taken.
 *
 * A WORK_PERIOD attempt also stays closed per day: a task is only shown once its own day is open.
 */

export type CandidateVersionRecord = {
  /** EXAM or WORK_PERIOD. A record without it is treated as EXAM. */
  format?: string;
  title: string;
  description: string;
  jobContext: string;
  candidateInstructions: string;
  targetLevel: string;
  difficulty: string;
  aiPolicy: string;
  durationMinutes: number;
  assessment: { jobTitle: string; companyName: string };
  tasks: {
    id: string;
    position: number;
    type: string;
    /** 1 to 5 for a WORK_PERIOD task; null or missing for an EXAM task. */
    dayNumber?: number | null;
    title: string;
    prompt: string;
    marks: number;
    timeMinutes: number;
    publicData: string;
    skill: { name: string };
    rubric: { position: number; name: string; description: string; maxMarks: number }[];
  }[];
};

function parseData(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * True when this task may be shown: always for EXAM once started; for WORK_PERIOD only when the
 * task has a day number and that day is open. A task with no day number is never revealed.
 */
function isRevealed(
  format: string,
  task: CandidateVersionRecord["tasks"][number],
  started: boolean,
  openDays: readonly number[],
): boolean {
  if (!started) return false;
  if (format !== "WORK_PERIOD") return true;
  const dayNumber = task.dayNumber ?? null;
  return dayNumber !== null && openDays.includes(dayNumber);
}

export function serializeCandidateVersion(
  version: CandidateVersionRecord,
  started: boolean,
  openDays: readonly number[] = [],
) {
  const format = version.format ?? "EXAM";

  return {
    format,
    title: version.title,
    description: version.description,
    jobContext: version.jobContext,
    candidateInstructions: version.candidateInstructions,
    targetLevel: version.targetLevel,
    difficulty: version.difficulty,
    aiPolicy: version.aiPolicy,
    durationMinutes: version.durationMinutes,
    assessment: {
      jobTitle: version.assessment.jobTitle,
      companyName: version.assessment.companyName,
    },
    started,
    tasks: version.tasks.map((task) => {
      const revealed = isRevealed(format, task, started, openDays);
      return {
        id: task.id,
        position: task.position,
        type: task.type,
        dayNumber: task.dayNumber ?? null,
        skillName: task.skill.name,
        marks: task.marks,
        timeMinutes: task.timeMinutes,
        title: revealed ? task.title : null,
        prompt: revealed ? task.prompt : null,
        publicData: revealed ? parseData(task.publicData) : {},
        rubric: revealed
          ? task.rubric.map((criterion) => ({
              position: criterion.position,
              name: criterion.name,
              description: criterion.description,
              maxMarks: criterion.maxMarks,
            }))
          : [],
      };
    }),
  };
}
