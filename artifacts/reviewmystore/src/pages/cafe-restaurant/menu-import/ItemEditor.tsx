import { useState } from "react";
import { AlertTriangle, Check, EyeOff, Plus, Trash2 } from "lucide-react";
import type {
  CafeMenuImportItemEdit, CafeMenuImportReviewCategory, CafeMenuImportReviewItem, CafeMenuImportSourcePageInfo,
} from "@workspace/api-client-react";
import { inputClass, paiseToRupees, primary, rupeesToPaise, secondary } from "./shared";
import { SourceViewer } from "./SourceViewer";

const DIETS = [
  { value: "", label: "Not stated on the menu" },
  { value: "VEG", label: "Vegetarian" },
  { value: "NON_VEG", label: "Non-vegetarian" },
  { value: "VEGAN", label: "Vegan" },
  { value: "EGGETARIAN", label: "Contains egg" },
] as const;
const MAX_VARIANTS = 12;
const label = "block text-xs font-semibold text-[#64766d]";

/** Source page beside the full edit form. Stacked on small screens. */
export function ItemEditor({ profileId, jobId, item, categories, pages, save, onClose }: {
  profileId: string; jobId: string; item: CafeMenuImportReviewItem; categories: CafeMenuImportReviewCategory[];
  pages: CafeMenuImportSourcePageInfo[]; save: (itemId: string, data: CafeMenuImportItemEdit) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? "");
  const [servingSize, setServingSize] = useState(item.servingSize ?? "");
  const [diet, setDiet] = useState<string>(item.diet ?? "");
  const [allergens, setAllergens] = useState((item.allergens ?? []).join(", "));
  const [target, setTarget] = useState(item.categoryId);
  const [prices, setPrices] = useState(item.variants.map((v) => ({ label: v.label, price: paiseToRupees(v.pricePaise) || (v.priceText ?? "") })));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const warnings = item.warnings ?? [];
  const excluded = item.reviewStatus === "EXCLUDED";

  function draft(): CafeMenuImportItemEdit | null {
    if (!name.trim()) { setError("Enter the dish name."); return null; }
    if (!prices.length) { setError("Add at least one price."); return null; }
    const variants = prices.map((p) => ({ label: p.label.trim(), pricePaise: rupeesToPaise(p.price) }));
    if (variants.some((v) => v.pricePaise === null)) { setError("Enter each price in rupees, for example 120 or 120.50."); return null; }
    if (variants.length > 1 && variants.some((v) => !v.label)) { setError("Name each price option, for example Half and Full."); return null; }
    return {
      name: name.trim(),
      description: description.trim() || null,
      servingSize: servingSize.trim() || null,
      diet: (diet || null) as CafeMenuImportItemEdit["diet"],
      allergens: allergens.split(",").map((a) => a.trim()).filter(Boolean),
      categoryId: target,
      variants: variants.map((v) => ({ label: v.label || "Regular", pricePaise: v.pricePaise })),
    };
  }

  async function submit(extra: CafeMenuImportItemEdit, message: string) {
    setError(""); setSaved("");
    const data = draft();
    if (!data) return;
    setBusy(true);
    try { await save(item.id, { ...data, ...extra }); setSaved(message); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  }

  async function exclude() {
    setError(""); setSaved(""); setBusy(true);
    try { await save(item.id, { reviewStatus: excluded ? "PENDING" : "EXCLUDED" }); setSaved(excluded ? "Included again." : "Excluded from this import."); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-3 grid gap-3 rounded-xl bg-[#f4f6ef] p-3 lg:grid-cols-2" data-testid={`panel-item-editor-${item.id}`}>
      <SourceViewer profileId={profileId} jobId={jobId} pages={pages} pageNumber={item.pageNumber} sourceText={item.sourceText} sourceBox={item.sourceBox ?? null} dishName={item.name} />
      <div className="min-w-0 space-y-3">
        {warnings.length > 0 && <ul className="space-y-1" data-testid={`list-item-editor-warnings-${item.id}`}>
          {warnings.map((w) => <li key={w.code} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${w.blocking ? "bg-[#fbeeea] font-semibold text-[#8a3b2b]" : "bg-[#f5f1e2] text-[#7a5a14]"}`}>{w.blocking && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}<span className="min-w-0 flex-1">{w.label}</span></li>)}
        </ul>}
        <label className={label}>Dish name<input className={`${inputClass} mt-1`} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-testid={`input-item-name-${item.id}`} /></label>
        <label className={label}>Section<select className={`${inputClass} mt-1`} value={target} onChange={(e) => setTarget(e.target.value)} data-testid={`select-item-category-${item.id}`}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <fieldset className="space-y-2">
          <legend className={label}>Price options (₹)</legend>
          {prices.map((p, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.25rem] items-end gap-2">
            <label className={label}><span className="sr-only">Option {i + 1} name</span><input className={inputClass} value={p.label} maxLength={80} placeholder="Regular" onChange={(e) => setPrices(prices.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} data-testid={`input-item-variant-label-${item.id}-${i}`} /></label>
            <label className={label}><span className="sr-only">Option {i + 1} price in rupees</span><input inputMode="decimal" className={inputClass} value={p.price} placeholder="Price" onChange={(e) => setPrices(prices.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} data-testid={`input-item-price-${item.id}-${i}`} /></label>
            <button type="button" className={`${secondary} !min-h-10 !px-2`} disabled={prices.length <= 1} onClick={() => setPrices(prices.filter((_, j) => j !== i))} aria-label={`Remove price option ${i + 1}`} data-testid={`button-remove-variant-${item.id}-${i}`}><Trash2 className="h-4 w-4" /></button>
          </div>)}
          <button type="button" className={secondary} disabled={prices.length >= MAX_VARIANTS} onClick={() => setPrices([...prices, { label: "", price: "" }])} data-testid={`button-add-variant-${item.id}`}><Plus className="h-4 w-4" />Add a price option</button>
          <p className="text-[11px] text-[#78877f]">Saving prices you checked against the page clears the price warning.</p>
        </fieldset>
        <label className={label}>Description<textarea className={`${inputClass} mt-1 h-auto min-h-16 py-2`} rows={2} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} data-testid={`input-item-description-${item.id}`} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Serving size<input className={`${inputClass} mt-1`} value={servingSize} maxLength={60} placeholder="Not stated" onChange={(e) => setServingSize(e.target.value)} data-testid={`input-item-serving-${item.id}`} /></label>
          <label className={label}>Diet<select className={`${inputClass} mt-1`} value={diet} onChange={(e) => setDiet(e.target.value)} data-testid={`select-item-diet-${item.id}`}>{DIETS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
        </div>
        <label className={label}>Allergens, comma separated<input className={`${inputClass} mt-1`} value={allergens} placeholder="Only if printed on the menu" onChange={(e) => setAllergens(e.target.value)} data-testid={`input-item-allergens-${item.id}`} /></label>
        {error && <p role="alert" className="rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]" data-testid={`text-item-editor-error-${item.id}`}>{error}</p>}
        {saved && !error && <p role="status" className="rounded-lg bg-[#e4efe6] px-3 py-2 text-sm text-[#2f5145]" data-testid={`text-item-editor-saved-${item.id}`}>{saved}</p>}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <button type="button" className={`${primary} col-span-2`} disabled={busy} onClick={() => submit({ reviewStatus: "CONFIRMED" }, "Saved and confirmed.")} data-testid={`button-save-confirm-item-${item.id}`}><Check className="h-4 w-4" />Save and confirm</button>
          <button type="button" className={secondary} disabled={busy} onClick={() => submit({}, "Changes saved.")} data-testid={`button-save-item-${item.id}`}>Save changes</button>
          <button type="button" className={secondary} disabled={busy} onClick={exclude} data-testid={`button-editor-exclude-item-${item.id}`}><EyeOff className="h-4 w-4" />{excluded ? "Include" : "Exclude"}</button>
          <button type="button" className={`${secondary} col-span-2 sm:col-span-1`} onClick={onClose} data-testid={`button-close-item-editor-${item.id}`}>Close</button>
        </div>
      </div>
    </div>
  );
}
