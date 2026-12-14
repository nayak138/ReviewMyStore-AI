import { Router, type IRouter, type Response } from "express";
import {
  ApplyCafeMenuImportBody,
  ApplyCafeMenuImportParams,
  ApplyCafeMenuImportResponse,
  BulkUpdateCafeMenuImportItemsBody,
  BulkUpdateCafeMenuImportItemsParams,
  BulkUpdateCafeMenuImportItemsResponse,
  CancelCafeMenuImportJobParams,
  CancelCafeMenuImportJobResponse,
  ConfirmClearCafeMenuImportItemsParams,
  ConfirmClearCafeMenuImportItemsResponse,
  ContinueCafeMenuImportWithReadPagesParams,
  ContinueCafeMenuImportWithReadPagesResponse,
  CreateCafeMenuImportJobBody,
  CreateCafeMenuImportJobParams,
  CreateCafeMenuImportJobResponse,
  GetCafeMenuImportJobParams,
  GetCafeMenuImportJobResponse,
  GetCafeMenuImportOverviewParams,
  GetCafeMenuImportOverviewResponse,
  GetCafeMenuImportReviewParams,
  GetCafeMenuImportReviewResponse,
  GetCafeMenuImportSourcePageParams,
  PreviewCafeMenuImportBody,
  PreviewCafeMenuImportParams,
  PreviewCafeMenuImportResponse,
  RefreshCafeMenuImportUploadUrlsParams,
  RefreshCafeMenuImportUploadUrlsResponse,
  RetryFailedCafeMenuImportPagesParams,
  RetryFailedCafeMenuImportPagesResponse,
  StartCafeMenuImportJobParams,
  StartCafeMenuImportJobResponse,
  UpdateCafeMenuImportCategoryBody,
  UpdateCafeMenuImportCategoryParams,
  UpdateCafeMenuImportCategoryResponse,
  UpdateCafeMenuImportItemBody,
  UpdateCafeMenuImportItemParams,
  UpdateCafeMenuImportItemResponse,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";
import { requireCafeAuth } from "../middlewares/requireAuth";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
} from "../services/cafeRestaurantService";
import {
  CafeMenuSchemaNotReadyError,
  CAFE_MENU_SCHEMA_NOT_READY_CODE,
} from "../services/cafeMenuSchemaReadiness";
import { requireMenuImportManager } from "../services/menuImport/access";
import { MenuImportError } from "../services/menuImport/errors";
import { commitImport, previewImport } from "../services/menuImport/importService";
import {
  cancelImportJob,
  continueWithReadPages,
  createImportJob,
  getImportOverview,
  getJobDetail,
  refreshUploadUrls,
  retryFailedPages,
  startImportJob,
} from "../services/menuImport/jobService";
import { MenuImportUnavailableError } from "../services/menuImport/readiness";
import {
  bulkSetReviewStatus,
  getReview,
  getSourcePageImage,
  setReviewStatusForClearItems,
  updateStagedCategory,
  updateStagedItem,
} from "../services/menuImport/reviewService";

const router: IRouter = Router();

function sendError(res: Response, error: unknown) {
  if (error instanceof MenuImportError) {
    res.status(error.status).json({
      success: false,
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }
  if (error instanceof MenuImportUnavailableError) {
    res.status(503).json({ success: false, code: error.code, message: error.message });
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
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({ success: false, code: "CAFE_FORBIDDEN", message: error.message });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({ success: false, code: "NOT_FOUND", message: error.message });
    return;
  }
  if (error instanceof CafeConflictError) {
    res.status(409).json({ success: false, code: "CAFE_CONFLICT", message: error.message });
    return;
  }
  if (error instanceof CafeInvalidInputError) {
    res.status(400).json({ success: false, code: "INVALID_INPUT", message: error.message });
    return;
  }
  logger.error({ err: error, operation: "menu_import_route" }, "Menu import request failed");
  res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message: "Something went wrong with the import. Please try again.",
  });
}

type Schema<T> = {
  safeParse: (
    input: unknown,
  ) => { success: true; data: T } | { success: false; error: { message: string } };
};

function parse<T>(schema: Schema<T>, input: unknown, res: Response, code: string): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({ success: false, code, message: parsed.error.message });
    return null;
  }
  return parsed.data;
}
const parseParams = <T>(schema: Schema<T>, input: unknown, res: Response) =>
  parse(schema, input, res, "INVALID_PARAMS");
const parseBody = <T>(schema: Schema<T>, input: unknown, res: Response) =>
  parse(schema, input, res, "INVALID_BODY");

const BASE = "/cafe-restaurant/profiles/:profileId/menu-import";

router.get(`${BASE}`, requireCafeAuth, async (req, res) => {
  const params = parseParams(GetCafeMenuImportOverviewParams, req.params, res);
  if (!params) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(GetCafeMenuImportOverviewResponse.parse(await getImportOverview(params.profileId)));
  } catch (error) {
    sendError(res, error);
  }
});

router.post(`${BASE}/jobs`, requireCafeAuth, async (req, res) => {
  const params = parseParams(CreateCafeMenuImportJobParams, req.params, res);
  const body = parseBody(CreateCafeMenuImportJobBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    const result = await createImportJob(params.profileId, req.appUser!.id, body.files);
    res.status(201).json(CreateCafeMenuImportJobResponse.parse(result));
  } catch (error) {
    sendError(res, error);
  }
});

type JobParams = { profileId: string; jobId: string };

function jobRoute<P extends JobParams>(
  method: "get" | "post",
  path: string,
  paramsSchema: Schema<P>,
  responseSchema: { parse: (v: unknown) => unknown },
  handler: (params: P, userId: string) => Promise<unknown>,
) {
  router[method](`${BASE}/jobs/:jobId${path}`, requireCafeAuth, async (req, res) => {
    const params = parseParams(paramsSchema, req.params, res);
    if (!params) return;
    try {
      await requireMenuImportManager(params.profileId, req.appUser!);
      res.json(responseSchema.parse(await handler(params, req.appUser!.id)));
    } catch (error) {
      sendError(res, error);
    }
  });
}

jobRoute("get", "", GetCafeMenuImportJobParams, GetCafeMenuImportJobResponse, (p) =>
  getJobDetail(p.profileId, p.jobId),
);
jobRoute("post", "/upload-urls", RefreshCafeMenuImportUploadUrlsParams, RefreshCafeMenuImportUploadUrlsResponse, (p) =>
  refreshUploadUrls(p.profileId, p.jobId),
);
jobRoute("post", "/start", StartCafeMenuImportJobParams, StartCafeMenuImportJobResponse, (p) =>
  startImportJob(p.profileId, p.jobId),
);
jobRoute("post", "/cancel", CancelCafeMenuImportJobParams, CancelCafeMenuImportJobResponse, (p) =>
  cancelImportJob(p.profileId, p.jobId),
);
jobRoute("post", "/retry-failed", RetryFailedCafeMenuImportPagesParams, RetryFailedCafeMenuImportPagesResponse, (p) =>
  retryFailedPages(p.profileId, p.jobId),
);
jobRoute("post", "/continue", ContinueCafeMenuImportWithReadPagesParams, ContinueCafeMenuImportWithReadPagesResponse, (p) =>
  continueWithReadPages(p.profileId, p.jobId),
);
jobRoute("get", "/review", GetCafeMenuImportReviewParams, GetCafeMenuImportReviewResponse, (p) =>
  getReview(p.profileId, p.jobId),
);
jobRoute("post", "/confirm-clear", ConfirmClearCafeMenuImportItemsParams, ConfirmClearCafeMenuImportItemsResponse, (p) =>
  setReviewStatusForClearItems(p.profileId, p.jobId, "CONFIRMED"),
);

router.patch(`${BASE}/jobs/:jobId/items/:itemId`, requireCafeAuth, async (req, res) => {
  const params = parseParams(UpdateCafeMenuImportItemParams, req.params, res);
  const body = parseBody(UpdateCafeMenuImportItemBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(
      UpdateCafeMenuImportItemResponse.parse(
        await updateStagedItem(params.profileId, params.jobId, params.itemId, body),
      ),
    );
  } catch (error) {
    sendError(res, error);
  }
});

router.post(`${BASE}/jobs/:jobId/items/bulk`, requireCafeAuth, async (req, res) => {
  const params = parseParams(BulkUpdateCafeMenuImportItemsParams, req.params, res);
  const body = parseBody(BulkUpdateCafeMenuImportItemsBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(
      BulkUpdateCafeMenuImportItemsResponse.parse(
        await bulkSetReviewStatus(params.profileId, params.jobId, body.itemIds, body.reviewStatus),
      ),
    );
  } catch (error) {
    sendError(res, error);
  }
});

// Private source page for the review viewer. Access is checked on every request
// (manager of this restaurant only); the response is never cached or shared.
router.get(`${BASE}/jobs/:jobId/source-pages/:pageNumber`, requireCafeAuth, async (req, res) => {
  const params = parseParams(GetCafeMenuImportSourcePageParams, req.params, res);
  if (!params) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    const image = await getSourcePageImage(params.profileId, params.jobId, params.pageNumber);
    res
      .status(200)
      .set({
        "Content-Type": "image/jpeg",
        "Content-Length": String(image.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      })
      .end(image);
  } catch (error) {
    sendError(res, error);
  }
});

router.patch(`${BASE}/jobs/:jobId/categories/:categoryId`, requireCafeAuth, async (req, res) => {
  const params = parseParams(UpdateCafeMenuImportCategoryParams, req.params, res);
  const body = parseBody(UpdateCafeMenuImportCategoryBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(
      UpdateCafeMenuImportCategoryResponse.parse(
        await updateStagedCategory(params.profileId, params.jobId, params.categoryId, body),
      ),
    );
  } catch (error) {
    sendError(res, error);
  }
});

router.post(`${BASE}/jobs/:jobId/preview`, requireCafeAuth, async (req, res) => {
  const params = parseParams(PreviewCafeMenuImportParams, req.params, res);
  const body = parseBody(PreviewCafeMenuImportBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(
      PreviewCafeMenuImportResponse.parse(
        await previewImport(params.profileId, params.jobId, body.mode),
      ),
    );
  } catch (error) {
    sendError(res, error);
  }
});

router.post(`${BASE}/jobs/:jobId/import`, requireCafeAuth, async (req, res) => {
  const params = parseParams(ApplyCafeMenuImportParams, req.params, res);
  const body = parseBody(ApplyCafeMenuImportBody, req.body, res);
  if (!params || !body) return;
  try {
    await requireMenuImportManager(params.profileId, req.appUser!);
    res.json(
      ApplyCafeMenuImportResponse.parse(
        await commitImport(params.profileId, params.jobId, {
          mode: body.mode,
          idempotencyKey: body.idempotencyKey,
          fingerprint: body.fingerprint,
          confirmReplace: body.confirmReplace === true,
        }),
      ),
    );
  } catch (error) {
    sendError(res, error);
  }
});

export default router;
