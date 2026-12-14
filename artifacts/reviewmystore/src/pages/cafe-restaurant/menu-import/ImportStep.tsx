import { useRef, useState } from "react";
import { CheckCircle2, LoaderCircle } from "lucide-react";
import {
  useApplyCafeMenuImport, usePreviewCafeMenuImport,
  type CafeMenuImportApplyResult, type CafeMenuImportPreview, type CafeMenuImportPreviewInput,
} from "@workspace/api-client-react";
import { primary, secondary } from "./shared";

type Mode = CafeMenuImportPreviewInput["mode"];
const MODES: Array<{ value: Mode; title: string; body: string }> = [
  { value: "MERGE", title: "Merge with my menu", body: "Add new dishes and update dishes you already have. Nothing is removed. Every dish must be confirmed or excluded first." },
  { value: "SELECTED_ONLY", title: "Only the dishes I confirmed", body: "Import just the dishes you marked as confirmed. The rest are left out." },
  { value: "REPLACE", title: "Replace my draft menu", body: "Dishes that are not in this import are removed from your draft. Every dish must be confirmed or excluded first." },
];

const List = ({ title, names, testid }: { title: string; names: string[]; testid: string }) => names.length ? (
  <div data-testid={testid}><p className="text-xs font-semibold text-[#64766d]">{title} ({names.length})</p><p className="text-xs text-[#78877f]">{names.slice(0, 40).join(", ")}{names.length > 40 ? `, and ${names.length - 40} more` : ""}</p></div>
) : null;

export function ImportStep({ profileId, jobId, onBack, onDone }: { profileId: string; jobId: string; onBack: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>("MERGE");
  const [preview, setPreview] = useState<CafeMenuImportPreview | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [result, setResult] = useState<CafeMenuImportApplyResult | null>(null);
  const [error, setError] = useState("");
  const key = useRef(globalThis.crypto.randomUUID());
  const previewMutation = usePreviewCafeMenuImport();
  const apply = useApplyCafeMenuImport();

  async function runPreview(next: Mode) {
    setMode(next); setPreview(null); setConfirmReplace(false); setError("");
    try { setPreview(await previewMutation.mutateAsync({ profileId, jobId, data: { mode: next } })); }
    catch (e) { setError(e instanceof Error ? e.message : "The preview could not be created."); }
  }

  async function runApply() {
    if (!preview) return;
    setError("");
    try {
      setResult(await apply.mutateAsync({ profileId, jobId, data: { mode, fingerprint: preview.fingerprint, idempotencyKey: key.current, confirmReplace } }));
      onDone();
    } catch (e) {
      const message = e instanceof Error ? e.message : "The import did not finish.";
      setError(message);
      if (/changed since the preview/i.test(message)) {
        // Refreshing the preview clears the message, so say why nothing was imported.
        await runPreview(mode);
        setError("Your menu changed while this preview was open, so nothing was imported. The preview above is now up to date: check it and import again.");
      }
    }
  }

  if (result) {
    const s = (result.summary ?? {}) as Record<string, number>;
    return (
      <div className="space-y-3" data-testid="step-import-done">
        <div className="flex items-center gap-2"><CheckCircle2 className="h-6 w-6 text-[#36564e]" /><h3 className="cafe-display text-xl">{result.alreadyApplied ? "Already imported" : "Imported into your draft menu"}</h3></div>
        <p className="text-sm text-[#5f7168]" data-testid="text-import-result">{s.added ?? 0} added · {s.matchedUpdated ?? 0} updated · {s.removed ?? 0} removed. Your public menu has not changed: review the draft, add photos if you like, then publish.</p>
      </div>
    );
  }

  const c = preview?.counts;
  return (
    <div className="space-y-4" data-testid="step-import-apply">
      <div><h3 className="cafe-display text-xl">Choose how to import</h3><p className="mt-1 text-sm text-[#71827b]">You see exactly what will change before anything is added. Existing photos and availability stay on dishes you keep.</p></div>
      <div className="grid gap-2" role="radiogroup" aria-label="Import mode">
        {MODES.map((m) => <label key={m.value} className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm ${mode === m.value && preview ? "border-[#527a70] bg-[#f1f6ef]" : "border-[#e0e6dc] bg-[#fffefa]"}`}>
          <input type="radio" name="import-mode" className="mt-1" checked={mode === m.value} onChange={() => runPreview(m.value)} data-testid={`radio-import-mode-${m.value}`} />
          <span><span className="block font-semibold">{m.title}</span><span className="text-xs text-[#71827b]">{m.body}</span></span>
        </label>)}
      </div>
      {!preview && !previewMutation.isPending && !error && <button className={secondary} onClick={() => runPreview(mode)} data-testid="button-preview-import">Show what will change</button>}
      {previewMutation.isPending && <p className="flex items-center gap-2 text-sm text-[#71827b]" role="status"><LoaderCircle className="h-4 w-4 animate-spin" />Preparing preview</p>}
      {preview && c && <div className="space-y-2 rounded-xl border border-[#e0e6dc] bg-[#fffefa] p-3" data-testid="panel-import-preview">
        <p className="text-sm font-semibold" data-testid="text-import-preview-counts">{c.added} added · {c.matchedUpdated} updated · {c.removed} removed · {c.excluded} left out · {c.categoriesAdded} new section{c.categoriesAdded === 1 ? "" : "s"}{c.categoriesRemoved ? ` · ${c.categoriesRemoved} section(s) removed` : ""}</p>
        <List title="New dishes" names={preview.addedNames} testid="list-preview-added" />
        <List title="Updated dishes" names={preview.updatedNames} testid="list-preview-updated" />
        <List title="Removed dishes" names={preview.removedNames} testid="list-preview-removed" />
        {(preview.chefSpecialImpact.itemLinksRemoved > 0 || preview.chefSpecialImpact.specialsRemoved > 0) && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]" data-testid="text-preview-chef-special-impact">Chef’s Specials affected: {preview.chefSpecialImpact.itemLinksRemoved} dish link(s) removed{preview.chefSpecialImpact.specialsRemoved ? `, ${preview.chefSpecialImpact.specialsRemoved} special(s) that would be empty are removed` : ""} ({preview.chefSpecialImpact.affectedItemNames.join(", ")}).</p>}
        {preview.problems.length > 0 && <ul className="list-disc pl-5 text-sm text-[#8a3b2b]" data-testid="list-preview-problems">{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {(preview.unconfirmedItems ?? 0) > 0 && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]" data-testid="text-preview-unconfirmed">Nothing can be imported until a person has confirmed it. <button type="button" className="font-semibold underline" onClick={onBack} data-testid="button-preview-back-to-review">Go back and confirm or exclude the remaining {preview.unconfirmedItems} dish{preview.unconfirmedItems === 1 ? "" : "es"}</button></p>}
        <p className="text-xs text-[#78877f]">{preview.publishNote}</p>
        {mode === "REPLACE" && <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} data-testid="checkbox-confirm-replace" />{c.removed > 0 ? `I understand ${c.removed} dish(es) will be removed from my draft menu.` : "I understand this replaces my draft menu with the reviewed dishes."}</label>}
      </div>}
      {error && <p role="alert" className="rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]" data-testid="text-import-apply-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={secondary} onClick={onBack}>Back to review</button>
        <button className={primary} disabled={!preview || !preview.canImport || apply.isPending || (mode === "REPLACE" && !confirmReplace)} onClick={runApply} data-testid="button-apply-import">{apply.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Import into draft menu</button>
      </div>
    </div>
  );
}
