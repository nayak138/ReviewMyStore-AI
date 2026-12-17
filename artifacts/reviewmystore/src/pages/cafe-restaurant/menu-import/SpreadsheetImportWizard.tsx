import { useRef, useState, type FormEvent } from "react";
import { ArrowLeft, CheckCircle2, FileSpreadsheet, LoaderCircle, Upload } from "lucide-react";
import {
  useApplyCafeSpreadsheetMenuImport,
  useParseCafeMenuGoogleSheet,
  usePreviewCafeSpreadsheetMenuImport,
  type CafeSpreadsheetMenuImportApplyInputMode,
  type CafeSpreadsheetMenuImportPreview,
  type CafeSpreadsheetMenuParseResult,
} from "@workspace/api-client-react";
import { formatBytes, inputClass, panel, primary, secondary } from "./shared";

const MAX_BYTES = 5 * 1024 * 1024;
const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);

type Props = {
  profileId: string;
  initialSource: "file" | "google";
  onBack: () => void;
  onClose: () => void;
  onImported: () => void;
};

function responseMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const data = "data" in error ? (error as { data?: unknown }).data : undefined;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string") return data.message;
    if ("message" in error && typeof (error as { message?: unknown }).message === "string") return (error as Error).message;
  }
  return "The spreadsheet could not be imported.";
}

async function uploadSpreadsheet(profileId: string, file: File) {
  const format = file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv";
  const base = import.meta.env.BASE_URL;
  const response = await fetch(
    `${base}api/v1/cafe-restaurant/profiles/${encodeURIComponent(profileId)}/menu/spreadsheet/file/${format}`,
    {
      method: "POST",
      headers: {
        "Content-Type": format === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "text/csv",
      },
      body: file,
    },
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data?.message === "string" ? data.message : "The spreadsheet could not be read.");
  }
  return data as CafeSpreadsheetMenuParseResult;
}

export function SpreadsheetImportWizard({ profileId, initialSource, onBack, onClose, onImported }: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<"file" | "google">(initialSource);
  const [file, setFile] = useState<File | null>(null);
  const [sheetUrl, setSheetUrl] = useState("");
  const [parsed, setParsed] = useState<CafeSpreadsheetMenuParseResult | null>(null);
  const [reviewedDescriptions, setReviewedDescriptions] = useState<Record<string, boolean>>({});
  const [mode, setMode] = useState<CafeSpreadsheetMenuImportApplyInputMode>("MERGE");
  const [preview, setPreview] = useState<CafeSpreadsheetMenuImportPreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState("");
  const [busyFile, setBusyFile] = useState(false);
  const googleImport = useParseCafeMenuGoogleSheet();
  const previewImport = usePreviewCafeSpreadsheetMenuImport();
  const applyImport = useApplyCafeSpreadsheetMenuImport();

  function setParseResult(value: CafeSpreadsheetMenuParseResult) {
    setParsed(value);
    setReviewedDescriptions({});
    setPreview(null);
    setConfirmed(false);
    setError("");
  }

  function warningKey(category: string, dish: string) {
    return `${category}\u0000${dish}`;
  }

  function updateSharedDescription(category: string, dishName: string, description: string) {
    setParsed((current) => current
      ? {
          ...current,
          dishes: current.dishes.map((dish) =>
            dish.category === category && dish.name === dishName
              ? { ...dish, description: description || null }
              : dish,
          ),
        }
      : current);
    setReviewedDescriptions((current) => ({
      ...current,
      [warningKey(category, dishName)]: false,
    }));
    setPreview(null);
    setConfirmed(false);
  }

  function acknowledgeDescription(category: string, dishName: string, acknowledged: boolean) {
    setReviewedDescriptions((current) => ({
      ...current,
      [warningKey(category, dishName)]: acknowledged,
    }));
  }

  async function parseFile() {
    if (!file) return;
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      setError("Choose an .xlsx or .csv file.");
      return;
    }
    if (file.size === 0) {
      setError("The file is empty.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError(`Choose a file that is ${formatBytes(MAX_BYTES)} or smaller.`);
      return;
    }
    setBusyFile(true);
    setError("");
    try {
      setParseResult(await uploadSpreadsheet(profileId, file));
    } catch (e) {
      setError(responseMessage(e));
    } finally {
      setBusyFile(false);
    }
  }

  async function parseSheet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setParsed(null);
    setPreview(null);
    try {
      setParseResult(await googleImport.mutateAsync({ profileId, data: { url: sheetUrl.trim() } }));
    } catch (e) {
      setError(responseMessage(e));
    }
  }

  async function showPreview() {
    if (!parsed || parsed.issues.length || parsed.dishes.length === 0) return;
    setError("");
    setPreview(null);
    try {
      setPreview(await previewImport.mutateAsync({ profileId, data: { mode, dishes: parsed.dishes } }));
    } catch (e) {
      setError(responseMessage(e));
    }
  }

  async function importDraft() {
    if (!parsed || !preview || !confirmed) return;
    setError("");
    try {
      const response = await applyImport.mutateAsync({
        profileId,
        data: {
          mode,
          dishes: parsed.dishes,
          fingerprint: preview.fingerprint,
          confirmImport: confirmed,
          confirmReplace: mode === "REPLACE" && confirmed,
        },
      });
      setResult(response.summary as Record<string, unknown>);
      onImported();
    } catch (e) {
      setError(responseMessage(e));
      if (/changed since the preview/i.test(responseMessage(e))) {
        setPreview(null);
      }
    }
  }

  if (result) {
    return (
      <section className={`${panel} p-5 sm:p-7`} data-testid="panel-spreadsheet-import-complete">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="h-6 w-6 text-[#36564e]" />
          <h2 className="cafe-display text-2xl">Imported into your draft menu</h2>
        </div>
        <p className="mt-3 text-sm text-[#5f7168]">
          {String(result.added ?? 0)} added · {String(result.matchedUpdated ?? 0)} updated · {String(result.removed ?? 0)} removed.
          Your public menu has not changed. Review the draft and publish it separately when you are ready.
        </p>
        <button className={`${secondary} mt-5`} onClick={onClose} data-testid="button-spreadsheet-import-done">Back to menu</button>
      </section>
    );
  }

  const parsing = busyFile || googleImport.isPending;
  const descriptionsReviewed = !!parsed && parsed.warnings.every(
    (warning) => reviewedDescriptions[warningKey(warning.category, warning.dish)] === true,
  );
  const canPreview = !!parsed && parsed.issues.length === 0 && parsed.dishes.length > 0 && descriptionsReviewed;
  const summary = preview?.counts;
  return (
    <section className={`${panel} p-5 sm:p-7`} aria-labelledby="spreadsheet-import-title" data-testid="panel-spreadsheet-import">
      <header className="flex flex-col gap-3 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Menu tools</p>
          <h2 id="spreadsheet-import-title" className="cafe-display mt-1 text-3xl">{source === "file" ? "Upload Excel / CSV" : "Import from Google Sheets"}</h2>
          <p className="mt-1 text-sm text-[#71827b]">Spreadsheet imports are deterministic and do not use AI.</p>
        </div>
        <button className={secondary} onClick={onBack} data-testid="button-back-import-options"><ArrowLeft className="h-4 w-4" />Import options</button>
      </header>

      <div className="mt-4">
        <button type="button" className="text-sm font-semibold text-[#36564e] underline" onClick={() => { setSource(source === "file" ? "google" : "file"); setParsed(null); setPreview(null); setError(""); }} data-testid="button-switch-spreadsheet-source">
          {source === "file" ? "Use a public Google Sheet instead" : "Upload an Excel or CSV file instead"}
        </button>
      </div>

      {source === "file" && <div className="mt-5">
        <section className="rounded-xl border border-[#e0e6dc] bg-[#fffefa] p-4" aria-labelledby="spreadsheet-upload-title">
          <h3 id="spreadsheet-upload-title" className="font-semibold text-[#36564e]">Upload a spreadsheet</h3>
          <p className="mt-1 text-xs leading-5 text-[#71827b]">Use .xlsx or .csv, up to 5 MB and 500 menu rows.</p>
          <a className="mt-2 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-[#36564e] underline" href={`${import.meta.env.BASE_URL}downloads/5-STAR-AI-Menu-Template.xlsx`} download data-testid="link-download-menu-template">
            <FileSpreadsheet className="h-4 w-4" />Download the Excel template
          </a>
          <input
            ref={fileInput}
            type="file"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            className="sr-only"
            aria-label="Excel or CSV menu file"
            data-testid="input-spreadsheet-file"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setParsed(null);
              setPreview(null);
              setError("");
            }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={secondary} onClick={() => fileInput.current?.click()} data-testid="button-choose-spreadsheet"><Upload className="h-4 w-4" />Choose file</button>
            {file && <span className="self-center text-xs text-[#71827b]">{file.name} · {formatBytes(file.size)}</span>}
            <button type="button" className={primary} disabled={!file || parsing} onClick={parseFile} data-testid="button-parse-spreadsheet">
              {parsing && <LoaderCircle className="h-4 w-4 animate-spin" />}Read spreadsheet
            </button>
          </div>
        </section>
      </div>}
      {source === "google" && <div className="mt-5">
        <section className="rounded-xl border border-[#e0e6dc] bg-[#fffefa] p-4" aria-labelledby="google-sheet-title">
          <h3 id="google-sheet-title" className="font-semibold text-[#36564e]">Import from Google Sheets</h3>
          <p className="mt-1 text-xs leading-5 text-[#71827b]">One-time import only. The sheet must allow anyone with the link to view it. No OAuth or sync is used.</p>
          <form className="mt-3 space-y-2" onSubmit={parseSheet}>
            <label className="block text-xs font-semibold text-[#64766d]">Public Google Sheets URL
              <input className={`${inputClass} mt-1`} value={sheetUrl} onChange={(event) => setSheetUrl(event.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" type="url" maxLength={2048} data-testid="input-google-sheet-url" />
            </label>
            <button type="submit" className={secondary} disabled={!sheetUrl.trim() || parsing} data-testid="button-import-google-sheet">
              {googleImport.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Read public sheet
            </button>
          </form>
        </section>
      </div>}

      {error && <p className="mt-4 rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]" role="alert" data-testid="text-spreadsheet-error">{error}</p>}

      {parsed && <section className="mt-5 space-y-3" aria-label="Spreadsheet preview" data-testid="panel-spreadsheet-rows">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="cafe-display text-xl">Check the spreadsheet rows</h3>
          <p className="text-xs text-[#71827b]">{parsed.rowsRead} rows · {parsed.dishes.length} grouped dishes</p>
        </div>
        {parsed.issues.length > 0 && <div className="rounded-xl border border-[#efc9bb] bg-[#fff5f1] p-3" role="alert" data-testid="list-spreadsheet-issues">
          <p className="font-semibold text-[#8a3b2b]">{parsed.issues.length} issue(s) must be fixed in the spreadsheet before importing.</p>
          <ul className="mt-2 max-h-64 space-y-1 overflow-auto text-sm text-[#8a3b2b]">
            {parsed.issues.slice(0, 50).map((issue, index) => <li key={`${issue.rowNumber}-${issue.code}-${index}`}>Row {issue.rowNumber}: {issue.message}</li>)}
          </ul>
          {parsed.issues.length > 50 && <p className="mt-2 text-xs text-[#8a3b2b]">Showing the first 50 issues.</p>}
        </div>}
        {parsed.warnings.length > 0 && <section className="space-y-3" aria-label="Non-blocking spreadsheet warnings" data-testid="list-spreadsheet-warnings">
          <div className="rounded-xl border border-[#ead7a2] bg-[#fffaf0] p-3 text-sm text-[#705a21]">
            {parsed.warnings.length} non-blocking description warning(s). Choose or edit one shared description for each affected dish. Variant names and prices stay unchanged; only the selected shared description will be saved.
          </div>
          {parsed.warnings.map((warning) => {
            const dish = parsed.dishes.find((item) => item.category === warning.category && item.name === warning.dish);
            if (!dish) return null;
            const key = warningKey(warning.category, warning.dish);
            return (
              <article
                key={key}
                className="rounded-xl border border-[#ead7a2] bg-[#fffaf0] p-4"
                data-testid={`panel-description-warning-${warning.rowNumber}`}
              >
                <h4 className="font-semibold text-[#604f24]">{warning.dish} · {warning.category}</h4>
                <p className="mt-1 text-sm text-[#705a21]">{warning.message}</p>
                <ul className="mt-2 space-y-1 text-xs text-[#655a3c]">
                  {warning.variantDescriptions.map((option, index) => (
                    <li key={`${option.variantLabel}-${index}`}>
                      <strong>{option.variantLabel}:</strong> {option.description}
                    </li>
                  ))}
                </ul>
                <label className="mt-3 block text-xs font-semibold text-[#64766d]">
                  Select a variant description for the shared dish description
                  <select
                    className={`${inputClass} mt-1`}
                    value={dish.description ?? ""}
                    onChange={(event) => updateSharedDescription(warning.category, warning.dish, event.target.value)}
                    data-testid={`select-shared-description-${warning.rowNumber}`}
                  >
                    <option value="" disabled>Choose a description</option>
                    {dish.description && !warning.variantDescriptions.some((option) => option.description === dish.description) && (
                      <option value={dish.description}>Custom shared description</option>
                    )}
                    {warning.variantDescriptions.map((option, index) => (
                      <option key={`${option.variantLabel}-${index}`} value={option.description}>
                        {option.variantLabel}: {option.description}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mt-3 block text-xs font-semibold text-[#64766d]">
                  Edit the shared dish description
                  <textarea
                    className={`${inputClass} mt-1 min-h-20`}
                    value={dish.description ?? ""}
                    maxLength={500}
                    onChange={(event) => updateSharedDescription(warning.category, warning.dish, event.target.value)}
                    data-testid={`input-shared-description-${warning.rowNumber}`}
                  />
                </label>
                <label className="mt-3 flex items-start gap-2 text-xs text-[#604f24]">
                  <input
                    className="mt-0.5"
                    type="checkbox"
                    checked={reviewedDescriptions[key] === true}
                    onChange={(event) => acknowledgeDescription(warning.category, warning.dish, event.target.checked)}
                    data-testid={`checkbox-review-description-${warning.rowNumber}`}
                  />
                  I reviewed the variant descriptions and confirm this shared description. Other variant-specific descriptions will not be stored separately.
                </label>
              </article>
            );
          })}
        </section>}
        {parsed.dishes.length > 0 && <div className="max-h-[28rem] space-y-3 overflow-auto rounded-xl border border-[#e0e6dc] bg-[#fffefa] p-3" data-testid="list-spreadsheet-dishes">
          {parsed.dishes.map((dish, index) => <article key={`${dish.category}-${dish.name}-${index}`} className="border-b border-[#e6e9e1] pb-3 last:border-0 last:pb-0">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div><p className="text-[10px] font-bold uppercase tracking-wide text-[#819187]">{dish.category}</p><h4 className="font-semibold text-[#304842]">{dish.name}</h4></div>
              <p className="text-xs text-[#71827b]">{dish.diet === "VEG" ? "Veg" : dish.diet === "NON_VEG" ? "Non-Veg" : dish.diet === "EGGETARIAN" ? "Egg" : ""}</p>
            </div>
            {dish.description && <p className="mt-1 text-xs text-[#71827b]">{dish.description}</p>}
            <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#5f7168]">
              {dish.variants.map((variant) => <li key={variant.label}>{variant.label}: {money(variant.pricePaise)}</li>)}
            </ul>
          </article>)}
        </div>}
      </section>}

      {canPreview && <section className="mt-5 space-y-3 rounded-xl border border-[#e0e6dc] bg-[#f4f6ef] p-4" aria-label="Choose import behavior">
        <h3 className="cafe-display text-xl">Choose how to import</h3>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Spreadsheet import mode">
          <label className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${mode === "MERGE" ? "border-[#527a70] bg-white" : "border-[#e0e6dc] bg-[#fffefa]"}`}>
            <input type="radio" name="spreadsheet-mode" checked={mode === "MERGE"} onChange={() => { setMode("MERGE"); setPreview(null); setConfirmed(false); }} />
            <span><strong className="block">Merge into draft</strong><span className="text-xs text-[#71827b]">Imported sections and dishes follow spreadsheet order; other sections and dishes stay after them.</span></span>
          </label>
          <label className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${mode === "REPLACE" ? "border-[#527a70] bg-white" : "border-[#e0e6dc] bg-[#fffefa]"}`}>
            <input type="radio" name="spreadsheet-mode" checked={mode === "REPLACE"} onChange={() => { setMode("REPLACE"); setPreview(null); setConfirmed(false); }} />
            <span><strong className="block">Replace draft</strong><span className="text-xs text-[#71827b]">Remove draft dishes not present in the spreadsheet.</span></span>
          </label>
        </div>
        {!preview && <button className={secondary} onClick={showPreview} disabled={previewImport.isPending} data-testid="button-preview-spreadsheet">
          {previewImport.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Show changes
        </button>}
        {preview && summary && <div className="space-y-2 rounded-xl border border-[#dce2d9] bg-white p-3" data-testid="panel-spreadsheet-import-preview">
          <p className="text-sm font-semibold" data-testid="text-spreadsheet-preview-counts">{summary.added} added · {summary.matchedUpdated} updated · {summary.removed} removed · {summary.categoriesAdded} new section(s)</p>
          {preview.problems.length > 0 && <ul className="list-disc pl-5 text-sm text-[#8a3b2b]" data-testid="list-spreadsheet-preview-problems">{preview.problems.map((problem, index) => <li key={`${index}-${problem}`}>{problem}</li>)}</ul>}
          {preview.chefSpecialImpact.itemLinksRemoved > 0 && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]">Chef’s Specials affected: {preview.chefSpecialImpact.itemLinksRemoved} dish link(s) removed, {preview.chefSpecialImpact.specialsRemoved} special(s) may become empty.</p>}
          <p className="text-xs text-[#78877f]">{preview.publishNote}</p>
          <label className="flex items-start gap-2 text-sm text-[#43584e]">
            <input className="mt-1" type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} data-testid="checkbox-confirm-spreadsheet-import" />
            {mode === "REPLACE"
              ? `I reviewed the preview and understand this replaces my draft, removing ${summary.removed} dish(es).`
              : "I reviewed the preview and confirm importing these changes into my draft."}
          </label>
        </div>}
        <div className="flex flex-wrap gap-2">
          <button className={primary} onClick={importDraft} disabled={!preview?.canImport || !confirmed || applyImport.isPending} data-testid="button-apply-spreadsheet-import">
            {applyImport.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Import into draft
          </button>
          <button className={secondary} onClick={onClose}>Cancel</button>
        </div>
      </section>}
      <p className="mt-4 text-xs text-[#78877f]">Spreadsheet values are read without executing formulas or macros. Imports only change your private draft and never publish automatically.</p>
    </section>
  );
}
