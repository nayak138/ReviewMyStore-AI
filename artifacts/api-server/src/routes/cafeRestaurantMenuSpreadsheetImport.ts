import express, { Router, type IRouter, type Response } from "express";
import {
  ApplyCafeSpreadsheetMenuImportBody,
  ApplyCafeSpreadsheetMenuImportParams,
  ApplyCafeSpreadsheetMenuImportResponse,
  ParseCafeMenuGoogleSheetBody,
  ParseCafeMenuGoogleSheetParams,
  ParseCafeMenuGoogleSheetResponse,
  ParseCafeMenuSpreadsheetFileParams,
  ParseCafeMenuSpreadsheetFileResponse,
  PreviewCafeSpreadsheetMenuImportBody,
  PreviewCafeSpreadsheetMenuImportParams,
  PreviewCafeSpreadsheetMenuImportResponse,
} from "@workspace/api-zod";
import { requireCafeAuth } from "../middlewares/requireAuth";
import {
  CafeForbiddenError,
  CafeNotFoundError,
  getCafeProfileAccess,
} from "../services/cafeRestaurantService";
import {
  assertCafeMenuSchemaReady,
  CafeMenuSchemaNotReadyError,
  CAFE_MENU_SCHEMA_NOT_READY_CODE,
} from "../services/cafeMenuSchemaReadiness";
import {
  applySpreadsheetImport,
  canManageSpreadsheetMenuImport,
  parsePublicGoogleSheet,
  parseSpreadsheetBuffer,
  previewSpreadsheetImport,
  SpreadsheetMenuImportError,
  spreadsheetMimeForFormat,
} from "../services/spreadsheetMenuImport";

const router: IRouter = Router();
const BASE = "/cafe-restaurant/profiles/:profileId/menu/spreadsheet";
const rawSpreadsheetBody = express.raw({
  type: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv", "application/octet-stream"],
  limit: "5mb",
});

type Schema<T> = {
  safeParse: (
    input: unknown,
  ) => { success: true; data: T } | { success: false; error: { message: string } };
};

function parse<T>(schema: Schema<T>, input: unknown, res: Response): T | null {
  const result = schema.safeParse(input);
  if (!result.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_REQUEST",
      message: result.error.message,
    });
    return null;
  }
  return result.data;
}

async function authorizeManager(profileId: string, user: NonNullable<Express.Request["appUser"]>) {
  const access = await getCafeProfileAccess(profileId, user);
  if (!canManageSpreadsheetMenuImport(access)) {
    throw new CafeForbiddenError("Cafe manager permission is required.");
  }
  await assertCafeMenuSchemaReady();
}

function sendSpreadsheetError(res: Response, error: unknown) {
  if (error instanceof SpreadsheetMenuImportError) {
    res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({ success: false, code: "CAFE_FORBIDDEN", message: error.message });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({ success: false, code: "NOT_FOUND", message: error.message });
    return;
  }
  if (error instanceof CafeMenuSchemaNotReadyError) {
    res.status(503).json({
      success: false,
      code: CAFE_MENU_SCHEMA_NOT_READY_CODE,
      message: error.message,
    });
    return;
  }
  res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message: "The spreadsheet import could not be completed.",
  });
}

router.post(`${BASE}/file/:format`, requireCafeAuth, rawSpreadsheetBody, async (req, res): Promise<void> => {
  const params = parse(ParseCafeMenuSpreadsheetFileParams, req.params, res);
  if (!params) return;
  if (!Buffer.isBuffer(req.body)) {
    res.status(400).json({ success: false, code: "INVALID_FILE", message: "Choose an Excel or CSV file." });
    return;
  }
  try {
    await authorizeManager(params.profileId, req.appUser!);
    const expectedMime = spreadsheetMimeForFormat(params.format);
    const mime = req.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!expectedMime || (mime !== expectedMime && mime !== "application/octet-stream")) {
      res.status(400).json({
        success: false,
        code: "UNSUPPORTED_TYPE",
        message: "Choose a .xlsx or .csv file that matches its file type.",
      });
      return;
    }
    const result = await parseSpreadsheetBuffer(req.body, params.format);
    res.json(ParseCafeMenuSpreadsheetFileResponse.parse(result));
  } catch (error) {
    req.log.error({ err: error, operation: "cafe_spreadsheet_parse" }, "Spreadsheet menu parsing failed");
    sendSpreadsheetError(res, error);
  }
});

router.post(`${BASE}/google`, requireCafeAuth, async (req, res): Promise<void> => {
  const params = parse(ParseCafeMenuGoogleSheetParams, req.params, res);
  const body = parse(ParseCafeMenuGoogleSheetBody, req.body, res);
  if (!params || !body) return;
  try {
    await authorizeManager(params.profileId, req.appUser!);
    const result = await parsePublicGoogleSheet(body.url);
    res.json(ParseCafeMenuGoogleSheetResponse.parse(result));
  } catch (error) {
    req.log.error({ err: error, operation: "cafe_google_sheet_parse" }, "Google Sheets menu parsing failed");
    sendSpreadsheetError(res, error);
  }
});

router.post(`${BASE}/preview`, requireCafeAuth, async (req, res): Promise<void> => {
  const params = parse(PreviewCafeSpreadsheetMenuImportParams, req.params, res);
  const body = parse(PreviewCafeSpreadsheetMenuImportBody, req.body, res);
  if (!params || !body) return;
  try {
    await authorizeManager(params.profileId, req.appUser!);
    const preview = await previewSpreadsheetImport(params.profileId, body.dishes, body.mode);
    res.json(PreviewCafeSpreadsheetMenuImportResponse.parse(preview));
  } catch (error) {
    sendSpreadsheetError(res, error);
  }
});

router.post(`${BASE}/import`, requireCafeAuth, async (req, res): Promise<void> => {
  const params = parse(ApplyCafeSpreadsheetMenuImportParams, req.params, res);
  const body = parse(ApplyCafeSpreadsheetMenuImportBody, req.body, res);
  if (!params || !body) return;
  try {
    await authorizeManager(params.profileId, req.appUser!);
    const summary = await applySpreadsheetImport(
      params.profileId,
      body.dishes,
      body.mode,
      body.fingerprint,
      body.confirmImport,
      body.confirmReplace,
      undefined,
      req.appUser!.id,
    );
    res.json(ApplyCafeSpreadsheetMenuImportResponse.parse({ summary }));
  } catch (error) {
    if (error instanceof SpreadsheetMenuImportError || error instanceof CafeForbiddenError) {
      sendSpreadsheetError(res, error);
      return;
    }
    req.log.error({ err: error, operation: "cafe_spreadsheet_import_apply" }, "Spreadsheet menu import failed");
    sendSpreadsheetError(res, error);
  }
});

export default router;
