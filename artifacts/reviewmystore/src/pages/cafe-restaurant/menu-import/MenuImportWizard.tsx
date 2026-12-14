import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCafeMenuImportJobQueryKey, getGetCafeMenuImportOverviewQueryKey, useCancelCafeMenuImportJob,
  useGetCafeMenuImportJob, useGetCafeMenuImportOverview,
} from "@workspace/api-client-react";
import { ExtractStep } from "./ExtractStep";
import { ImportStep } from "./ImportStep";
import { ReviewStep } from "./ReviewStep";
import { UploadStep } from "./UploadStep";
import { isWorking, panel, secondary, STATE_COPY, STEPS, stepForJob, type WizardStep } from "./shared";

export function MenuImportWizard({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const cache = useQueryClient();
  const overviewKey = getGetCafeMenuImportOverviewQueryKey(profileId);
  const overview = useGetCafeMenuImportOverview(profileId, { query: { queryKey: overviewKey } });
  const activeId = overview.data?.activeJob?.id ?? "";
  const jobKey = getGetCafeMenuImportJobQueryKey(profileId, activeId);
  const job = useGetCafeMenuImportJob(profileId, activeId, {
    query: { queryKey: jobKey, enabled: !!activeId, refetchInterval: (q) => (isWorking(q.state.data) ? 3000 : false) },
  });
  const [reviewDone, setReviewDone] = useState(false);
  const [finished, setFinished] = useState(false);
  // The job leaves the overview once it completes, so remember it to keep the result on screen.
  const [importedId, setImportedId] = useState("");
  const cancel = useCancelCafeMenuImportJob();
  const refreshAll = async () => { await cache.invalidateQueries({ queryKey: overviewKey }); if (activeId) await cache.invalidateQueries({ queryKey: jobKey }); };
  const detail = job.data;
  const current: WizardStep = finished ? "Import" : activeId && !detail ? "Extract" : stepForJob(detail);
  const step: WizardStep = current === "Review" && reviewDone ? "Import" : current;
  const idx = STEPS.indexOf(step);

  return (
    <section className={`${panel} p-5 sm:p-7`} aria-labelledby="menu-import-title" data-testid="panel-menu-import-wizard">
      <header className="flex flex-col gap-3 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Menu tools</p><h2 id="menu-import-title" className="cafe-display mt-1 text-3xl">Import with AI</h2></div>
        <button className={secondary} onClick={onClose} data-testid="button-close-menu-import"><ArrowLeft className="h-4 w-4" />Back to menu</button>
      </header>
      <ol className="mt-5 grid grid-cols-4 gap-2" aria-label="Import steps" data-testid="list-import-steps">
        {STEPS.map((s, i) => <li key={s} aria-current={i === idx ? "step" : undefined} className={`rounded-lg border px-2 py-2 text-center text-xs font-semibold sm:text-sm ${i === idx ? "border-[#36564e] bg-[#36564e] text-[#fbfaf5]" : i < idx ? "border-[#bcd0c3] bg-[#e4efe6] text-[#36564e]" : "border-[#e0e6dc] bg-[#fffefa] text-[#8a978f]"}`}><span className="hidden sm:inline">{i + 1}. </span>{s}</li>)}
      </ol>
      <div className="mt-6">
        {overview.isLoading && <div role="status" className="h-40 animate-pulse rounded-xl bg-[#e5ebe2]" data-testid="status-import-loading" />}
        {overview.isError && <div role="alert" className="text-sm text-[#8a3b2b]" data-testid="status-import-error">The import tool could not be loaded. <button className={secondary} onClick={() => overview.refetch()}>Try again</button></div>}
        {overview.data && !overview.data.available && <p className="rounded-xl bg-[#f5f5eb] p-4 text-sm text-[#66786f]" data-testid="text-import-unavailable">Import with AI is not available right now. Your menu is unchanged and you can still add dishes by hand.</p>}
        {overview.data?.available && !finished && step === "Upload" && (detail?.status === "DRAFT"
          ? <div className="space-y-3" data-testid="step-import-draft-leftover"><h3 className="cafe-display text-xl">{STATE_COPY.DRAFT.title}</h3><p className="text-sm text-[#71827b]">{STATE_COPY.DRAFT.body} Cancel it to start again.</p><button className={secondary} disabled={cancel.isPending} onClick={async () => { await cancel.mutateAsync({ profileId, jobId: detail.id }); await refreshAll(); }} data-testid="button-cancel-draft-import">Cancel and start again</button></div>
          : <UploadStep profileId={profileId} overview={overview.data} onStarted={refreshAll} />)}
        {overview.data && !finished && step === "Upload" && (overview.data.history ?? []).length > 0 && <div className="mt-5 rounded-xl border border-[#e0e6dc] bg-[#fffefa]" data-testid="panel-import-history">
          <p className="border-b border-[#e6e9e1] px-3 py-2 text-[10px] font-bold uppercase tracking-[.16em] text-[#819187]">Recent imports</p>
          <ul className="divide-y divide-[#e6e9e1] text-sm">
            {overview.data.history.map((past) => {
              const summary = (past.resultSummary ?? null) as Record<string, number> | null;
              return <li key={past.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-3 py-2" data-testid={`import-history-${past.id}`}>
                <span className="font-semibold">{STATE_COPY[past.status]?.title ?? past.status}</span>
                <span className="text-xs text-[#71827b]">{new Date(past.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · {past.totalPages} page{past.totalPages === 1 ? "" : "s"}{past.status === "COMPLETED" && summary ? ` · ${summary.added ?? 0} added, ${summary.matchedUpdated ?? 0} updated, ${summary.removed ?? 0} removed` : ""}</span>
              </li>;
            })}
          </ul>
          <p className="border-t border-[#e6e9e1] px-3 py-2 text-[11px] text-[#8a978f]">Only these totals are kept. Uploaded files and pages are deleted when an import ends.</p>
        </div>}
        {overview.data?.available && step === "Extract" && detail && <ExtractStep profileId={profileId} job={detail} onChanged={refreshAll} />}
        {overview.data?.available && step === "Review" && activeId && <ReviewStep profileId={profileId} jobId={activeId} onNext={() => setReviewDone(true)} />}
        {overview.data?.available && step === "Import" && (activeId || importedId) && <ImportStep profileId={profileId} jobId={activeId || importedId} onBack={() => setReviewDone(false)} onDone={async () => { setImportedId(activeId || importedId); setFinished(true); await cache.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).includes("/menu") }); }} />}
        {finished && <div className="mt-4"><button className={secondary} onClick={onClose}>Back to menu</button></div>}
      </div>
    </section>
  );
}
