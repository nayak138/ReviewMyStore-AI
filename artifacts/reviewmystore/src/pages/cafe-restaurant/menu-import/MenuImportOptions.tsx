import { useState } from "react";
import { ArrowLeft, FileSpreadsheet, Link2, Sparkles } from "lucide-react";
import { MenuImportWizard } from "./MenuImportWizard";
import { SpreadsheetImportWizard } from "./SpreadsheetImportWizard";
import { panel, secondary } from "./shared";

type Method = "options" | "ai" | "spreadsheet" | "google";

export function MenuImportOptions({
  profileId,
  onClose,
  onImported,
}: {
  profileId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const [method, setMethod] = useState<Method>("options");
  if (method === "ai") return <MenuImportWizard profileId={profileId} onClose={onClose} />;
  if (method === "spreadsheet" || method === "google") {
    return (
      <SpreadsheetImportWizard
        profileId={profileId}
        initialSource={method === "google" ? "google" : "file"}
        onBack={() => setMethod("options")}
        onClose={onClose}
        onImported={onImported}
      />
    );
  }
  return (
    <section className={`${panel} p-5 sm:p-7`} aria-labelledby="menu-import-options-title" data-testid="panel-menu-import-options">
      <header className="flex flex-col gap-3 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Menu tools</p>
          <h2 id="menu-import-options-title" className="cafe-display mt-1 text-3xl">Choose an import method</h2>
          <p className="mt-1 text-sm text-[#71827b]">Review every import before it changes your private draft.</p>
        </div>
        <button className={secondary} onClick={onClose} data-testid="button-close-menu-import-options"><ArrowLeft className="h-4 w-4" />Back to menu</button>
      </header>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        <button type="button" className="min-h-40 rounded-xl border border-[#dce2d9] bg-white p-4 text-left transition hover:border-[#8ba79b] hover:bg-[#f6f8f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" onClick={() => setMethod("ai")} data-testid="button-select-ai-import">
          <Sparkles className="h-6 w-6 text-[#527a70]" />
          <span className="mt-3 block font-semibold text-[#304842]">Import with AI</span>
          <span className="mt-1 block text-sm leading-5 text-[#71827b]">Read menu PDFs and photos using the existing workflow.</span>
        </button>
        <button type="button" className="min-h-40 rounded-xl border border-[#dce2d9] bg-white p-4 text-left transition hover:border-[#8ba79b] hover:bg-[#f6f8f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" onClick={() => setMethod("spreadsheet")} data-testid="button-select-spreadsheet-import">
          <FileSpreadsheet className="h-6 w-6 text-[#527a70]" />
          <span className="mt-3 block font-semibold text-[#304842]">Upload Excel / CSV</span>
          <span className="mt-1 block text-sm leading-5 text-[#71827b]">Import a structured menu without AI.</span>
        </button>
        <button type="button" className="min-h-40 rounded-xl border border-[#dce2d9] bg-white p-4 text-left transition hover:border-[#8ba79b] hover:bg-[#f6f8f1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" onClick={() => setMethod("google")} data-testid="button-select-google-sheet-import">
          <Link2 className="h-6 w-6 text-[#527a70]" />
          <span className="mt-3 block font-semibold text-[#304842]">Import from Google Sheets</span>
          <span className="mt-1 block text-sm leading-5 text-[#71827b]">Read one publicly accessible sheet once. No sync or OAuth.</span>
        </button>
      </div>
    </section>
  );
}
