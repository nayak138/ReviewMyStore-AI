import { useRef, useState } from "react";
import { FileUp, LoaderCircle, X } from "lucide-react";
import {
  useCreateCafeMenuImportJob, useStartCafeMenuImportJob, useRefreshCafeMenuImportUploadUrls,
  type CafeMenuImportFileDeclaration, type CafeMenuImportOverview,
} from "@workspace/api-client-react";
import { formatBytes, limitLines, primary, secondary } from "./shared";

const ACCEPT = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
type Mime = CafeMenuImportFileDeclaration["mimeType"];

function mimeOf(file: File): Mime | null {
  const type = file.type === "image/jpg" ? "image/jpeg" : file.type;
  return (ACCEPT as readonly string[]).includes(type) ? (type as Mime) : null;
}

export function UploadStep({ profileId, overview, onStarted }: { profileId: string; overview: CafeMenuImportOverview; onStarted: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const create = useCreateCafeMenuImportJob();
  const start = useStartCafeMenuImportJob();
  const refreshUrls = useRefreshCafeMenuImportUploadUrls();
  const { limits } = overview;
  const total = files.reduce((n, f) => n + f.size, 0);
  const noQuota = overview.jobsRemainingToday <= 0;

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    const problems: string[] = [];
    for (const file of Array.from(list)) {
      if (!mimeOf(file)) { problems.push(`${file.name}: only PDF, JPG, PNG or WebP files are accepted.`); continue; }
      if (file.size === 0) { problems.push(`${file.name}: the file is empty.`); continue; }
      next.push(file);
    }
    const sum = next.reduce((n, f) => n + f.size, 0);
    if (sum > limits.maxBytes) problems.push(`These files total ${formatBytes(sum)}. The limit is ${formatBytes(limits.maxBytes)}.`);
    if (next.length > limits.maxPages) problems.push(`Add at most ${limits.maxPages} files.`);
    setError(problems.join(" "));
    if (!problems.some((p) => p.startsWith("These files") || p.startsWith("Add at most"))) setFiles(next);
    if (input.current) input.current.value = "";
  }

  async function upload() {
    setBusy(true);
    setError("");
    try {
      const declared = files.map((f) => ({ fileName: f.name, mimeType: mimeOf(f) as Mime, sizeBytes: f.size }));
      const created = await create.mutateAsync({ profileId, data: { files: declared } });
      const jobId = created.job.id;
      const fileIds = created.job.files.map((f) => f.id);
      let targets = created.uploads;
      const done = new Set<number>();
      for (let attempt = 0; attempt < 2 && done.size < files.length; attempt++) {
        await Promise.all(files.map(async (file, index) => {
          if (done.has(index)) return;
          const target = targets.find((t) => t.fileId === fileIds[index]);
          if (!target) return;
          const response = await fetch(target.uploadUrl, { method: "PUT", body: file }).catch(() => null);
          if (response?.ok) done.add(index);
        }));
        if (done.size < files.length && attempt === 0) {
          targets = (await refreshUrls.mutateAsync({ profileId, jobId })).uploads;
        }
      }
      if (done.size < files.length) throw new Error("Some files did not upload. Check your connection and try again.");
      await start.mutateAsync({ profileId, jobId });
      setFiles([]);
      onStarted();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The upload could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="step-import-upload">
      <div>
        <h3 className="cafe-display text-xl">Upload your menu</h3>
        <p className="mt-1 text-sm text-[#71827b]">We read the dish names, categories, prices and printed details. Photos of dishes are never copied: your dishes get no images from this import.</p>
      </div>
      <button type="button" disabled={busy || noQuota} onClick={() => input.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[#cdd8cd] bg-[#f6f8f1] px-4 py-8 text-center hover:bg-[#f0f4ea] disabled:opacity-50" data-testid="button-choose-import-files">
        <FileUp className="h-7 w-7 text-[#6f8a7f]" />
        <span className="text-sm font-semibold text-[#36564e]">Choose menu files</span>
        <span className="text-xs text-[#71827b]">PDF, JPG, PNG or WebP</span>
      </button>
      <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => addFiles(e.target.files)} data-testid="input-import-files" aria-label="Menu files" />
      {files.length > 0 && <ul className="divide-y divide-[#e6e9e1] rounded-xl border border-[#e0e6dc] bg-[#fffefa]" data-testid="list-import-files">
        {files.map((file, index) => <li key={`${file.name}-${index}`} className="flex items-center gap-3 px-3 py-2 text-sm"><span className="min-w-0 flex-1 truncate">{file.name}</span><span className="text-xs text-[#78877f]">{formatBytes(file.size)}</span><button type="button" className="rounded p-1 text-[#78877f] hover:bg-[#eef2ea]" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => setFiles(files.filter((_, i) => i !== index))}><X className="h-4 w-4" /></button></li>)}
        <li className="px-3 py-2 text-xs text-[#78877f]">{files.length} file{files.length === 1 ? "" : "s"} · {formatBytes(total)}</li>
      </ul>}
      {error && <p role="alert" className="rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]" data-testid="text-import-upload-error">{error}</p>}
      {noQuota && <p className="rounded-lg bg-[#f5f5eb] px-3 py-2 text-sm text-[#66786f]" data-testid="text-import-daily-limit">This restaurant has used all {limits.maxJobsPerDay} imports for today. Try again tomorrow.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className={primary} disabled={!files.length || busy || noQuota} onClick={upload} data-testid="button-start-import-upload">{busy && <LoaderCircle className="h-4 w-4 animate-spin" />}{busy ? "Uploading" : "Upload and read menu"}</button>
        {files.length > 0 && !busy && <button className={secondary} onClick={() => { setFiles([]); setError(""); }}>Clear</button>}
      </div>
      <div className="rounded-xl border border-[#e0e6dc] bg-[#f4f6ef] p-3" data-testid="panel-import-limits">
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#819187]">Limits</p>
        <ul className="mt-1 space-y-0.5 text-xs text-[#5f7168]">{limitLines(limits).map((line) => <li key={line}>{line}</li>)}<li>{overview.jobsRemainingToday} of {limits.maxJobsPerDay} imports left today</li></ul>
      </div>
    </div>
  );
}
