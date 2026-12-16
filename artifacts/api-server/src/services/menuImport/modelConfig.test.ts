import test from "node:test";
import assert from "node:assert/strict";
import {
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
