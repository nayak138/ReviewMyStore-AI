import { Router, type IRouter, type Request } from "express";
import {
  ResolveRedirectBody,
  ResolveRedirectResponse,
  LookupRedirectResponse,
} from "@workspace/api-zod";
import {
  RedirectNotFoundError,
  resolveRedirect,
  lookupRedirect,
} from "../services/redirectService";
import { requestMeta } from "../services/scanEventService";
import { rateLimit } from "../middlewares/rateLimit";

const router: IRouter = Router();

function param(req: Request, name: string): string {
  const raw = req.params[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** Per-IP rate limit for QR scan resolve requests.
 * A real user scans a QR code once per visit, so even a generous 20 req/min
 * per IP is far above normal while still blocking bot-driven inflation. */
const scanRateLimit = rateLimit({
  category: "public-redirect:resolve",
  windowMs: 60 * 1000,
  max: 20,
});

/** Preview lookups (including Express's implicit HEAD) never record a scan
 * or mint a tracking token. Do not cache mutable link status/destinations. */
router.get("/public/redirect/:code/destination", async (req, res): Promise<void> => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(LookupRedirectResponse.parse(await lookupRedirect(param(req, "code"))));
  } catch (err) {
    if (err instanceof RedirectNotFoundError) {
      res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "This link is no longer active.",
      });
      return;
    }
    throw err;
  }
});

/** Unauthenticated: backs the public /r/{code} short links printed on QR
 * codes. Every hit is logged as a scan event. */
router.post("/public/redirect/:code/resolve", scanRateLimit, async (req, res) => {
  const parsed = ResolveRedirectBody.safeParse(req.body ?? {});
  const referrer = parsed.success ? (parsed.data.referrer ?? null) : null;

  try {
    const result = await resolveRedirect(
      param(req, "code"),
      requestMeta(req, referrer),
    );
    res.json(ResolveRedirectResponse.parse(result));
  } catch (err) {
    if (err instanceof RedirectNotFoundError) {
      res.status(404).json({
        success: false,
        code: "NOT_FOUND",
        message: "This link is no longer active.",
      });
      return;
    }
    throw err;
  }
});

export default router;
