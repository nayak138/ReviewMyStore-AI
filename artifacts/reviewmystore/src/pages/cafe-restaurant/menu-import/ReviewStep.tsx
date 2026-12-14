import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, EyeOff, RotateCcw } from "lucide-react";
import {
  getGetCafeMenuImportReviewQueryKey, useConfirmClearCafeMenuImportItems, useGetCafeMenuImportReview,
  useUpdateCafeMenuImportCategory, useUpdateCafeMenuImportItem,
  type CafeMenuImportItemEdit, type CafeMenuImportReviewCategory, type CafeMenuImportReviewItem,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { inputClass, money, paiseToRupees, primary, rupeesToPaise, secondary } from "./shared";

function ItemRow({ profileId, jobId, item, category, categories, save }: {
  profileId: string; jobId: string; item: CafeMenuImportReviewItem; category: CafeMenuImportReviewCategory;
  categories: CafeMenuImportReviewCategory[]; save: (itemId: string, data: CafeMenuImportItemEdit) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? "");
  const [prices, setPrices] = useState(item.variants.map((v) => ({ label: v.label, price: paiseToRupees(v.pricePaise) || (v.priceText ?? "") })));
  const [target, setTarget] = useState(item.categoryId);
  const [error, setError] = useState("");
  const excluded = item.reviewStatus === "EXCLUDED";
  const confirmed = item.reviewStatus === "CONFIRMED";
  const blocking = item.warnings.filter((w) => w.blocking);
  const soft = item.warnings.filter((w) => !w.blocking);
  const act = async (data: CafeMenuImportItemEdit) => { setError(""); try { await save(item.id, data); } catch (e) { setError(e instanceof Error ? e.message : "Could not save."); } };

  async function saveEdits() {
    const variants = prices.map((p) => ({ label: p.label.trim(), pricePaise: rupeesToPaise(p.price) }));
    if (variants.some((v) => v.pricePaise === null)) { setError("Enter each price in rupees, for example 120 or 120.50."); return; }
    await act({ name: name.trim(), description: description.trim() || null, categoryId: target, variants: variants.map((v) => ({ label: v.label || "Regular", pricePaise: v.pricePaise })) });
    setOpen(false);
  }

  return (
    <li className={`px-3 py-3 ${excluded ? "opacity-60" : ""}`} data-testid={`import-item-${item.id}`}>
      <div className="flex items-start gap-2">
        <button className="mt-0.5 rounded p-0.5 text-[#78877f] hover:bg-[#eef2ea]" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? `Close ${item.name}` : `Edit ${item.name}`}>{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</button>
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${excluded ? "line-through" : ""}`}>{item.name}</p>
          <p className="text-xs text-[#5f7168]">{item.variants.map((v) => `${item.variants.length > 1 ? `${v.label} ` : ""}${v.pricePaise === null ? (v.priceText || "no price") : money(v.pricePaise)}`).join(" · ")}{item.pageNumber ? ` · page ${item.pageNumber}` : ""}</p>
          {item.description && <p className="mt-0.5 text-xs text-[#78877f]">{item.description}</p>}
          <div className="mt-1 flex flex-wrap gap-1">
            {blocking.map((w) => <span key={w.code} className="inline-flex items-center gap-1 rounded-full bg-[#fbeeea] px-2 py-0.5 text-[11px] font-semibold text-[#8a3b2b]"><AlertTriangle className="h-3 w-3" />{w.label}</span>)}
            {soft.map((w) => <span key={w.code} className="rounded-full bg-[#f5f1e2] px-2 py-0.5 text-[11px] text-[#7a5a14]">{w.label}</span>)}
            {item.candidates.length > 0 && item.matchDecision === null && <span className="rounded-full bg-[#fbeeea] px-2 py-0.5 text-[11px] font-semibold text-[#8a3b2b]">Looks like a dish you already have</span>}
          </div>
          {item.candidates.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span>Same dish as {item.candidates.map((c) => c.kind === "STAGED" ? `${c.name} (also in this import)` : c.name).join(", ")}?</span>
            {item.candidates.some((c) => c.kind === "EXISTING") && <button className={secondary} onClick={() => act({ matchDecision: "UPDATE_EXISTING", matchedItemId: item.candidates.find((c) => c.kind === "EXISTING")!.id })} data-testid={`button-match-update-${item.id}`}>Update existing</button>}
            <button className={secondary} onClick={() => act({ matchDecision: "ADD_NEW", matchedItemId: null })} data-testid={`button-match-new-${item.id}`}>Add as new</button>
            {item.matchDecision && <span className="font-semibold text-[#36564e]">{item.matchDecision === "ADD_NEW" ? "Will add as new" : "Will update existing"}</span>}</div>}
        </div>
        <div className="flex shrink-0 gap-1">
          {!excluded && <button className={`${secondary} ${confirmed ? "!bg-[#e4efe6]" : ""}`} onClick={() => act({ reviewStatus: confirmed ? "PENDING" : "CONFIRMED" })} aria-pressed={confirmed} data-testid={`button-confirm-item-${item.id}`}><Check className="h-4 w-4" />{confirmed ? "Confirmed" : "Confirm"}</button>}
          <button className={secondary} onClick={() => act({ reviewStatus: excluded ? "PENDING" : "EXCLUDED" })} data-testid={`button-exclude-item-${item.id}`} aria-label={excluded ? `Include ${item.name}` : `Exclude ${item.name}`}>{excluded ? <RotateCcw className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}<span className="hidden sm:inline">{excluded ? "Include" : "Exclude"}</span></button>
        </div>
      </div>
      {item.sourceText && <p className="ml-7 mt-1 truncate text-[11px] italic text-[#8a978f]" title={item.sourceText}>From the menu: “{item.sourceText}”</p>}
      {open && <div className="ml-7 mt-3 space-y-2 rounded-lg bg-[#f4f6ef] p-3">
        <label className="block text-xs font-semibold text-[#64766d]">Dish name<input className={`${inputClass} mt-1`} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-testid={`input-item-name-${item.id}`} /></label>
        <label className="block text-xs font-semibold text-[#64766d]">Description<input className={`${inputClass} mt-1`} value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="block text-xs font-semibold text-[#64766d]">Section<select className={`${inputClass} mt-1`} value={target} onChange={(e) => setTarget(e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        {prices.map((p, i) => <div key={i} className="grid grid-cols-[1fr_7rem] gap-2">
          <label className="block text-xs font-semibold text-[#64766d]">Option<input className={`${inputClass} mt-1`} value={p.label} maxLength={80} onChange={(e) => setPrices(prices.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} /></label>
          <label className="block text-xs font-semibold text-[#64766d]">Price (₹)<input inputMode="decimal" className={`${inputClass} mt-1`} value={p.price} onChange={(e) => setPrices(prices.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} data-testid={`input-item-price-${item.id}-${i}`} /></label>
        </div>)}
        <p className="text-[11px] text-[#78877f]">Saving prices you checked clears the price warning.</p>
        <div className="flex gap-2"><button className={primary} onClick={saveEdits} data-testid={`button-save-item-${item.id}`}>Save changes</button><button className={secondary} onClick={() => setOpen(false)}>Close</button></div>
      </div>}
      {error && <p role="alert" className="ml-7 mt-1 text-xs text-[#8a3b2b]">{error}</p>}
      <span className="hidden">{category.id}</span>
    </li>
  );
}

export function ReviewStep({ profileId, jobId, onNext }: { profileId: string; jobId: string; onNext: () => void }) {
  const cache = useQueryClient();
  const key = getGetCafeMenuImportReviewQueryKey(profileId, jobId);
  const query = useGetCafeMenuImportReview(profileId, jobId, { query: { queryKey: key } });
  const updateItem = useUpdateCafeMenuImportItem();
  const updateCategory = useUpdateCafeMenuImportCategory();
  const confirmClear = useConfirmClearCafeMenuImportItems();
  const [error, setError] = useState("");
  const refresh = () => cache.invalidateQueries({ queryKey: key });
  if (query.isLoading) return <div role="status" className="h-40 animate-pulse rounded-xl bg-[#e5ebe2]" data-testid="status-import-review-loading" />;
  if (query.isError || !query.data) return <div role="alert" className="text-sm text-[#8a3b2b]" data-testid="status-import-review-error">The review could not be loaded. <button className={secondary} onClick={() => query.refetch()}>Try again</button></div>;
  const review = query.data;
  const save = async (itemId: string, data: CafeMenuImportItemEdit) => { await updateItem.mutateAsync({ profileId, jobId, itemId, data }); await refresh(); };
  const { summary } = review;

  return (
    <div className="space-y-4" data-testid="step-import-review">
      <div>
        <h3 className="cafe-display text-xl">Check what we found</h3>
        <p className="mt-1 text-sm text-[#71827b]">Nothing is added to your menu yet. Confirm, fix or exclude dishes. Dishes with a red flag must be fixed or excluded before importing. Imported dishes have no photo, and nothing is published until you publish the menu.</p>
      </div>
      {review.job.failedPages > 0 && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]" data-testid="text-import-partial-warning">{review.job.failedPages} of {review.job.totalPages} pages were not read. Only the pages that were read are shown.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-[#f3f5ee] p-3 text-sm" data-testid="text-import-review-summary">
        <span><strong>{summary.includedItems}</strong> of {summary.totalItems} dishes included</span>
        <span><strong>{summary.confirmedItems}</strong> confirmed</span>
        <span className={summary.blockedItems ? "font-semibold text-[#8a3b2b]" : ""}><strong>{summary.blockedItems}</strong> need fixing</span>
        <button className={`${secondary} ml-auto`} disabled={confirmClear.isPending} onClick={async () => { setError(""); try { await confirmClear.mutateAsync({ profileId, jobId }); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "Could not confirm."); } }} data-testid="button-confirm-all-clear">Confirm all clear dishes</button>
      </div>
      {error && <p role="alert" className="text-sm text-[#8a3b2b]">{error}</p>}
      {review.categories.map((category) => (
        <section key={category.id} className="rounded-xl border border-[#e0e6dc] bg-[#fffefa]" data-testid={`import-category-${category.id}`}>
          <header className="flex flex-wrap items-center gap-2 border-b border-[#e6e9e1] px-3 py-2">
            <h4 className={`cafe-display text-lg ${category.excluded ? "line-through opacity-60" : ""}`}>{category.name}</h4>
            <span className="text-xs text-[#78877f]">{category.items.length} dish{category.items.length === 1 ? "" : "es"}{category.matchedCategoryName ? ` · joins your “${category.matchedCategoryName}”` : " · new section"}</span>
            <button className={`${secondary} ml-auto`} onClick={async () => { await updateCategory.mutateAsync({ profileId, jobId, categoryId: category.id, data: { excluded: !category.excluded } }); await refresh(); }} data-testid={`button-toggle-category-${category.id}`}>{category.excluded ? "Include section" : "Exclude section"}</button>
          </header>
          <ul className="divide-y divide-[#e6e9e1]">{category.items.map((item) => <ItemRow key={`${item.id}-${JSON.stringify(item.variants)}-${item.name}`} profileId={profileId} jobId={jobId} item={item} category={category} categories={review.categories} save={save} />)}</ul>
        </section>
      ))}
      <div className="flex justify-end"><button className={primary} onClick={onNext} data-testid="button-review-continue">Continue to import</button></div>
    </div>
  );
}
