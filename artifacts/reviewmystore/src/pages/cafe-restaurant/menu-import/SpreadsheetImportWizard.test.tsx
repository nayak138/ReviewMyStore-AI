import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  google: vi.fn(),
  preview: vi.fn(),
  apply: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useParseCafeMenuGoogleSheet: () => ({ mutateAsync: api.google, isPending: false }),
  usePreviewCafeSpreadsheetMenuImport: () => ({ mutateAsync: api.preview, isPending: false }),
  useApplyCafeSpreadsheetMenuImport: () => ({ mutateAsync: api.apply, isPending: false }),
}));

import { MenuImportOptions } from "./MenuImportOptions";
import { SpreadsheetImportWizard } from "./SpreadsheetImportWizard";

const parsed = {
  rowsRead: 2,
  issues: [],
  dishes: [{
    category: "Beverages",
    name: "Masala Chai",
    description: "Tea with spices.",
    diet: "VEG",
    variants: [{ label: "Cup", pricePaise: 4550 }],
  }],
};
const preview = {
  mode: "MERGE",
  fingerprint: "1234567890abcdef1234567890abcdef",
  canImport: true,
  problems: [],
  counts: { added: 1, matchedUpdated: 0, removed: 0, variantsRemoved: 0, categoriesAdded: 1, categoriesRemoved: 0, excluded: 0 },
  addedNames: ["Masala Chai"],
  updatedNames: [],
  removedNames: [],
  chefSpecialImpact: { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] },
  publishNote: "Draft only.",
};

function mountSpreadsheet(onImported = vi.fn()) {
  return render(
    <SpreadsheetImportWizard
      profileId="profile-1"
      initialSource="file"
      onBack={() => {}}
      onClose={() => {}}
      onImported={onImported}
    />,
  );
}

beforeEach(() => {
  api.google.mockResolvedValue(parsed);
  api.preview.mockResolvedValue(preview);
  api.apply.mockResolvedValue({ summary: { added: 1, matchedUpdated: 0, removed: 0 } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("structured spreadsheet menu import", () => {
  it("offers the three import methods and opens the spreadsheet flow", () => {
    render(<MenuImportOptions profileId="profile-1" onClose={() => {}} onImported={() => {}} />);
    expect(screen.getByTestId("button-select-ai-import").textContent).toMatch(/Import with AI/);
    expect(screen.getByTestId("button-select-spreadsheet-import").textContent).toMatch(/Upload Excel \/ CSV/);
    expect(screen.getByTestId("button-select-google-sheet-import").textContent).toMatch(/Google Sheets/);
    fireEvent.click(screen.getByTestId("button-select-spreadsheet-import"));
    expect(screen.getByTestId("panel-spreadsheet-import")).toBeTruthy();
  });

  it("parses a CSV, previews changes, requires confirmation, and applies only to the draft", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => parsed });
    vi.stubGlobal("fetch", fetchMock);
    const onImported = vi.fn();
    mountSpreadsheet(onImported);
    const file = new File(["Category,Dish Name,Price\nBeverages,Masala Chai,45.50"], "menu.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("input-spreadsheet-file"), { target: { files: [file] } });
    fireEvent.click(screen.getByTestId("button-parse-spreadsheet"));
    await screen.findByTestId("list-spreadsheet-dishes");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/menu/spreadsheet/file/csv"),
      expect.objectContaining({ method: "POST", body: file }),
    );
    expect(screen.getByText("Cup: ₹45.50")).toBeTruthy();

    fireEvent.click(screen.getByTestId("button-preview-spreadsheet"));
    await screen.findByTestId("panel-spreadsheet-import-preview");
    const apply = screen.getByTestId("button-apply-spreadsheet-import");
    expect(apply).toBeDisabled();
    fireEvent.click(screen.getByTestId("checkbox-confirm-spreadsheet-import"));
    fireEvent.click(apply);
    await screen.findByTestId("panel-spreadsheet-import-complete");
    expect(api.preview).toHaveBeenCalledWith({
      profileId: "profile-1",
      data: { mode: "MERGE", dishes: parsed.dishes },
    });
    expect(api.apply).toHaveBeenCalledWith({
      profileId: "profile-1",
      data: expect.objectContaining({
        mode: "MERGE",
        fingerprint: preview.fingerprint,
        confirmImport: true,
        confirmReplace: false,
      }),
    });
    expect(onImported).toHaveBeenCalledOnce();
  });

  it("blocks import when parser reports invalid or ambiguous rows", async () => {
    const invalid = {
      ...parsed,
      issues: [{ rowNumber: 4, code: "CONFLICTING_PRICE", message: "Variant has conflicting prices." }],
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => invalid }));
    mountSpreadsheet();
    const file = new File(["invalid"], "menu.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("input-spreadsheet-file"), { target: { files: [file] } });
    fireEvent.click(screen.getByTestId("button-parse-spreadsheet"));
    await screen.findByTestId("list-spreadsheet-issues");
    expect(screen.getByTestId("list-spreadsheet-issues").textContent).toMatch(/Row 4.*conflicting prices/);
    expect(screen.queryByTestId("button-preview-spreadsheet")).toBeNull();
    expect(api.preview).not.toHaveBeenCalled();
  });

  it("previews the shared description and variants without description panels or acknowledgments", async () => {
    const parsedVariants = {
      ...parsed,
      dishes: [{
        ...parsed.dishes[0],
        description: "Tea with spices.",
        variants: [
          { label: "Cup", pricePaise: 4550 },
          { label: "Pot", pricePaise: 12500 },
        ],
      }],
    };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => parsedVariants });
    vi.stubGlobal("fetch", fetchMock);
    mountSpreadsheet();
    const file = new File(["Category,Dish Name,Price"], "menu.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("input-spreadsheet-file"), { target: { files: [file] } });
    fireEvent.click(screen.getByTestId("button-parse-spreadsheet"));
    await screen.findByTestId("list-spreadsheet-dishes");
    expect(screen.queryByTestId("list-spreadsheet-issues")).toBeNull();
    expect(screen.queryByTestId("list-spreadsheet-warnings")).toBeNull();
    expect(screen.queryByTestId("panel-description-warning-3")).toBeNull();
    expect(screen.queryByTestId("select-shared-description-3")).toBeNull();
    expect(screen.queryByTestId("input-shared-description-3")).toBeNull();
    expect(screen.queryByTestId("checkbox-review-description-3")).toBeNull();
    expect(screen.getByTestId("button-preview-spreadsheet")).toBeTruthy();
    expect(screen.getByText("Tea with spices.")).toBeTruthy();
    expect(screen.getByText("Cup: ₹45.50")).toBeTruthy();
    expect(screen.getByText("Pot: ₹125.00")).toBeTruthy();

    fireEvent.click(screen.getByTestId("button-preview-spreadsheet"));
    await screen.findByTestId("panel-spreadsheet-import-preview");

    const previewDishes = api.preview.mock.calls[0][0].data.dishes;
    expect(previewDishes[0].description).toBe("Tea with spices.");
    expect(previewDishes[0].variants).toEqual([
      { label: "Cup", pricePaise: 4550 },
      { label: "Pot", pricePaise: 12500 },
    ]);
    expect(screen.getByText("Cup: ₹45.50")).toBeTruthy();
    expect(screen.getByText("Pot: ₹125.00")).toBeTruthy();
    expect(screen.getByTestId("checkbox-confirm-spreadsheet-import")).toBeTruthy();
  });

  it("shows public-access guidance returned by the Google Sheets endpoint", async () => {
    api.google.mockRejectedValueOnce({
      data: { message: "Share → General access → Anyone with the link → Viewer, then retry." },
    });
    mountSpreadsheet();
    fireEvent.click(screen.getByTestId("button-switch-spreadsheet-source"));
    fireEvent.change(screen.getByTestId("input-google-sheet-url"), {
      target: { value: "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit" },
    });
    fireEvent.click(screen.getByTestId("button-import-google-sheet"));
    await waitFor(() => expect(screen.getByTestId("text-spreadsheet-error").textContent).toMatch(/Anyone with the link/));
  });

  it("shows actionable guidance when the app server cannot be reached", async () => {
    api.google.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mountSpreadsheet();
    fireEvent.click(screen.getByTestId("button-switch-spreadsheet-source"));
    fireEvent.change(screen.getByTestId("input-google-sheet-url"), {
      target: { value: "https://docs.google.com/spreadsheets/d/abcdefghijk123456789/edit" },
    });
    fireEvent.click(screen.getByTestId("button-import-google-sheet"));
    await waitFor(() => expect(screen.getByTestId("text-spreadsheet-error").textContent).toMatch(/Could not reach the app server/));
  });

  it("displays imported manager facts and ignores deprecated source confirmation columns", async () => {
    const extendedParsed = {
      rowsRead: 1,
      issues: [],
      dishes: [{
        category: "Starters",
        name: "Sample Paneer",
        description: "Chargrilled paneer.",
        diet: "VEG",
        courseRole: "STARTER",
        allergens: ["Milk", "Wheat"],
        badge: "Popular",
        customBadge: "Chef Pick",
        servesPeopleMin: 2,
        servesPeopleMax: 4,
        servingNote: "Six pieces",
        available: true,
        sourceDietConfirmed: true,
        sourceServingConfirmed: true,
        variants: [{ label: "Regular", pricePaise: 28000, servesPeopleMin: 2, servesPeopleMax: 3, servingNote: "Regular portion", sourceServingConfirmed: true }],
      }],
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => extendedParsed }));
    mountSpreadsheet();
    const file = new File(["extended"], "menu.csv", { type: "text/csv" });
    fireEvent.change(screen.getByTestId("input-spreadsheet-file"), { target: { files: [file] } });
    fireEvent.click(screen.getByTestId("button-parse-spreadsheet"));
    await screen.findByTestId("list-spreadsheet-dishes");
    expect(screen.getByText("Course: STARTER")).toBeTruthy();
    expect(screen.getByText("Badge: Popular")).toBeTruthy();
    expect(screen.getByText("Milk, Wheat")).toBeTruthy();
    expect(screen.getByText("Custom: Chef Pick")).toBeTruthy();
    expect(screen.queryByText(/source confirmation claims|staff verification/i)).toBeNull();
  });
});
