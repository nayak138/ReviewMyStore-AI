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
  reviewProfileErrors,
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
    <div className="space-y-1.5">
      <Label htmlFor={id} className="flex items-baseline justify-between gap-2 text-xs font-semibold text-foreground">
        <span>{label}{required && <span className="ml-1 text-destructive" aria-hidden="true">*</span>}</span>
        {optional && <span className="font-normal text-muted-foreground">Optional</span>}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive" data-testid={`error-${id}`}>{error}</p>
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
  const [profileErrors, setProfileErrors] = useState<FieldErrors>({});
  const [accepted, setAccepted] = useState(false);
  const appliedRef = useRef<string | null>(null);
  const placeFallbacksRef = useRef({ name: draft.business.name, category: draft.business.category });
  const discountAmount = affordabilityOffer?.discountAmount ?? 0;
  const hasCheckoutDiscount = discountAmount > 0;
  const displayedPayNowAmount = hasCheckoutDiscount
    ? Math.max(0, product.total - discountAmount)
    : product.price;

  const place = useGetPlaceDetails(placeId ?? "", {
    query: { enabled: !!placeId, queryKey: getGetPlaceDetailsQueryKey(placeId ?? ""), retry: false },
  });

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
      setProfileErrors({});
      setStep("business");
    }
  }, [place.data, placeId, setDraft]);

  const onSelect = (s: PlaceAutocompleteSuggestion) => {
    appliedRef.current = null;
    setPlaceId(s.placeId);
  };

  const setBiz = (key: keyof CheckoutDraft["business"], value: string) =>
    setDraft((d) => ({ ...d, business: { ...d.business, [key]: value } }));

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
    setProfileErrors({});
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
    setProfileErrors({});
  };

  const removeSuggestedKeyword = (group: "productKeywords" | "experienceKeywords", keyword: string) => {
    setDraft((d) => ({
      ...d,
      business: { ...d.business, [group]: d.business[group].filter((value) => value !== keyword) },
    }));
  };

  const continueToBuyerDetails = () => {
    if (!draft.business.googlePlaceId) {
      setStep("lookup");
      return;
    }
    const nextProfileErrors = reviewProfileErrors(draft.business);
    if (!draft.business.address.trim()) {
      nextProfileErrors.address = "Choose a Google listing that includes its formatted address";
    }
    if (Object.keys(nextProfileErrors).length) {
      setProfileErrors(nextProfileErrors);
      return;
    }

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

  const input = (
    id: string,
    value: string,
    onChange: (v: string) => void,
    props: Partial<React.ComponentProps<typeof Input>> = {},
  ) => (
    <Input
      id={`${uid}-${id}`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={!!errors[id]}
      aria-describedby={errors[id] ? `${uid}-${id}-error` : undefined}
      className={cn("h-11 bg-card", errors[id] && "border-destructive")}
      data-testid={`input-${id.replace(".", "-")}`}
      {...props}
    />
  );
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
        <DialogHeader className="border-b border-border bg-card px-5 pb-4 pt-5 text-left sm:px-7">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">
            {step === "buyer"
              ? "Step 2 of 2 · Buyer details and payment"
              : step === "business"
                ? "Step 1 of 2 · Business details"
                : "Step 1 of 2 · Find your business"}
          </p>
          <DialogTitle className="font-display text-2xl font-semibold tracking-tight">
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

        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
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
                <div className="flex items-start justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.06] p-3.5">
                  <p className="flex min-w-0 items-start gap-2 text-sm">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-foreground">{draft.business.name || "Selected place"}</span>
                      <span className="mt-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Business address from Google</span>
                      <span className="block text-xs text-muted-foreground" data-testid="text-google-address">
                        {draft.business.address || "Google did not provide an address for this listing."}
                      </span>
                      {!draft.business.address && (
                        <span className="mt-1 block text-xs text-warning-foreground" role="status" data-testid="text-missing-google-address">
                          Choose a different Google listing with a formatted address to continue.
                        </span>
                      )}
                      {profileErrors.address && (
                        <span className="mt-1 block text-xs font-medium text-destructive" role="alert" data-testid="error-google-address">
                          {profileErrors.address}
                        </span>
                      )}
                    </span>
                  </p>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep("lookup")} data-testid="button-change-place">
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
                  <Field id={f("name")} label="Business name" optional error={errors.name}>{input("name", draft.business.name, (v) => setBiz("name", v), { autoComplete: "organization" })}</Field>
                  <Field id={f("phone")} label="Business phone" optional error={errors.phone} hint="Filled from Google when available; otherwise you can leave it blank.">{input("phone", draft.business.phone, (v) => setBiz("phone", v), { type: "tel", inputMode: "tel", autoComplete: "tel" })}</Field>
                </div>
              </section>

              <section className="space-y-4" aria-labelledby={`${uid}-review-profile-title`}>
                <div>
                  <h3 id={`${uid}-review-profile-title`} className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">Business category</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Choose the closest match. We’ll suggest review topics for you to approve.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id={f("businessCategory")} label="Category" required error={profileErrors.businessCategory ?? errors.businessCategory}>
                    <Select value={draft.business.businessCategory} onValueChange={chooseBusinessCategory}>
                      <SelectTrigger
                        id={f("businessCategory")}
                        aria-invalid={!!(profileErrors.businessCategory ?? errors.businessCategory)}
                        aria-describedby={(profileErrors.businessCategory ?? errors.businessCategory) ? `${f("businessCategory")}-error` : undefined}
                        data-testid="select-business-category"
                      >
                        <SelectValue placeholder="Choose a category" />
                      </SelectTrigger>
                      <SelectContent>
                        {REVIEW_CATEGORY_OPTIONS.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </Field>
                  {draft.business.businessCategory !== "Other" ? (
                    <Field id={f("businessSubcategory")} label="Subcategory" required error={profileErrors.businessSubcategory ?? errors.businessSubcategory}>
                      <Select
                        value={draft.business.businessSubcategory}
                        onValueChange={chooseBusinessSubcategory}
                        disabled={!draft.business.businessCategory}
                      >
                        <SelectTrigger
                          id={f("businessSubcategory")}
                          aria-invalid={!!(profileErrors.businessSubcategory ?? errors.businessSubcategory)}
                          aria-describedby={(profileErrors.businessSubcategory ?? errors.businessSubcategory) ? `${f("businessSubcategory")}-error` : undefined}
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
                  ) : (
                    <p className="self-end rounded-lg border border-border bg-card/60 px-3 py-2 text-sm text-muted-foreground" data-testid="text-other-no-subcategory">
                      Other does not need a subcategory.
                    </p>
                  )}
                </div>

                {draft.business.businessCategory === "Other" ? (
                  <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground" data-testid="text-other-keywords">
                    No suggested keywords will be added. An authorised Admin can add both keyword groups after setup.
                  </p>
                ) : draft.business.businessSubcategory ? (
                  <div className="space-y-4 rounded-xl border border-border bg-card/50 p-4" data-testid="section-suggested-keywords">
                    <p className="text-xs text-muted-foreground">Remove any suggested topics that don’t apply. Product/service and experience topics stay separate.</p>
                    {([
                      ["productKeywords", "Product or service", draft.business.productKeywords],
                      ["experienceKeywords", "Experience", draft.business.experienceKeywords],
                    ] as const).map(([group, label, keywords]) => (
                      <div key={group} className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">{label}</h4>
                        {keywords.length ? (
                          <ul className="flex flex-wrap gap-2">
                            {keywords.map((keyword) => (
                              <li key={keyword} className="flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs" data-testid={`suggested-${group}-${keyword}`}>
                                <span>{keyword}</span>
                                <button
                                  type="button"
                                  onClick={() => removeSuggestedKeyword(group, keyword)}
                                  className="ml-1 rounded-full px-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                                  aria-label={`Remove ${keyword} from ${label}`}
                                  data-testid={`remove-${group}-${keyword}`}
                                >
                                  ×
                                </button>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-warning-foreground" data-testid={`empty-${group}`}>No {label.toLowerCase()} keywords selected. An Admin can add this group after setup.</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
                {(profileErrors.productKeywords ?? errors.productKeywords) && (
                  <p className="text-xs font-medium text-destructive" role="alert" data-testid="error-profile-keywords">
                    {profileErrors.productKeywords ?? errors.productKeywords}
                  </p>
                )}
              </section>

              <section className="space-y-4">
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted-foreground">Links for your digital card</h3>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field id={f("website")} label="Website" optional error={errors.website}>{input("website", draft.business.website, (v) => setBiz("website", v), { inputMode: "url", placeholder: "https://" })}</Field>
                  <Field id={f("whatsappNumber")} label="WhatsApp" optional error={errors.whatsappNumber}>{input("whatsappNumber", draft.business.whatsappNumber, (v) => setBiz("whatsappNumber", v), { type: "tel", inputMode: "tel", placeholder: "+91 98290 12345" })}</Field>
                  <Field id={f("instagramUrl")} label="Instagram" optional error={errors.instagramUrl}>{input("instagramUrl", draft.business.instagramUrl, (v) => setBiz("instagramUrl", v), { inputMode: "url", placeholder: "instagram.com/yourshop" })}</Field>
                  <Field id={f("facebookUrl")} label="Facebook" optional error={errors.facebookUrl}>{input("facebookUrl", draft.business.facebookUrl, (v) => setBiz("facebookUrl", v), { inputMode: "url", placeholder: "facebook.com/yourshop" })}</Field>
                </div>
              </section>

            </form>
          ) : (
            <form
              id={`${uid}-form`}
              className="space-y-7"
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
                error={errors.buyerEmail}
                hint="Required. We’ll send the order confirmation and QR PDF here, and pass this email to Razorpay."
              >
                {input("buyerEmail", draft.buyerEmail, (value) => setDraft((d) => ({ ...d, buyerEmail: value })), {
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
                error={errors.buyerPhone}
                hint="Required. We’ll pass this number to Razorpay with your email."
              >
                {input("buyerPhone", draft.buyerPhone, (value) => setDraft((d) => ({ ...d, buyerPhone: value })), {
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
                  <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5" aria-invalid={!!errors.acceptedTerms} data-testid="checkbox-accept-terms" />
                  <span>
                    I agree to the <a href="/terms" target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">Terms of Service</a>
                    {product.id === "NFC_STANDEE"
                      ? " and understand that if my personalized QR has not yet been printed on the standee, I am entitled to a refund of the amount paid less payment-gateway charges and applicable taxes on those charges. No refund is available after printing, except where applicable law requires otherwise."
                      : " and understand the digital QR PDF is not refundable after delivery, except where applicable law requires otherwise."}
                  </span>
                </label>
                {errors.acceptedTerms && <p className="mt-1 text-xs font-medium text-destructive" data-testid="error-acceptedTerms">{errors.acceptedTerms}</p>}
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
          <div className="border-t border-border bg-card px-5 py-4 sm:px-7">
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
