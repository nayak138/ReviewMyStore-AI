import { Router, type ErrorRequestHandler } from "express";
import {
  CreateManagedBusinessBody, CreateManagedBusinessResponse,
  GetManagedBusinessAccessResponse, GetManagedBusinessParams, GetManagedBusinessResponse,
  ListManagedBusinessesQueryParams, ListManagedBusinessesResponse,
  UpdateManagedBusinessBody, UpdateManagedBusinessParams, UpdateManagedBusinessResponse,
  DownloadManagedBusinessQrParams,
  ListPlatformBusinessStaffResponse, GrantPlatformBusinessStaffBody, GrantPlatformBusinessStaffResponse,
  RevokePlatformBusinessStaffParams, RevokePlatformBusinessStaffResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { getPlatformBusinessAccess, PlatformBusinessError, requirePlatformBusinessAccess } from "../services/platformBusinessAccess";
import {
  createManagedBusiness, getManagedBusiness, listManagedBusinesses, updateManagedBusiness,
  grantPlatformBusinessStaff, listPlatformBusinessStaff, revokePlatformBusinessStaff,
} from "../services/platformBusinessService";
import { InvalidBusinessContactError } from "../services/businessUrlValidation";
import { generateQrAsset } from "../services/qrService";
import { getConfiguredPublicAppOrigin } from "../lib/publicAppOrigin";
import { ensureCampaignQrLink, redirectPathForCode } from "../services/redirectService";

const router = Router();
// Scope the auth middleware to these routes, not every later public router.
router.use(["/admin/managed-business-access", "/admin/managed-businesses", "/admin/platform-business-staff"], requireAuth);
router.get("/admin/managed-business-access", async (req, res): Promise<void> => {
  res.json(GetManagedBusinessAccessResponse.parse(await getPlatformBusinessAccess(req.appUser!.id)));
});
router.use(["/admin/managed-businesses", "/admin/platform-business-staff"], async (req, _res, next): Promise<void> => {
  await requirePlatformBusinessAccess(req.appUser!.id);
  next();
});

router.get("/admin/managed-businesses", async (req, res): Promise<void> => {
  const input = ListManagedBusinessesQueryParams.parse(req.query);
  res.json(ListManagedBusinessesResponse.parse(await listManagedBusinesses(req.appUser!.id, input.search, input.page)));
});
router.post("/admin/managed-businesses", async (req, res): Promise<void> => {
  const input = CreateManagedBusinessBody.parse(req.body);
  res.status(201).json(CreateManagedBusinessResponse.parse(await createManagedBusiness(req.appUser!.id, input)));
});
router.get("/admin/managed-businesses/:id", async (req, res): Promise<void> => {
  const { id } = GetManagedBusinessParams.parse(req.params);
  res.json(GetManagedBusinessResponse.parse(await getManagedBusiness(req.appUser!.id, id)));
});
router.put("/admin/managed-businesses/:id", async (req, res): Promise<void> => {
  const { id } = UpdateManagedBusinessParams.parse(req.params);
  const input = UpdateManagedBusinessBody.parse(req.body);
  res.json(UpdateManagedBusinessResponse.parse(await updateManagedBusiness(req.appUser!.id, id, input)));
});
router.get("/admin/managed-businesses/:id/qr.pdf", async (req, res): Promise<void> => {
  const { id } = DownloadManagedBusinessQrParams.parse(req.params);
  const { business, campaign } = await getManagedBusiness(req.appUser!.id, id);
  const origin = getConfiguredPublicAppOrigin();
  if (!origin) throw new PlatformBusinessError(503, "PUBLIC_APP_ORIGIN_NOT_CONFIGURED", "QR downloads require the public app origin to be configured.");
  const link = await ensureCampaignQrLink(campaign.id);
  const asset = await generateQrAsset("pdf", {
    url: `${origin}${redirectPathForCode(link.code)}`, businessName: business.name, campaignName: campaign.name,
  });
  res.setHeader("Content-Type", asset.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="campaign-${campaign.id}-qr.pdf"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.send(asset.body);
});
router.get("/admin/platform-business-staff", async (req, res): Promise<void> => {
  res.json(ListPlatformBusinessStaffResponse.parse(await listPlatformBusinessStaff(req.appUser!.id)));
});
router.post("/admin/platform-business-staff", async (req, res): Promise<void> => {
  await requirePlatformBusinessAccess(req.appUser!.id, true);
  const input = GrantPlatformBusinessStaffBody.parse(req.body);
  res.json(GrantPlatformBusinessStaffResponse.parse(await grantPlatformBusinessStaff(req.appUser!.id, input.email)));
});
router.delete("/admin/platform-business-staff/:userId", async (req, res): Promise<void> => {
  await requirePlatformBusinessAccess(req.appUser!.id, true);
  const { userId } = RevokePlatformBusinessStaffParams.parse(req.params);
  res.json(RevokePlatformBusinessStaffResponse.parse(await revokePlatformBusinessStaff(req.appUser!.id, userId)));
});

const errors: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof PlatformBusinessError || error instanceof InvalidBusinessContactError) {
    res.status(error.status).json({ success: false, code: error.code, message: error.message });
    return;
  }
  if (error?.name === "ZodError") {
    res.status(400).json({ success: false, code: "INVALID_REQUEST", message: "Check the required fields, valid contact details and keyword limits." });
    return;
  }
  const pgCode = error?.code ?? error?.cause?.code;
  if (pgCode === "42P01") {
    res.status(503).json({ success: false, code: "PLATFORM_SCHEMA_NOT_READY", message: "Platform business management is not ready in this environment. Apply its database update before enabling it." });
    return;
  }
  next(error);
};
router.use(errors);
export default router;
