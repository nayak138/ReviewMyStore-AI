import type { CafeMenuImportJob, CafeMenuImportLimits } from "@workspace/api-client-react";

export const panel = "rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] shadow-[0_12px_34px_-28px_rgba(38,59,58,.4)]";
export const inputClass = "h-10 w-full rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm text-[#263b3a] outline-none focus:ring-2 focus:ring-[#527a70]/30";
export const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#36564e] px-4 text-sm font-semibold text-[#fbfaf5] transition hover:bg-[#29463f] disabled:cursor-not-allowed disabled:opacity-50";
export const secondary = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm font-semibold text-[#36564e] hover:bg-[#f1f4ec] disabled:opacity-50";

export const STEPS = ["Upload", "Extract", "Review", "Import"] as const;
export type WizardStep = (typeof STEPS)[number];

export function stepForJob(job: Pick<CafeMenuImportJob, "status"> | null | undefined): WizardStep {
  if (!job) return "Upload";
  switch (job.status) {
    case "DRAFT":
      return "Upload";
    case "QUEUED":
    case "PROCESSING":
    case "NEEDS_ATTENTION":
      return "Extract";
    case "READY_FOR_REVIEW":
      return "Review";
    default:
      return "Import";
  }
}

export const isWorking = (job: Pick<CafeMenuImportJob, "status"> | null | undefined) =>
  !!job && ["QUEUED", "PROCESSING", "NEEDS_ATTENTION"].includes(job.status);

/** Plain-language wording for every state the server can report. */
export const STATE_COPY: Record<string, { title: string; body: string }> = {
  DRAFT: { title: "Upload not finished", body: "Your files were not all uploaded." },
  WAITING: { title: "Waiting in line", body: "Other menus are being read right now. Yours will start automatically. You can leave this page." },
  PROCESSING: { title: "Reading your menu", body: "We are reading each page. You can leave this page; progress is saved." },
  PAUSED: { title: "Paused", body: "Reading stopped for a moment. It will continue automatically and nothing is lost." },
  RESUMED: { title: "Resumed", body: "Reading continued from the last saved page." },
  NEEDS_ATTENTION: { title: "Some pages need you", body: "A few pages could not be read. Retry them, or continue with the pages that were read." },
  READY_FOR_REVIEW: { title: "Ready to review", body: "Check what was found before anything is added to your menu." },
  COMPLETED: { title: "Imported", body: "The dishes were added to your draft menu." },
  CANCELLED: { title: "Cancelled", body: "This import was cancelled and its files were removed." },
  FAILED: { title: "Could not finish", body: "This import could not be completed. Your menu was not changed." },
  EXPIRED: { title: "Expired", body: "This import was not finished in time and its files were removed." },
};

export const PAGE_ERROR_COPY: Record<string, string> = {
  AI_TIMEOUT: "Reading took too long",
  AI_RATE_LIMITED: "The reader was busy",
  AI_PROVIDER_ERROR: "A temporary reading error",
  AI_CONNECTION_ERROR: "Could not reach the reader",
  OUTPUT_TRUNCATED: "This page has a lot of dishes and is being read on its own",
  PAGE_TOO_DENSE: "Too many dishes on one page. Upload it as two smaller photos",
  IMPORT_SPEND_CAP: "This import reached its reading allowance",
  RESTAURANT_DAILY_SPEND_CAP: "Today's reading allowance is used up",
  PLATFORM_DAILY_SPEND_CAP: "Daily platform allowance reached",
};

export const pageErrorText = (code: string | null) =>
  (code && PAGE_ERROR_COPY[code]) || (code?.startsWith("EXTRACTION_") ? "The result could not be understood" : "This page could not be read");

export const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const paiseToRupees = (paise: number | null | undefined) =>
  paise === null || paise === undefined ? "" : String(paise / 100);

export function rupeesToPaise(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const paise = Math.round(Number(cleaned) * 100);
  return paise >= 1 ? paise : null;
}

export const money = (paise: number | null) =>
  paise === null ? "No price" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);

export function limitLines(limits: CafeMenuImportLimits): string[] {
  return [
    `PDF, JPG, PNG or WebP`,
    `Up to ${limits.maxPages} pages and ${formatBytes(limits.maxBytes)} per import`,
    `${limits.maxJobsPerDay} imports per day for this restaurant`,
    `Files are kept for at most ${limits.retentionDays} days, then deleted`,
  ];
}

export function daysUntil(iso: string): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
}
