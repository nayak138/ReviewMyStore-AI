import { Router, type ErrorRequestHandler, type Request } from "express";
import {
  CreateProductOrderBody, CreateProductOrderResponse, GetProductOfferResponse,
  FetchProductOfferPromotionsBody, ValidateProductOfferPromotionBody,
  ReadProductOrderBody, ReadProductOrderParams, ReadProductOrderResponse,
  RequestProductOrderRecoveryBody, RequestProductOrderRecoveryResponse,
  VerifyProductOrderRecoveryBody, VerifyProductOrderRecoveryParams, VerifyProductOrderRecoveryResponse,
  ResumeRecoveredProductOrderBody, ResumeRecoveredProductOrderParams,
  ResumeRecoveredProductOrderResponse,
  VerifyProductPaymentBody, VerifyProductPaymentResponse,
  ReconcileProductPaymentBody, ReconcileProductPaymentResponse,
  ListProductOrdersQueryParams, ListProductOrdersResponse,
  UpdateProductFulfilmentBody, UpdateProductFulfilmentResponse,
  RetryProductProvisioningBody, RetryProductProvisioningResponse,
  ResendProductOrderEmailBody, ResendProductOrderEmailResponse,
  GetProductOfferPromotionsQueryParams, GetProductOfferPromotionsResponse,
  ApplyProductOfferPromotionQueryParams, ApplyProductOfferPromotionResponse,
  GetProductOfferShippingInfoResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import { InvalidBusinessContactError } from "../services/businessUrlValidation";
import { PlatformBusinessError } from "../services/platformBusinessAccess";
import { publicProductOffer } from "../services/productCatalog";
import {
  createProductOrder, authorizeGuestOrder, productOrderStatus, verifyProductPayment,
  reconcileProductOrder, requestProductOrderRecovery, verifyProductOrderRecovery,
  resumeRecoveredProductOrder, listProductOrders, updateProductFulfilment, retryProductOrder,
  resendProductOrderEmail, sanitizeRawProductOrderInput,
} from "../services/productOrderService";
import { applyProductOrderPromotion, listProductOrderPromotions } from "../services/productOrderPromotions";
import { getProductOrderShippingInfo, type MagicShippingRequest } from "../services/productOrderShipping";

const router = Router();
const createGlobalLimit = rateLimit({ category: "product-orders:aggregate", windowMs: 3600000, max: 1000, identity: () => "all" });
const readLimit = rateLimit({ category: "product-orders:status", windowMs: 60000, max: 40 });
const verifyLimit = rateLimit({ category: "product-orders:verify", windowMs: 60000, max: 10 });
const recoveryChallengeLimit = rateLimit({ category: "product-orders:recovery-challenge", windowMs: 3600000, max: 5 });
const recoveryVerifyLimit = rateLimit({ category: "product-orders:recovery-verify", windowMs: 60000, max: 10 });
const recoveryResumeLimit = rateLimit({ category: "product-orders:recovery-resume", windowMs: 60000, max: 10 });
const promotionLimit = rateLimit({ category: "product-orders:promotions", windowMs: 60000, max: 60 });
const shippingInfoLimit = rateLimit({ category: "product-orders:shipping-info", windowMs: 60000, max: 60 });
const resendOrderEmailLimit = rateLimit({ category: "admin:product-order-email-resend", windowMs: 60000, max: 10 });
const id = (params: unknown) => ReadProductOrderParams.parse(params).id;
function callbackPayload(req: Request): Record<string, unknown> {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const payload = { ...body, ...req.query } as Record<string, unknown>;
  if (typeof payload.addresses === "string") {
    try { payload.addresses = JSON.parse(payload.addresses); } catch { /* validation below returns a safe error */ }
  }
  return payload;
}
function parseShippingInfoRequest(value: Record<string, unknown>): MagicShippingRequest {
  const invalid = () => { throw new PlatformBusinessError(400, "INVALID_QUERY", "Invalid shipping request."); };
  const orderId = value.order_id;
  const providerOrderId = value.razorpay_order_id;
  const contact = value.contact;
  const email = value.email;
  const addresses = value.addresses;
  if (typeof orderId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId) ||
      typeof providerOrderId !== "string" || !providerOrderId || providerOrderId.length > 100 ||
      typeof contact !== "string" || !contact.trim() || contact.length > 30 ||
      (email !== undefined && (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) ||
      !Array.isArray(addresses) || addresses.length > 10) invalid();
  const parsedAddresses = (addresses as unknown[]).map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) invalid();
    const address = item as Record<string, unknown>;
    if (typeof address.id !== "string" || !address.id || address.id.length > 100 ||
        typeof address.zipcode !== "string" || !address.zipcode || address.zipcode.length > 20 ||
        typeof address.country !== "string" || address.country.length !== 2 ||
        (address.state_code !== undefined && (typeof address.state_code !== "string" || address.state_code.length > 10))) invalid();
    return {
      id: address.id as string,
      zipcode: address.zipcode as string,
      country: address.country as string,
      ...(typeof address.state_code === "string" ? { state_code: address.state_code } : {}),
    };
  });
  return {
    order_id: orderId as string,
    razorpay_order_id: providerOrderId as string,
    contact: contact as string,
    ...(typeof email === "string" ? { email } : {}),
    addresses: parsedAddresses,
  };
}

router.get("/product-offer", async (_req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetProductOfferResponse.parse(await publicProductOffer()));
});
router.get("/product-offer/promotions", promotionLimit, async (req, res): Promise<void> => {
  const query = GetProductOfferPromotionsQueryParams.parse(callbackPayload(req));
  res.setHeader("Cache-Control", "no-store");
  void query;
  res.json(GetProductOfferPromotionsResponse.parse(listProductOrderPromotions()));
});
router.post("/product-offer/promotions", promotionLimit, async (req, res): Promise<void> => {
  FetchProductOfferPromotionsBody.parse(req.body);
  res.setHeader("Cache-Control", "no-store");
  res.json(GetProductOfferPromotionsResponse.parse(listProductOrderPromotions()));
});
router.get("/product-offer/apply-promotion", promotionLimit, async (req, res): Promise<void> => {
  const query = ApplyProductOfferPromotionQueryParams.parse(callbackPayload(req));
  res.setHeader("Cache-Control", "no-store");
  void query;
  res.json(ApplyProductOfferPromotionResponse.parse(applyProductOrderPromotion()));
});
router.post("/product-offer/apply-promotion", promotionLimit, async (req, res): Promise<void> => {
  ValidateProductOfferPromotionBody.parse(req.body);
  res.setHeader("Cache-Control", "no-store");
  res.json(ApplyProductOfferPromotionResponse.parse(applyProductOrderPromotion()));
});
router.get("/product-offer/shipping-info", shippingInfoLimit, async (req, res): Promise<void> => {
  const payload = parseShippingInfoRequest(callbackPayload(req));
  res.setHeader("Cache-Control", "no-store");
  res.json(GetProductOfferShippingInfoResponse.parse(await getProductOrderShippingInfo(payload)));
});
router.use("/product-orders", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
// Repeat purchases are allowed per client IP; the aggregate abuse ceiling remains in place.
router.post("/product-orders", createGlobalLimit, async (req, res) => {
  res.json(CreateProductOrderResponse.parse(await createProductOrder(CreateProductOrderBody.parse(sanitizeRawProductOrderInput(req.body)))));
});
router.post("/product-orders/recovery/challenges", recoveryChallengeLimit, async (req, res): Promise<void> => {
  const response = await requestProductOrderRecovery(RequestProductOrderRecoveryBody.parse(req.body).email);
  res.status(202).json(RequestProductOrderRecoveryResponse.parse(response));
});
router.post("/product-orders/recovery/challenges/:challengeId/verify", recoveryVerifyLimit, async (req, res): Promise<void> => {
  const { challengeId } = VerifyProductOrderRecoveryParams.parse(req.params);
  const { code } = VerifyProductOrderRecoveryBody.parse(req.body);
  res.json(VerifyProductOrderRecoveryResponse.parse(await verifyProductOrderRecovery(challengeId, code)));
});
router.post("/product-orders/:id/recovery/resume", recoveryResumeLimit, async (req, res): Promise<void> => {
  const orderId = id(req.params);
  const { recoveryToken } = ResumeRecoveredProductOrderBody.parse(req.body);
  res.json(ResumeRecoveredProductOrderResponse.parse(await resumeRecoveredProductOrder(orderId, recoveryToken)));
});
router.post("/product-orders/:id/status", readLimit, async (req, res) => {
  const { accessToken } = ReadProductOrderBody.parse(req.body);
  res.json(ReadProductOrderResponse.parse(await productOrderStatus(await authorizeGuestOrder(id(req.params), accessToken))));
});
router.post("/product-orders/:id/verify", verifyLimit, async (req, res) => {
  res.json(VerifyProductPaymentResponse.parse(await verifyProductPayment(id(req.params), VerifyProductPaymentBody.parse(req.body))));
});
router.post("/product-orders/:id/reconcile", verifyLimit, async (req, res) => {
  await authorizeGuestOrder(id(req.params), ReconcileProductPaymentBody.parse(req.body).accessToken);
  res.json(ReconcileProductPaymentResponse.parse(await productOrderStatus(await reconcileProductOrder(id(req.params)))));
});
router.use("/admin/product-orders", requireAuth, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});
router.get("/admin/product-orders", async (req, res) => {
  const query = ListProductOrdersQueryParams.parse(req.query);
  res.json(ListProductOrdersResponse.parse(await listProductOrders(req.appUser!.id, query.page, query.search, query.productId)));
});
router.patch("/admin/product-orders/:id", async (req, res) => {
  res.json(UpdateProductFulfilmentResponse.parse(await updateProductFulfilment(req.appUser!.id, id(req.params), UpdateProductFulfilmentBody.parse(req.body))));
});
router.post("/admin/product-orders/:id/retry", async (req, res) => {
  const input = RetryProductProvisioningBody.parse(req.body);
  res.json(RetryProductProvisioningResponse.parse(await retryProductOrder(req.appUser!.id, id(req.params), input.allowSeparateBusiness)));
});
router.post("/admin/product-orders/:id/email", resendOrderEmailLimit, async (req, res) => {
  const input = ResendProductOrderEmailBody.parse(req.body);
  res.json(ResendProductOrderEmailResponse.parse(
    await resendProductOrderEmail(req.appUser!.id, id(req.params), input),
  ));
});
const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (error instanceof PlatformBusinessError || error instanceof InvalidBusinessContactError) {
    if (error instanceof PlatformBusinessError && error.status >= 500) {
      // Correlate handled failures with the request without logging the error
      // object, body, recovery token, customer details, or provider response.
      req.log.warn({ event: "PRODUCT_CHECKOUT_REQUEST_FAILED", code: error.code, status: error.status }, "Product checkout request failed");
    }
    res.status(error instanceof PlatformBusinessError ? error.status : 400).json({ code: error instanceof PlatformBusinessError ? error.code : "INVALID_CONTACT", message: error.message });
  } else if (error?.name === "ZodError") {
    const issues = Array.isArray((error as { issues?: unknown[] }).issues)
      ? (error as { issues: Array<{ path?: unknown[] }> }).issues
      : [];
    const firstField = issues[0]?.path?.[0];
    if (firstField === "buyerEmail") {
      res.status(400).json({
        code: "INVALID_BUYER_EMAIL",
        message: "Enter a valid email address for your order confirmation and QR PDF.",
      });
    } else if (firstField === "buyerPhone") {
      res.status(400).json({
        code: "INVALID_BUYER_PHONE",
        message: "Enter a valid buyer phone number with 7 to 15 digits.",
      });
    } else {
      res.status(400).json({ code: "INVALID_DETAILS", message: "Check the required buyer contact, business, and shipping fields." });
    }
  } else next(error);
};
router.use(errorHandler);
export default router;
