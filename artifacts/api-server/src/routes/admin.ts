import { Router, type IRouter } from "express";
import {
  CreateAdminAgencyBody,
  CreateAdminAgencyInvitationBody,
  CreateAdminAgencyInvitationParams,
  CreateAdminAgencyInvitationResponse,
  CreateAdminAgencyResponse,
  CheckAdminSharedReviewImportParams,
  CheckAdminSharedReviewImportResponse,
  GetAdminProductAnalyticsQueryParams,
  GetAdminProductAnalyticsResponse,
  ListAdminSharedReviewImportsResponse,
  ListAdminDeactivationRequestsResponse,
  GetAdminOverviewResponse,
  GetAdminPortalResponse,
  GetAdminProductOfferSettingsResponse,
  GetPublicAgencyInvitationParams,
  GetPublicAgencyInvitationResponse,
  RevokeAdminAgencyInvitationParams,
  RevokeAdminAgencyInvitationResponse,
  UpdateAdminAgencyBody,
  UpdateAdminAgencyParams,
  UpdateAdminAgencyResponse,
  UpdateAdminProductOfferSettingsBody,
  UpdateAdminProductOfferSettingsResponse,
  UpdateAdminBusinessUsagePricingBody,
  UpdateAdminBusinessUsagePricingParams,
  UpdateAdminBusinessUsagePricingResponse,
  ReviewAdminDeactivationRequestBody,
  ReviewAdminDeactivationRequestParams,
  ReviewAdminDeactivationRequestResponse,
  ResetAdminPlatformDataBody,
  ResetAdminPlatformDataResponse,
} from "@workspace/api-zod";
import { requireAuth, requireRole } from "../middlewares/requireAuth";
import { publicOrigin } from "../lib/publicOrigin";
import {
  AdminAgencyNotFoundError,
  AdminBusinessNotFoundError,
  AdminInvitationNotFoundError,
  AdminDeactivationRequestAlreadyReviewedError,
  AdminDeactivationRequestNotFoundError,
  AdminOwnerAlreadyExistsError,
  createAgency,
  createAgencyInvitation,
  getAdminOverview,
  getAdminProductAnalytics,
  getAdminPortal,
  listAdminSharedReviewImports,
  getPublicAgencyInvitation,
  listAdminDeactivationRequests,
  reviewAdminDeactivationRequest,
  resetPlatformTenantData,
  revokeAgencyInvitation,
  updateAgency,
  updateAdminBusinessUsagePricing,
} from "../services/adminService";
import {
  getProductOfferSettings,
  updateProductOfferSettings,
} from "../services/productOfferSettingsService";
import { recoverUncertainSharedReviewImport } from "../services/reviewManagementService";

const router: IRouter = Router();

router.get(
  "/admin/overview",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (_req, res) => {
    const overview = await getAdminOverview();
    const data = GetAdminOverviewResponse.parse(overview);
    res.json(data);
  },
);

router.delete(
  "/admin/platform-data",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const parsed = ResetAdminPlatformDataBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_CONFIRMATION",
        message: 'Type "DELETE ALL AGENCIES" to confirm the reset.',
      });
      return;
    }

    const result = await resetPlatformTenantData();
    res.json(ResetAdminPlatformDataResponse.parse(result));
  },
);

router.get(
  "/admin/portal",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (_req, res) => {
    const data = GetAdminPortalResponse.parse(await getAdminPortal());
    res.json(data);
  },
);

router.get(
  "/admin/product-offer-settings",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (_req, res): Promise<void> => {
    res.setHeader("Cache-Control", "no-store");
    res.json(GetAdminProductOfferSettingsResponse.parse(await getProductOfferSettings()));
  },
);

router.patch(
  "/admin/product-offer-settings",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res): Promise<void> => {
    if (req.body?.flashSaleEndsAt !== null &&
      (typeof req.body?.flashSaleEndsAt !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T/.test(req.body.flashSaleEndsAt))) {
      res.status(400).json({ success: false, code: "INVALID_REQUEST", message: "Provide an ISO date and time or null." });
      return;
    }
    const parsed = UpdateAdminProductOfferSettingsBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: parsed.error.message,
      });
      return;
    }
    const result = await updateProductOfferSettings(parsed.data.flashSaleEndsAt);
    res.setHeader("Cache-Control", "no-store");
    res.json(UpdateAdminProductOfferSettingsResponse.parse(result));
  },
);

router.get(
  "/admin/product-analytics",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res): Promise<void> => {
    const parsed = GetAdminProductAnalyticsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_QUERY",
        message: parsed.error.message,
      });
      return;
    }

    try {
      const result = await getAdminProductAnalytics(parsed.data.businessId);
      res.json(GetAdminProductAnalyticsResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminBusinessNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.patch(
  "/admin/businesses/:businessId/usage-pricing",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res): Promise<void> => {
    const params = UpdateAdminBusinessUsagePricingParams.safeParse(req.params);
    const body = UpdateAdminBusinessUsagePricingBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: params.success
          ? body.error?.message ?? "Invalid pricing details."
          : params.error.message,
      });
      return;
    }
    try {
      const result = await updateAdminBusinessUsagePricing({
        businessId: params.data.businessId,
        ...body.data,
      });
      res.json(UpdateAdminBusinessUsagePricingResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminBusinessNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.get(
  "/admin/shared-review-imports",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (_req, res): Promise<void> => {
    const data = await listAdminSharedReviewImports();
    res.json(ListAdminSharedReviewImportsResponse.parse(data));
  },
);

router.post(
  "/admin/shared-review-imports/:id/check",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res): Promise<void> => {
    const params = CheckAdminSharedReviewImportParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: params.error.message,
      });
      return;
    }

    try {
      const result = await recoverUncertainSharedReviewImport(
        params.data.id,
      );
      res.json(CheckAdminSharedReviewImportResponse.parse(result));
    } catch (error) {
      req.log.error(
        { err: error, reservationId: params.data.id },
        "Could not verify an uncertain shared review import",
      );
      res.status(502).json({
        success: false,
        code: "PROVIDER_EVIDENCE_UNAVAILABLE",
        message:
          "Could not verify the provider attempt. Its capacity remains reserved; try again later.",
      });
    }
  },
);

router.get(
  "/admin/deactivation-requests",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (_req, res) => {
    const data = ListAdminDeactivationRequestsResponse.parse(
      await listAdminDeactivationRequests(),
    );
    res.json(data);
  },
);

router.patch(
  "/admin/deactivation-requests/:id",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const params = ReviewAdminDeactivationRequestParams.safeParse(req.params);
    const parsed = ReviewAdminDeactivationRequestBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: params.error.message,
      });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: parsed.error.message,
      });
      return;
    }
    try {
      const result = await reviewAdminDeactivationRequest(
        params.data.id,
        req.appUser!.id,
        parsed.data.status,
        parsed.data.reviewerNote,
      );
      res.json(ReviewAdminDeactivationRequestResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminDeactivationRequestNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      if (error instanceof AdminDeactivationRequestAlreadyReviewedError) {
        res.status(409).json({
          success: false,
          code: "ALREADY_REVIEWED",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/admin/agencies",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const parsed = CreateAdminAgencyBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_BODY",
        message: parsed.error.message,
      });
      return;
    }
    try {
      const result = await createAgency({
        ...parsed.data,
        createdByUserId: req.appUser!.id,
        publicOrigin: publicOrigin(req),
      });
      res.status(201).json(CreateAdminAgencyResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminOwnerAlreadyExistsError) {
        res.status(409).json({
          success: false,
          code: "OWNER_ALREADY_EXISTS",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.patch(
  "/admin/agencies/:id",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const params = UpdateAdminAgencyParams.safeParse(req.params);
    const parsed = UpdateAdminAgencyBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: params.error.message,
      });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: parsed.error.message,
      });
      return;
    }
    try {
      const result = await updateAgency(params.data.id, parsed.data);
      res.json(UpdateAdminAgencyResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminAgencyNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.post(
  "/admin/agencies/:id/invitations",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const params = CreateAdminAgencyInvitationParams.safeParse(req.params);
    const parsed = CreateAdminAgencyInvitationBody.safeParse(req.body);
    if (!params.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: params.error.message,
      });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_REQUEST",
        message: parsed.error.message,
      });
      return;
    }
    try {
      const result = await createAgencyInvitation(
        params.data.id,
        req.appUser!.id,
        parsed.data.email,
        parsed.data.expiresInDays,
        publicOrigin(req),
      );
      res.status(201).json(CreateAdminAgencyInvitationResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminAgencyNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.delete(
  "/admin/invitations/:id",
  requireAuth,
  requireRole("SUPER_ADMIN"),
  async (req, res) => {
    const params = RevokeAdminAgencyInvitationParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({
        success: false,
        code: "INVALID_PARAMS",
        message: params.error.message,
      });
      return;
    }
    try {
      const result = await revokeAgencyInvitation(params.data.id);
      res.json(RevokeAdminAgencyInvitationResponse.parse(result));
    } catch (error) {
      if (error instanceof AdminInvitationNotFoundError) {
        res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: error.message,
        });
        return;
      }
      throw error;
    }
  },
);

router.get(
  "/public/agency-invitations/:token",
  async (req, res) => {
    const params = GetPublicAgencyInvitationParams.safeParse(req.params);
    if (!params.success) {
      res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Invitation not found",
      });
      return;
    }
    const invitation = await getPublicAgencyInvitation(params.data.token);
    if (!invitation) {
      res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "Invitation not found or expired",
      });
      return;
    }
    res.json(GetPublicAgencyInvitationResponse.parse(invitation));
  },
);

export default router;
