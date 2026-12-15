import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Badge, Card } from "./ui/Card";
import { Button } from "./ui/Button";
import { Field, Input } from "./ui/Field";
import { Skeleton } from "./ui/Feedback";
import { createWorkPeriod, listWorkPeriodPacks } from "../services/assessments";
import type { WorkPeriodPackSummary } from "../types/assessments";

const COMPANY_MIN = 2;
const COMPANY_MAX = 120;

function companyProblem(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "Company name is required.";
  if (trimmed.length < COMPANY_MIN || trimmed.length > COMPANY_MAX) {
    return `Company name must be ${COMPANY_MIN} to ${COMPANY_MAX} characters.`;
  }
  return null;
}

/** One pack card: its summary, a company name and the button that starts the draft. */
function PackCard({ pack }: { pack: WorkPeriodPackSummary }) {
  const navigate = useNavigate();
  const [companyName, setCompanyName] = useState("");
  const [companyError, setCompanyError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    const problem = companyProblem(companyName);
    setCompanyError(problem);
    setCreateError(null);
    if (problem) return;
    setBusy(true);
    try {
      const created = await createWorkPeriod({ packId: pack.id, companyName: companyName.trim() });
      navigate(`/recruiter/assessments/${created.id}/versions/${created.versionId}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Could not create the work week draft.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex min-w-0 flex-col gap-3">
      <div className="min-w-0">
        <h3 className="text-base font-semibold wrap-break-word text-slate-900">{pack.title}</h3>
        <p className="mt-1 text-sm wrap-break-word text-slate-600">{pack.description}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone="brand">{pack.days} days</Badge>
        <Badge tone="neutral">{pack.taskCount} tasks</Badge>
        <Badge tone="neutral">{pack.totalMinutes} min</Badge>
      </div>
      <Field label="Company name" required error={companyError ?? undefined}>
        {(attributes) => (
          <Input
            {...attributes}
            value={companyName}
            maxLength={COMPANY_MAX}
            onChange={(event) => {
              setCompanyName(event.target.value);
              if (companyError) setCompanyError(companyProblem(event.target.value));
            }}
            placeholder={pack.jobTitle}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void create()} disabled={busy} loading={busy} variant="primary">
          Create work week draft
        </Button>
      </div>
      {createError && (
        <p role="alert" className="text-sm font-medium wrap-break-word text-rose-700">
          {createError}
        </p>
      )}
    </Card>
  );
}

/**
 * Ready-made work weeks the recruiter can start from. It loads on mount and stays out of the way:
 * a failed load shows one muted line, and an empty list renders nothing, so the wizard below is
 * never blocked.
 */
export default function WorkWeekPicker() {
  const [packs, setPacks] = useState<WorkPeriodPackSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listWorkPeriodPacks()
      .then((response) => {
        if (!cancelled) setPacks(response.packs);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return <p className="text-sm text-slate-500">Ready-made work weeks could not be loaded</p>;
  }

  if (packs === null) {
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">Loading ready-made work weeks…</span>
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-24" />
      </div>
    );
  }

  if (packs.length === 0) return null;

  return (
    <section aria-labelledby="work-week-picker-heading" className="min-w-0 space-y-4">
      <h2 id="work-week-picker-heading" className="text-lg font-semibold text-slate-900">
        Start from a ready-made work week
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {packs.map((pack) => (
          <PackCard key={pack.id} pack={pack} />
        ))}
      </div>
    </section>
  );
}
