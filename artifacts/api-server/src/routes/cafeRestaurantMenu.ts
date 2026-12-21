import { Readable } from "node:stream";
import { Router, type IRouter, type Response } from "express";
import {
  CreateCafeChefSpecialBody,
  CreateCafeChefSpecialParams,
  CreateCafeChefSpecialResponse,
  CreateCafeMenuCategoryBody,
  CreateCafeMenuCategoryParams,
  CreateCafeMenuCategoryResponse,
  CreateCafeMenuItemBody,
  CreateCafeMenuItemParams,
  CreateCafeMenuItemResponse,
  DeleteCafeChefSpecialParams,
  DeleteCafeChefSpecialResponse,
  DeleteCafeMenuCategoryParams,
  DeleteCafeMenuCategoryResponse,
  DeleteCafeMenuItemParams,
  DeleteCafeMenuItemResponse,
  DuplicateCafeMenuItemParams,
  DuplicateCafeMenuItemResponse,
  FinalizeCafeMenuImageUploadBody,
  FinalizeCafeMenuImageUploadParams,
  FinalizeCafeMenuImageUploadResponse,
  GetCafeMenuItemImageParams,
  GetCafeRestaurantMenuParams,
  GetCafeRestaurantMenuResponse,
  GetPublicCafeMenuItemImageParams,
  GetPublicCafeMenuParams,
  GetPublicCafeMenuResponse,
  PublishCafeRestaurantMenuParams,
  PublishCafeRestaurantMenuResponse,
  ReorderCafeMenuBody,
  ReorderCafeMenuParams,
  ReorderCafeMenuResponse,
  RemoveCafeMenuItemImageParams,
  RemoveCafeMenuItemImageResponse,
  RequestCafeMenuImageUploadBody,
  RequestCafeMenuImageUploadParams,
  RequestCafeMenuImageUploadResponse,
  UpdateCafeChefSpecialBody,
  UpdateCafeChefSpecialParams,
  UpdateCafeChefSpecialResponse,
  UpdateCafeMenuCategoryBody,
  UpdateCafeMenuCategoryParams,
  UpdateCafeMenuCategoryResponse,
  UpdateCafeMenuItemBody,
  UpdateCafeMenuItemParams,
  UpdateCafeMenuItemResponse,
  UpdateCafeRestaurantMenuSettingsBody,
  UpdateCafeRestaurantMenuSettingsParams,
  UpdateCafeRestaurantMenuSettingsResponse,
} from "@workspace/api-zod";
import { requireCafeAuth } from "../middlewares/requireAuth";
import {
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeNotFoundError,
} from "../services/cafeRestaurantService";
import {
  CafeMenuImageValidationError,
} from "../services/cafeMenuImageOptimization";
import {
  CafeMenuSchemaNotReadyError,
  CAFE_MENU_SCHEMA_NOT_READY_CODE,
} from "../services/cafeMenuSchemaReadiness";
import { sendPublicImagePayload } from "../services/cafePublicImageDelivery";
import {
  createCafeChefSpecial,
  createCafeMenuCategory,
  createCafeMenuItem,
  deleteCafeChefSpecial,
  deleteCafeMenuCategory,
  deleteCafeMenuItem,
  duplicateCafeMenuItem,
  finalizeCafeMenuImageUpload,
  getCafeMenuItemImage,
  getCafeRestaurantMenu,
  getPublicCafeMenu,
  getPublicCafeMenuItemImage,
  publishCafeRestaurantMenu,
  reorderCafeMenu,
  requestCafeMenuImageUpload,
  removeCafeMenuItemImage,
  updateCafeChefSpecial,
  updateCafeMenuCategory,
  updateCafeMenuItem,
  updateCafeRestaurantMenuSettings,
} from "../services/cafeRestaurantMenuService";

const router: IRouter = Router();

function sendError(res: Response, error: unknown) {
  if (error instanceof CafeMenuSchemaNotReadyError) {
    res.status(503).json({
      success: false,
      code: CAFE_MENU_SCHEMA_NOT_READY_CODE,
      message: error.message,
    });
    return;
  }
  if (
    error instanceof CafeForbiddenError
  ) {
    res.status(403).json({
      success: false,
      code: "CAFE_FORBIDDEN",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeNotFoundError) {
    res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeConflictError) {
    res.status(409).json({
      success: false,
      code: "CAFE_CONFLICT",
      message: error.message,
    });
    return;
  }
  if (
    error instanceof CafeInvalidInputError ||
    error instanceof CafeMenuImageValidationError
  ) {
    res.status(400).json({
      success: false,
      code: "INVALID_INPUT",
      message: error.message,
    });
    return;
  }
  throw error;
}

function parseParams<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { message: string } };
  },
  input: unknown,
  res: Response,
): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_PARAMS",
      message: parsed.error.message,
    });
    return null;
  }
  return parsed.data;
}

function parseBody<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) =>
      | { success: true; data: T }
      | { success: false; error: { message: string } };
  },
  input: unknown,
  res: Response,
): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_BODY",
      message: parsed.error.message,
    });
    return null;
  }
  return parsed.data;
}

async function sendImage(
  res: Response,
  getResponse: () => Promise<globalThis.Response>,
  isPublic = false,
) {
  const response = await getResponse();
  if (!response.ok || !response.body) {
    res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: "Menu image not found.",
    });
    return;
  }
  res.status(200);
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Cache-Control",
    isPublic ? "public, max-age=60, stale-while-revalidate=60" : "private, no-store",
  );
  Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
}

router.get(
  "/cafe-restaurant/profiles/:profileId/menu",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(
      GetCafeRestaurantMenuParams,
      req.params,
      res,
    );
    if (!params) return;
    try {
      res.json(
        GetCafeRestaurantMenuResponse.parse(
          await getCafeRestaurantMenu(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.put(
  "/cafe-restaurant/profiles/:profileId/menu/settings",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(
      UpdateCafeRestaurantMenuSettingsParams,
      req.params,
      res,
    );
    const body = parseBody(
      UpdateCafeRestaurantMenuSettingsBody,
      req.body,
      res,
    );
    if (!params || !body) return;
    try {
      res.json(
        UpdateCafeRestaurantMenuSettingsResponse.parse(
          await updateCafeRestaurantMenuSettings(
            params.profileId,
            body.timeZone,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/categories",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(CreateCafeMenuCategoryParams, req.params, res);
    const body = parseBody(CreateCafeMenuCategoryBody, req.body, res);
    if (!params || !body) return;
    try {
      res.status(201).json(
        CreateCafeMenuCategoryResponse.parse(
          await createCafeMenuCategory(params.profileId, body.name, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/profiles/:profileId/menu/categories/:categoryId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UpdateCafeMenuCategoryParams, req.params, res);
    const body = parseBody(UpdateCafeMenuCategoryBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        UpdateCafeMenuCategoryResponse.parse(
          await updateCafeMenuCategory(
            params.profileId,
            params.categoryId,
            body.name,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.delete(
  "/cafe-restaurant/profiles/:profileId/menu/categories/:categoryId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(DeleteCafeMenuCategoryParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        DeleteCafeMenuCategoryResponse.parse(
          await deleteCafeMenuCategory(
            params.profileId,
            params.categoryId,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.put(
  "/cafe-restaurant/profiles/:profileId/menu/order",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(ReorderCafeMenuParams, req.params, res);
    const body = parseBody(ReorderCafeMenuBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        ReorderCafeMenuResponse.parse(
          await reorderCafeMenu(params.profileId, body, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/items",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(CreateCafeMenuItemParams, req.params, res);
    const body = parseBody(CreateCafeMenuItemBody, req.body, res);
    if (!params || !body) return;
    try {
      res.status(201).json(
        CreateCafeMenuItemResponse.parse(
          await createCafeMenuItem(params.profileId, body, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UpdateCafeMenuItemParams, req.params, res);
    const body = parseBody(UpdateCafeMenuItemBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        UpdateCafeMenuItemResponse.parse(
          await updateCafeMenuItem(
            params.profileId,
            params.itemId,
            body,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.delete(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(DeleteCafeMenuItemParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        DeleteCafeMenuItemResponse.parse(
          await deleteCafeMenuItem(
            params.profileId,
            params.itemId,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId/duplicate",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(DuplicateCafeMenuItemParams, req.params, res);
    if (!params) return;
    try {
      res.status(201).json(
        DuplicateCafeMenuItemResponse.parse(
          await duplicateCafeMenuItem(
            params.profileId,
            params.itemId,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId/image/upload-url",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(RequestCafeMenuImageUploadParams, req.params, res);
    const body = parseBody(RequestCafeMenuImageUploadBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        RequestCafeMenuImageUploadResponse.parse(
          await requestCafeMenuImageUpload(
            params.profileId,
            params.itemId,
            body,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId/image/finalize",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(FinalizeCafeMenuImageUploadParams, req.params, res);
    const body = parseBody(FinalizeCafeMenuImageUploadBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        FinalizeCafeMenuImageUploadResponse.parse(
          await finalizeCafeMenuImageUpload(
            params.profileId,
            params.itemId,
            body.objectPath,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId/image",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(GetCafeMenuItemImageParams, req.params, res);
    if (!params) return;
    try {
      await sendImage(
        res,
        () =>
          getCafeMenuItemImage(
            params.profileId,
            params.itemId,
            req.appUser!,
          ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.delete(
  "/cafe-restaurant/profiles/:profileId/menu/items/:itemId/image",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(RemoveCafeMenuItemImageParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        RemoveCafeMenuItemImageResponse.parse(
          await removeCafeMenuItemImage(
            params.profileId,
            params.itemId,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/chef-specials",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(CreateCafeChefSpecialParams, req.params, res);
    const body = parseBody(CreateCafeChefSpecialBody, req.body, res);
    if (!params || !body) return;
    try {
      res.status(201).json(
        CreateCafeChefSpecialResponse.parse(
          await createCafeChefSpecial(params.profileId, body, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/profiles/:profileId/menu/chef-specials/:specialId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UpdateCafeChefSpecialParams, req.params, res);
    const body = parseBody(UpdateCafeChefSpecialBody, req.body, res);
    if (!params || !body) return;
    try {
      res.json(
        UpdateCafeChefSpecialResponse.parse(
          await updateCafeChefSpecial(
            params.profileId,
            params.specialId,
            body,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.delete(
  "/cafe-restaurant/profiles/:profileId/menu/chef-specials/:specialId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(DeleteCafeChefSpecialParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        DeleteCafeChefSpecialResponse.parse(
          await deleteCafeChefSpecial(
            params.profileId,
            params.specialId,
            req.appUser!,
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/menu/publish",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(PublishCafeRestaurantMenuParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        PublishCafeRestaurantMenuResponse.parse(
          await publishCafeRestaurantMenu(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/menu",
  async (req, res) => {
    const params = parseParams(GetPublicCafeMenuParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        GetPublicCafeMenuResponse.parse(await getPublicCafeMenu(params.slug)),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/menu/items/:itemId/image",
  async (req, res) => {
    const params = parseParams(GetPublicCafeMenuItemImageParams, req.params, res);
    if (!params) return;
    try {
      const payload = await getPublicCafeMenuItemImage(params.slug, params.itemId);
      sendPublicImagePayload(req, res, payload);
    } catch (error) {
      res.setHeader("Cache-Control", "no-store");
      sendError(res, error);
    }
  },
);

export default router;
