import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  getGetPlaceDetailsQueryKey,
  useGetPlaceDetails,
  type PlaceAutocompleteSuggestion,
  type ProductOfferItem,
  type ProductAffordabilityOffer,
} from "@workspace/api-client-react";
import { AlertCircle, ArrowLeft, Loader2, Lock, MapPin, Tag } from "lucide-react";
import { BusinessSearch } from "@/components/business-search";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  getReviewKeywordPreset,
  getReviewSubcategories,
  REVIEW_CATEGORY_OPTIONS,
} from "@workspace/product-catalog";
import {
  applyPlace,
  formatInr,
  missingFromPlace,
  STEP_1_ERROR_FIELDS,
  STEP_2_ERROR_FIELDS,
  validateBusinessStep,
  type CheckoutDraft,
  type FieldErrors,
} from "./offer-model";

type Step = "lookup" | "business" | "buyer";

interface CheckoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: ProductOfferItem;
  affordabilityOffer?: ProductAffordabilityOffer | null;
  draft: CheckoutDraft;
  setDraft: (updater: (d: CheckoutDraft) => CheckoutDraft) => void;
  errors: FieldErrors;
  onClearError?: (field: string) => void;
  validationSeq?: number;
  submitting: boolean;
  submitLabel: string;
  submitError: string | null;
  checkoutEnabled: boolean;
  onSubmit: (acceptedTerms: boolean) => void;
}

export const EXAMPLE_QUERY = "Sharma Sweets, Jaipur";

function Field({
  id,
  label,
  error,
  hint,
  optional,
  required,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="scroll-mt-4 space-y-1.5" data-field-error={error ? "true" : undefined}>
      <Label htmlFor={id} className="flex items-baseline justify-between gap-2 text-xs font-semibold text-foreground">
        <span>{label}{required && <span className="ml-1 text-destructive" aria-hidden="true">*</span>}</span>
        {optional && <span className="font-normal text-muted-foreground">Optional</span>}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive" role="alert" data-testid={`error-${id}`}>{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function CheckoutDialog({
  open,
  onOpenChange,
  product,
  affordabilityOffer,
  draft,
  setDraft,
  errors,
  onClearError,
  validationSeq = 0,
  submitting,
  submitLabel,
  submitError,
  checkoutEnabled,
  onSubmit,
}: CheckoutDialogProps) {
  const uid = useId();
  const [step, setStep] = useState<Step>(draft.business.googlePlaceId ? "business" : "lookup");
  const [query, setQuery] = useState("");
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [step1Errors, setStep1Errors] = useState<FieldErrors>({});
  const [accepted, setAccepted] = useState(false);
  const appliedRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusRef = useRef<string | null>(null);
  const placeFallbacksRef = useRef({ name: draft.business.name, category: draft.business.category });
  const discountAmount = affordabilityOffer?.discountAmount ?? 0;
  const hasCheckoutDiscount = discountAmount > 0;
  const displayedPayNowAmount = hasCheckoutDiscount
    ? Math.max(0, product.total - discountAmount)
    : product.price;

  const place = useGetPlaceDetails(placeId ?? "", {
    query: { enabled: !!placeId, queryKey: getGetPlaceDetailsQueryKey(placeId ?? ""), retry: false },
  });

  const focusFieldByKey = (fieldKey: string) => {
    const container = scrollContainerRef.current;
    const findTarget = (): HTMLElement | null => {
      if (fieldKey === "address") {
        return (
          container?.querySelector<HTMLElement>('[data-testid="button-change-place"]') ??
          container?.querySelector<HTMLElement>('[data-testid="error-google-address"]') ??
          null
        );
      }
      if (fieldKey === "acceptedTerms") {
        return container?.querySelector<HTMLElement>('[data-testid="checkbox-accept-terms"]') ?? null;
      }
      if (fieldKey === "productKeywords") {
        return container?.querySelector<HTMLElement>('[data-testid="error-profile-keywords"]') ?? null;
      }
      return document.getElementById(`${uid}-${fieldKey}`);
    };
    const applyFocus = () => {
      const target = findTarget();
      if (!target) return;
      if (typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      if (typeof target.focus === "function") {
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      }
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => applyFocus());
    } else {
      applyFocus();
    }
  };

  useEffect(() => {
    if (place.data && placeId && appliedRef.current !== placeId) {
      appliedRef.current = placeId;
      const data = place.data;
      placeFallbacksRef.current = {
        name: data.name?.trim() || "",
        category: data.category?.trim() || "",
      };
      setDraft((d) => ({ ...d, business: applyPlace(d.business, data) }));
      setMissing(missingFromPlace(data));
      setStep1Errors({});
      setStep("business");
    }
  }, [place.data, placeId, setDraft]);

  // Safeguard: if Step 2 submit encounters any Step 1 error, return to Step 1
  // (or lookup) while preserving all entered business and buyer details, then
  // scroll to and focus the first invalid field.
  useEffect(() => {
    if (validationSeq === 0) return;
    const firstStep1 = STEP_1_ERROR_FIELDS.find((key) => Boolean(errors[key]));
    if (firstStep1) {
      if (firstStep1 === "googlePlaceId") {
        setStep("lookup");
        return;
      }
      const nextStep1: FieldErrors = {};
      for (const key of STEP_1_ERROR_FIELDS) {
        if (errors[key]) nextStep1[key] = errors[key];
      }
      setStep1Errors((prev) => ({ ...prev, ...nextStep1 }));
      pendingFocusRef.current = firstStep1;
      if (step !== "business") {
        setStep("business");
      } else {
        pendingFocusRef.current = null;
        focusFieldByKey(firstStep1);
      }
      return;
    }
    const firstStep2 = STEP_2_ERROR_FIELDS.find((key) => Boolean(errors[key]));
    if (firstStep2 && step === "buyer") {
      focusFieldByKey(firstStep2);
    }
  }, [validationSeq]);

  // Run deferred focus after transitioning back to Step 1 from a Step 2 error.
  useEffect(() => {
    if (step === "business" && pendingFocusRef.current) {
      const targetKey = pendingFocusRef.current;
      pendingFocusRef.current = null;
      focusFieldByKey(targetKey);
    }
  }, [step]);

  const onSelect = (s: PlaceAutocompleteSuggestion) => {
    appliedRef.current = null;
    setPlaceId(s.placeId);
  };

  const clearStep1Error = (key: string) => {
    setStep1Errors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onClearError?.(key);
  };

  const setBiz = (key: keyof CheckoutDraft["business"], value: string) => {
    setDraft((d) => ({ ...d, business: { ...d.business, [key]: value } }));
    clearStep1Error(key);
  };

  const chooseBusinessCategory = (businessCategory: string) => {
    setDraft((d) => ({
      ...d,
      business: {
        ...d.business,
        businessCategory,
        businessSubcategory: "",
        productKeywords: [],
        experienceKeywords: [],
      },
    }));
    clearStep1Error("businessCategory");
    clearStep1Error("businessSubcategory");
    clearStep1Error("productKeywords");
  };

  const chooseBusinessSubcategory = (businessSubcategory: string) => {
    const preset = getReviewKeywordPreset(draft.business.businessCategory, businessSubcategory);
    if (!preset) return;
    setDraft((d) => ({
      ...d,
      business: {
        ...d.business,
        businessSubcategory,
        productKeywords: [...preset.productService],
        experienceKeywords: [...preset.experience],
      },
    }));
    clearStep1Error("businessSubcategory");
    clearStep1Error("productKeywords");
  };

  const continueToBuyerDetails = () => {
    if (!draft.business.googlePlaceId) {
      setStep("lookup");
      return;
    }
    const { errors: nextStep1Errors } = validateBusinessStep(draft.business);
    if (Object.keys(nextStep1Errors).length) {
      setStep1Errors(nextStep1Errors);
      const firstInvalid = STEP_1_ERROR_FIELDS.find((key) => Boolean(nextStep1Errors[key]));
      if (firstInvalid) focusFieldByKey(firstInvalid);
      return;
    }
    setStep1Errors({});

    // Keep Google-derived values tied to the selected listing. The API verifies
    // that listing again and never trusts a submitted address.
    const placeName = place.data?.name?.trim() || placeFallbacksRef.current.name || "Google Maps business";
    const placeCategory = place.data?.category?.trim() || placeFallbacksRef.current.category ||
      draft.business.businessSubcategory || draft.business.businessCategory;
    setDraft((d) => ({
      ...d,
      business: {
        ...d.business,
        name: d.business.name.trim() || placeName,
        category: d.business.category.trim() || placeCategory,
      },
    }));
    setStep("buyer");
  };

  const fieldError = (id: string) => step1Errors[id] ?? errors[id];

  const input = (
    id: string,
    value: string,
    onChange: (v: string) => void,
    props: Partial<React.ComponentProps<typeof Input>> = {},
  ) => {
    const err = fieldError(id);
    return (
      <Input
        id={`${uid}-${id}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!err}
        aria-describedby={err ? `${uid}-${id}-error` : undefined}
        className={cn("h-11 bg-card", err && "border-destructive focus-visible:ring-destructive")}
        data-testid={`input-${id.replace(".", "-")}`}
        {...props}
      />
    );
  };
  const f = (id: string) => `${uid}-${id}`;

  return (
    <Dialog open={open} onOpenChange={(o) => !submitting && onOpenChange(o)}>
      <DialogContent
        className="flex max-h-[100dvh] w-full max-w-2xl flex-col gap-0 overflow-hidden p-0 sm:max-h-[92dvh] sm:rounded-2xl"
        onCloseAutoFocus={(e) => {
          // While handing off to Razorpay, don't pull focus back onto the page.
          if (submitting) e.preventDefault();
        }}
        data-testid="dialog-checkout"
      >
        <DialogHeader className="shrink-0 border-b border-border bg-card px-4 pb-3 pt-4 text-left sm:px-7 sm:pb-4 sm:pt-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            {step === "buyer"
              ? "Step 2 of 2 · Buyer details and payment"
              : step === "business"
                ? "Step 1 of 2 · Business details"
                : "Step 1 of 2 · Find your business"}
          </p>
          <DialogTitle className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
            {step === "lookup"
              ? "Which shop is this for?"
              : step === "business"
                ? "Add business details"
                : "Your details and payment"}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            {product.name} · <span className="font-semibold text-foreground">{formatInr(product.total)}</span> one-time
            {product.shipping > 0 && <span> including {formatInr(product.shipping)} shipping</span>}
          </DialogDescription>
        </DialogHeader>

        <div
          ref={scrollContainerRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-7 sm:py-5"
          data-testid="checkout-scroll-body"
        >
          {step === "lookup" ? (
            <div className="space-y-5" data-testid="step-lookup">
              <p className="text-sm text-muted-foreground">
                Search Google for your business. We copy the name, category, listed phone and address when available.
              </p>
              <BusinessSearch
                value={query}
                onQueryChange={setQuery}
                openOnValueChange
                autoFocus
                onSelect={onSelect}
                placeholder="Business name and city"
                inputClassName="h-12 text-base"
              />
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Example:</span>
                <button
                  type="button"
                  onClick={() => setQuery(EXAMPLE_QUERY)}
                  className="rounded-full border border-border bg-card px-3 py-1 font-medium text-foreground transition hover:border-primary/50 hover:text-primary"
                  data-testid="button-example-query"
                >
                  {EXAMPLE_QUERY}
                </button>
              </div>
              {place.isFetching && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading business details from Google...
                </p>
              )}
              {place.isError && (
                <p className="flex items-center gap-2 text-sm text-destructive" role="alert">
                  <AlertCircle className="h-4 w-4" /> Google details could not load. Search again and select your business.
                </p>
              )}
            </div>
          ) : step === "business" ? (
            <form
              id={`${uid}-form`}
              className="space-y-7"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!submitting) continueToBuyerDetails();
              }}
              data-testid="step-business"
            >
              {draft.business.googlePlaceId ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-primary/20 bg-primary/[0.06] p-3.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <p className="flex min-w-0 items-start gap-2 text-sm">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-foreground">{draft.business.name || "Selected place"}</span>
                      <span className="mt-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Business address from Google</span>
                      <span className="block break-words text-xs text-muted-foreground" data-testid="text-google-address">
                        {draft.business.address || "Google did not provide an address for this listing."}
                      </span>
                      {!draft.business.address && (
                        <span className="mt-1 block text-xs text-warning-foreground" role="status" data-testid="text-missing-google-address">
                          Choose a different Google listing with a formatted address to continue.
                        </span>
                      )}
                      {fieldError("address") && (
                        <span className="mt-1 block text-xs font-medium text-destructive" role="alert" data-testid="error-google-address">
                          {fieldError("address")}
                        </span>
                      )}
                    </span>
                  </p>
                  <Button type="button" variant="ghost" size="sm" className="self-start sm:shrink-0" onClick={() => setStep("lookup")} data-testid="button-change-place">
                    Choose a different listing
                  </Button>
                </div>
              ) : null}
              {missing.length > 0 && (
                <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground" role="status" data-testid="text-missing-from-google">
                  Google did not list a {missing.join(", ")} for this place. Review the listing before continuing.
                </p>
              )}

              <section className="space-y-4">
                <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">Business details</h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id={f("name")} label="Business name" optional error={fieldError("name")}>{input("name", draft.business.name, (v) => setBiz("name", v), { autoComplete: "organization" })}</Field>
                  <Field id={f("phone")} label="Business phone" optional error={fieldError("phone")} hint="Filled from Google when available; otherwise you can leave it blank.">{input("phone", draft.business.phone, (v) => setBiz("phone", v), { type: "tel", inputMode: "tel", autoComplete: "tel" })}</Field>
                </div>
              </section>

              <section className="space-y-4" aria-labelledby={`${uid}-review-profile-title`}>
                <div>
                  <h3 id={`${uid}-review-profile-title`} className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">Business category</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Choose the closest match for this business.</p>
                </div>
                <div className={cn("grid gap-4", draft.business.businessCategory === "Other" ? "sm:grid-cols-1" : "sm:grid-cols-2")}>
                  <Field id={f("businessCategory")} label="Category" required error={fieldError("businessCategory")}>
                    <Select value={draft.business.businessCategory} onValueChange={chooseBusinessCategory}>
                      <SelectTrigger
                        id={f("businessCategory")}
                        aria-invalid={!!fieldError("businessCategory")}
                        aria-describedby={fieldError("businessCategory") ? `${f("businessCategory")}-error` : undefined}
                        className={cn(fieldError("businessCategory") && "border-destructive")}
                        data-testid="select-business-category"
                      >
                        <SelectValue placeholder="Choose a category" />
                      </SelectTrigger>
                      <SelectContent>
                        {REVIEW_CATEGORY_OPTIONS.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  {draft.business.businessCategory !== "Other" && (
                    <Field id={f("businessSubcategory")} label="Subcategory" required error={fieldError("businessSubcategory")}>
                      <Select
                        value={draft.business.businessSubcategory}
                        onValueChange={chooseBusinessSubcategory}
                        disabled={!draft.business.businessCategory}
                      >
                        <SelectTrigger
                          id={f("businessSubcategory")}
                          aria-invalid={!!fieldError("businessSubcategory")}
                          aria-describedby={fieldError("businessSubcategory") ? `${f("businessSubcategory")}-error` : undefined}
                          className={cn(fieldError("businessSubcategory") && "border-destructive")}
                          data-testid="select-business-subcategory"
                        >
                          <SelectValue placeholder={draft.business.businessCategory ? "Choose a subcategory" : "Choose a category first"} />
                        </SelectTrigger>
                        <SelectContent>
                          {getReviewSubcategories(draft.business.businessCategory).map((subcategory) => (
                            <SelectItem key={subcategory} value={subcategory}>{subcategory}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  )}
                </div>
                {fieldError("productKeywords") && (
                  <p className="text-xs font-medium text-destructive" role="alert" data-testid="error-profile-keywords">
                    {fieldError("productKeywords")}
                  </p>
                )}
              </section>

              <section className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">Links for your digital card</h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id={f("website")} label="Website" optional error={fieldError("website")}>{input("website", draft.business.website, (v) => setBiz("website", v), { inputMode: "url", placeholder: "https://" })}</Field>
                  <Field id={f("whatsappNumber")} label="WhatsApp" optional error={fieldError("whatsappNumber")}>{input("whatsappNumber", draft.business.whatsappNumber, (v) => setBiz("whatsappNumber", v), { type: "tel", inputMode: "tel", placeholder: "+91 98290 12345" })}</Field>
                  <Field id={f("instagramUrl")} label="Instagram" optional error={fieldError("instagramUrl")}>{input("instagramUrl", draft.business.instagramUrl, (v) => setBiz("instagramUrl", v), { inputMode: "url", placeholder: "instagram.com/yourshop" })}</Field>
                  <Field id={f("facebookUrl")} label="Facebook" optional error={fieldError("facebookUrl")}>{input("facebookUrl", draft.business.facebookUrl, (v) => setBiz("facebookUrl", v), { inputMode: "url", placeholder: "facebook.com/yourshop" })}</Field>
                </div>
              </section>

            </form>
          ) : (
            <form
              id={`${uid}-form`}
              className="space-y-6"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (!submitting) onSubmit(accepted);
              }}
              data-testid="step-buyer"
            >
              <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setStep("business")} data-testid="button-back-business">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Back to business details
              </Button>
              <Field
                id={f("buyerEmail")}
                label="Buyer email for receipts and QR PDF"
                required
                error={errors.buyerEmail}
                hint="Required. We’ll send the order confirmation and QR PDF here, and pass this email to Razorpay."
              >
                {input("buyerEmail", draft.buyerEmail, (value) => {
                  setDraft((d) => ({ ...d, buyerEmail: value }));
                  onClearError?.("buyerEmail");
                }, {
                  type: "email",
                  inputMode: "email",
                  autoComplete: "email",
                  required: true,
                  placeholder: "you@example.com",
                })}
              </Field>
              <Field
                id={f("buyerPhone")}
                label="Buyer phone number"
                required
                error={errors.buyerPhone}
                hint="Required. We’ll pass this number to Razorpay with your email."
              >
                {input("buyerPhone", draft.buyerPhone, (value) => {
                  setDraft((d) => ({ ...d, buyerPhone: value }));
                  onClearError?.("buyerPhone");
                }, {
                  type: "tel",
                  inputMode: "tel",
                  autoComplete: "tel",
                  required: true,
                  placeholder: "+91 98765 43210",
                })}
              </Field>

              {product.id === "NFC_STANDEE" && (
                <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300" data-testid="text-delivery-address-note">
                  Fill Up your Delivery Address on the Next Razorpay Page
                </p>
              )}

              <section className="rounded-2xl border border-border bg-card p-4 sm:p-5" data-testid="section-summary">
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{product.name}</dt>
                    <dd className="text-right tabular-nums" data-testid="text-summary-price">
                      {formatInr(product.price)}
                    </dd>
                  </div>
                  {product.shipping > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Shipping</dt>
                      <dd className="tabular-nums">{formatInr(product.shipping)}</dd>
                    </div>
                  )}
                </dl>
                <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
                  <Checkbox
                    checked={accepted}
                    onCheckedChange={(v) => {
                      const next = v === true;
                      setAccepted(next);
                      if (next) onClearError?.("acceptedTerms");
                    }}
                    className="mt-0.5"
                    aria-invalid={!!errors.acceptedTerms}
                    data-testid="checkbox-accept-terms"
                  />
                  <span>
                    I agree to <a href="/terms" target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">Terms of Service</a>
                  </span>
                </label>
                {errors.acceptedTerms && <p className="mt-1 text-xs font-medium text-destructive" role="alert" data-testid="error-acceptedTerms">{errors.acceptedTerms}</p>}
              </section>

              {submitError && (
                <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert" data-testid="text-submit-error">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {submitError}
                </p>
              )}
            </form>
          )}
        </div>

        {step !== "lookup" && (
          <div className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-7 sm:py-4">
            {step === "business" ? (
              <Button
                type="submit"
                form={`${uid}-form`}
                className="h-12 w-full text-base"
                disabled={submitting || !draft.business.googlePlaceId}
                data-testid="button-next"
              >
                Next
              </Button>
            ) : (
              <>
                {hasCheckoutDiscount && (
                  <div
                    className="mb-3 rounded-2xl border border-violet-400/70 bg-gradient-to-br from-violet-950 via-indigo-950 to-violet-950 p-3.5 shadow-[0_10px_28px_rgba(76,29,149,0.22)] sm:p-4"
                    data-testid="banner-checkout-discount"
                  >
                    <div className="flex items-center justify-center gap-2 text-center text-sm font-bold text-white sm:text-base">
                      <Tag className="h-5 w-5 shrink-0 text-yellow-300" aria-hidden="true" />
                      <span>Flat {formatInr(discountAmount)} extra Discount at Checkout</span>
                    </div>
                    <p className="mt-1.5 text-center text-xs leading-relaxed text-violet-100/90">
                      When eligible, your total is {formatInr(displayedPayNowAmount)}. Razorpay confirms eligibility at payment; otherwise {formatInr(product.total)} applies.
                    </p>
                  </div>
                )}
                <Button
                  type="submit"
                  form={`${uid}-form`}
                  className={cn(
                    "h-12 w-full text-base",
                    hasCheckoutDiscount &&
                      "border-0 bg-emerald-400 font-bold text-slate-950 shadow-[0_8px_24px_rgba(16,185,129,0.28)] hover:bg-emerald-300 focus-visible:ring-emerald-300",
                  )}
                  disabled={submitting || !checkoutEnabled}
                  data-testid="button-pay"
                >
                  {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Lock className="mr-2 h-4 w-4" />}
                  {submitting
                    ? "Please wait..."
                    : `${submitLabel}${hasCheckoutDiscount ? " —" : ""} ${formatInr(displayedPayNowAmount)}`}
                </Button>
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  {product.id === "QR_PDF"
                    ? "Secure payment by Razorpay. Your standard, print-ready QR PDF will be emailed after setup."
                    : "Secure payment by Razorpay. Your standard QR PDF is included, and the NFC standee will be dispatched soon after your order is confirmed."}
                </p>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
