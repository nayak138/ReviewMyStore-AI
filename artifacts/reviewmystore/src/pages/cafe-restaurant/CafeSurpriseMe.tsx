import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { BRAND_LOGO_LIGHT } from "@/components/brand-logo";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import { ArrowLeft, Check, ChevronDown, CircleHelp, Drumstick, Leaf, LoaderCircle, Minus, Plus, RotateCw, Sparkles, UtensilsCrossed } from "lucide-react";
import {
  getGetCafeSurpriseMeSettingsQueryKey,
  getGetPublicCafeSurpriseMeSettingsQueryKey,
  getGetCafeRestaurantMenuQueryKey,
  useCreatePublicCafeSurpriseMeRecommendation,
  useGetCafeRestaurantMenu,
  useGetCafeSurpriseMeSettings,
  useGetPublicCafeSurpriseMeSettings,
  useRevalidatePublicCafeSurpriseMeRecommendation,
  useUpdateCafeSurpriseMeSettings,
  type CafeSurpriseMeManagementInput,
  type CafeSurpriseMeRequest,
  type CafeSurpriseMeResult,
  type CafeSurpriseMeDiet,
  type CafeSurpriseMeMealStyle,
  type CafeSurpriseMeCourse,
} from "@workspace/api-client-react";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

const panel = "rounded-2xl border border-[#dce2d9] bg-[#fbfaf5]";
const field = "mt-1 h-10 w-full rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm text-[#263b3a] outline-none focus:ring-2 focus:ring-[#527a70]/30 disabled:opacity-60";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#36564e] px-4 text-sm font-semibold text-[#fbfaf5] transition hover:bg-[#29463f] disabled:cursor-not-allowed disabled:opacity-50";
const quietButton = "inline-flex min-h-9 items-center justify-center rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-xs font-semibold text-[#36564e] hover:bg-[#f1f4ec]";
const currency = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);

const diets: { value: CafeSurpriseMeDiet; label: string; shortLabel: string }[] = [
  { value: "VEG", label: "Vegetarian", shortLabel: "Veg" },
  { value: "NON_VEG", label: "Non-vegetarian", shortLabel: "Non-veg" },
  { value: "BOTH", label: "Either", shortLabel: "Both" },
];
const styles: { value: CafeSurpriseMeMealStyle; label: string }[] = [
  { value: "FULL_MEAL", label: "Full meal" }, { value: "SNACKS", label: "Snacks" }, { value: "BEVERAGES", label: "Beverages" }, { value: "ANYTHING", label: "Anything" },
];
const quickRequests = ["No rice", "Two mocktails", "Light / less spicy", "Dessert for everyone", "More starters, fewer mains", "No mushrooms", "Prefer North Indian"];
const totalBudgetShortcuts = [50_000, 100_000, 150_000, 250_000];
const perPersonBudgetShortcuts = [30_000, 50_000, 80_000, 120_000];
const defaultBudgetForSettings = (minPaise: number, maxPaise: number) =>
  Math.min(maxPaise, Math.max(minPaise, 100_000));
const defaultPartySizeForSettings = (minSize: number, maxSize: number) =>
  Math.min(maxSize, Math.max(minSize, 2));

function ToggleRow({ title, note, checked, onChange, disabled, testId }: { title: string; note?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean; testId: string }) {
  return <label className="flex cursor-pointer items-start gap-3 py-2 text-sm">
    <input data-testid={testId} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#527a70]" />
    <span><span className="font-medium text-[#304842]">{title}</span>{note && <span className="mt-0.5 block text-xs leading-5 text-[#7b8981]">{note}</span>}</span>
  </label>;
}

export function CafeSurpriseMeManager({ profileId, slug, canManage }: { profileId: string; slug: string; canManage: boolean }) {
  const cache = useQueryClient();
  const query = useGetCafeSurpriseMeSettings(profileId, {
    query: { enabled: !!profileId, queryKey: getGetCafeSurpriseMeSettingsQueryKey(profileId) },
  });
  const menu = useGetCafeRestaurantMenu(profileId, { query: { queryKey: getGetCafeRestaurantMenuQueryKey(profileId) } });
  const current = query.data;
  const [form, setForm] = useState<CafeSurpriseMeManagementInput | null>(null);
  const [saveMessage, setSaveMessage] = useState("");

  useEffect(() => {
    if (current) setForm({ ...current.settings, categoryMetadata: current.settings.categoryMetadata.map((entry) => ({ ...entry, cuisineTags: [...entry.cuisineTags] })), itemMetadata: current.settings.itemMetadata.map((entry) => ({ ...entry, verifiedIngredients: [...entry.verifiedIngredients], verifiedAllergenAbsence: [...entry.verifiedAllergenAbsence] })) });
  }, [current?.settingsVersion]);

  const save = useUpdateCafeSurpriseMeSettings({
    mutation: {
      onSuccess: async () => {
        await cache.invalidateQueries({ queryKey: getGetCafeSurpriseMeSettingsQueryKey(profileId) });
        await cache.invalidateQueries({ queryKey: getGetPublicCafeSurpriseMeSettingsQueryKey(slug) });
        setSaveMessage("Surprise Me settings saved.");
      },
      onError: (error) => setSaveMessage(error.message || "Settings could not be saved. Try again."),
    },
  });
  const categories = [...(menu.data?.categories ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const menuItems = categories.flatMap((category) => category.items.map((item) => ({ ...item, categoryName: category.name })));

  if (query.isLoading || menu.isLoading) return <section className={`${panel} p-5`} role="status" aria-label="Loading Surprise Me settings"><div className="h-5 w-48 animate-pulse rounded bg-[#e5ebe2]" /><div className="mt-4 h-24 animate-pulse rounded-xl bg-[#e5ebe2]" /></section>;
  if (query.isError || menu.isError || !current || !form) return <section className={`${panel} p-5`} role="alert"><h3 className="cafe-display text-xl">Surprise Me settings unavailable</h3><p className="mt-2 text-sm text-[#71827b]">Settings and current menu details could not be loaded.</p><button className={`${quietButton} mt-4`} onClick={() => { void query.refetch(); void menu.refetch(); }} data-testid="button-retry-surprise-management">Try again</button></section>;

  const change = (patch: Partial<CafeSurpriseMeManagementInput>) => setForm((value) => value ? { ...value, ...patch } : value);
  const checkedToggle = (key: "allowedDiets" | "mealStyles", item: CafeSurpriseMeDiet | CafeSurpriseMeMealStyle) => {
    const values = form[key] as string[];
    const next = values.includes(item) ? values.filter((value) => value !== item) : [...values, item];
    change({ [key]: next } as Partial<CafeSurpriseMeManagementInput>);
  };
  const categoryMeta = (categoryId: string) => form.categoryMetadata.find((entry) => entry.categoryId === categoryId);
  const itemMeta = (itemId: string, variantId: string | null) => form.itemMetadata.find((entry) => entry.itemId === itemId && entry.variantId === variantId);
  const updateCategoryMeta = (categoryId: string, patch: Partial<CafeSurpriseMeManagementInput["categoryMetadata"][number]>) => {
    const existing = categoryMeta(categoryId);
    const next = existing ? form.categoryMetadata.map((entry) => entry.categoryId === categoryId ? { ...entry, ...patch } : entry) : [...form.categoryMetadata, { categoryId, cuisineTags: [], course: null, ...patch }];
    change({ categoryMetadata: next });
  };
  const updateItemMeta = (itemId: string, variantId: string | null, patch: Partial<CafeSurpriseMeManagementInput["itemMetadata"][number]>) => {
    const existing = itemMeta(itemId, variantId);
    const next = existing ? form.itemMetadata.map((entry) => entry.itemId === itemId && entry.variantId === variantId ? { ...entry, ...patch } : entry) : [...form.itemMetadata, { itemId, variantId, servesPeople: null, servingNote: null, ingredientListComplete: false, verifiedIngredients: [], verifiedAllergenAbsence: [], ...patch }];
    change({ itemMetadata: next });
  };
  const saveDisabled = !canManage || save.isPending || !form.allowedDiets.length || !form.mealStyles.length || form.minPartySize > form.maxPartySize || form.minBudgetPaise > form.maxBudgetPaise;

  return <section className={`${panel} p-5 sm:p-7`} aria-labelledby="surprise-me-manager-heading" data-testid="panel-surprise-me-settings">
    <header className="flex flex-col justify-between gap-3 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-start">
      <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Menu assistant</p><h2 id="surprise-me-manager-heading" className="cafe-display mt-1 text-3xl">Surprise Me</h2><p className="mt-1 max-w-xl text-sm leading-6 text-[#71827b]">Choose which published menu details the assistant may use. Recommendations use your published menu, not private drafts.</p></div>
      {current.usage && <p className="rounded-lg bg-[#f3f5ee] px-3 py-2 text-xs text-[#66786f]">{current.usage.remainingRequestsToday} recommendations left today</p>}
    </header>
    {!canManage && <p className="mt-4 rounded-xl border border-[#e6e8da] bg-[#f5f5eb] p-3 text-sm text-[#66786f]">View access · Settings are read-only. Ask an owner or manager to make changes.</p>}

    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl bg-[#f5f6ef] p-4">
        <h3 className="text-sm font-semibold text-[#36564e]">Guest controls</h3>
        <ToggleRow title="Enable Surprise Me" note="Keep this off until you are ready to publish the feature." checked={form.enabled} disabled={!canManage} onChange={(enabled) => change({ enabled, customPreferencesEnabled: enabled ? true : form.customPreferencesEnabled })} testId="toggle-surprise-me-enabled" />
        <ToggleRow title="Allow custom preferences" note="Defaults on when you enable Surprise Me." checked={form.customPreferencesEnabled} disabled={!canManage || !form.enabled} onChange={(customPreferencesEnabled) => change({ customPreferencesEnabled })} testId="toggle-surprise-me-custom-preferences" />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-[#64766d]">Party size, min<input className={field} type="number" min={1} max={12} value={form.minPartySize} disabled={!canManage} onChange={(event) => change({ minPartySize: Number(event.target.value) })} data-testid="input-surprise-party-min" /></label>
          <label className="text-xs font-semibold text-[#64766d]">Party size, max<input className={field} type="number" min={1} max={12} value={form.maxPartySize} disabled={!canManage} onChange={(event) => change({ maxPartySize: Number(event.target.value) })} data-testid="input-surprise-party-max" /></label>
          <label className="text-xs font-semibold text-[#64766d]">Budget, min (₹)<input className={field} type="number" min={1} step="0.01" value={(form.minBudgetPaise / 100).toFixed(2)} disabled={!canManage} onChange={(event) => change({ minBudgetPaise: Math.round(Number(event.target.value) * 100) })} data-testid="input-surprise-budget-min" /></label>
          <label className="text-xs font-semibold text-[#64766d]">Budget, max (₹)<input className={field} type="number" min={1} step="0.01" value={(form.maxBudgetPaise / 100).toFixed(2)} disabled={!canManage} onChange={(event) => change({ maxBudgetPaise: Math.round(Number(event.target.value) * 100) })} data-testid="input-surprise-budget-max" /></label>
        </div>
        <fieldset className="mt-4"><legend className="text-xs font-semibold text-[#64766d]">Diet options</legend><div className="mt-1 flex flex-wrap gap-x-4">{diets.map((option) => <label key={option.value} className="flex items-center gap-2 py-1 text-xs"><input type="checkbox" checked={form.allowedDiets.includes(option.value)} disabled={!canManage} onChange={() => checkedToggle("allowedDiets", option.value)} className="accent-[#527a70]" />{option.label}</label>)}</div></fieldset>
        <fieldset className="mt-3"><legend className="text-xs font-semibold text-[#64766d]">Meal styles</legend><div className="mt-1 flex flex-wrap gap-x-4">{styles.map((option) => <label key={option.value} className="flex items-center gap-2 py-1 text-xs"><input type="checkbox" checked={form.mealStyles.includes(option.value)} disabled={!canManage} onChange={() => checkedToggle("mealStyles", option.value)} className="accent-[#527a70]" />{option.label}</label>)}</div></fieldset>
        <ToggleRow title="Tax-inclusive prices confirmed" note="Only select this when published prices include applicable taxes." checked={form.taxInclusiveConfirmed} disabled={!canManage} onChange={(taxInclusiveConfirmed) => change({ taxInclusiveConfirmed })} testId="toggle-surprise-tax-confirmed" />
        <ToggleRow title="Prioritize Chef's Specials" checked={form.prioritizeChefSpecials} disabled={!canManage} onChange={(prioritizeChefSpecials) => change({ prioritizeChefSpecials })} testId="toggle-surprise-chef-specials" />
        <ToggleRow title="Prefer category variety" checked={form.preferCategoryDiversity} disabled={!canManage} onChange={(preferCategoryDiversity) => change({ preferCategoryDiversity })} testId="toggle-surprise-category-diversity" />
      </div>
      <div className="rounded-xl bg-[#f5f6ef] p-4">
        <h3 className="text-sm font-semibold text-[#36564e]">Exclude from suggestions</h3>
        <p className="mt-1 text-xs leading-5 text-[#7b8981]">Excluded sections and dishes stay on your menu; they are simply not used for Surprise Me.</p>
        <div className="mt-3 max-h-56 space-y-1 overflow-auto rounded-lg border border-[#e1e7df] bg-[#fffefa] p-2">
          {categories.length === 0 && <p className="p-2 text-xs text-[#7b8981]">Add menu sections first.</p>}
          {categories.map((category) => <div key={category.id} className="border-b border-[#edf0e9] pb-2">
            <label className="flex items-center gap-2 py-1.5 text-sm font-medium"><input type="checkbox" checked={form.excludedCategoryIds.includes(category.id)} disabled={!canManage} onChange={(event) => change({ excludedCategoryIds: event.target.checked ? [...form.excludedCategoryIds, category.id] : form.excludedCategoryIds.filter((id) => id !== category.id) })} className="accent-[#527a70]" />{category.name}</label>
            {!form.excludedCategoryIds.includes(category.id) && category.items.map((item) => <label key={item.id} className="ml-5 flex items-center gap-2 py-1 text-xs text-[#64766d]"><input type="checkbox" checked={form.excludedItemIds.includes(item.id)} disabled={!canManage} onChange={(event) => change({ excludedItemIds: event.target.checked ? [...form.excludedItemIds, item.id] : form.excludedItemIds.filter((id) => id !== item.id) })} className="accent-[#527a70]" />{item.name}</label>)}
          </div>)}
        </div>
      </div>
    </div>

    <details className="mt-5 rounded-xl border border-[#e2e7df] bg-[#fffefa]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold text-[#36564e]"><span>Optional menu details</span><ChevronDown className="h-4 w-4" /></summary>
      <div className="space-y-5 border-t border-[#e9ede6] p-4">
        <p className="text-xs leading-5 text-[#7b8981]">These details are optional. Ingredient and allergen statements are only treated as verified when a manager explicitly confirms them.</p>
        {categories.map((category) => {
          const meta = categoryMeta(category.id);
          return <div key={category.id} className="rounded-lg border border-[#e5eae2] p-3">
            <h4 className="text-sm font-semibold">{category.name}</h4>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[#64766d]">Cuisine tags, comma separated<input className={field} disabled={!canManage} value={meta?.cuisineTags.join(", ") ?? ""} onChange={(event) => updateCategoryMeta(category.id, { cuisineTags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 10) })} placeholder="North Indian, Punjabi" data-testid={`input-category-cuisine-${category.id}`} /></label>
              <label className="text-xs font-semibold text-[#64766d]">Course<select className={field} disabled={!canManage} value={meta?.course ?? ""} onChange={(event) => updateCategoryMeta(category.id, { course: (event.target.value || null) as CafeSurpriseMeCourse })} data-testid={`select-category-course-${category.id}`}><option value="">Not specified</option>{["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"].map((course) => <option key={course} value={course}>{course[0] + course.slice(1).toLowerCase()}</option>)}</select></label>
            </div>
            {category.items.map((item) => item.variants.map((variant) => {
              const itemData = itemMeta(item.id, variant.id);
              return <div key={`${item.id}-${variant.id}`} className="mt-3 rounded-lg bg-[#f6f7f1] p-3">
                <p className="text-xs font-semibold text-[#36564e]">{item.name} · {variant.label}</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-[#64766d]">Serves (people)<input className={field} type="number" min={1} max={50} disabled={!canManage} value={itemData?.servesPeople ?? ""} onChange={(event) => updateItemMeta(item.id, variant.id, { servesPeople: event.target.value ? Number(event.target.value) : null })} data-testid={`input-item-serves-${item.id}-${variant.id}`} /></label>
                  <label className="text-xs font-semibold text-[#64766d]">Serving note<input className={field} maxLength={240} disabled={!canManage} value={itemData?.servingNote ?? ""} onChange={(event) => updateItemMeta(item.id, variant.id, { servingNote: event.target.value || null })} placeholder="e.g. small plates for sharing" data-testid={`input-item-serving-note-${item.id}-${variant.id}`} /></label>
                </div>
                <ToggleRow title="Ingredient list is complete" checked={itemData?.ingredientListComplete ?? false} disabled={!canManage} onChange={(ingredientListComplete) => updateItemMeta(item.id, variant.id, { ingredientListComplete })} testId={`toggle-item-ingredients-complete-${item.id}-${variant.id}`} />
                <label className="mt-1 block text-xs font-semibold text-[#64766d]">Verified ingredients, comma separated<input className={field} disabled={!canManage} value={itemData?.verifiedIngredients.join(", ") ?? ""} onChange={(event) => updateItemMeta(item.id, variant.id, { verifiedIngredients: event.target.value.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 40) })} placeholder="Only enter ingredients you have checked" data-testid={`input-item-verified-ingredients-${item.id}-${variant.id}`} /></label>
                <label className="mt-2 block text-xs font-semibold text-[#64766d]">Verified allergen absences, comma separated<input className={field} disabled={!canManage} value={itemData?.verifiedAllergenAbsence.join(", ") ?? ""} onChange={(event) => updateItemMeta(item.id, variant.id, { verifiedAllergenAbsence: event.target.value.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 24) })} placeholder="Only confirm absences you have checked" data-testid={`input-item-verified-allergen-absence-${item.id}-${variant.id}`} /></label>
              </div>;
            }))}
          </div>;
        })}
        {menuItems.length === 0 && <p className="text-sm text-[#71827b]">Published menu items will appear here after you add them to the menu.</p>}
      </div>
    </details>
    <div className="mt-5 flex flex-col gap-3 border-t border-[#e6e9e1] pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[#71827b]" role="status" data-testid="status-surprise-me-save">{saveMessage || `Settings version ${current.settingsVersion}`}</p>
      {canManage && <button className={button} disabled={saveDisabled} onClick={() => { setSaveMessage(""); save.mutate({ profileId, data: form }); }} data-testid="button-save-surprise-me-settings">{save.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Save Surprise Me settings</button>}
    </div>
  </section>;
}

type GuestForm = { partySize: number; diet: CafeSurpriseMeDiet; budgetMode: "TOTAL" | "PER_PERSON"; budgetPaise: number; mealStyle: CafeSurpriseMeMealStyle; allergenExclusions: string[]; customRequest: string };
const joinRequest = (existing: string, addition: string) => [existing.trim(), addition].filter(Boolean).join(existing.trim() ? "; " : "").slice(0, 300);

export default function CafeSurpriseMe() {
  const { slug = "" } = useParams<{ slug: string }>();
  const settingsQuery = useGetPublicCafeSurpriseMeSettings(slug, { query: { enabled: !!slug, queryKey: getGetPublicCafeSurpriseMeSettingsQueryKey(slug) } });
  const settings = settingsQuery.data;
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (settings && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "surprise_me");
    }
  }, [settings, slug]);
  const [form, setForm] = useState<GuestForm | null>(null);
  const [result, setResult] = useState<CafeSurpriseMeResult | null>(null);
  const [staffCurrent, setStaffCurrent] = useState(false);
  const [message, setMessage] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setForm((previous) => previous ?? {
      partySize: defaultPartySizeForSettings(settings.minPartySize, settings.maxPartySize),
      diet: settings.allowedDiets[0] ?? "VEG",
      budgetMode: "TOTAL",
      budgetPaise: defaultBudgetForSettings(settings.minBudgetPaise, settings.maxBudgetPaise),
      mealStyle: settings.mealStyles[0] ?? "ANYTHING",
      allergenExclusions: [],
      customRequest: "",
    });
  }, [settings?.menuRevision]);

  const create = useCreatePublicCafeSurpriseMeRecommendation({ mutation: { onSuccess: (value) => { setResult(value); setStaffCurrent(false); setMessage(""); }, onError: (error) => setMessage(error.message || "We could not make a spread just now. Please try again.") } });
  const revalidate = useRevalidatePublicCafeSurpriseMeRecommendation({ mutation: { onSuccess: (value) => {
    if (value.status === "RECOMMENDED" && value.recommendationToken) { setResult(value); setStaffCurrent(true); setMessage("This recommendation is current against the published menu."); }
    else { setResult(value); setStaffCurrent(false); setMessage(value.message || "The menu has changed. Please make a fresh recommendation."); }
  }, onError: (error) => { setStaffCurrent(false); setMessage(error.message || "This recommendation could not be checked. Please request a new one."); } } });
  const formValid = useMemo(() => !!form && form.partySize >= (settings?.minPartySize ?? 1) && form.partySize <= (settings?.maxPartySize ?? 12) && form.budgetPaise >= (settings?.minBudgetPaise ?? 1) && form.budgetPaise <= (settings?.maxBudgetPaise ?? 100000000), [form, settings]);

  if (settingsQuery.isLoading) return <main className="cafe-page guest-v2 guest-state min-h-[100dvh] bg-[#faf9f6] px-4 py-8" role="status" aria-label="Loading Surprise Me"><div className="mx-auto max-w-xl animate-pulse"><div className="h-8 w-56 rounded bg-[#e6e5df]" /><div className="mt-5 h-72 rounded-2xl bg-[#e6e5df]" /></div></main>;
  if (settingsQuery.isError || !settings) {
    const err = settingsQuery.error as { status?: number; data?: { code?: string; message?: string } } | null;
    const isUnavailable = err?.status === 404 || err?.data?.code === "NOT_FOUND";
    return (
      <main className="cafe-page guest-v2 guest-state flex min-h-[100dvh] items-center justify-center bg-[#faf9f6] px-4">
        <section className={`${panel} max-w-md p-7 text-center`} role={isUnavailable ? "status" : "alert"} data-testid={isUnavailable ? "status-surprise-unavailable" : "error-surprise-settings"}>
          <h1 className="cafe-display text-3xl">Surprise Me is unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-[#535650]">
            {isUnavailable
              ? err?.data?.message || "Surprise Me is currently turned off at this Cafe."
              : "We could not load the current menu settings."}
          </p>
          {isUnavailable ? (
            <Link href={`/cafe/${slug}`} className={`${quietButton} mt-5 inline-flex`} data-testid="button-back-to-cafe">
              <ArrowLeft className="h-4 w-4" />
              Back to Cafe
            </Link>
          ) : (
            <button className={`${quietButton} mt-5`} onClick={() => settingsQuery.refetch()} data-testid="button-retry-surprise-settings">
              Try again
            </button>
          )}
        </section>
      </main>
    );
  }
  if (!form) return null;

  const requestFromForm = (previousRecommendationToken: string | null): CafeSurpriseMeRequest => ({
    ...form,
    customRequest: settings.customPreferencesEnabled ? form.customRequest : "",
    previousRecommendationToken,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formValid) { setMessage("Choose a party size and budget within this cafe's published range."); return; }
    setMessage("");
    create.mutate({ slug, data: requestFromForm(result?.recommendationToken ?? null) });
  };
  const showStaff = () => {
    if (!result?.recommendationToken) return;
    setMessage("");
    revalidate.mutate({ slug, data: { recommendationToken: result.recommendationToken, request: requestFromForm(result.recommendationToken) } });
  };
  const update = (patch: Partial<GuestForm>) => setForm((value) => value ? { ...value, ...patch } : value);
  const budgetShortcuts = (form.budgetMode === "TOTAL" ? totalBudgetShortcuts : perPersonBudgetShortcuts).filter(
    (amount) => amount >= settings.minBudgetPaise && amount <= settings.maxBudgetPaise,
  );
  const setBudgetMode = (mode: GuestForm["budgetMode"]) => {
    const target = mode === "PER_PERSON" ? 50_000 : 100_000;
    const nextBudget = Math.min(settings.maxBudgetPaise, Math.max(settings.minBudgetPaise, target));
    update({ budgetMode: mode, budgetPaise: nextBudget });
  };
  const stepParty = (delta: number) => {
    const next = Math.min(settings.maxPartySize, Math.max(settings.minPartySize, (Number.isFinite(form.partySize) ? form.partySize : settings.minPartySize) + delta));
    update({ partySize: next });
  };
  const dietIcon = (value: CafeSurpriseMeDiet) => {
    if (value === "VEG") return <Leaf className="h-4 w-4 text-[#2f7d4d]" />;
    if (value === "NON_VEG") return <Drumstick className="h-4 w-4 text-[#a34d39]" />;
    return <UtensilsCrossed className="h-4 w-4 text-[#242724]" />;
  };
  return <main className="cafe-page guest-v2 guest-surprise min-h-[100dvh] px-4 pb-10 pt-4 sm:px-6 sm:pt-7">
    <div className="mx-auto max-w-xl">
      <header className="guest-topline"><Link href={`/cafe/${slug}`} className="guest-back" data-testid="link-surprise-back-cafe"><ArrowLeft size={20} aria-hidden="true" /> Cafe home</Link><a href="/" aria-label="5-STAR.AI home"><img src={BRAND_LOGO_LIGHT} alt="5-STAR.AI" width={800} height={200} className="guest-brand" /></a></header>
      <header className="guest-surprise-intro">
        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[.18em] text-[#535650]"><Sparkles className="h-3.5 w-3.5" /> {settings.cafeName}</div>
        <h1 className="guest-surprise-title">Surprise Me</h1><p>Tell us what you feel like. We’ll suggest a spread from the restaurant’s published menu.</p>
      </header>
      <form onSubmit={submit} className="guest-surprise-form space-y-4" data-testid="form-surprise-me">
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e3e8e0] bg-[#f7f8f2] px-3.5 py-2.5">
          <div>
            <label htmlFor="surprise-party-size" className="text-xs font-semibold text-[#304842]">Guests</label>
            <p className="text-[10px] text-[#535650]">{settings.minPartySize}–{settings.maxPartySize} people</p>
          </div>
          <div className="inline-flex items-center gap-1.5">
            <button type="button" aria-label="Decrease guests" disabled={form.partySize <= settings.minPartySize} onClick={() => stepParty(-1)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#d5ded5] bg-[#fffefa] text-[#242724] transition hover:bg-[#edf1e9] disabled:opacity-40" data-testid="button-party-decrement"><Minus className="h-4 w-4" /></button>
            <input id="surprise-party-size" aria-label="Number of guests" type="number" min={settings.minPartySize} max={settings.maxPartySize} value={form.partySize} onChange={(event) => update({ partySize: Number(event.target.value) })} className="h-9 w-14 rounded-lg border border-[#d5ded5] bg-[#fffefa] text-center text-sm font-semibold text-[#263b3a] outline-none focus:ring-2 focus:ring-[#4b514b]/30" data-testid="input-surprise-party-size" />
            <button type="button" aria-label="Increase guests" disabled={form.partySize >= settings.maxPartySize} onClick={() => stepParty(1)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#d5ded5] bg-[#fffefa] text-[#242724] transition hover:bg-[#edf1e9] disabled:opacity-40" data-testid="button-party-increment"><Plus className="h-4 w-4" /></button>
          </div>
        </div>

        <fieldset>
          <legend className="text-xs font-semibold text-[#64766d]">Diet</legend>
          <div className="mt-1.5 grid grid-cols-3 gap-2">
            {settings.allowedDiets.map((diet) => {
              const active = form.diet === diet;
              const option = diets.find((entry) => entry.value === diet);
              return <button type="button" key={diet} aria-pressed={active} onClick={() => update({ diet })} className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition ${active ? "border-[#242724] bg-[#eeece6] text-[#263b3a] ring-1 ring-[#242724]" : "border-[#d8e0d6] bg-[#fffefa] text-[#5e726a] hover:bg-[#f4f6ef]"}`} data-testid={`button-diet-${diet.toLowerCase()}`}>
                {dietIcon(diet)}
                <span>{option?.shortLabel ?? diet}</span>
              </button>;
            })}
          </div>
        </fieldset>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="surprise-budget-input" className="text-xs font-semibold text-[#64766d]">Budget (₹)</label>
            <div className="inline-flex rounded-lg border border-[#d5ded5] bg-[#f2f4ec] p-0.5" role="group" aria-label="Budget mode">
              {([["TOTAL", "Total table"], ["PER_PERSON", "Per person"]] as const).map(([mode, label]) => {
                const active = form.budgetMode === mode;
                return <button type="button" key={mode} aria-pressed={active} onClick={() => setBudgetMode(mode)} className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${active ? "bg-[#242724] text-[#ffffff]" : "text-[#5e726a] hover:text-[#263b3a]"}`} data-testid={`button-budget-mode-${mode.toLowerCase()}`}>{label}</button>;
              })}
            </div>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <input id="surprise-budget-input" className={`${field} mt-0`} type="number" min={settings.minBudgetPaise / 100} max={settings.maxBudgetPaise / 100} step="1" value={Math.round(form.budgetPaise / 100)} onChange={(event) => update({ budgetPaise: Math.round(Number(event.target.value) * 100) })} data-testid="input-surprise-budget" />
            <span className="shrink-0 text-[10px] text-[#535650]">₹{(settings.minBudgetPaise / 100).toFixed(0)}–₹{(settings.maxBudgetPaise / 100).toFixed(0)}</span>
          </div>
          {budgetShortcuts.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">
            {budgetShortcuts.map((amount) => {
              const active = form.budgetPaise === amount;
              return <button type="button" key={amount} onClick={() => update({ budgetPaise: amount })} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${active ? "border-[#242724] bg-[#242724] text-[#ffffff]" : "border-[#dce4d9] bg-[#f4f6ef] text-[#5c7068] hover:bg-[#e9efe5]"}`} data-testid={`button-budget-chip-${amount / 100}`}>₹{(amount / 100).toLocaleString("en-IN")}</button>;
            })}
          </div>}
        </div>

        <fieldset>
          <legend className="text-xs font-semibold text-[#64766d]">Meal preference</legend>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {settings.mealStyles.map((style) => {
              const active = form.mealStyle === style;
              return <button type="button" key={style} aria-pressed={active} onClick={() => update({ mealStyle: style })} className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${active ? "border-[#242724] bg-[#eeece6] text-[#263b3a] ring-1 ring-[#242724]" : "border-[#d8e0d6] bg-[#fffefa] text-[#5e726a] hover:bg-[#f4f6ef]"}`} data-testid={`button-meal-style-${style.toLowerCase()}`}>{styles.find((option) => option.value === style)?.label ?? style}</button>;
            })}
          </div>
        </fieldset>

        {settings.customPreferencesEnabled && <div>
          <label htmlFor="surprise-custom-request" className="flex items-center gap-1.5 text-xs font-semibold text-[#64766d]">Any special requests?<CircleHelp className="h-3.5 w-3.5 text-[#535650]" /></label>
          <textarea id="surprise-custom-request" maxLength={300} value={form.customRequest} onChange={(event) => update({ customRequest: event.target.value.slice(0, 300) })} placeholder="I want Tandoori starters and Chinese main course." className="mt-1 min-h-16 w-full resize-y rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 py-2 text-sm text-[#263b3a] outline-none placeholder:text-[#646760] focus:ring-2 focus:ring-[#4b514b]/30" data-testid="textarea-surprise-custom-request" />
          <div className="mt-1 flex justify-between text-[10px] text-[#535650]"><span>Optional</span><span data-testid="text-surprise-character-count">{form.customRequest.length}/300</span></div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{quickRequests.map((chip) => <button type="button" key={chip} className="rounded-full border border-[#dce4d9] bg-[#f4f6ef] px-2.5 py-1 text-[10px] font-medium text-[#60756d] hover:bg-[#e9efe5]" onClick={() => update({ customRequest: joinRequest(form.customRequest, chip) })} data-testid={`button-add-request-${chip.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}>{chip}</button>)}</div>
        </div>}
        {settings.allergenOptions.length > 0 && <details className="rounded-lg border border-[#e5eae2] px-3">
          <summary className="cursor-pointer py-2.5 text-xs font-semibold text-[#64766d]">Ingredients to avoid</summary>
          <div className="flex flex-wrap gap-x-4 gap-y-2 pb-2.5">{settings.allergenOptions.map((allergen) => <label key={allergen} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.allergenExclusions.includes(allergen)} onChange={(event) => update({ allergenExclusions: event.target.checked ? [...form.allergenExclusions, allergen] : form.allergenExclusions.filter((entry) => entry !== allergen) })} className="accent-[#4b514b]" />{allergen}</label>)}</div>
          <p className="pb-2.5 text-[11px] leading-5 text-[#635244]">Not an allergen safety guarantee. Please confirm with staff.</p>
        </details>}
        <div className="rounded-lg bg-[#f4f6ef] px-3 py-2 text-[11px] leading-4 text-[#535650]">Quantities are suggestions unless verified serving info is shown. Confirm portions and allergens with staff.</div>
        <button type="submit" className={`${button} guest-surprise-submit w-full`} disabled={!formValid || create.isPending} data-testid="button-get-surprise-recommendation">{create.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Find a spread</button>
        {message && <p className={`text-sm leading-5 ${message.toLowerCase().includes("could not") || message.toLowerCase().includes("changed") ? "text-[#9b5b47]" : "text-[#4b514b]"}`} role="status" data-testid="status-surprise-message">{message}</p>}
      </form>
      {create.isError && <p className="mt-3 text-sm text-[#9b5b47]" role="alert">Your request did not go through. Adjust your choices or try again.</p>}

      {result && <section className="guest-surprise-result mt-5 overflow-hidden" aria-labelledby="surprise-result-heading" data-testid="panel-surprise-result">
        <div className="border-b border-[#e6e9e1] bg-[#f1f0eb] p-4 sm:p-5">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#535650]">{result.status === "RECOMMENDED" ? "From the published menu" : "A quick menu check"}</p>
          <h2 id="surprise-result-heading" className="cafe-display mt-1 text-2xl font-medium">{result.status === "RECOMMENDED" ? "A spread for your table" : "Let’s adjust the plan"}</h2>
          <p className="mt-1 text-sm leading-6 text-[#535650]">{result.message}</p>
          {!!result.unresolvedRequirements.length && <p className="mt-2 rounded-lg bg-[#f7ead9] px-3 py-2 text-xs leading-5 text-[#86633f]">Not reflected in this spread: {result.unresolvedRequirements.join(", ")}</p>}
        </div>
        {result.status === "RECOMMENDED" && result.items.length > 0 && <div className="divide-y divide-[#edf0e9] px-4 sm:px-5">
          {result.items.map((item, index) => <article key={`${item.itemId}-${item.variantId}-${index}`} className="flex gap-3 py-4" data-testid={`row-surprise-item-${item.itemId}-${index}`}>
            {item.imageUrl && <img src={item.imageUrl} alt={item.name} onError={(event) => { event.currentTarget.style.display = "none"; }} className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-[#304842]">{item.name}</h3>{item.isChefSpecial && <span className="rounded-full bg-[#f3ead8] px-2 py-0.5 text-[9px] font-bold uppercase text-[#856b42]">Chef’s Special</span>}</div><p className="mt-0.5 text-xs text-[#535650]">{[item.categoryName, item.course?.toLowerCase(), item.cuisineTags.join(", "), item.variantLabel].filter(Boolean).join(" · ")}</p><p className="mt-1 text-xs text-[#66786f]">Qty {item.quantity}{item.servesPeople ? ` · verified serves ${item.servesPeople}` : ""}{item.portionLabel ? ` · ${item.portionLabel}` : ""}{item.servingNote ? ` · ${item.servingNote}` : ""}</p><p className="mt-1 text-xs text-[#535650]">{currency(item.unitPricePaise)} each</p></div>
            <div className="shrink-0 text-right text-sm font-semibold text-[#242724]">{currency(item.lineTotalPaise)}</div>
          </article>)}
        </div>}
        {result.status === "RECOMMENDED" && <div className="grid grid-cols-2 gap-3 border-t border-[#e6e9e1] p-4 text-xs sm:grid-cols-4 sm:px-5">
          <div><p className="text-[#535650]">Table budget</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.tableBudgetPaise)}</p></div>
          <div><p className="text-[#535650]">Menu subtotal</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.subtotalPaise)}</p></div>
          <div><p className="text-[#535650]">Remaining</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.remainingPaise)}</p></div>
          <div><p className="text-[#535650]">Per person</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.perPersonPaise)}</p></div>
        </div>}
        <div className="flex flex-col gap-3 border-t border-[#e6e9e1] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="max-w-sm text-[11px] leading-5 text-[#535650]">{result.taxInclusiveConfirmed ? "Prices are marked tax-inclusive by the cafe." : "Tax inclusion has not been confirmed by the cafe."} Quantities are suggestions; confirm portions and ingredient details with staff.</p>
          <div className="flex gap-2">
            <button className={quietButton} type="button" disabled={create.isPending} onClick={() => { setStaffCurrent(false); create.mutate({ slug, data: requestFromForm(result.recommendationToken) }); }} data-testid="button-try-another-spread"><RotateCw className="mr-1.5 h-3.5 w-3.5" />Try another</button>
            <button className={button} type="button" disabled={!result.recommendationToken || revalidate.isPending} onClick={showStaff} data-testid="button-show-staff">{revalidate.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : staffCurrent ? <Check className="h-4 w-4" /> : null}{staffCurrent ? "Current" : "Show staff"}</button>
          </div>
        </div>
        {!staffCurrent && result.status === "RECOMMENDED" && <p className="px-4 pb-4 text-[10px] text-[#535650] sm:px-5">Show staff checks this suggestion against the current published menu before you share it.</p>}
      </section>}
    </div>
  </main>;
}
