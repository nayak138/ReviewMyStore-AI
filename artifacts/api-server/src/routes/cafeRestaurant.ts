import { Router, type IRouter, type Response } from "express";
import { Readable } from "node:stream";
import {
  AcceptCafeRestaurantInvitationBody,
  AcceptCafeRestaurantInvitationResponse,
  CreateCafeRestaurantInvitationBody,
  CreateCafeRestaurantInvitationParams,
  CreateCafeRestaurantInvitationResponse,
  CreateCafeRestaurantProfileBody,
  CreateCafeRestaurantProfileResponse,
  GetCafeRestaurantQrResponse,
  FinalizeCafeRestaurantAssetUploadBody,
  FinalizeCafeRestaurantAssetUploadParams,
  FinalizeCafeRestaurantAssetUploadResponse,
  GetCafeRestaurantProfileParams,
  GetCafeRestaurantProfileResponse,
  GetPublicCafeRestaurantInvitationParams,
  GetPublicCafeRestaurantInvitationResponse,
  GetPublicCafeRestaurantParams,
  GetPublicCafeRestaurantResponse,
  ListCafeRestaurantProfilesResponse,
  ListCafeRestaurantTeamParams,
  ListCafeRestaurantTeamResponse,
  PublishCafeRestaurantProfileParams,
  PublishCafeRestaurantProfileResponse,
  RemoveCafeRestaurantMemberParams,
  RemoveCafeRestaurantMemberResponse,
  RequestCafeRestaurantAssetUploadBody,
  RequestCafeRestaurantAssetUploadParams,
  RequestCafeRestaurantAssetUploadResponse,
  ResendCafeRestaurantInvitationParams,
  ResendCafeRestaurantInvitationResponse,
  RevokeCafeRestaurantInvitationParams,
  RevokeCafeRestaurantInvitationResponse,
  UnpublishCafeRestaurantProfileParams,
  UnpublishCafeRestaurantProfileResponse,
  UpdateCafeRestaurantAvailabilityBody,
  UpdateCafeRestaurantAvailabilityParams,
  UpdateCafeRestaurantAvailabilityResponse,
  UpdateCafeRestaurantInvitationBody,
  UpdateCafeRestaurantInvitationParams,
  UpdateCafeRestaurantInvitationResponse,
  UpdateCafeRestaurantMemberBody,
  UpdateCafeRestaurantMemberParams,
  UpdateCafeRestaurantMemberResponse,
  UpdateCafeRestaurantProfileBody,
  UpdateCafeRestaurantProfileParams,
  UpdateCafeRestaurantProfileResponse,
} from "@workspace/api-zod";
import {
  requireCafeAuth,
  requireRole,
} from "../middlewares/requireAuth";
import { publicOrigin } from "../lib/publicOrigin";
import {
  clientAcceptsWebp,
  parseHeroRequestedWidth,
  sendPublicImagePayload,
} from "../services/cafePublicImageDelivery";
import {
  acceptCafeRestaurantInvitation,
  CafeConflictError,
  CafeForbiddenError,
  CafeInvalidInputError,
  CafeInvitationEmailMismatchError,
  CafeNotFoundError,
  createCafeRestaurantInvitation,
  createCafeRestaurantProfile,
  finalizeCafeAssetUpload,
  getCafeProfileAsset,
  deleteCafeRestaurantProfile,
  getCafeProfileAccess,
  getCafeRestaurantProfile,
  getPublicCafeAsset,
  getPublicCafeRestaurant,
  getPublicCafeRestaurantInvitation,
  listCafeRestaurantProfiles,
  listCafeRestaurantTeam,
  publishCafeRestaurantProfile,
  removeCafeRestaurantMember,
  requestCafeAssetUpload,
  resendCafeRestaurantInvitation,
  revokeCafeRestaurantInvitation,
  unpublishCafeRestaurantProfile,
  updateCafeRestaurantAvailability,
  updateCafeRestaurantInvitation,
  updateCafeRestaurantMember,
  updateCafeRestaurantProfile,
} from "../services/cafeRestaurantService";
import { ensureCafeQrLink, redirectPathForCode } from "../services/redirectService";
import { generateQrAsset, type QrFormat } from "../services/qrService";
import { getConfiguredPublicAppOrigin } from "../lib/publicAppOrigin";
import {
  CafeRestaurantSchemaNotReadyError,
  CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE,
} from "../services/cafeRestaurantSchemaReadiness";

const router: IRouter = Router();

function sendError(res: Response, error: unknown) {
  if (error instanceof CafeRestaurantSchemaNotReadyError) {
    res.status(503).json({
      success: false,
      code: CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE,
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeForbiddenError) {
    res.status(403).json({
      success: false,
      code: "CAFE_FORBIDDEN",
      message: error.message,
    });
    return;
  }
  if (error instanceof CafeInvitationEmailMismatchError) {
    res.status(403).json({
      success: false,
      code: "INVITED_EMAIL_REQUIRED",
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
  if (error instanceof CafeInvalidInputError) {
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
  params: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: { message: string } } },
  reqParams: unknown,
  res: Response,
): T | null {
  const parsed = params.safeParse(reqParams);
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

async function sendImage(
  res: Response,
  getResponse: () => Promise<globalThis.Response>,
) {
  const response = await getResponse();
  if (!response.ok || !response.body) {
    res.status(404).json({
      success: false,
      code: "NOT_FOUND",
      message: "Cafe image not found.",
    });
    return;
  }
  res.status(200);
  res.setHeader(
    "Content-Type",
    response.headers.get("Content-Type") ?? "application/octet-stream",
  );
  res.setHeader("Content-Disposition", "inline");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  Readable.fromWeb(response.body as import("node:stream/web").ReadableStream).pipe(res);
}

router.get(
  "/cafe-restaurant/profiles",
  requireCafeAuth,
  async (req, res) => {
    try {
      res.json(
        ListCafeRestaurantProfilesResponse.parse(
          await listCafeRestaurantProfiles(req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const parsed = CreateCafeRestaurantProfileBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res
        .status(201)
        .json(
          CreateCafeRestaurantProfileResponse.parse(
            await createCafeRestaurantProfile(parsed.data, req.appUser!),
          ),
        );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(GetCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        GetCafeRestaurantProfileResponse.parse(
          await getCafeRestaurantProfile(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/profiles/:profileId",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UpdateCafeRestaurantProfileParams, req.params, res);
    const parsed = UpdateCafeRestaurantProfileBody.safeParse(req.body);
    if (!params || !parsed.success) {
      if (parsed.success) return;
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        UpdateCafeRestaurantProfileResponse.parse(
          await updateCafeRestaurantProfile(
            params.profileId,
            parsed.data,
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
  "/cafe-restaurant/profiles/:profileId/qr",
  requireCafeAuth,
  async (req, res): Promise<void> => {
    const params = parseParams(GetCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      const access = await getCafeRestaurantProfile(params.profileId, req.appUser!);
      const link = await ensureCafeQrLink(params.profileId);
      res.json(GetCafeRestaurantQrResponse.parse({
        profileId: access.id,
        code: link.code,
        redirectPath: redirectPathForCode(link.code),
        guestPath: `/cafe/${access.slug}`,
        displayName: access.displayName,
        slug: access.slug,
      }));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId/qr/download/:format",
  requireCafeAuth,
  async (req, res): Promise<void> => {
    const params = parseParams(GetCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    const formatParam = Array.isArray(req.params.format)
      ? req.params.format[0]
      : req.params.format;
    if (formatParam !== "png" && formatParam !== "svg" && formatParam !== "pdf") {
      res.status(400).json({
        success: false,
        code: "INVALID_FORMAT",
        message: "format must be one of: png, svg, pdf",
      });
      return;
    }
    try {
      const access = await getCafeProfileAccess(params.profileId, req.appUser!);
      if (!access.isOwner && access.permission !== "MANAGE") {
        throw new CafeForbiddenError("Cafe manager permission is required.");
      }
      const link = await ensureCafeQrLink(params.profileId);
      const publicOrigin = getConfiguredPublicAppOrigin();
      if (!publicOrigin) {
        res.status(503).json({
          success: false,
          code: "PUBLIC_APP_ORIGIN_NOT_CONFIGURED",
          message: "QR downloads are unavailable until the public app origin is configured.",
        });
        return;
      }
      const asset = await generateQrAsset(formatParam as QrFormat, {
        url: `${publicOrigin}${redirectPathForCode(link.code)}`,
        businessName: access.profile.displayName,
        campaignName: "Cafe guest entry",
      });
      res.setHeader("Content-Type", asset.contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="cafe-${access.profile.slug}-guest-qr.${asset.extension}"`,
      );
      res.send(asset.body);
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId/qr/preview",
  requireCafeAuth,
  async (req, res): Promise<void> => {
    const params = parseParams(GetCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      const access = await getCafeProfileAccess(params.profileId, req.appUser!);
      const link = await ensureCafeQrLink(params.profileId);
      const publicOrigin = getConfiguredPublicAppOrigin();
      if (!publicOrigin) {
        res.status(503).json({
          success: false,
          code: "PUBLIC_APP_ORIGIN_NOT_CONFIGURED",
          message: "QR previews are unavailable until the public app origin is configured.",
        });
        return;
      }
      const asset = await generateQrAsset("svg", {
        url: `${publicOrigin}${redirectPathForCode(link.code)}`,
        businessName: access.profile.displayName,
        campaignName: "Cafe guest entry",
      });
      res.setHeader("Content-Type", asset.contentType);
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(asset.body);
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.delete(
  "/cafe-restaurant/profiles/:profileId",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res): Promise<void> => {
    const params = parseParams(GetCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      await deleteCafeRestaurantProfile(params.profileId, req.appUser!);
      res.status(204).end();
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/publish",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(PublishCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        PublishCafeRestaurantProfileResponse.parse(
          await publishCafeRestaurantProfile(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/unpublish",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UnpublishCafeRestaurantProfileParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        UnpublishCafeRestaurantProfileResponse.parse(
          await unpublishCafeRestaurantProfile(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/profiles/:profileId/availability",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(UpdateCafeRestaurantAvailabilityParams, req.params, res);
    const parsed = UpdateCafeRestaurantAvailabilityBody.safeParse(req.body);
    if (!params || !parsed.success) {
      if (parsed.success) return;
      res.status(400).json({
        success: false,
        code: "INVALID_INPUT",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(UpdateCafeRestaurantAvailabilityResponse.parse(
        await updateCafeRestaurantAvailability(
          params.profileId,
          parsed.data.enabled,
          req.appUser!,
        ),
      ));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId/team",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(ListCafeRestaurantTeamParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        ListCafeRestaurantTeamResponse.parse(
          await listCafeRestaurantTeam(params.profileId, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/invitations",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(CreateCafeRestaurantInvitationParams, req.params, res);
    const parsed = CreateCafeRestaurantInvitationBody.safeParse(req.body);
    if (!params) return;
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res
        .status(201)
        .json(
          CreateCafeRestaurantInvitationResponse.parse(
            await createCafeRestaurantInvitation({
              profileId: params.profileId,
              owner: req.appUser!,
              body: parsed.data,
              publicOrigin: publicOrigin(req),
            }),
          ),
        );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/invitations/:id",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(UpdateCafeRestaurantInvitationParams, req.params, res);
    const parsed = UpdateCafeRestaurantInvitationBody.safeParse(req.body);
    if (!params) return;
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        UpdateCafeRestaurantInvitationResponse.parse(
          await updateCafeRestaurantInvitation(
            params.id,
            parsed.data.permission,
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
  "/cafe-restaurant/invitations/:id",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(RevokeCafeRestaurantInvitationParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        RevokeCafeRestaurantInvitationResponse.parse(
          await revokeCafeRestaurantInvitation(params.id, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/invitations/:id/resend",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(ResendCafeRestaurantInvitationParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        ResendCafeRestaurantInvitationResponse.parse(
          await resendCafeRestaurantInvitation(
            params.id,
            req.appUser!,
            publicOrigin(req),
          ),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.patch(
  "/cafe-restaurant/members/:id",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(UpdateCafeRestaurantMemberParams, req.params, res);
    const parsed = UpdateCafeRestaurantMemberBody.safeParse(req.body);
    if (!params) return;
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        UpdateCafeRestaurantMemberResponse.parse(
          await updateCafeRestaurantMember(
            params.id,
            parsed.data.permission,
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
  "/cafe-restaurant/members/:id",
  requireCafeAuth,
  requireRole("OWNER"),
  async (req, res) => {
    const params = parseParams(RemoveCafeRestaurantMemberParams, req.params, res);
    if (!params) return;
    try {
      res.json(
        RemoveCafeRestaurantMemberResponse.parse(
          await removeCafeRestaurantMember(params.id, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-team/accept",
  requireCafeAuth,
  async (req, res) => {
    const parsed = AcceptCafeRestaurantInvitationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        AcceptCafeRestaurantInvitationResponse.parse(
          await acceptCafeRestaurantInvitation(parsed.data.token, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafe-team-invitations/:token",
  async (req, res) => {
    const params = parseParams(
      GetPublicCafeRestaurantInvitationParams,
      req.params,
      res,
    );
    if (!params) return;
    try {
      const result = await getPublicCafeRestaurantInvitation(params.token);
      if (!result) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: "Cafe invitation not found or expired.",
        });
        return;
      }
      res.json(GetPublicCafeRestaurantInvitationResponse.parse(result));
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/assets/upload-url",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(RequestCafeRestaurantAssetUploadParams, req.params, res);
    const parsed = RequestCafeRestaurantAssetUploadBody.safeParse(req.body);
    if (!params) return;
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        RequestCafeRestaurantAssetUploadResponse.parse(
          await requestCafeAssetUpload(params.profileId, parsed.data, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.post(
  "/cafe-restaurant/profiles/:profileId/assets/finalize",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(FinalizeCafeRestaurantAssetUploadParams, req.params, res);
    const parsed = FinalizeCafeRestaurantAssetUploadBody.safeParse(req.body);
    if (!params) return;
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      res.json(
        FinalizeCafeRestaurantAssetUploadResponse.parse(
          await finalizeCafeAssetUpload(params.profileId, parsed.data, req.appUser!),
        ),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/cafe-restaurant/profiles/:profileId/assets/:assetType",
  requireCafeAuth,
  async (req, res) => {
    const params = parseParams(
      GetCafeRestaurantProfileParams,
      { profileId: req.params.profileId },
      res,
    );
    if (!params) return;
    const assetType = req.params.assetType;
    if (assetType !== "logo" && assetType !== "cover") {
      res.status(404).json({ success: false, code: "NOT_FOUND" });
      return;
    }
    try {
      await sendImage(res, () =>
        getCafeProfileAsset(params.profileId, assetType, req.appUser!),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug",
  async (req, res) => {
    const params = parseParams(GetPublicCafeRestaurantParams, req.params, res);
    if (!params) return;
    try {
      const cafe = await getPublicCafeRestaurant(params.slug);
      res.json(
        GetPublicCafeRestaurantResponse.parse(cafe),
      );
    } catch (error) {
      sendError(res, error);
    }
  },
);

router.get(
  "/public/cafes/:slug/assets/:assetType",
  async (req, res) => {
    const params = parseParams(GetPublicCafeRestaurantParams, req.params, res);
    if (!params) return;
    const assetType = req.params.assetType;
    if (assetType !== "logo" && assetType !== "cover") {
      res.status(404).json({ success: false, code: "NOT_FOUND" });
      return;
    }
    try {
      const payload = await getPublicCafeAsset(params.slug, assetType, {
        acceptsWebp: clientAcceptsWebp(req),
        requestedWidth: parseHeroRequestedWidth(req),
      });
      sendPublicImagePayload(req, res, payload);
    } catch (error) {
      res.setHeader("Cache-Control", "no-store");
      sendError(res, error);
    }
  },
);

export default router;
