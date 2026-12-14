import type { NextFunction, Request, Response } from "express";
import { getAuth } from "@clerk/express";
import {
  AgencyInvitationRequiredError,
  CafeInvitationRequiredError,
  getOrCreateUserForClerkId,
  getOrganizationById,
  VerifiedEmailRequiredError,
} from "../services/authService";
import {
  TEAM_SCHEMA_NOT_READY_CODE,
  TeamSchemaNotReadyError,
} from "../services/teamSchemaReadiness";
import {
  assertCafeRestaurantSchemaReady,
  CafeRestaurantSchemaNotReadyError,
  CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE,
} from "../services/cafeRestaurantSchemaReadiness";
import type { User } from "@workspace/db/schema";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      appUser?: User;
    }
  }
}

/**
 * Verifies the Clerk session and attaches the local `appUser` record to the
 * request, JIT-provisioning an Organization + Owner (or Super Admin) record
 * on the user's first authenticated call. Suspended users are denied here;
 * organization status is enforced separately on tenant-scoped routes.
 */
async function resolveAuthenticatedUser(
  req: Request,
  res: Response,
  options: {
    allowCafeInvitation?: boolean;
    requireCafeInvitation?: boolean;
  } = {},
): Promise<User | null> {
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({
      success: false,
      code: "UNAUTHENTICATED",
      message: "You must be signed in to access this resource.",
    });
    return null;
  }

  try {
    const requestToken =
      typeof req.body?.token === "string" ? req.body.token : undefined;
    const appUser = await getOrCreateUserForClerkId(auth.userId, {
      teamInvitationToken: options.allowCafeInvitation ? undefined : requestToken,
      cafeInvitationToken: options.allowCafeInvitation ? requestToken : undefined,
      requireCafeInvitation: options.requireCafeInvitation,
    });
    if (appUser.status !== "ACTIVE") {
      res.status(403).json({
        success: false,
        code: "USER_SUSPENDED",
        message: "Your account has been suspended.",
      });
      return null;
    }

    req.appUser = appUser;
    return appUser;
  } catch (err) {
    req.log?.error({ err }, "Failed to resolve authenticated user");
    if (
      err instanceof AgencyInvitationRequiredError ||
      err instanceof CafeInvitationRequiredError ||
      err instanceof VerifiedEmailRequiredError ||
      err instanceof TeamSchemaNotReadyError ||
      err instanceof CafeRestaurantSchemaNotReadyError
    ) {
      if (err instanceof TeamSchemaNotReadyError) {
        res.status(503).json({
          success: false,
          code: TEAM_SCHEMA_NOT_READY_CODE,
          message: err.message,
        });
        return null;
      }
      if (err instanceof CafeRestaurantSchemaNotReadyError) {
        res.status(503).json({
          success: false,
          code: CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE,
          message: err.message,
        });
        return null;
      }
      res.status(403).json({
        success: false,
        code:
          err instanceof VerifiedEmailRequiredError
            ? "VERIFIED_EMAIL_REQUIRED"
            : err instanceof CafeInvitationRequiredError
              ? "CAFE_INVITATION_REQUIRED"
              : "INVITATION_REQUIRED",
        message:
          err instanceof VerifiedEmailRequiredError
            ? "A verified primary email address is required before this account can access the platform."
            : err instanceof CafeInvitationRequiredError
              ? "An active Cafe invitation is required before this account can access a Cafe workspace."
              : "An active agency invitation is required before this account can access the platform.",
      });
      return null;
    }
    res.status(500).json({
      success: false,
      code: "AUTH_PROVISIONING_FAILED",
      message: "Could not load your account. Please try again.",
    });
    return null;
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const appUser = await resolveAuthenticatedUser(req, res);
  if (!appUser) return;
  if (appUser.role === "CAFE_TEAM_MEMBER") {
    res.status(403).json({
      success: false,
      code: "CAFE_WORKSPACE_ONLY",
      message: "This account can only access its assigned Cafe workspace.",
    });
    return;
  }
  next();
}

/**
 * Account self-service is limited to the signed-in user's own session record.
 * Cafe-only accounts need this endpoint to discover their role, while all
 * other agency and business endpoints remain blocked by requireAuth.
 */
export async function requireAccountAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const appUser = await resolveAuthenticatedUser(req, res);
  if (!appUser) return;
  next();
}

/**
 * Cafe routes are a separate authorization boundary. Only agency owners and
 * Cafe-only accounts may enter; Cafe accounts are never accepted by the
 * existing business/team middleware.
 */
export async function requireCafeAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await assertCafeRestaurantSchemaReady();
  } catch (error) {
    if (error instanceof CafeRestaurantSchemaNotReadyError) {
      res.status(503).json({
        success: false,
        code: CAFE_RESTAURANT_SCHEMA_NOT_READY_CODE,
        message: error.message,
      });
      return;
    }
    throw error;
  }

  const appUser = await resolveAuthenticatedUser(req, res, {
    allowCafeInvitation: true,
    requireCafeInvitation: true,
  });
  if (!appUser) return;
  if (
    (appUser.role !== "OWNER" && appUser.role !== "CAFE_TEAM_MEMBER") ||
    !appUser.organizationId
  ) {
    res.status(403).json({
      success: false,
      code: "CAFE_ACCESS_REQUIRED",
      message: "Cafe workspace access is required.",
    });
    return;
  }
  try {
    const organization = await getOrganizationById(appUser.organizationId);
    if (!organization || organization.status !== "ACTIVE") {
      res.status(403).json({
        success: false,
        code: "ORGANIZATION_SUSPENDED",
        message: "This organization has been suspended.",
      });
      return;
    }
  } catch (err) {
    req.log?.error({ err }, "Failed to verify Cafe organization");
    res.status(500).json({
      success: false,
      code: "AUTH_PROVISIONING_FAILED",
      message: "Could not load your account. Please try again.",
    });
    return;
  }
  next();
}

/**
 * Authenticates a user and restricts tenant-scoped routes to an active
 * organization. Routes that require an organization still perform their
 * normal no-organization/role checks after this middleware.
 */
export async function requireTenantAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const appUser = await resolveAuthenticatedUser(req, res);
  if (!appUser) return;

  if (appUser.role === "CAFE_TEAM_MEMBER") {
    res.status(403).json({
      success: false,
      code: "CAFE_WORKSPACE_ONLY",
      message: "This account can only access its assigned Cafe workspace.",
    });
    return;
  }

  if (appUser.organizationId) {
    try {
      const organization = await getOrganizationById(appUser.organizationId);
      if (!organization || organization.status !== "ACTIVE") {
        res.status(403).json({
          success: false,
          code: "ORGANIZATION_SUSPENDED",
          message: "This organization has been suspended.",
        });
        return;
      }
    } catch (err) {
      req.log?.error({ err }, "Failed to verify authenticated organization");
      res.status(500).json({
        success: false,
        code: "AUTH_PROVISIONING_FAILED",
        message: "Could not load your account. Please try again.",
      });
      return;
    }
  }

  next();
}

/**
 * Restricts a route to one or more app roles. Must run after requireAuth.
 */
export function requireRole(...roles: Array<User["role"]>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.appUser) {
      res.status(401).json({
        success: false,
        code: "UNAUTHENTICATED",
        message: "You must be signed in to access this resource.",
      });
      return;
    }
    if (!roles.includes(req.appUser.role)) {
      res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: "You do not have permission to access this resource.",
      });
      return;
    }
    next();
  };
}
