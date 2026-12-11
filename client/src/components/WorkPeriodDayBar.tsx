import { CircleCheck, Lock } from "lucide-react";
import { cx } from "./ui/cx";
import type { CandidateAttemptDay } from "../types/assessments";

const DAY_COUNT = 5;

type WorkPeriodDayBarProps = {
  days: CandidateAttemptDay[];
  selectedDay: number;
  onSelect: (day: number) => void;
};

/**
 * The five work days as chips. Presentational only: it shows the states the server sends and
 * reports which day the candidate wants to look at. Locked days cannot be chosen.
 */
export default function WorkPeriodDayBar({ days, selectedDay, onSelect }: WorkPeriodDayBarProps) {
  const stateByDay = new Map(days.map((day) => [day.dayNumber, day.state]));

  return (
    <nav aria-label="Work days" className="min-w-0">
      <ol className="flex gap-2 overflow-x-auto p-1">
        {Array.from({ length: DAY_COUNT }, (_, index) => index + 1).map((dayNumber) => {
          const state = stateByDay.get(dayNumber) ?? "LOCKED";
          const isSelected = dayNumber === selectedDay;
          const isLocked = state === "LOCKED";
          const isOpen = state === "OPEN";
          return (
            <li key={dayNumber} className="shrink-0">
              <button
                type="button"
                disabled={isLocked}
                onClick={() => onSelect(dayNumber)}
                aria-current={isSelected ? "step" : undefined}
                aria-label={`Day ${dayNumber}: ${
                  isLocked ? "locked" : state === "SUBMITTED" ? "submitted" : "open"
                }`}
                className={cx(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-sm font-semibold transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
                  isLocked && "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400",
                  !isLocked &&
                    (isSelected
                      ? "border-brand-500 bg-white text-brand-800 shadow-sm"
                      : "border-slate-200 bg-white/70 text-slate-700 hover:border-slate-300"),
                  isOpen && "border-brand-500 bg-brand-50 text-brand-800",
                )}
              >
                {isLocked ? (
                  <Lock aria-hidden="true" className="size-3.5" />
                ) : state === "SUBMITTED" ? (
                  <CircleCheck aria-hidden="true" className="size-3.5 text-emerald-700" />
                ) : null}
                Day {dayNumber}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
