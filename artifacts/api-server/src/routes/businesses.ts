import { Router, type IRouter, type Request, type Response } from "express";
import {
  CreateBusinessBody,
  CreateBusinessResponse,
  UpdateBusinessBody,
  UpdateBusinessResponse,
  SetBusinessStatusBody,
  SetBusinessStatusResponse,
  GetBusinessResponse,
  GetBusinessAnalyticsQueryParams,
  GetBusinessAnalyticsResponse,
  ArchiveBusinessResponse,
  RestoreBusinessResponse,
  ListBusinessesResponse,
  GetDashboardSummaryResponse,
} from "@workspace/api-zod";
// Every authenticated route in this router is organization-scoped.
import { requireTenantAuth as requireAuth } from "../middlewares/requireAuth";
import {
  BusinessNotFoundError,
  DuplicateBusinessPlaceError,
  InvalidBusinessRenewalDateError,
  InvalidBusinessRenewalReminderDaysError,
  archiveBusiness,
  createBusiness,
  generateUniqueBusinessSlug,
  getBusiness,
  restoreBusiness,
  setBusinessStatus,
  softDeleteBusiness,
  updateBusiness,
  withDerivedBusinessSubscriptionStatus,
} from "../services/businessService";
import { InvalidBusinessContactError } from "../services/businessUrlValidation";
import { businessForViewer } from "../services/businessResponse";
import { getDashboardSummary } from "../services/dashboardService";
import { getBusinessAnalytics } from "../services/businessAnalyticsService";
import {
  BusinessAccessDeniedError,
  BusinessResourceNotFoundError,
  listAccessibleBusinesses,
  requireBusinessAccess,
  requireOwner,
} from "../services/businessAccessService";

const router: IRouter = Router();

/** Every route here requires auth and is scoped to req.appUser.organizationId
 * (never a client-supplied org id) so RBAC/tenant isolation can't be bypassed
 * by request tampering. Super Admins have no organization and get 403 here —
 * business management is an Owner/tenant concern, not a platform one. */
function requireOrganization(req: Request, res: Response): string | null {
  const organizationId = req.appUser?.organizationId;
  if (!organizationId) {
    res.status(403).json({
      success: false,
      code: "NO_ORGANIZATION",
      message: "This account is not associated with an organization.",
    });
    return null;
  }
  return organizationId;
}

function idParam(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

function notFound(res: Response, err: BusinessNotFoundError) {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: err.message,
  });
}

function resourceNotFound(res: Response, err: BusinessResourceNotFoundError) {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: err.message,
  });
}

router.get("/businesses", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;

  const includeArchived = req.query.includeArchived !== "false";
  const businesses = (
    await listAccessibleBusinesses(req.appUser!, includeArchived)
  )
    .map(withDerivedBusinessSubscriptionStatus)
    .map((business) => businessForViewer(business, req.appUser!.role));
  res.json(ListBusinessesResponse.parse({ businesses }));
});

router.get("/businesses/analytics", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;

  const businessId =
    typeof req.query.businessId === "string" ? req.query.businessId : "";
  const parsed = GetBusinessAnalyticsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_QUERY",
      message: parsed.error.message,
    });
    return;
  }
  if (!businessId) {
    res.status(400).json({
      success: false,
      code: "INVALID_QUERY",
      message: "The 'businessId' query parameter is required.",
    });
    return;
  }

  try {
    await requireBusinessAccess(req.appUser!, businessId, "analytics", "VIEW");
    const analytics = await getBusinessAnalytics(
      organizationId,
      businessId,
      parsed.data.days ?? 30,
    );
    res.json(GetBusinessAnalyticsResponse.parse(analytics));
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    if (err instanceof BusinessResourceNotFoundError) return resourceNotFound(res, err);
    throw err;
  }
});

router.post("/businesses", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    if (err instanceof BusinessResourceNotFoundError) return resourceNotFound(res, err);
    throw err;
  }

  const parsed = CreateBusinessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_BODY",
      message: parsed.error.message,
    });
    return;
  }

  try {
    const slug = await generateUniqueBusinessSlug(parsed.data.slug);
    const business = await createBusiness(organizationId, {
      ...parsed.data,
      slug,
    });
    res.status(201).json(CreateBusinessResponse.parse(business));
  } catch (err) {
    if (err instanceof InvalidBusinessContactError) {
      res.status(400).json({
        success: false,
        code: err.code,
        message: err.message,
      });
      return;
    }
    if (err instanceof DuplicateBusinessPlaceError) {
      res.status(409).json({
        success: false,
        code: "DUPLICATE_GOOGLE_PLACE",
        message: err.message,
      });
      return;
    }
    throw err;
  }
});

router.get("/businesses/:id", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;

  try {
    await requireBusinessAccess(req.appUser!, idParam(req));
    const business = await getBusiness(organizationId, idParam(req));
    res.json(
      GetBusinessResponse.parse(
        businessForViewer(business, req.appUser!.role),
      ),
    );
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    if (err instanceof BusinessResourceNotFoundError) return resourceNotFound(res, err);
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }
});

router.patch("/businesses/:id", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }

  const parsed = UpdateBusinessBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_BODY",
      message: parsed.error.message,
    });
    return;
  }

  try {
    const business = await updateBusiness(
      organizationId,
      idParam(req),
      parsed.data,
    );
    res.json(UpdateBusinessResponse.parse(business));
  } catch (err) {
    if (err instanceof InvalidBusinessContactError) {
      res.status(400).json({
        success: false,
        code: err.code,
        message: err.message,
      });
      return;
    }
    if (err instanceof InvalidBusinessRenewalDateError) {
      res.status(400).json({
        success: false,
        code: "INVALID_RENEWAL_DATE",
        message: err.message,
      });
      return;
    }
    if (err instanceof InvalidBusinessRenewalReminderDaysError) {
      res.status(400).json({
        success: false,
        code: "INVALID_RENEWAL_REMINDER_DAYS",
        message: err.message,
      });
      return;
    }
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    if (err instanceof DuplicateBusinessPlaceError) {
      res.status(409).json({
        success: false,
        code: "DUPLICATE_GOOGLE_PLACE",
        message: err.message,
      });
      return;
    }
    throw err;
  }
});

router.delete("/businesses/:id", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }

  try {
    await softDeleteBusiness(organizationId, idParam(req));
    res.status(204).send();
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    throw err;
  }
});

router.post("/businesses/:id/archive", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }

  try {
    const business = await archiveBusiness(organizationId, idParam(req));
    res.json(ArchiveBusinessResponse.parse(business));
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    throw err;
  }
});

router.post("/businesses/:id/restore", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }

  try {
    const business = await restoreBusiness(organizationId, idParam(req));
    res.json(RestoreBusinessResponse.parse(business));
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    throw err;
  }
});

router.patch("/businesses/:id/status", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  try {
    await requireOwner(req.appUser!);
  } catch (err) {
    if (err instanceof BusinessAccessDeniedError) {
      res.status(403).json({ success: false, code: "FORBIDDEN", message: err.message });
      return;
    }
    throw err;
  }

  const parsed = SetBusinessStatusBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: "INVALID_BODY",
      message: parsed.error.message,
    });
    return;
  }

  try {
    const business = await setBusinessStatus(
      organizationId,
      idParam(req),
      parsed.data.status,
    );
    res.json(SetBusinessStatusResponse.parse(business));
  } catch (err) {
    if (err instanceof BusinessNotFoundError) return notFound(res, err);
    throw err;
  }
});

router.get("/dashboard/summary", requireAuth, async (req, res) => {
  const organizationId = requireOrganization(req, res);
  if (!organizationId) return;
  if (req.appUser!.role !== "OWNER") {
    res.status(403).json({
      success: false,
      code: "OWNER_ONLY",
      message: "Agency insights are available to owners only.",
    });
    return;
  }

  const summary = await getDashboardSummary(organizationId);
  res.json(GetDashboardSummaryResponse.parse(summary));
});

export default router;
