import { useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, Clock3, LoaderCircle } from "lucide-react";
import {
  useCancelCafeMenuImportJob, useContinueCafeMenuImportWithReadPages, useRetryFailedCafeMenuImportPages,
  type CafeMenuImportJobDetail,
} from "@workspace/api-client-react";
import { daysUntil, pageErrorText, primary, secondary, STATE_COPY } from "./shared";

const STAGE_HOLD: Record<string, string> = { WAITING: "Waiting in line", PAUSED: "Paused", NEEDS_ATTENTION: "Needs you" };

export function ExtractStep({ profileId, job, onChanged }: { profileId: string; job: CafeMenuImportJobDetail; onChanged: () => void }) {
  const [error, setError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const cancel = useCancelCafeMenuImportJob();
  const retry = useRetryFailedCafeMenuImportPages();
  const proceed = useContinueCafeMenuImportWithReadPages();
  const copy = STATE_COPY[job.displayState] ?? STATE_COPY.PROCESSING;
  const percent = job.totalPages ? Math.round((job.completedPages / job.totalPages) * 100) : 0;
  const needsYou = job.displayState === "NEEDS_ATTENTION";
  const run = async (action: () => Promise<unknown>) => {
    setError("");
    try { await action(); onChanged(); } catch (e) { setError(e instanceof Error ? e.message : "That did not work. Try again."); }
  };
  const retryable = job.pageProblems.some((p) => p.canRetry);
  const counters = job.counters ?? { categories: 0, dishes: 0, warnings: 0 };
  const stages = job.stages ?? [];
  // The spinner only turns while the server reports work is actually running.
  const working = job.displayState === "PROCESSING" || job.displayState === "RESUMED";

  return (
    <div className="space-y-4" data-testid="step-import-extract">
      <div className="flex items-start gap-3">
        {needsYou ? <Clock3 className="mt-1 h-5 w-5 text-[#9a6b1f]" /> : <LoaderCircle className="mt-1 h-5 w-5 animate-spin text-[#527a70]" />}
        <div>
          <h3 className="cafe-display text-xl" data-testid="text-import-state-title">{copy.title}</h3>
          <p className="mt-1 text-sm text-[#71827b]" data-testid="text-import-state-body">{copy.body}</p>
        </div>
      </div>
      <div>
        <div className="flex justify-between text-xs text-[#5f7168]"><span>{job.completedPages} of {job.totalPages} pages read</span><span>{percent}%</span></div>
        <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#e5ebe2]" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Pages read"><div className="h-full rounded-full bg-[#527a70] transition-all" style={{ width: `${percent}%` }} /></div>
        {job.failedPages > 0 && <p className="mt-1 text-xs text-[#8a3b2b]">{job.failedPages} page{job.failedPages === 1 ? "" : "s"} could not be read</p>}
      </div>
      <dl className="grid grid-cols-3 gap-2" data-testid="panel-import-counters">
        {[
          { key: "categories", label: "Categories", value: counters.categories },
          { key: "dishes", label: "Dishes", value: counters.dishes },
          { key: "warnings", label: "Warnings", value: counters.warnings },
        ].map((tile) => <div key={tile.key} className="rounded-xl border border-[#e0e6dc] bg-[#fffefa] px-3 py-2 text-center">
          <dd className="cafe-display text-2xl tabular-nums" data-testid={`text-import-counter-${tile.key}`}>{tile.value}</dd>
          <dt className="text-xs text-[#71827b]">{tile.label}</dt>
        </div>)}
      </dl>
      <p className="-mt-2 text-[11px] text-[#8a978f]">Counts are what has been read and saved so far. They grow as pages finish.</p>
      {stages.length > 0 && <ol className="divide-y divide-[#e6e9e1] rounded-xl border border-[#e0e6dc] bg-[#fffefa] text-sm" aria-label="Reading stages" data-testid="list-import-stages">
        {stages.map((stage) => <li key={stage.key} className="flex items-center gap-2 px-3 py-2" data-testid={`import-stage-${stage.key}`} data-state={stage.state}>
          {stage.state === "DONE" ? <CheckCircle2 className="h-4 w-4 shrink-0 text-[#36564e]" />
            : stage.state === "ACTIVE" ? (working ? <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-[#527a70]" /> : <Clock3 className="h-4 w-4 shrink-0 text-[#9a6b1f]" />)
            : stage.state === "ATTENTION" ? <AlertTriangle className="h-4 w-4 shrink-0 text-[#9a6b1f]" />
            : <Circle className="h-4 w-4 shrink-0 text-[#b8c3ba]" />}
          <span className={`min-w-0 flex-1 ${stage.state === "PENDING" ? "text-[#8a978f]" : "font-semibold"}`}>{stage.label}</span>
          <span className="text-xs text-[#71827b]">{stage.state === "DONE" ? "Done" : stage.state === "ATTENTION" ? "Needs you" : stage.state === "PENDING" ? "Waiting" : stage.totalPages ? `${stage.donePages ?? 0} of ${stage.totalPages} pages` : working ? "Working" : STAGE_HOLD[job.displayState] ?? "Working"}</span>
        </li>)}
      </ol>}
      {job.pageProblems.length > 0 && <ul className="divide-y divide-[#e6e9e1] rounded-xl border border-[#e0e6dc] bg-[#fffefa] text-sm" data-testid="list-import-page-problems">
        {job.pageProblems.map((p) => <li key={p.pageNumber} className="flex justify-between gap-3 px-3 py-2"><span>Page {p.pageNumber}</span><span className="text-[#8a6b3b]">{pageErrorText(p.errorCode)}{p.canRetry ? "" : " · cannot retry"}</span></li>)}
      </ul>}
      {job.expiryWarning && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]" data-testid="text-import-expiry-warning">Your files are deleted in {daysUntil(job.expiresAt)} day(s). Finish this import before then.</p>}
      {error && <p role="alert" className="rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {needsYou && retryable && <button className={primary} disabled={retry.isPending} onClick={() => run(() => retry.mutateAsync({ profileId, jobId: job.id }))} data-testid="button-retry-import-pages">Retry failed pages</button>}
        {needsYou && job.completedPages > 0 && <button className={secondary} disabled={proceed.isPending} onClick={() => run(() => proceed.mutateAsync({ profileId, jobId: job.id }))} data-testid="button-continue-import-read-pages">Continue with pages that were read</button>}
        {!confirmCancel
          ? <button className={secondary} onClick={() => setConfirmCancel(true)} data-testid="button-cancel-import">Cancel import</button>
          : <span className="flex items-center gap-2 text-sm"><span>Cancel and delete the uploaded files?</span><button className={secondary} disabled={cancel.isPending} onClick={() => run(() => cancel.mutateAsync({ profileId, jobId: job.id }))} data-testid="button-confirm-cancel-import">Yes, cancel</button><button className={secondary} onClick={() => setConfirmCancel(false)}>Keep going</button></span>}
      </div>
    </div>
  );
}
