import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { SpreadsheetImportWizard } from "./SpreadsheetImportWizard";
import "../cafe-restaurant.css";
import "../../../index.css";

const api = vi.hoisted(() => ({
  preview: vi.fn(),
}));

vi.mock("@workspace/api-client-react", () => ({
  useParseCafeMenuGoogleSheet: () => ({ mutateAsync: vi.fn(), isPending: false }),
  usePreviewCafeSpreadsheetMenuImport: () => ({ mutateAsync: api.preview, isPending: false }),
  useApplyCafeSpreadsheetMenuImport: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const parsed = {
  rowsRead: 2,
  issues: [],
  dishes: [{
    category: "Beverages",
    name: "Masala Chai",
    description: "Tea with spices.",
    diet: "VEG",
    variants: [
      { label: "Cup", pricePaise: 4550 },
      { label: "Pot", pricePaise: 12500 },
    ],
  }],
};

const preview = {
  mode: "MERGE",
  fingerprint: "1234567890abcdef1234567890abcdef",
  canImport: true,
  problems: [],
  counts: { added: 1, matchedUpdated: 0, removed: 0, categoriesAdded: 1, categoriesRemoved: 0, excluded: 0 },
  addedNames: ["Masala Chai"],
  updatedNames: [],
  removedNames: [],
  chefSpecialImpact: { itemLinksRemoved: 0, specialsRemoved: 0, affectedItemNames: [] },
  publishNote: "Draft only.",
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("spreadsheet import responsive preview", () => {
  it("captures a parsed draft preview on desktop and mobile", async () => {
    api.preview.mockResolvedValue(preview);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => parsed,
    }));

    render(
      <SpreadsheetImportWizard
        profileId="screenshot-fixture"
        initialSource="file"
        onBack={() => {}}
        onClose={() => {}}
        onImported={() => {}}
      />,
    );
    const file = new File(
      ["Category,Dish Name,Price\nBeverages,Masala Chai,45.50"],
      "menu.csv",
      { type: "text/csv" },
    );
    fireEvent.change(screen.getByTestId("input-spreadsheet-file"), {
      target: { files: [file] },
    });
    fireEvent.click(screen.getByTestId("button-parse-spreadsheet"));
    await screen.findByTestId("list-spreadsheet-dishes");
    expect(screen.queryByTestId("list-spreadsheet-warnings")).toBeNull();
    expect(screen.queryByTestId("select-shared-description-3")).toBeNull();
    expect(screen.queryByTestId("checkbox-review-description-3")).toBeNull();
    fireEvent.click(screen.getByTestId("button-preview-spreadsheet"));
    await screen.findByTestId("panel-spreadsheet-import-preview");
    const previewPanel = screen.getByTestId("panel-spreadsheet-import");
    expect(previewPanel.textContent).toMatch(/Masala Chai/);
    expect(previewPanel.textContent).toMatch(/₹45\.50/);
    expect(previewPanel.textContent).toMatch(/₹125\.00/);
    expect(previewPanel.textContent).toMatch(/Draft only/);
    expect(screen.getByTestId("checkbox-confirm-spreadsheet-import")).toBeTruthy();
    expect(previewPanel.textContent).not.toMatch(/description warning|review the variant descriptions/i);

    const width = window.innerWidth;
    if (width >= 1000 || width <= 500) {
      const size = width >= 1000 ? "desktop" : "mobile";
      if (size === "mobile") await page.viewport(390, 1400);
      await page.screenshot({
        element: previewPanel,
        path: `../../../../../../generated-artifacts/spreadsheet-import-${size}.png`,
      });
    }
  });
});
