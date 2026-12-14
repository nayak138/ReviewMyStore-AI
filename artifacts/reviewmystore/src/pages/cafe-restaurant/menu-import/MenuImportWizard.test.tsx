import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  overview: vi.fn(),
  job: vi.fn(),
  review: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@workspace/api-client-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@workspace/api-client-react")>();
  const noop = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    ...actual,
    useGetCafeMenuImportOverview: api.overview,
    useGetCafeMenuImportJob: api.job,
    useGetCafeMenuImportReview: api.review,
    useCreateCafeMenuImportJob: noop,
    useStartCafeMenuImportJob: noop,
    useRefreshCafeMenuImportUploadUrls: noop,
    useCancelCafeMenuImportJob: noop,
    useRetryFailedCafeMenuImportPages: noop,
    useContinueCafeMenuImportWithReadPages: noop,
    useUpdateCafeMenuImportCategory: noop,
    useConfirmClearCafeMenuImportItems: noop,
    useUpdateCafeMenuImportItem: () => ({ mutate: vi.fn(), mutateAsync: api.update, isPending: false }),
    usePreviewCafeMenuImport: () => ({ mutate: vi.fn(), mutateAsync: api.preview, isPending: false }),
    useApplyCafeMenuImport: () => ({ mutate: vi.fn(), mutateAsync: api.apply, isPending: false }),
  };
});

import { MenuImportWizard } from "./MenuImportWizard";

const limits = { maxPages: 50, maxBytes: 50 * 1024 * 1024, maxJobsPerDay: 3, retentionDays: 7, expiryWarningDays: 2 };
const overview = (over: Record<string, unknown> = {}) => ({
  available: true, unavailableReason: null, limits, jobsToday: 0, jobsRemainingToday: 3, activeJob: null, history: [], ...over,
});
const job = (over: Record<string, unknown> = {}) => ({
  id: "job-1", status: "PROCESSING", displayState: "PROCESSING", totalPages: 10, completedPages: 4, failedPages: 0,
  expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), expiryWarning: false, files: [], pageProblems: [], ...over,
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MenuImportWizard profileId="profile-1" onClose={() => {}} />
    </QueryClientProvider>,
  );
}
const queryResult = (data: unknown) => ({ data, isLoading: false, isError: false, refetch: vi.fn() });

beforeEach(() => {
  api.job.mockReturnValue(queryResult(undefined));
  api.review.mockReturnValue(queryResult(undefined));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Import with AI wizard", () => {
  it("shows the four steps and the limits managers must know about", () => {
    api.overview.mockReturnValue(queryResult(overview()));
    mount();
    expect(screen.getByTestId("list-import-steps").textContent).toMatch(/Upload.*Extract.*Review.*Import/);
    const limitsPanel = screen.getByTestId("panel-import-limits").textContent ?? "";
    expect(limitsPanel).toMatch(/50 pages/);
    expect(limitsPanel).toMatch(/50\.0 MB/);
    expect(limitsPanel).toMatch(/3 imports per day/);
    expect(limitsPanel).toMatch(/7 days/);
    expect(screen.getByTestId("step-import-upload").textContent).toMatch(/Photos of dishes are never copied/);
  });

  it("rejects unsupported files before anything is uploaded", () => {
    api.overview.mockReturnValue(queryResult(overview()));
    mount();
    const input = screen.getByTestId("input-import-files");
    fireEvent.change(input, { target: { files: [new File(["x"], "menu.docx", { type: "application/msword" })] } });
    expect(screen.getByTestId("text-import-upload-error").textContent).toMatch(/only PDF, JPG, PNG or WebP/);
    expect(screen.getByTestId("button-start-import-upload")).toBeDisabled();
  });

  it("explains when the daily import limit is used up", () => {
    api.overview.mockReturnValue(queryResult(overview({ jobsRemainingToday: 0, jobsToday: 3 })));
    mount();
    expect(screen.getByTestId("text-import-daily-limit").textContent).toMatch(/used all 3 imports for today/);
  });

  it("says plainly when the tool is unavailable", () => {
    api.overview.mockReturnValue(queryResult(overview({ available: false, unavailableReason: "MODEL_NOT_CONFIGURED" })));
    mount();
    expect(screen.getByTestId("text-import-unavailable").textContent).toMatch(/not available right now/);
    expect(screen.queryByTestId("step-import-upload")).toBeNull();
  });

  it.each([
    ["WAITING", /Waiting in line/],
    ["PROCESSING", /Reading your menu/],
    ["PAUSED", /Paused/],
    ["RESUMED", /Resumed/],
  ])("shows the truthful %s state", (displayState, title) => {
    api.overview.mockReturnValue(queryResult(overview({ activeJob: job({ displayState }) })));
    api.job.mockReturnValue(queryResult(job({ displayState })));
    mount();
    expect(screen.getByTestId("text-import-state-title").textContent).toMatch(title);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("40");
  });

  it("offers retry and continue when some pages failed, and warns before files expire", () => {
    const detail = job({
      status: "NEEDS_ATTENTION", displayState: "NEEDS_ATTENTION", failedPages: 2, expiryWarning: true,
      pageProblems: [{ pageNumber: 3, errorCode: "AI_TIMEOUT", canRetry: true }, { pageNumber: 7, errorCode: "EXTRACTION_SCHEMA_MISMATCH", canRetry: false }],
    });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    mount();
    expect(screen.getByTestId("button-retry-import-pages")).toBeTruthy();
    expect(screen.getByTestId("button-continue-import-read-pages")).toBeTruthy();
    expect(screen.getByTestId("list-import-page-problems").textContent).toMatch(/Page 3.*took too long/);
    expect(screen.getByTestId("list-import-page-problems").textContent).toMatch(/Page 7.*cannot retry/);
    expect(screen.getByTestId("text-import-expiry-warning").textContent).toMatch(/deleted in/);
  });

  it("shows blocking flags in review and keeps them until the price is checked", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW", completedPages: 10 });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    api.review.mockReturnValue(queryResult({
      job: detail,
      existingCategories: [],
      summary: { totalItems: 1, includedItems: 1, confirmedItems: 0, blockedItems: 1 },
      categories: [{
        id: "cat-1", name: "Starters", excluded: false, matchedCategoryName: null,
        items: [{
          id: "item-1", categoryId: "cat-1", name: "Paneer Tikka", description: null, reviewStatus: "PENDING", blocked: true,
          variants: [{ label: "Regular", priceText: "280", pricePaise: 28000 }], pageNumber: 2, sourceText: "Paneer Tikka 280",
          warnings: [{ code: "PAGE_LOW_QUALITY", label: "Photo is blurry: check the price against your menu", blocking: true }],
          candidates: [], matchDecision: null,
        }],
      }],
    }));
    api.update.mockResolvedValue({});
    mount();
    expect(screen.getByTestId("import-item-item-1").textContent).toMatch(/Photo is blurry/);
    expect(screen.getByTestId("text-import-review-summary").textContent).toMatch(/1.*need fixing/);
    fireEvent.click(screen.getByLabelText("Edit Paneer Tikka"));
    fireEvent.change(screen.getByTestId("input-item-price-item-1-0"), { target: { value: "290" } });
    fireEvent.click(screen.getByTestId("button-save-item-item-1"));
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].data.variants).toEqual([{ label: "Regular", pricePaise: 29000 }]);
  });

  it("requires explicit confirmation to replace the draft and shows Chef’s Special impact", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    api.review.mockReturnValue(queryResult({ job: detail, existingCategories: [], categories: [], summary: { totalItems: 0, includedItems: 0, confirmedItems: 0, blockedItems: 0 } }));
    api.preview.mockResolvedValue({
      mode: "REPLACE", fingerprint: "fp", canImport: true, problems: [], blockedItems: [],
      counts: { added: 3, matchedUpdated: 0, excluded: 0, removed: 5, categoriesAdded: 1, categoriesRemoved: 1 },
      addedNames: ["A", "B", "C"], updatedNames: [], removedNames: ["X"],
      chefSpecialImpact: { itemLinksRemoved: 2, specialsRemoved: 1, affectedItemNames: ["X"] },
      keepsPhotosAndAvailability: true, publishNote: "Importing changes your draft menu only. Publish it separately when you are ready.",
    });
    api.apply.mockResolvedValue({ alreadyApplied: false, summary: { added: 3, matchedUpdated: 0, removed: 5 } });
    mount();
    fireEvent.click(screen.getByTestId("button-review-continue"));
    fireEvent.click(await screen.findByTestId("radio-import-mode-REPLACE"));
    await screen.findByTestId("panel-import-preview");
    expect(screen.getByTestId("text-preview-chef-special-impact").textContent).toMatch(/2 dish link\(s\) removed.*1 special/);
    const apply = screen.getByTestId("button-apply-import");
    expect(apply).toBeDisabled();
    fireEvent.click(screen.getByTestId("checkbox-confirm-replace"));
    expect(apply).not.toBeDisabled();
    fireEvent.click(apply);
    await waitFor(() => expect(api.apply).toHaveBeenCalled());
    expect(api.apply.mock.calls[0][0].data).toMatchObject({ mode: "REPLACE", fingerprint: "fp", confirmReplace: true });
    expect((await screen.findByTestId("text-import-result")).textContent).toMatch(/3 added.*5 removed/);
    expect(screen.getByTestId("text-import-result").textContent).toMatch(/public menu has not changed/);
  });

  it("lets a replace go ahead after confirmation even when nothing would be removed", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    api.review.mockReturnValue(queryResult({ job: detail, existingCategories: [], categories: [], summary: { totalItems: 0, includedItems: 0, confirmedItems: 0, blockedItems: 0 } }));
    api.preview.mockResolvedValue({
      mode: "REPLACE", fingerprint: "fp", canImport: true, problems: [], blockedItems: [],
      counts: { added: 2, matchedUpdated: 0, excluded: 0, removed: 0, categoriesAdded: 1, categoriesRemoved: 0 },
      addedNames: ["A", "B"], updatedNames: [], removedNames: [],
      chefSpecialImpact: { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] },
      keepsPhotosAndAvailability: true, publishNote: "Draft only.",
    });
    api.apply.mockResolvedValue({ alreadyApplied: false, summary: { added: 2, matchedUpdated: 0, removed: 0 } });
    mount();
    fireEvent.click(screen.getByTestId("button-review-continue"));
    fireEvent.click(await screen.findByTestId("radio-import-mode-REPLACE"));
    await screen.findByTestId("panel-import-preview");
    const apply = screen.getByTestId("button-apply-import");
    expect(apply).toBeDisabled();
    fireEvent.click(screen.getByTestId("checkbox-confirm-replace"));
    fireEvent.click(apply);
    await waitFor(() => expect(api.apply).toHaveBeenCalled());
    expect(api.apply.mock.calls[0][0].data.confirmReplace).toBe(true);
  });

  it("keeps the result on screen after the finished job leaves the overview", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    api.review.mockReturnValue(queryResult({ job: detail, existingCategories: [], categories: [], summary: { totalItems: 0, includedItems: 0, confirmedItems: 0, blockedItems: 0 } }));
    api.preview.mockResolvedValue({
      mode: "MERGE", fingerprint: "fp", canImport: true, problems: [], blockedItems: [],
      counts: { added: 1, matchedUpdated: 0, excluded: 0, removed: 0, categoriesAdded: 0, categoriesRemoved: 0 },
      addedNames: ["A"], updatedNames: [], removedNames: [],
      chefSpecialImpact: { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] },
      keepsPhotosAndAvailability: true, publishNote: "Draft only.",
    });
    api.apply.mockImplementation(async () => {
      // Once applied, the server no longer reports an active job.
      api.overview.mockReturnValue(queryResult(overview({ activeJob: null })));
      api.job.mockReturnValue(queryResult(undefined));
      return { alreadyApplied: false, summary: { added: 1, matchedUpdated: 0, removed: 0 } };
    });
    mount();
    fireEvent.click(screen.getByTestId("button-review-continue"));
    fireEvent.click(await screen.findByTestId("button-preview-import"));
    await screen.findByTestId("panel-import-preview");
    fireEvent.click(screen.getByTestId("button-apply-import"));
    expect((await screen.findByTestId("text-import-result")).textContent).toMatch(/1 added/);
    // The overview now reports no active job; the result must still be there after the refetch.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByTestId("text-import-result")).toBeTruthy();
    expect(screen.getByTestId("step-import-done")).toBeTruthy();
  });

  it("only offers Update existing when the match is a dish already on the menu", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
    api.job.mockReturnValue(queryResult(detail));
    const dup = (id: string, kind: "STAGED" | "EXISTING") => ({
      id, categoryId: "c", name: `Dish ${id}`, description: null, diet: null, allergens: [], servingSize: null,
      variants: [{ label: "Regular", priceText: "100", pricePaise: 10000 }], warnings: [], blocked: false,
      reviewStatus: "PENDING", candidates: [{ kind, id: `cand-${id}`, name: "Other dish" }], matchDecision: null,
      matchedItemId: null, edited: false, pageNumber: 1, sourceText: null, sortOrder: 0,
    });
    api.review.mockReturnValue(queryResult({
      job: detail, existingCategories: [],
      summary: { totalItems: 2, includedItems: 2, confirmedItems: 0, blockedItems: 0 },
      categories: [{ id: "c", name: "Mains", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [dup("s", "STAGED"), dup("e", "EXISTING")] }],
    }));
    mount();
    expect(screen.queryByTestId("button-match-update-s")).toBeNull();
    expect(screen.getByTestId("button-match-new-s")).toBeTruthy();
    expect(screen.getByTestId("button-match-update-e")).toBeTruthy();
  });
});
