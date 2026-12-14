import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAdminPortalQueryKey,
  getGetManagedBusinessQueryKey,
  getGetPlaceDetailsQueryKey,
  getListManagedBusinessesQueryKey,
  useCreateManagedBusiness,
  useGetPlaceDetails,
  useUpdateManagedBusiness,
  type KeywordCategory,
  type ManagedBusinessDetail,
  type ManagedCampaignFieldsStatus,
  type PlaceAutocompleteSuggestion,
  type SupportedLanguage,
} from "@workspace/api-client-react";
import { AlertTriangle, Loader2, MapPin, Plus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { BusinessSearch } from "@/components/business-search";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { LANGUAGES } from "@/lib/languages";
import { cn } from "@/lib/utils";
import {
  MAX_KEYWORDS,
  applyPlaceDetails,
  buildPayload,
  duplicateKeywordKeys,
  errorMessage,
  liveErrors,
  missingRequiredFromPlace,
  newKeywordKey,
  type FormErrors,
  type ManagedFormValues,
} from "./form-model";

interface EditorProps {
  mode: "create" | "edit";
  businessId?: string;
  initialValues: ManagedFormValues;
  onSaved: (detail: ManagedBusinessDetail) => void;
  onCancel: () => void;
}

function Field({
  label,
  htmlFor,
  required,
  error,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
        {required && <span className="text-destructive" aria-hidden="true">*</span>}
        {!required && <span className="font-normal normal-case tracking-normal text-muted-foreground/70">optional</span>}
      </label>
      {children}
      {error ? (
        <p className="text-xs font-medium text-destructive" role="alert" data-testid={`error-${htmlFor}`}>{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function Section({ step, title, description, children }: { step: string; title: string; description: string; children: ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-border py-6 first:border-t-0 first:pt-0 lg:grid-cols-[13rem_1fr]">
      <div>
        <p className="font-display text-sm text-primary">{step}</p>
        <h3 className="mt-1 text-base font-semibold text-foreground">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function ManagedBusinessEditor({ mode, businessId, initialValues, onSaved, onCancel }: EditorProps) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<ManagedFormValues>(initialValues);
  const [submitErrors, setErrors] = useState<FormErrors>({});
  const [placeMissing, setPlaceMissing] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeId, setPlaceId] = useState<string | null>(null);
  const appliedPlaceRef = useRef<string | null>(null);
  // Stable per create session: a retry or double click reuses the same id so
  // the server can deduplicate. Replaced only after a confirmed success.
  const requestIdRef = useRef<string>(crypto.randomUUID());
  const [newKeyword, setNewKeyword] = useState("");
  const [newKeywordCategory, setNewKeywordCategory] = useState<KeywordCategory>("PRODUCT_SERVICE");
  const [serverNeedsKeywords, setServerNeedsKeywords] = useState(initialValues.needsKeywords);

  const place = useGetPlaceDetails(placeId ?? "", {
    query: { enabled: !!placeId, queryKey: getGetPlaceDetailsQueryKey(placeId ?? ""), retry: false },
  });

  useEffect(() => {
    if (place.data && placeId && appliedPlaceRef.current !== placeId) {
      appliedPlaceRef.current = placeId;
      const data = place.data;
      setValues((current) => applyPlaceDetails(current, data));
      setPlaceMissing(missingRequiredFromPlace(data));
      setErrors({});
    }
  }, [place.data, placeId]);

  const afterSave = (detail: ManagedBusinessDetail) => {
    setSaveError(null);
    setServerNeedsKeywords(detail.needsKeywords);
    queryClient.setQueryData(getGetManagedBusinessQueryKey(detail.business.id), detail);
    void queryClient.invalidateQueries({ queryKey: getListManagedBusinessesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getGetManagedBusinessQueryKey(detail.business.id) });
    void queryClient.invalidateQueries({ queryKey: getGetAdminPortalQueryKey() });
    onSaved(detail);
  };

  const create = useCreateManagedBusiness({
    mutation: {
      onSuccess: (detail) => {
        requestIdRef.current = crypto.randomUUID();
        afterSave(detail);
      },
      onError: (error) => setSaveError(errorMessage(error, "The business was not saved. Your entries are kept; try again.")),
    },
  });
  const update = useUpdateManagedBusiness({
    mutation: {
      onSuccess: afterSave,
      onError: (error) => setSaveError(errorMessage(error, "Changes were not saved. Your entries are kept; try again.")),
    },
  });
  const saving = create.isPending || update.isPending;

  const live = liveErrors(values);
  const errors: FormErrors = { ...submitErrors, ...live };
  const dupeKeys = duplicateKeywordKeys(values.keywords);
  const hasProductKeywords = values.keywords.some((keyword) => keyword.category === "PRODUCT_SERVICE" && keyword.label.trim());
  const hasExperienceKeywords = values.keywords.some((keyword) => keyword.category === "EXPERIENCE" && keyword.label.trim());

  const set = <K extends keyof ManagedFormValues>(key: K, value: ManagedFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
  };

  const submit = () => {
    if (saving) return;
    const { payload, errors: nextErrors } = buildPayload(values);
    setErrors(nextErrors);
    if (!payload) {
      setSaveError("Fix the highlighted fields before saving.");
      return;
    }
    setSaveError(null);
    if (mode === "create") {
      create.mutate({ data: { requestId: requestIdRef.current, ...payload } });
    } else if (businessId) {
      update.mutate({ id: businessId, data: payload });
    }
  };

  const addKeyword = () => {
    const label = newKeyword.trim();
    if (!label || values.keywords.length >= MAX_KEYWORDS) return;
    if (values.keywords.some((k) => k.category === newKeywordCategory && k.label.trim().toLowerCase() === label.toLowerCase())) {
      setNewKeyword("");
      return;
    }
    set("keywords", [...values.keywords, { key: newKeywordKey(), label: label.slice(0, 80), category: newKeywordCategory }]);
    setNewKeyword("");
  };

  const clearable = (key: keyof ManagedFormValues, id: string, label: string, placeholder: string, opts?: { hint?: string; inputMode?: "decimal" | "numeric" | "tel" | "url" }) => (
    <Field label={label} htmlFor={id} error={errors[key]} hint={opts?.hint}>
      <div className="relative">
        <Input
          id={id}
          value={values[key] as string}
          inputMode={opts?.inputMode}
          onChange={(e) => set(key, e.target.value as never)}
          placeholder={placeholder}
          aria-invalid={!!errors[key]}
          className="pr-9"
          data-testid={`input-${id}`}
        />
        {(values[key] as string) && (
          <button
            type="button"
            onClick={() => set(key, "" as never)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            aria-label={`Clear ${label}`}
            data-testid={`button-clear-${id}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </Field>
  );

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-2xl border border-card-border bg-card shadow-[0_24px_60px_-48px_hsl(var(--foreground)/0.5)]"
      data-testid="form-managed-business"
    >
      <div className="flex flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            {mode === "create" ? "New managed business" : "Editing"}
          </p>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground">
            {mode === "create" ? "Set up a business" : values.name || "Business"}
          </h2>
        </div>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving} data-testid="button-cancel-editor">
          Back to list
        </Button>
      </div>

      <div className="px-5 py-6 md:px-6">
        <Section step="01" title="Find on Google" description="Search Google Places to prefill details. Everything stays editable, and manual entry always works.">
          <div className="space-y-3">
            <BusinessSearch
              placeholder="Try Sharma Sweets, Jaipur"
              value={placeQuery}
              onQueryChange={setPlaceQuery}
              onSelect={(s: PlaceAutocompleteSuggestion) => {
                setPlaceQuery(s.description);
                appliedPlaceRef.current = null;
                setPlaceId(s.placeId);
              }}
            />
            {!placeQuery && (
              <button
                type="button"
                className="rounded-full border border-dashed border-border px-3 py-1 text-xs text-muted-foreground hover:border-primary hover:text-primary"
                onClick={() => setPlaceQuery("Sharma Sweets, Jaipur")}
                data-testid="button-example-search"
              >
                Example: Sharma Sweets, Jaipur
              </button>
            )}
            {placeId && place.isFetching && (
              <div className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground" role="status" data-testid="status-place-loading">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading Google details...
              </div>
            )}
            {placeId && place.isError && !place.isFetching && (
              <div className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between" role="alert" data-testid="status-place-error">
                <span className="flex items-center gap-2 text-foreground">
                  <AlertTriangle className="h-4 w-4 text-warning" /> Google details could not load. Retry, or fill the fields below manually.
                </span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => void place.refetch()} data-testid="button-retry-place">
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPlaceId(null)} data-testid="button-manual-entry">
                    Enter manually
                  </Button>
                </div>
              </div>
            )}
            {placeId && place.data && !place.isFetching && (
              <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-foreground" data-testid="status-place-applied">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                <span>
                  Prefilled from Google: <strong>{place.data.name}</strong>. Fields Google did not provide were cleared.
                  {placeMissing.length > 0 && (
                    <span className="mt-1 block font-medium text-warning" data-testid="status-place-missing">
                      Enter manually: {placeMissing.join(", ")}.
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>
        </Section>

        <Section step="02" title="Business details" description="Name, category and a real phone number are required. Clearing an optional field removes it on save.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" htmlFor="name" required error={errors.name}>
              <Input id="name" value={values.name} onChange={(e) => set("name", e.target.value)} maxLength={200} aria-invalid={!!errors.name} data-testid="input-name" />
            </Field>
            <Field label="Category" htmlFor="category" required error={errors.category}>
              <Input id="category" value={values.category} onChange={(e) => set("category", e.target.value)} maxLength={120} placeholder="Sweet shop" aria-invalid={!!errors.category} data-testid="input-category" />
            </Field>
            <Field label="Phone" htmlFor="phone" required error={errors.phone}>
              <Input id="phone" type="tel" inputMode="tel" value={values.phone} onChange={(e) => set("phone", e.target.value)} maxLength={32} placeholder="+91 141 236 7788" aria-invalid={!!errors.phone} data-testid="input-phone" />
            </Field>
            {clearable("whatsappNumber", "whatsappNumber", "WhatsApp", "+91 98290 12345", { inputMode: "tel" })}
            {clearable("address", "address", "Address", "Johari Bazaar, Jaipur, Rajasthan")}
            {clearable("googlePlaceId", "googlePlaceId", "Google Place ID", "ChIJ...")}
            {clearable("website", "website", "Website", "https://sharmasweets.in", { inputMode: "url" })}
            {clearable("instagramUrl", "instagramUrl", "Instagram", "https://instagram.com/...", { inputMode: "url" })}
            {clearable("facebookUrl", "facebookUrl", "Facebook", "https://facebook.com/...", { inputMode: "url" })}
            <Field label="Review language" htmlFor="defaultLanguage">
              <Select value={values.defaultLanguage} onValueChange={(v) => set("defaultLanguage", v as SupportedLanguage)}>
                <SelectTrigger id="defaultLanguage" data-testid="select-language"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map((l) => (
                    <SelectItem key={l.code} value={l.code}>{l.englishName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-4 rounded-xl bg-muted/40 p-4 md:grid-cols-4">
            {clearable("latitude", "latitude", "Latitude", "26.9196", { inputMode: "decimal" })}
            {clearable("longitude", "longitude", "Longitude", "75.8235", { inputMode: "decimal" })}
            {clearable("googleRating", "googleRating", "Rating", "4.3", { inputMode: "decimal" })}
            {clearable("googleReviewCount", "googleReviewCount", "Reviews", "1287", { inputMode: "numeric" })}
          </div>
        </Section>

        <Section step="03" title="Review campaign" description="New businesses start with an active Google Reviews campaign. Links stay the same when you rename.">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Campaign name" htmlFor="campaignName" required error={errors.campaignName}>
              <Input id="campaignName" value={values.campaignName} onChange={(e) => set("campaignName", e.target.value)} maxLength={120} data-testid="input-campaign-name" />
            </Field>
            <Field label="Status" htmlFor="campaignStatus" required>
              <Select value={values.campaignStatus} onValueChange={(v) => set("campaignStatus", v as ManagedCampaignFieldsStatus)}>
                <SelectTrigger id="campaignStatus" data-testid="select-campaign-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="DRAFT">Draft</SelectItem>
                  <SelectItem value="DISABLED">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Description" htmlFor="campaignDescription" className="sm:col-span-2" error={errors.campaignDescription}>
              <Textarea id="campaignDescription" value={values.campaignDescription} onChange={(e) => set("campaignDescription", e.target.value)} maxLength={2000} rows={2} data-testid="input-campaign-description" />
            </Field>
          </div>

          <div className="mt-5">
            {serverNeedsKeywords && (
              <p className="mb-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground" role="status" data-testid="status-needs-keywords">
                Needs keywords. Add at least one product/service keyword and one experience keyword, then save to resolve this flag.
              </p>
            )}
            <div className="flex items-baseline justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Keywords</p>
              <p className="text-xs tabular-nums text-muted-foreground" data-testid="text-keyword-count">{values.keywords.length} / {MAX_KEYWORDS}</p>
            </div>
            {serverNeedsKeywords && hasProductKeywords && hasExperienceKeywords && (
              <p className="mt-2 text-xs text-muted-foreground" data-testid="text-keywords-ready-to-save">
                Both keyword groups are present. Save this business to clear the Needs keywords flag.
              </p>
            )}
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addKeyword();
                  }
                }}
                maxLength={80}
                placeholder="Ghewar, fresh kaju katli, quick packing..."
                aria-label="New keyword"
                disabled={values.keywords.length >= MAX_KEYWORDS}
                data-testid="input-new-keyword"
              />
              <Select value={newKeywordCategory} onValueChange={(v) => setNewKeywordCategory(v as KeywordCategory)}>
                <SelectTrigger className="sm:w-48" aria-label="New keyword category" data-testid="select-new-keyword-category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="PRODUCT_SERVICE">Product or service</SelectItem>
                  <SelectItem value="EXPERIENCE">Experience</SelectItem>
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" onClick={addKeyword} disabled={!newKeyword.trim() || values.keywords.length >= MAX_KEYWORDS} data-testid="button-add-keyword">
                <Plus className="mr-1.5 h-4 w-4" /> Add
              </Button>
            </div>
            {errors.keywords && <p className="mt-1 text-xs font-medium text-destructive" role="alert" data-testid="error-keywords">{errors.keywords}</p>}
            {values.keywords.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                No keywords yet. Add what customers praise: dishes, products, service moments.
              </p>
            ) : (
              <ul className="mt-3 flex flex-wrap gap-2">
                {values.keywords.map((k) => (
                  <li
                    key={k.key}
                    className={cn(
                      "flex items-center gap-1 rounded-full border bg-background py-1 pl-3 pr-1 text-sm",
                      dupeKeys.has(k.key) ? "border-destructive text-destructive" : "border-border",
                    )}
                    data-testid={`keyword-${k.label}`}
                    data-duplicate={dupeKeys.has(k.key) ? "true" : undefined}
                  >
                    <span>{k.label}</span>
                    {dupeKeys.has(k.key) && <span className="text-[10px] font-semibold uppercase">Duplicate</span>}
                    <button
                      type="button"
                      onClick={() =>
                        set(
                          "keywords",
                          values.keywords.map((x) => (x.key === k.key ? { ...x, category: x.category === "EXPERIENCE" ? "PRODUCT_SERVICE" : "EXPERIENCE" } : x)),
                        )
                      }
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        k.category === "EXPERIENCE" ? "bg-accent/20 text-foreground" : "bg-primary/10 text-primary",
                      )}
                      aria-label={`Switch category for ${k.label}`}
                    >
                      {k.category === "EXPERIENCE" ? "Experience" : "Product"}
                    </button>
                    <button
                      type="button"
                      onClick={() => set("keywords", values.keywords.filter((x) => x.key !== k.key))}
                      className="rounded-full p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={`Remove ${k.label}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      </div>

      <div className="sticky bottom-0 flex flex-col gap-3 rounded-b-2xl border-t border-border bg-card/95 px-5 py-4 backdrop-blur sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div className="min-h-5 text-sm" aria-live="polite">
          {saveError ? (
            <span className="flex items-center gap-2 font-medium text-destructive" data-testid="status-save-error">
              <AlertTriangle className="h-4 w-4" /> {saveError}
            </span>
          ) : saving ? (
            <span className="text-muted-foreground">Saving...</span>
          ) : (
            <Badge variant="outline" className="font-normal text-muted-foreground">Internal setup only. Nothing is sent to the business.</Badge>
          )}
        </div>
        <Button type="submit" disabled={saving} className="sm:min-w-40" data-testid="button-save-business">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          {saveError ? "Retry save" : mode === "create" ? "Create business" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
