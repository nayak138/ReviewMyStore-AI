import test from "node:test";
import assert from "node:assert/strict";
import {
  getMenuImportModelConfig,
  selectMenuImportModelForRetry,
  type MenuImportModelConfig,
} from "./modelConfig";

const config: MenuImportModelConfig = {
  primary: { id: "haiku", inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5, imageUsdEach: 0 },
  fallback: { id: "sonnet", inputUsdPerMillion: 2, outputUsdPerMillion: 10, imageUsdEach: 0 },
};

test("menu-import fallback selection matches the production retry eligibility", () => {
  assert.equal(selectMenuImportModelForRetry(config, [{ attempts: 0 }]).id, "haiku");
  assert.equal(selectMenuImportModelForRetry(config, [{ attempts: 1, errorCode: "AI_TIMEOUT" }]).id, "haiku");
  assert.equal(selectMenuImportModelForRetry(config, [{ attempts: 1, errorCode: "EXTRACTION_INVALID_JSON" }]).id, "sonnet");
  assert.equal(selectMenuImportModelForRetry(config, [{ attempts: 2, errorCode: "AI_TIMEOUT" }]).id, "sonnet");
  assert.equal(
    selectMenuImportModelForRetry(config, [
      { attempts: 1, errorCode: "AI_TIMEOUT" },
      { attempts: 1, errorCode: "EXTRACTION_MISSING_PAGE" },
    ]).id,
    "sonnet",
  );
});

test("CAFE_MENU_IMPORT_ENABLED=false disables AI Menu Import independently without altering model defaults", () => {
  const prev = process.env.CAFE_MENU_IMPORT_ENABLED;
  try {
    process.env.CAFE_MENU_IMPORT_ENABLED = "false";
    assert.equal(getMenuImportModelConfig(), null);
    delete process.env.CAFE_MENU_IMPORT_ENABLED;
    assert.equal(getMenuImportModelConfig()?.primary.id, "anthropic/claude-haiku-5.5");
  } finally {
    if (prev === undefined) delete process.env.CAFE_MENU_IMPORT_ENABLED;
    else process.env.CAFE_MENU_IMPORT_ENABLED = prev;
  }
});
