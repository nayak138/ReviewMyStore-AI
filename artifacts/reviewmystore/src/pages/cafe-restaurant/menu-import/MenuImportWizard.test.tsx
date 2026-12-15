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
  bulk: vi.fn(),
  sourcePage: vi.fn(),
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
    useBulkUpdateCafeMenuImportItems: () => ({ mutate: vi.fn(), mutateAsync: api.bulk, isPending: false }),
    useGetCafeMenuImportSourcePage: api.sourcePage,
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
  expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), expiryWarning: false, files: [], pageProblems: [],
  counters: { categories: 3, dishes: 27, warnings: 4 },
  stages: [
    { key: "DOCUMENT_ANALYSIS", label: "Document analysis", state: "DONE", donePages: 10, totalPages: 10 },
    { key: "AI_EXTRACTION", label: "AI extraction", state: "ACTIVE", donePages: 4, totalPages: 10 },
    { key: "VALIDATION", label: "Validation", state: "ACTIVE", donePages: 4, totalPages: 10 },
    { key: "PREPARING_REVIEW", label: "Preparing review", state: "PENDING", donePages: null, totalPages: null },
  ],
  ...over,
});

const reviewItem = (id: string, over: Record<string, unknown> = {}) => ({
  id, categoryId: "c1", name: `Dish ${id}`, description: null, diet: null, allergens: [], servingSize: null,
  variants: [{ label: "Regular", priceText: "100", pricePaise: 10000 }], warnings: [], blocked: false,
  reviewStatus: "PENDING", candidates: [], matchDecision: null, matchedItemId: null, edited: false,
  pageNumber: 1, sourceText: `Dish ${id} 100`, sourceBox: null, sortOrder: 0, ...over,
});
const sourcePages = [
  { pageNumber: 1, fileName: "menu.pdf", status: "COMPLETED", kind: "TEXT", hasImage: true, widthPx: 1273, heightPx: 1800 },
  { pageNumber: 2, fileName: "menu.pdf", status: "COMPLETED", kind: "VISION", hasImage: true, widthPx: 1273, heightPx: 1800 },
];
function mockReview(detail: unknown, categories: Array<Record<string, unknown>>) {
  api.overview.mockReturnValue(queryResult(overview({ activeJob: detail })));
  api.job.mockReturnValue(queryResult(detail));
  api.review.mockReturnValue(queryResult({
    job: detail, existingCategories: [], pages: sourcePages, categories,
    summary: { totalItems: 0, includedItems: 0, confirmedItems: 0, blockedItems: 0, unconfirmedItems: 0 },
  }));
}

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
  api.sourcePage.mockReturnValue({ data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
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
    expect(screen.getByTestId("text-review-count-needs-review").textContent).toBe("1");
    expect(screen.getByTestId("button-confirm-item-item-1")).toBeDisabled();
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

  it("shows real category, dish and warning counts and the four reading stages", () => {
    api.overview.mockReturnValue(queryResult(overview({ activeJob: job() })));
    api.job.mockReturnValue(queryResult(job()));
    mount();
    expect(screen.getByTestId("text-import-counter-categories").textContent).toBe("3");
    expect(screen.getByTestId("text-import-counter-dishes").textContent).toBe("27");
    expect(screen.getByTestId("text-import-counter-warnings").textContent).toBe("4");
    const stages = screen.getByTestId("list-import-stages").textContent ?? "";
    expect(stages).toMatch(/Document analysis.*Done.*AI extraction.*4 of 10 pages.*Validation.*Preparing review.*Waiting/);
    expect(screen.getByTestId("import-stage-AI_EXTRACTION").getAttribute("data-state")).toBe("ACTIVE");
    expect(screen.getByTestId("import-stage-PREPARING_REVIEW").getAttribute("data-state")).toBe("PENDING");
  });

  it("offers an explicit individual price check, but keeps other blocking problems disabled", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, [
      { id: "c1", name: "Starters", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
        reviewItem("price-check", { blocked: true, warnings: [
          { code: "PRICE_REVIEW_REQUIRED", label: "Check this price and its source line", blocking: true },
        ] }),
        reviewItem("missing", { blocked: true, warnings: [
          { code: "PRICE_MISSING", label: "Price missing", blocking: true },
        ] }),
      ] },
    ]);
    api.update.mockResolvedValue({});
    mount();
    const check = screen.getByTestId("button-confirm-item-price-check");
    expect(check.textContent).toContain("Check price & confirm");
    expect(check).not.toBeDisabled();
    expect(screen.getByTestId("button-confirm-item-missing")).toBeDisabled();
    fireEvent.click(check);
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].data).toEqual({ reviewStatus: "CONFIRMED" });
  });

  it("filters by status, section and search, and counts each filter", () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, [
      { id: "c1", name: "Starters", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
        reviewItem("a", { name: "Paneer Tikka", reviewStatus: "CONFIRMED" }),
        reviewItem("b", { name: "Chicken Tikka", blocked: true, warnings: [{ code: "PRICE_UNCLEAR", label: "Price is unclear: check it against your menu", blocking: true }] }),
        reviewItem("c", { name: "French Fries", reviewStatus: "EXCLUDED" }),
      ] },
      { id: "c2", name: "Breads", sortOrder: 1, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
        reviewItem("d", { categoryId: "c2", name: "Butter Naan", candidates: [{ kind: "EXISTING", id: "x", name: "Naan" }], matchDecision: "ADD_NEW" }),
        reviewItem("e", { categoryId: "c2", name: "Garlic Naan" }),
      ] },
    ]);
    mount();
    const shown = () => screen.queryAllByTestId(/^import-item-/).map((el) => el.getAttribute("data-testid"));
    expect(shown()).toHaveLength(5);
    expect(screen.getByTestId("text-review-count-extracted").textContent).toBe("5");
    expect(screen.getByTestId("text-review-count-ready").textContent).toBe("3");
    expect(screen.getByTestId("text-review-count-needs-review").textContent).toBe("1");
    expect(screen.getByTestId("text-review-count-confirmed").textContent).toBe("1");
    expect(screen.getByTestId("chip-import-filter-NEEDS_REVIEW").textContent).toBe("Needs review (1)");
    expect(screen.getByTestId("chip-import-filter-DUPLICATES").textContent).toBe("Duplicates (1)");
    expect(screen.getByTestId("chip-import-filter-EXCLUDED").textContent).toBe("Excluded (1)");

    fireEvent.click(screen.getByTestId("chip-import-filter-NEEDS_REVIEW"));
    expect(shown()).toEqual(["import-item-b"]);
    fireEvent.click(screen.getByTestId("chip-import-filter-CONFIRMED"));
    expect(shown()).toEqual(["import-item-a"]);
    fireEvent.click(screen.getByTestId("chip-import-filter-DUPLICATES"));
    expect(shown()).toEqual(["import-item-d"]);
    fireEvent.click(screen.getByTestId("chip-import-filter-EXCLUDED"));
    expect(shown()).toEqual(["import-item-c"]);
    fireEvent.click(screen.getByTestId("chip-import-filter-TO_CONFIRM"));
    expect(shown()).toEqual(["import-item-d", "import-item-e"]);

    fireEvent.click(screen.getByTestId("chip-import-filter-ALL"));
    fireEvent.change(screen.getByTestId("select-import-review-category"), { target: { value: "c2" } });
    expect(shown()).toEqual(["import-item-d", "import-item-e"]);
    fireEvent.change(screen.getByTestId("select-import-review-category"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("input-import-review-search"), { target: { value: "tikka" } });
    expect(shown()).toEqual(["import-item-a", "import-item-b"]);
    expect(screen.getByTestId("text-import-review-showing").textContent).toMatch(/2 of 5 dishes match/);
    fireEvent.change(screen.getByTestId("input-import-review-search"), { target: { value: "no such dish" } });
    expect(screen.getByTestId("text-import-review-empty").textContent).toMatch(/No dishes match/);
  });

  it("stays usable with 500 dishes: draws a page at a time and bulk-confirms a whole filter", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    const items = Array.from({ length: 500 }, (_, i) => reviewItem(`n${i}`, { name: i % 2 ? `Thali ${i}` : `Dosa ${i}`, sortOrder: i }));
    mockReview(detail, [{ id: "c1", name: "Everything", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items }]);
    api.bulk.mockResolvedValue({ updated: 248, skipped: 2 });
    mount();
    expect(screen.queryAllByTestId(/^import-item-/)).toHaveLength(50);
    expect(screen.getByTestId("panel-import-review-more").textContent).toMatch(/Showing 50 of 500/);
    fireEvent.click(screen.getByTestId("button-import-review-show-more"));
    expect(screen.queryAllByTestId(/^import-item-/)).toHaveLength(100);
    fireEvent.change(screen.getByTestId("input-import-review-search"), { target: { value: "thali" } });
    expect(screen.getByTestId("text-import-review-showing").textContent).toMatch(/250 of 500 dishes match/);
    fireEvent.click(screen.getByTestId("checkbox-select-all-import-items"));
    expect(screen.getByTestId("text-import-selected-count").textContent).toBe("250 selected");
    fireEvent.click(screen.getByTestId("button-bulk-confirm"));
    await waitFor(() => expect(api.bulk).toHaveBeenCalled());
    const sent = api.bulk.mock.calls[0][0].data;
    expect(sent.reviewStatus).toBe("CONFIRMED");
    expect(sent.itemIds).toHaveLength(250);
    expect((await screen.findByTestId("text-import-review-notice")).textContent).toMatch(/248 dishes confirmed\. 2 flagged dishes were left unchanged/);
  });

  it("opens the source page beside the full edit form, with page navigation, zoom and the marked line", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, [{ id: "c1", name: "Starters", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
      reviewItem("a", {
        name: "Chicken Tikka", sourceText: "Chicken Tikka 3?9", sourceBox: { x: 0.1, y: 0.4, w: 0.5, h: 0.02 },
        variants: [{ label: "Half", priceText: "180", pricePaise: 18000 }, { label: "Full", priceText: "3?9", pricePaise: null }],
        blocked: true, warnings: [{ code: "PRICE_UNCLEAR", label: "Price is unclear: check it against your menu", blocking: true }],
      }),
    ] }]);
    const createObjectURL = vi.fn(() => "blob:page");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    api.sourcePage.mockReturnValue({ data: new Blob(["jpeg"], { type: "image/jpeg" }), isLoading: false, isError: false, refetch: vi.fn() });
    api.update.mockResolvedValue({});
    mount();
    fireEvent.click(screen.getByTestId("button-edit-item-a"));
    const viewer = await screen.findByTestId("panel-import-source-viewer");
    expect(viewer.textContent).toMatch(/Source · page 1 of 2/);
    expect(screen.getByTestId("text-source-line").textContent).toMatch(/Chicken Tikka 3\?9/);
    expect(api.sourcePage.mock.calls.at(-1)?.slice(0, 3)).toEqual(["profile-1", "job-1", 1]);
    const image = await screen.findByTestId("img-source-page");
    expect(image.getAttribute("src")).toBe("blob:page");
    const mark = screen.getByTestId("highlight-source-line");
    expect(mark.style.top).toMatch(/^39\.6/);
    expect(mark.style.left).toMatch(/^9\.4/);

    expect(screen.getByTestId("text-source-zoom").textContent).toBe("100%");
    fireEvent.click(screen.getByTestId("button-source-zoom-in"));
    expect(screen.getByTestId("text-source-zoom").textContent).toBe("150%");
    expect((image.parentElement as HTMLElement).style.width).toBe("150%");
    fireEvent.click(screen.getByTestId("button-source-zoom-fit"));
    expect(screen.getByTestId("text-source-zoom").textContent).toBe("100%");

    expect(screen.getByTestId("button-source-previous")).toBeDisabled();
    fireEvent.click(screen.getByTestId("button-source-next"));
    expect(screen.getByTestId("text-source-page-label").textContent).toMatch(/page 2 of 2/);
    expect(api.sourcePage.mock.calls.at(-1)?.[2]).toBe(2);
    expect(screen.queryByTestId("highlight-source-line")).toBeNull();
    expect(screen.getByTestId("button-source-next")).toBeDisabled();
    fireEvent.click(screen.getByTestId("button-source-back-to-dish-page"));
    expect(screen.getByTestId("highlight-source-line")).toBeTruthy();

    // Every supported field is editable, and price options can be added and removed.
    expect(screen.getByTestId("input-item-description-a")).toBeTruthy();
    expect(screen.getByTestId("input-item-serving-a")).toBeTruthy();
    expect(screen.getByTestId("select-item-diet-a")).toBeTruthy();
    expect(screen.getByTestId("input-item-allergens-a")).toBeTruthy();
    fireEvent.click(screen.getByTestId("button-add-variant-a"));
    fireEvent.change(screen.getByTestId("input-item-variant-label-a-2"), { target: { value: "Family" } });
    fireEvent.change(screen.getByTestId("input-item-price-a-2"), { target: { value: "520" } });
    fireEvent.click(screen.getByTestId("button-remove-variant-a-0"));
    fireEvent.change(screen.getByTestId("input-item-price-a-0"), { target: { value: "329" } });
    fireEvent.change(screen.getByTestId("select-item-diet-a"), { target: { value: "NON_VEG" } });
    fireEvent.click(screen.getByTestId("button-save-confirm-item-a"));
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].data).toMatchObject({
      name: "Chicken Tikka", diet: "NON_VEG", reviewStatus: "CONFIRMED",
      variants: [{ label: "Full", pricePaise: 32900 }, { label: "Family", pricePaise: 52000 }],
    });
  });

  it("says a photographed page cannot be marked, and still quotes the line that was read", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, [{ id: "c1", name: "Starters", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
      reviewItem("p", { name: "Masala Dosa", pageNumber: 2, sourceText: "Masala Dosa 90", sourceBox: null }),
    ] }]);
    mount();
    fireEvent.click(screen.getByTestId("button-edit-item-p"));
    expect((await screen.findByTestId("text-source-line")).textContent).toMatch(/Masala Dosa 90.*photo or scan.*cannot be marked/);
    expect(screen.queryByTestId("highlight-source-line")).toBeNull();
  });

  it("gives each warning the full row width instead of squeezing it beside the buttons", () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, [{ id: "c1", name: "Starters", sortOrder: 0, excluded: false, matchedCategoryId: null, matchedCategoryName: null, items: [
      reviewItem("w", { blocked: true, warnings: [{ code: "PAGE_LOW_QUALITY", label: "Photo is blurry: check the price against your menu", blocking: true }] }),
    ] }]);
    mount();
    const row = screen.getByTestId("import-item-w");
    const warnings = screen.getByTestId("list-item-warnings-w");
    // The warning list is a direct child of the row (its own line), not inside the flex line that holds the buttons.
    expect(warnings.parentElement).toBe(row);
    expect(warnings.firstElementChild?.className).toMatch(/w-full/);
    const confirm = screen.getByTestId("button-confirm-item-w");
    expect(warnings.contains(confirm)).toBe(false);
    expect(confirm.parentElement?.parentElement).toBe(row);
    expect(confirm.parentElement?.previousElementSibling).toBe(warnings);
  });

  it("refuses to import while dishes are unconfirmed and sends the manager back to review", async () => {
    const detail = job({ status: "READY_FOR_REVIEW", displayState: "READY_FOR_REVIEW" });
    mockReview(detail, []);
    api.preview.mockResolvedValue({
      mode: "MERGE", fingerprint: "fp", canImport: false, blockedItems: [], unconfirmedItems: 3,
      problems: ['3 dishes are not confirmed yet. Confirm or exclude each one, or choose "Only the dishes I confirmed".'],
      counts: { added: 3, matchedUpdated: 0, excluded: 0, removed: 0, categoriesAdded: 1, categoriesRemoved: 0 },
      addedNames: ["A", "B", "C"], updatedNames: [], removedNames: [],
      chefSpecialImpact: { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] },
      keepsPhotosAndAvailability: true, publishNote: "Draft only.",
    });
    mount();
    fireEvent.click(screen.getByTestId("button-review-continue"));
    fireEvent.click(await screen.findByTestId("button-preview-import"));
    expect((await screen.findByTestId("text-preview-unconfirmed")).textContent).toMatch(/confirm or exclude the remaining 3 dishes/);
    expect(screen.getByTestId("button-apply-import")).toBeDisabled();
    expect(api.apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("button-preview-back-to-review"));
    expect(await screen.findByTestId("step-import-review")).toBeTruthy();
  });
});
