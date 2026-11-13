import { Router, type ErrorRequestHandler } from "express";
import {
  CreateProductOrderBody, CreateProductOrderResponse, GetProductOfferResponse,
  ReadProductOrderBody, ReadProductOrderParams, ReadProductOrderResponse,
  VerifyProductPaymentBody, VerifyProductPaymentResponse,
  ReconcileProductPaymentBody, ReconcileProductPaymentResponse,
  ListProductOrdersQueryParams, ListProductOrdersResponse,
  UpdateProductFulfilmentBody, UpdateProductFulfilmentResponse,
  RetryProductProvisioningBody, RetryProductProvisioningResponse,
  GetProductOfferPromotionsQueryParams, GetProductOfferPromotionsResponse,
  ApplyProductOfferPromotionQueryParams, ApplyProductOfferPromotionResponse,
} from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";
import { rateLimit } from "../middlewares/rateLimit";
import { InvalidBusinessContactError } from "../services/businessUrlValidation";
import { PlatformBusinessError } from "../services/platformBusinessAccess";
import { productOffer } from "../services/productCatalog";
import {
  createProductOrder, authorizeGuestOrder, productOrderStatus, verifyProductPayment,
  reconcileProductOrder, listProductOrders, updateProductFulfilment, retryProductOrder,
} from "../services/productOrderService";
import { applyProductOrderPromotion, listProductOrderPromotions } from "../services/productOrderPromotions";

const router = Router();
const createLimit = rateLimit({ category: "product-orders:create", windowMs: 3600000, max: 10 });
const createGlobalLimit = rateLimit({ category: "product-orders:aggregate", windowMs: 3600000, max: 1000, identity: () => "all" });
const readLimit = rateLimit({ category: "product-orders:status", windowMs: 60000, max: 40 });
const verifyLimit = rateLimit({ category: "product-orders:verify", windowMs: 60000, max: 10 });
const promotionLimit = rateLimit({ category: "product-orders:promotions", windowMs: 60000, max: 60 });
const id = (params: unknown) => ReadProductOrderParams.parse(params).id;

router.get("/product-offer", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetProductOfferResponse.parse(productOffer()));
});
router.get("/product-offer/promotions", promotionLimit, async (req, res): Promise<void> => {
  const query = GetProductOfferPromotionsQueryParams.parse(req.query);
  res.setHeader("Cache-Control", "no-store");
  res.json(GetProductOfferPromotionsResponse.parse(await listProductOrderPromotions(query.order_id)));
});
router.get("/product-offer/apply-promotion", promotionLimit, async (req, res): Promise<void> => {
  const query = ApplyProductOfferPromotionQueryParams.parse(req.query);
  res.setHeader("Cache-Control", "no-store");
  res.json(ApplyProductOfferPromotionResponse.parse(
    await applyProductOrderPromotion(query.order_id, query.code),
  ));
});
router.use("/product-orders", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.post("/product-orders", createLimit, createGlobalLimit, async (req, res) => {
  res.json(CreateProductOrderResponse.parse(await createProductOrder(CreateProductOrderBody.parse(req.body))));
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
  res.json(ListProductOrdersResponse.parse(await listProductOrders(req.appUser!.id, query.page, query.search)));
});
router.patch("/admin/product-orders/:id", async (req, res) => {
  res.json(UpdateProductFulfilmentResponse.parse(await updateProductFulfilment(req.appUser!.id, id(req.params), UpdateProductFulfilmentBody.parse(req.body))));
});
router.post("/admin/product-orders/:id/retry", async (req, res) => {
  const input = RetryProductProvisioningBody.parse(req.body);
  res.json(RetryProductProvisioningResponse.parse(await retryProductOrder(req.appUser!.id, id(req.params), input.allowSeparateBusiness)));
});
const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (error instanceof PlatformBusinessError || error instanceof InvalidBusinessContactError) {
    res.status(error instanceof PlatformBusinessError ? error.status : 400).json({ code: error instanceof PlatformBusinessError ? error.code : "INVALID_CONTACT", message: error.message });
  } else if (error?.name === "ZodError") {
    res.status(400).json({ code: "INVALID_DETAILS", message: "Check the required business, email and shipping fields." });
  } else next(error);
};
router.use(errorHandler);
export default router;
