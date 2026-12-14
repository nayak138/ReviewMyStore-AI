import { useState } from "react";
import { Clock3, LoaderCircle } from "lucide-react";
import {
  useCancelCafeMenuImportJob, useContinueCafeMenuImportWithReadPages, useRetryFailedCafeMenuImportPages,
  type CafeMenuImportJobDetail,
} from "@workspace/api-client-react";
import { daysUntil, pageErrorText, primary, secondary, STATE_COPY } from "./shared";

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
