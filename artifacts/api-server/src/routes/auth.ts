import { Router, type IRouter } from "express";
import {
  GetCurrentUserResponse,
  GetEmailPreferencesResponse,
  RequestAccountDataExportResponse,
  RequestAccountDeactivationBody,
  RequestAccountDeactivationResponse,
  UpdateEmailPreferencesBody,
  UpdateEmailPreferencesResponse,
} from "@workspace/api-zod";
import {
  requireAccountAuth,
  requireAuth,
} from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import {
  createAccountDataExport,
  createAccountDeactivationRequest,
  getEmailPreferences,
  getOrganizationById,
  getUserTeamAccess,
  updateEmailPreferences,
} from "../services/authService";

const router: IRouter = Router();
const accountDataExportRateLimit = rateLimit({
  category: "account:data-export",
  windowMs: 60 * 60 * 1000,
  max: 3,
  identity: (req) => {
    const user = req.appUser;
    if (!user) throw new Error("Authenticated user is required for data export.");
    return `user:${user.id}:organization:${user.organizationId ?? "platform"}`;
  },
});
const accountDeactivationRateLimit = rateLimit({
  category: "account:deactivation-request",
  windowMs: 24 * 60 * 60 * 1000,
  max: 3,
  identity: (req) => {
    const user = req.appUser;
    if (!user) {
      throw new Error("Authenticated user is required for deactivation.");
    }
    return `user:${user.id}:organization:${user.organizationId ?? "platform"}`;
  },
});

router.get("/auth/me", requireAccountAuth, async (req, res) => {
  const user = req.appUser!;
  const organization = user.organizationId
    ? await getOrganizationById(user.organizationId)
    : null;
  const teamAccess = await getUserTeamAccess(
    user.id,
    user.organizationId,
    user.role,
  );

  const data = GetCurrentUserResponse.parse({
    user: {
      id: user.id,
      organizationId: user.organizationId,
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
    },
    organization,
    teamAccess,
  });
  res.json(data);
});

router.post(
  "/auth/data-export",
  requireAuth,
  accountDataExportRateLimit,
  async (req, res) => {
    const data = RequestAccountDataExportResponse.parse(
      await createAccountDataExport(req.appUser!),
    );
    req.log.info(
      { userId: req.appUser!.id, exportId: data.exportId },
      "Account data export generated",
    );
    res.json(data);
  },
);

router.post(
  "/auth/deactivation-request",
  requireAuth,
  accountDeactivationRateLimit,
  async (req, res) => {
    const parsed = RequestAccountDeactivationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: "EXPLICIT_CONFIRMATION_REQUIRED",
        message: 'Type "DEACTIVATE" to confirm your account deactivation request.',
      });
      return;
    }

    const data = RequestAccountDeactivationResponse.parse(
      await createAccountDeactivationRequest(req.appUser!),
    );
    req.log.warn(
      { userId: req.appUser!.id, requestId: data.requestId },
      "Account deactivation request received",
    );
    res.status(202).json(data);
  },
);

router.get("/auth/email-preferences", requireAuth, async (req, res) => {
  const preferences = await getEmailPreferences(req.appUser!.id);
  if (!preferences) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  res.json(GetEmailPreferencesResponse.parse(preferences));
});

router.patch("/auth/email-preferences", requireAuth, async (req, res) => {
  const parsed = UpdateEmailPreferencesBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (
    parsed.data.productUpdates === undefined &&
    parsed.data.releaseAnnouncements === undefined
  ) {
    res.status(400).json({ error: "At least one email preference is required" });
    return;
  }

  const preferences = await updateEmailPreferences(req.appUser!.id, parsed.data);
  if (!preferences) {
    res.status(404).json({ error: "Account not found" });
    return;
  }

  res.json(UpdateEmailPreferencesResponse.parse(preferences));
});

export default router;
