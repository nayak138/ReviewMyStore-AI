import { servingFact, verifiedDraftItem } from "./menuServing";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { guestThemeStyle } from "./guestTheme";
import { GuestFeatureHeader } from "./GuestFeatureArt";
import "./guest-feature-v3.css";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import { ArrowLeft, ChevronDown, Drumstick, Leaf, LoaderCircle, Minus, Plus, RotateCw, Sparkles, UtensilsCrossed, Users, Coins, ConciergeBell, PenLine } from "lucide-react";
import {
  getGetCafeSurpriseMeSettingsQueryKey,
  getGetPublicCafeSurpriseMeSettingsQueryKey,
  getGetCafeRestaurantMenuQueryKey,
  useCreatePublicCafeSurpriseMeRecommendation,
  useGetCafeRestaurantMenu,
  useGetCafeSurpriseMeSettings,
  useGetPublicCafeSurpriseMeSettings,
  useUpdateCafeSurpriseMeSettings,
  type CafeSurpriseMeManagementInput,
  type CafeSurpriseMeRequest,
  type CafeSurpriseMeResult,
  type CafeSurpriseMeDiet,
  type CafeSurpriseMeMealStyle,
} from "@workspace/api-client-react";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

const panel = "rounded-2xl border border-[#dce2d9] bg-[#fbfaf5]";
const field = "mt-1 h-10 w-full rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm text-[#263b3a] outline-none focus:ring-2 focus:ring-[#527a70]/30 disabled:opacity-60";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#36564e] px-4 text-sm font-semibold text-[#fbfaf5] transition hover:bg-[#29463f] disabled:cursor-not-allowed disabled:opacity-50";
const quietButton = "inline-flex min-h-9 items-center justify-center rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-xs font-semibold text-[#36564e] hover:bg-[#f1f4ec]";
const currency = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);
const defaultQuickRequests = [
  "No rice",
  "Two mocktails",
  "Light / less spicy",
  "Dessert for everyone",
  "More starters, fewer mains",
  "No mushrooms",
  "Prefer North Indian",
];

const diets: { value: CafeSurpriseMeDiet; label: string; shortLabel: string }[] = [
  { value: "VEG", label: "Vegetarian", shortLabel: "Veg" },
  { value: "NON_VEG", label: "Non-vegetarian", shortLabel: "Non-veg" },
  { value: "BOTH", label: "Either", shortLabel: "Both" },
];
const styles: { value: CafeSurpriseMeMealStyle; label: string }[] = [
  { value: "FULL_MEAL", label: "Full meal" }, { value: "SNACKS", label: "Snacks" }, { value: "BEVERAGES", label: "Beverages" }, { value: "ANYTHING", label: "Anything" },
];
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
    if (current) setForm({ ...current.settings, quickRequests: current.settings.quickRequests ?? defaultQuickRequests, categoryMetadata: current.settings.categoryMetadata.map((entry) => ({ ...entry, cuisineTags: [...entry.cuisineTags] })), itemMetadata: current.settings.itemMetadata.map((entry) => ({ ...entry, verifiedIngredients: [...entry.verifiedIngredients], verifiedAllergenAbsence: [...entry.verifiedAllergenAbsence] })) });
  }, [current?.settingsVersion]);

  const save = useUpdateCafeSurpriseMeSettings({
    mutation: {
      onSuccess: async () => {
        await cache.invalidateQueries({ queryKey: getGetCafeSurpriseMeSettingsQueryKey(profileId) });
        await cache.invalidateQueries({ queryKey: getGetPublicCafeSurpriseMeSettingsQueryKey(slug) });
        setSaveMessage("Waiter AI settings saved.");
      },
      onError: (error) => setSaveMessage(error.message || "Settings could not be saved. Try again."),
    },
  });
  const categories = (menu.data?.categories ?? [])
    .map(category => ({ ...category, items: category.items.map(verifiedDraftItem) }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const menuItems = categories.flatMap((category) => category.items.map((item) => ({ ...item, categoryName: category.name })));

  if (query.isLoading || menu.isLoading) return <section className={`${panel} p-5`} role="status" aria-label="Loading Waiter AI settings"><div className="h-5 w-48 animate-pulse rounded bg-[#e5ebe2]" /><div className="mt-4 h-24 animate-pulse rounded-xl bg-[#e5ebe2]" /></section>;
  if (query.isError || menu.isError || !current || !form) return <section className={`${panel} p-5`} role="alert"><h3 className="cafe-display text-xl">Waiter AI settings unavailable</h3><p className="mt-2 text-sm text-[#71827b]">Settings and current menu details could not be loaded.</p><button className={`${quietButton} mt-4`} onClick={() => { void query.refetch(); void menu.refetch(); }} data-testid="button-retry-surprise-management">Try again</button></section>;

  const change = (patch: Partial<CafeSurpriseMeManagementInput>) => setForm((value) => value ? { ...value, ...patch } : value);
  const updateQuickRequest = (index: number, value: string) => change({
    quickRequests: form.quickRequests.map((entry, entryIndex) =>
      entryIndex === index ? value : entry,
    ),
  });
  const removeQuickRequest = (index: number) => change({
    quickRequests: form.quickRequests.filter((_, entryIndex) => entryIndex !== index),
  });
  const addQuickRequest = () => {
    if (form.quickRequests.length < 12) {
      change({ quickRequests: [...form.quickRequests, ""] });
    }
  };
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
    const next = existing ? form.itemMetadata.map((entry) => entry.itemId === itemId && entry.variantId === variantId ? { ...entry, ...patch } : entry) : [...form.itemMetadata, { itemId, variantId, ingredientListComplete: false, verifiedIngredients: [], verifiedAllergenAbsence: [], ...patch }];
    change({ itemMetadata: next });
  };
  const saveDisabled = !canManage || save.isPending || !form.allowedDiets.length || !form.mealStyles.length || form.minPartySize > form.maxPartySize || form.minBudgetPaise > form.maxBudgetPaise || form.quickRequests.some((entry) => !entry.trim());

  return <section className={`${panel} p-5 sm:p-7`} aria-labelledby="surprise-me-manager-heading" data-testid="panel-surprise-me-settings">
    <header className="flex flex-col justify-between gap-3 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-start">
      <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Menu assistant</p><h2 id="surprise-me-manager-heading" className="cafe-display mt-1 text-3xl">Waiter AI</h2><p className="mt-1 max-w-xl text-sm leading-6 text-[#71827b]">Choose which published menu details the assistant may use. Recommendations use your published menu, not private drafts.</p></div>
      {current.usage && <p className="rounded-lg bg-[#f3f5ee] px-3 py-2 text-xs text-[#66786f]">{current.usage.remainingRequestsToday} recommendations left today</p>}
    </header>
    {!canManage && <p className="mt-4 rounded-xl border border-[#e6e8da] bg-[#f5f5eb] p-3 text-sm text-[#66786f]">View access · Settings are read-only. Ask an owner or manager to make changes.</p>}

    <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl bg-[#f5f6ef] p-4">
        <h3 className="text-sm font-semibold text-[#36564e]">Guest controls</h3>
        <ToggleRow title="Enable Waiter AI" note="Keep this off until you are ready to publish the feature." checked={form.enabled} disabled={!canManage} onChange={(enabled) => change({ enabled, customPreferencesEnabled: enabled ? true : form.customPreferencesEnabled })} testId="toggle-surprise-me-enabled" />
        <ToggleRow title="Allow custom preferences" note="Defaults on when you enable Waiter AI." checked={form.customPreferencesEnabled} disabled={!canManage || !form.enabled} onChange={(customPreferencesEnabled) => change({ customPreferencesEnabled })} testId="toggle-surprise-me-custom-preferences" />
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
        <div className="mt-4 rounded-xl border border-[#e2e7df] bg-[#fffefa] p-3" data-testid="panel-surprise-quick-requests">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-[#36564e]">Guest request suggestions</h4>
              <p className="mt-1 text-xs leading-5 text-[#71827b]">These chips appear below the guest’s special-request field. Add up to 12 suggestions, each up to 48 characters.</p>
            </div>
            <span className="shrink-0 text-xs text-[#71827b]" data-testid="text-surprise-quick-request-count">{form.quickRequests.length}/12</span>
          </div>
          <div className="mt-3 space-y-2">
            {form.quickRequests.map((suggestion, index) => (
              <div className="flex items-center gap-2" key={index}>
                <label className="sr-only" htmlFor={`surprise-quick-request-${index}`}>Guest request suggestion {index + 1}</label>
                <input
                  id={`surprise-quick-request-${index}`}
                  className={field}
                  value={suggestion}
                  maxLength={48}
                  disabled={!canManage}
                  onChange={(event) => updateQuickRequest(index, event.target.value)}
                  data-testid={`input-surprise-quick-request-${index}`}
                />
                <button
                  type="button"
                  className={`${quietButton} shrink-0`}
                  aria-label={`Remove suggestion ${index + 1}`}
                  disabled={!canManage}
                  onClick={() => removeQuickRequest(index)}
                  data-testid={`button-remove-surprise-quick-request-${index}`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className={`${quietButton} mt-3`}
            disabled={!canManage || form.quickRequests.length >= 12}
            onClick={addQuickRequest}
            data-testid="button-add-surprise-quick-request"
          >
            <Plus className="h-4 w-4" /> Add suggestion
          </button>
        </div>
      </div>
      <div className="rounded-xl bg-[#f5f6ef] p-4">
        <h3 className="text-sm font-semibold text-[#36564e]">Exclude from suggestions</h3>
        <p className="mt-1 text-xs leading-5 text-[#7b8981]">Excluded sections and dishes stay on your menu; they are simply not used for Waiter AI.</p>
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
        <p className="text-xs leading-5 text-[#7b8981]">Saved diet, course-role and serving details come from manager-entered menu data. Ingredient and allergen safety uses only statements the cafe has supplied; blank data never means allergen-free.</p>
        {categories.map((category) => {
          const meta = categoryMeta(category.id);
          return <div key={category.id} className="rounded-lg border border-[#e5eae2] p-3">
            <h4 className="text-sm font-semibold">{category.name}</h4>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[#64766d]">Cuisine tags, comma separated<input className={field} disabled={!canManage} value={meta?.cuisineTags.join(", ") ?? ""} onChange={(event) => updateCategoryMeta(category.id, { cuisineTags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 10) })} placeholder="North Indian, Punjabi" data-testid={`input-category-cuisine-${category.id}`} /></label>
            </div>
            {category.items.map((item) => (item.variants.length ? item.variants : [null]).map((variant) => {
              const variantId = variant?.id ?? null;
              const {servesPeopleMin: servesMin, servesPeopleMax: servesMax, servingNote} = servingFact(item, variant);
              const itemData = itemMeta(item.id, variantId);
              return <div key={`${item.id}-${variantId ?? "item"}`} className="mt-3 rounded-lg bg-[#f6f7f1] p-3">
                <p className="text-xs font-semibold text-[#36564e]">{item.name}{variant ? ` · ${variant.label}` : ""}{item.diet && ` · ${item.diet.replace("_", " ")}`}{item.courseRole && ` · ${item.courseRole.toLowerCase()}`}</p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <p className="text-xs font-semibold text-[#64766d]" data-testid={`text-surprise-menu-serving-${item.id}-${variantId ?? "item"}`}>{servesMin != null && servesMax != null ? `Verified serves ${servesMin === servesMax ? servesMin : `${servesMin}–${servesMax}`} ${servesMin === 1 && servesMax === 1 ? "person" : "people"}` : "Serving range not specified"}{servingNote ? ` · ${servingNote}` : ""}</p>
                </div>
                <ToggleRow title="Ingredient list is complete" checked={itemData?.ingredientListComplete ?? false} disabled={!canManage} onChange={(ingredientListComplete) => updateItemMeta(item.id, variantId, { ingredientListComplete })} testId={`toggle-item-ingredients-complete-${item.id}-${variantId ?? "item"}`} />
                <label className="mt-1 block text-xs font-semibold text-[#64766d]">Verified ingredients, comma separated<input className={field} disabled={!canManage} value={itemData?.verifiedIngredients.join(", ") ?? ""} onChange={(event) => updateItemMeta(item.id, variantId, { verifiedIngredients: event.target.value.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 40) })} placeholder="Only enter ingredients you have checked" data-testid={`input-item-verified-ingredients-${item.id}-${variantId ?? "item"}`} /></label>
                <label className="mt-2 block text-xs font-semibold text-[#64766d]">Verified allergen absences, comma separated<input className={field} disabled={!canManage} value={itemData?.verifiedAllergenAbsence.join(", ") ?? ""} onChange={(event) => updateItemMeta(item.id, variantId, { verifiedAllergenAbsence: event.target.value.split(",").map((value) => value.trim()).filter(Boolean).slice(0, 24) })} placeholder="Only confirm absences you have checked" data-testid={`input-item-verified-allergen-absence-${item.id}-${variantId ?? "item"}`} /></label>
              </div>;
            }))}
          </div>;
        })}
        {menuItems.length === 0 && <p className="text-sm text-[#71827b]">Published menu items will appear here after you add them to the menu.</p>}
      </div>
    </details>
    <div className="mt-5 flex flex-col gap-3 border-t border-[#e6e9e1] pt-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[#71827b]" role="status" data-testid="status-surprise-me-save">{saveMessage || `Settings version ${current.settingsVersion}`}</p>
      {canManage && <button className={button} disabled={saveDisabled} onClick={() => { setSaveMessage(""); save.mutate({ profileId, data: form }); }} data-testid="button-save-surprise-me-settings">{save.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Save Waiter AI settings</button>}
    </div>
  </section>;
}

type GuestForm = { partySize: number; vegGuestCount: number; nonVegGuestCount: number; diet: CafeSurpriseMeDiet; budgetMode: "TOTAL" | "PER_PERSON"; budgetPaise: number; mealStyle: CafeSurpriseMeMealStyle; allergenExclusions: string[]; customRequest: string };
const joinRequest = (existing: string, addition: string) => [existing.trim(), addition].filter(Boolean).join(existing.trim() ? "; " : "").slice(0, 300);

export default function CafeSurpriseMe() {
  const { slug = "" } = useParams<{ slug: string }>();
  return <SurpriseGuest key={slug} slug={slug}/>;
}
function SurpriseGuest({slug}:{slug:string}) {
  const settingsQuery = useGetPublicCafeSurpriseMeSettings(slug, { query: { enabled: !!slug, queryKey: getGetPublicCafeSurpriseMeSettingsQueryKey(slug) } });
  const settings = settingsQuery.data;
  const themeStyle = guestThemeStyle(settings?.brandColor, settings?.guestTheme);
  const trackedOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (settings && slug && trackedOpenRef.current !== slug) {
      trackedOpenRef.current = slug;
      trackCafeAnalyticsEvent(slug, "feature_open", "surprise_me");
    }
  }, [settings, slug]);
  const [form, setForm] = useState<GuestForm | null>(null);
  const [result, setResult] = useState<CafeSurpriseMeResult | null>(null);
  const resultSectionRef = useRef<HTMLElement | null>(null);
  const scrollToResultAfterCreate = useRef(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!result || !scrollToResultAfterCreate.current) return;
    scrollToResultAfterCreate.current = false;
    resultSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [result]);

  useEffect(() => {
    if (!settings) return;
    setForm((previous) => previous ?? {
      partySize: defaultPartySizeForSettings(settings.minPartySize, settings.maxPartySize),
      vegGuestCount: Math.ceil(defaultPartySizeForSettings(settings.minPartySize, settings.maxPartySize) / 2),
      nonVegGuestCount: Math.floor(defaultPartySizeForSettings(settings.minPartySize, settings.maxPartySize) / 2),
      diet: settings.allowedDiets[0] ?? "VEG",
      budgetMode: "TOTAL",
      budgetPaise: defaultBudgetForSettings(settings.minBudgetPaise, settings.maxBudgetPaise),
      mealStyle: settings.mealStyles[0] ?? "ANYTHING",
      allergenExclusions: [],
      customRequest: "",
    });
  }, [settings?.menuRevision]);

  const create = useCreatePublicCafeSurpriseMeRecommendation({ mutation: { onSuccess: (value) => { setResult(value); setMessage(""); }, onError: (error) => { scrollToResultAfterCreate.current = false; setMessage(error.message || "We could not make a spread just now. Please try again."); } } });
  const formValid = useMemo(() => !!form &&
    form.partySize >= (settings?.minPartySize ?? 1) &&
    form.partySize <= (settings?.maxPartySize ?? 12) &&
    form.budgetPaise >= (settings?.minBudgetPaise ?? 1) &&
    form.budgetPaise <= (settings?.maxBudgetPaise ?? 100000000) &&
    (form.diet !== "BOTH" ||
      (form.vegGuestCount >= 1 &&
        form.nonVegGuestCount >= 1 &&
        form.vegGuestCount + form.nonVegGuestCount === form.partySize)),
  [form, settings]);

  if (settingsQuery.isLoading) return <main className="cafe-page gu-page px-4 py-8" style={themeStyle} role="status" aria-label="Loading Waiter AI"><div className="gu-shell"><div className="gu-card gu-loading"><div/><div/><span>Loading Waiter AI…</span></div></div></main>;
  if (settingsQuery.isError || !settings) {
    const err = settingsQuery.error as { status?: number; data?: { code?: string; message?: string } } | null;
    const isUnavailable = err?.status === 404 || err?.data?.code === "NOT_FOUND";
    return (
      <main className="cafe-page gu-page flex items-center justify-center px-4" style={themeStyle}>
        <section className="gu-card max-w-md p-7 text-center" role={isUnavailable ? "status" : "alert"} data-testid={isUnavailable ? "status-surprise-unavailable" : "error-surprise-settings"}>
          <h1 className="cafe-display text-3xl">Waiter AI is unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-[#535650]">
            {isUnavailable
              ? err?.data?.message?.replaceAll("Surprise Me", "Waiter AI") || "Waiter AI is currently turned off at this Cafe."
              : "We could not load the current menu settings."}
          </p>
          {isUnavailable ? (
            <Link href={`/cafe/${slug}`} className="gu-primary mt-5" data-testid="button-back-to-cafe">
              <ArrowLeft className="h-4 w-4" />
              Back to Cafe
            </Link>
          ) : (
            <button className="gu-primary mt-5" onClick={() => settingsQuery.refetch()} data-testid="button-retry-surprise-settings">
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
    vegGuestCount: form.diet === "BOTH" ? form.vegGuestCount : null,
    nonVegGuestCount: form.diet === "BOTH" ? form.nonVegGuestCount : null,
    customRequest: settings.customPreferencesEnabled ? form.customRequest : "",
    previousRecommendationToken,
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (create.isPending) return;
    if (!formValid) { setMessage("Choose a party size and budget within this cafe's published range."); return; }
    setMessage("");
    scrollToResultAfterCreate.current = true;
    create.mutate({ slug, data: requestFromForm(null) });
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
  const selectDiet = (diet: CafeSurpriseMeDiet) => {
    if (diet !== "BOTH") {
      update({ diet });
      return;
    }
    if (settings.maxPartySize < 2) return;
    const partySize = Math.min(
      settings.maxPartySize,
      Math.max(settings.minPartySize, 2, form.partySize),
    );
    update({
      diet,
      partySize,
      vegGuestCount: Math.ceil(partySize / 2),
      nonVegGuestCount: Math.floor(partySize / 2),
    });
  };
  const updateMixedCount = (group: "vegGuestCount" | "nonVegGuestCount", value: number) => {
    if (!Number.isSafeInteger(value) || value < 1 || value > settings.maxPartySize) return;
    const otherCount = group === "vegGuestCount" ? form.nonVegGuestCount : form.vegGuestCount;
    const partySize = value + otherCount;
    if (partySize > settings.maxPartySize) return;
    update({ [group]: value, partySize });
  };
  const dietIcon = (value: CafeSurpriseMeDiet) => {
    if (value === "VEG") return <Leaf className="h-4 w-4 text-[#2f7d4d]" />;
    if (value === "NON_VEG") return <Drumstick className="h-4 w-4 text-[#a34d39]" />;
    return <UtensilsCrossed className="h-4 w-4 text-[#242724]" />;
  };
  return <main className="cafe-page gu-page gu-surprise" style={themeStyle}>
    <div className="gu-shell">
      <GuestFeatureHeader slug={slug} title="Waiter AI" description="Tell us what you like, and we’ll suggest a spread from our published menu." kind="cloche"/>
      <form onSubmit={submit} className="gu-form" data-testid="form-surprise-me">
        {form.diet === "BOTH" ? <div className="gu-block gu-party">
          <div className="gu-label"><Users size={23} aria-hidden="true"/><div><span>Mixed party</span><p>Total {form.partySize} guests · choose counts for each diet</p></div></div>
          <div className="grid grid-cols-2 gap-3">
            {([
              ["vegGuestCount", "Vegetarian guests", "veg"],
              ["nonVegGuestCount", "Non-vegetarian guests", "non-veg"],
            ] as const).map(([key, label, testKey]) => <label key={key} className="text-xs font-semibold text-[#64766d]">
              {label}
              <input
                className={field}
                type="number"
                min={1}
                max={settings.maxPartySize - (key === "vegGuestCount" ? form.nonVegGuestCount : form.vegGuestCount)}
                value={form[key]}
                onChange={event => updateMixedCount(key, Number(event.target.value))}
                data-testid={`input-mixed-${testKey}-guests`}
              />
            </label>)}
          </div>
          {(form.partySize < settings.minPartySize || form.partySize > settings.maxPartySize) && <p className="mt-2 text-xs text-[#9b5b47]" role="status">Mixed guest counts must total {settings.minPartySize}–{settings.maxPartySize} people.</p>}
        </div> : <div className="gu-block gu-party">
          <div className="gu-label"><Users size={23} aria-hidden="true"/><div><label htmlFor="surprise-party-size">Guests</label><p>{settings.minPartySize}–{settings.maxPartySize} people</p></div></div>
          <div className="gu-stepper">
            <button type="button" aria-label="Decrease guests" disabled={form.partySize <= settings.minPartySize} onClick={()=>stepParty(-1)} data-testid="button-party-decrement"><Minus size={20}/></button>
            <input id="surprise-party-size" aria-label="Number of guests" type="number" min={settings.minPartySize} max={settings.maxPartySize} value={form.partySize} onChange={event=>update({partySize:Number(event.target.value)})} data-testid="input-surprise-party-size"/>
            <button type="button" aria-label="Increase guests" disabled={form.partySize >= settings.maxPartySize} onClick={()=>stepParty(1)} data-testid="button-party-increment"><Plus size={20}/></button>
          </div>
        </div>}
        <fieldset className="gu-block">
          <legend className="gu-label"><Leaf size={22} aria-hidden="true"/> Diet</legend>
          <div className="gu-diets">{settings.allowedDiets.map(diet=><button type="button" key={diet} disabled={diet === "BOTH" && settings.maxPartySize < 2} aria-pressed={form.diet===diet} onClick={()=>selectDiet(diet)} className="gu-option" data-testid={`button-diet-${diet.toLowerCase()}`}>{dietIcon(diet)}<span>{diets.find(entry=>entry.value===diet)?.shortLabel??diet}</span></button>)}</div>
        </fieldset>
        <div className="gu-block">
          <div className="gu-budget-head"><label className="gu-label" htmlFor="surprise-budget-input"><Coins size={22} aria-hidden="true"/> Budget (₹)</label><div className="gu-segment" role="group" aria-label="Budget mode">{([["TOTAL","Total table"],["PER_PERSON","Per person"]] as const).map(([mode,label])=><button key={mode} type="button" aria-pressed={form.budgetMode===mode} onClick={()=>setBudgetMode(mode)} data-testid={`button-budget-mode-${mode.toLowerCase()}`}>{label}</button>)}</div></div>
          <div className="gu-budget-input"><input id="surprise-budget-input" type="number" min={settings.minBudgetPaise/100} max={settings.maxBudgetPaise/100} step="0.01" value={form.budgetPaise/100} onChange={event=>update({budgetPaise:Math.round(Number(event.target.value)*100)})} data-testid="input-surprise-budget"/><span>{currency(settings.minBudgetPaise)}–{currency(settings.maxBudgetPaise)}</span></div>
          {budgetShortcuts.length>0&&<div className="gu-chips gu-budget-shortcuts">{budgetShortcuts.map(amount=><button type="button" key={amount} aria-pressed={form.budgetPaise===amount} onClick={()=>update({budgetPaise:amount})} data-testid={`button-budget-chip-${amount/100}`}>{new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR",minimumFractionDigits:amount%100===0?0:2,maximumFractionDigits:2}).format(amount/100)}</button>)}</div>}
        </div>
        <fieldset className="gu-block"><legend className="gu-label"><ConciergeBell size={22} aria-hidden="true"/> Meal preference</legend><div className="gu-chips gu-meals">{settings.mealStyles.map(style=><button type="button" key={style} aria-pressed={form.mealStyle===style} onClick={()=>update({mealStyle:style})} data-testid={`button-meal-style-${style.toLowerCase()}`}>{styles.find(option=>option.value===style)?.label??style}</button>)}</div></fieldset>
        {settings.customPreferencesEnabled&&<div className="gu-block"><label htmlFor="surprise-custom-request" className="gu-label"><PenLine size={22} aria-hidden="true"/> Any special requests? <span className="gu-optional">(Optional)</span></label>
          <textarea id="surprise-custom-request" maxLength={300} value={form.customRequest} onChange={event=>update({customRequest:event.target.value.slice(0,300)})} placeholder="I want Tandoori starters and Chinese main course." data-testid="textarea-surprise-custom-request"/>
          <div className="gu-counter"><span>Optional</span><span data-testid="text-surprise-character-count">{form.customRequest.length}/300</span></div>
          <div className="gu-chips gu-request-chips">{(settings.quickRequests ?? defaultQuickRequests).map(chip=><button type="button" key={chip} onClick={()=>update({customRequest:joinRequest(form.customRequest,chip)})} data-testid={`button-add-request-${chip.toLowerCase().replace(/[^a-z0-9]+/g,"-")}`}>{chip}</button>)}</div>
        </div>}
        {settings.allergenOptions.length>0&&<details className="gu-block gu-ingredients"><summary><Leaf size={22} aria-hidden="true"/><span>Ingredients to avoid</span><ChevronDown size={20} aria-hidden="true"/></summary><div className="gu-allergen-options">{settings.allergenOptions.map(allergen=><label key={allergen}><input type="checkbox" checked={form.allergenExclusions.includes(allergen)} onChange={event=>update({allergenExclusions:event.target.checked?[...form.allergenExclusions,allergen]:form.allergenExclusions.filter(entry=>entry!==allergen)})}/>{allergen}</label>)}</div><p>Not an allergen safety guarantee. Please confirm with staff.</p></details>}
        <p className="gu-note">Quantities are suggestions unless verified serving info is shown. Confirm portions and allergens with staff.</p>
        <div className="gu-action-wrap"><button type="submit" className="gu-primary" disabled={!formValid||create.isPending} data-testid="button-get-surprise-recommendation">{create.isPending?<LoaderCircle className="gu-spinner" size={20}/>:<Sparkles size={21} aria-hidden="true"/>}{create.isPending?"Finding your spread…":"Find a spread"}</button></div>
        {message&&<p className="gu-message" role="status" data-testid="status-surprise-message">{message}</p>}
      </form>
      {create.isError && <p className="mt-3 text-sm text-[#9b5b47]" role="alert">Your request did not go through. Adjust your choices or try again.</p>}

      {result && <section ref={resultSectionRef} className="gu-result" aria-labelledby="surprise-result-heading" data-testid="panel-surprise-result">
        <div className="gu-result-header">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#535650]">{result.status === "RECOMMENDED" ? "From the published menu" : "A quick menu check"}</p>
          <h2 id="surprise-result-heading" className="gu-result-title">{result.status === "RECOMMENDED" ? result.isCompleteMeal ? "A complete meal for your table" : "Menu suggestions for your table" : "Let’s adjust the plan"}</h2>
          <p className="mt-1 text-sm leading-6 text-[#535650]">{result.message}</p>
          {result.status === "RECOMMENDED" && <p className="mt-2 text-xs leading-5 text-[#535650]" role="status" data-testid="status-portion-coverage">{result.portionCoverageConfirmed ? "Serving coverage is confirmed from the published serving ranges." : "Serving coverage is not confirmed. Check portions with cafe staff before relying on this as enough for everyone."}</p>}
          {!!result.unresolvedRequirements.length && <p className="gu-unresolved mt-2 rounded-lg bg-[#f7ead9] px-3 py-2 text-xs leading-5 text-[#654422]">Not reflected in this spread: {result.unresolvedRequirements.join(", ")}</p>}
        </div>
        {result.status === "RECOMMENDED" && result.items.length > 0 && <div className="divide-y divide-[#edf0e9] px-4 sm:px-5">
          {result.items.map((item, index) => <article key={`${item.itemId}-${item.variantId}-${index}`} className="gu-result-item" data-testid={`row-surprise-item-${item.itemId}-${index}`}>
            {item.imageUrl && <img src={item.imageUrl} alt={item.name} onError={(event) => { event.currentTarget.style.display = "none"; }} className="h-16 w-16 shrink-0 rounded-lg object-cover" />}
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold text-[#304842]">{item.name}</h3>{item.isChefSpecial && <span className="rounded-full bg-[#f3ead8] px-2 py-0.5 text-[10px] font-bold uppercase text-[#654b22]">Chef’s Special</span>}</div><p className="mt-0.5 text-xs text-[#535650]">{[item.categoryName, item.course?.toLowerCase(), item.cuisineTags.join(", "), item.variantLabel].filter(Boolean).join(" · ")}</p><p className="mt-1 text-xs text-[#535650]">Qty {item.quantity}{item.servesPeopleMin != null && item.servesPeopleMax != null ? ` · verified serves ${item.servesPeopleMin === item.servesPeopleMax ? item.servesPeopleMin : `${item.servesPeopleMin}–${item.servesPeopleMax}`} ${item.servesPeopleMin === 1 && item.servesPeopleMax === 1 ? "person" : "people"}` : ""}{item.portionLabel ? ` · ${item.portionLabel}` : ""}{item.servingNote ? ` · ${item.servingNote}` : ""}</p>{item.guestGroup !== "ALL" && <p className="mt-1 text-xs font-semibold text-[#36564e]" data-testid={`text-surprise-guest-group-${item.itemId}`}>For {item.guestGroup === "VEG" ? "vegetarian" : "non-vegetarian"} guests</p>}<p className="mt-1 text-xs text-[#535650]">{currency(item.unitPricePaise)} each</p></div>
            <div className="gu-result-price">{currency(item.lineTotalPaise)}</div>
          </article>)}
        </div>}
        {result.status === "RECOMMENDED" && <div className="gu-totals">
          <div><p className="text-[#535650]">Table budget</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.tableBudgetPaise)}</p></div>
          <div><p className="text-[#535650]">Menu subtotal</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.subtotalPaise)}</p></div>
          <div><p className="text-[#535650]">Remaining</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.remainingPaise)}</p></div>
          <div><p className="text-[#535650]">Per person</p><p className="mt-1 font-semibold text-[#242724]">{currency(result.perPersonPaise)}</p></div>
        </div>}
        <div className="flex flex-col gap-3 border-t border-[#e6e9e1] p-4 sm:px-5">
          <p className="max-w-sm text-[11px] leading-5 text-[#535650]">{result.taxInclusiveConfirmed ? "Prices are marked tax-inclusive by the cafe." : "Tax inclusion has not been confirmed by the cafe."} Confirm portions and ingredient details with staff.</p>
          <div className="gu-result-actions">
            <button className="gu-secondary" type="button" disabled={result.status !== "RECOMMENDED" || !result.recommendationToken || !formValid || create.isPending} onClick={() => create.mutate({ slug, data: requestFromForm(result.recommendationToken) })} data-testid="button-try-another-spread"><RotateCw className="mr-1.5 h-3.5 w-3.5" />Try another</button>
          </div>
        </div>
      </section>}
    </div>
  </main>;
}
