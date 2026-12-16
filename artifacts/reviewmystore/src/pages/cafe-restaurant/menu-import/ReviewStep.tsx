import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, EyeOff, Pencil, RotateCcw, Search, X } from "lucide-react";
import {
  getGetCafeMenuImportReviewQueryKey, useBulkUpdateCafeMenuImportItems, useConfirmClearCafeMenuImportItems,
  useGetCafeMenuImportReview, useUpdateCafeMenuImportCategory, useUpdateCafeMenuImportItem,
  type CafeMenuImportCategoryEdit, type CafeMenuImportItemEdit, type CafeMenuImportReviewCategory,
  type CafeMenuImportReviewItem, type CafeMenuImportSourcePageInfo,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { ItemEditor } from "./ItemEditor";
import { applyFilters, countByFilter, FILTERS, flattenReview, isExcluded, type ReviewFilter } from "./reviewFilters";
import { inputClass, money, primary, secondary } from "./shared";

/** Rows drawn at a time, so a 500-dish menu stays quick to scroll and search. */
const PAGE_SIZE = 50;
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function ItemRow({ profileId, jobId, item, categoryExcluded, categories, pages, open, selected, onToggleOpen, onToggleSelected, save }: {
  profileId: string; jobId: string; item: CafeMenuImportReviewItem; categoryExcluded: boolean;
  categories: CafeMenuImportReviewCategory[]; pages: CafeMenuImportSourcePageInfo[]; open: boolean; selected: boolean;
  onToggleOpen: () => void; onToggleSelected: () => void; save: (itemId: string, data: CafeMenuImportItemEdit) => Promise<void>;
}) {
  const [error, setError] = useState("");
  const excluded = item.reviewStatus === "EXCLUDED";
  const confirmed = item.reviewStatus === "CONFIRMED";
  const warnings = item.warnings ?? [];
  const priceNeedsIndividualCheck = warnings.some((w) => w.code === "PRICE_REVIEW_REQUIRED");
  const onlyPriceReviewBlocks = priceNeedsIndividualCheck &&
    warnings.every((w) => !w.blocking || w.code === "PRICE_REVIEW_REQUIRED");
  const candidates = item.candidates ?? [];
  const act = async (data: CafeMenuImportItemEdit) => { setError(""); try { await save(item.id, data); } catch (e) { setError(message(e, "Could not save.")); } };
  const existing = candidates.find((c) => c.kind === "EXISTING");

  return (
    <li className={`px-3 py-3 ${excluded || categoryExcluded ? "bg-[#f7f7f1]" : ""}`} data-testid={`import-item-${item.id}`}>
      <div className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[#36564e]" checked={selected} onChange={onToggleSelected} aria-label={`Select ${item.name}`} data-testid={`checkbox-select-item-${item.id}`} />
        <button type="button" className="min-w-0 flex-1 text-left" onClick={onToggleOpen} aria-expanded={open} aria-label={open ? `Close ${item.name}` : `Edit ${item.name}`}>
          <span className="flex items-start gap-1">
            {open ? <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-[#78877f]" /> : <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-[#78877f]" />}
            <span className="min-w-0 flex-1">
              <span className={`block break-words font-semibold ${excluded || categoryExcluded ? "text-[#8a978f] line-through" : ""}`}>{item.name || "(no name)"}</span>
              <span className="block break-words text-xs text-[#5f7168]">{item.variants.map((v) => `${item.variants.length > 1 ? `${v.label} ` : ""}${v.pricePaise === null ? (v.priceText || "no price") : money(v.pricePaise)}`).join(" · ")}{item.pageNumber ? ` · page ${item.pageNumber}` : ""}</span>
              {item.description && <span className="mt-0.5 block break-words text-xs text-[#78877f]">{item.description}</span>}
            </span>
            {confirmed && !excluded && <span className="shrink-0 rounded-full bg-[#e4efe6] px-2 py-0.5 text-[11px] font-semibold text-[#2f5145]">Confirmed</span>}
            {excluded && <span className="shrink-0 rounded-full bg-[#ecece4] px-2 py-0.5 text-[11px] font-semibold text-[#6f7a73]">Excluded</span>}
          </span>
        </button>
      </div>
      {/* Warnings take the full row width so the text never squeezes beside the buttons. */}
      {warnings.length > 0 && <ul className="mt-2 space-y-1" data-testid={`list-item-warnings-${item.id}`}>
        {warnings.map((w) => <li key={w.code} className={`flex w-full items-start gap-1.5 rounded-md px-2 py-1.5 text-xs leading-5 ${w.blocking ? "bg-[#fbeeea] font-semibold text-[#8a3b2b]" : "bg-[#f5f1e2] text-[#7a5a14]"}`}>{w.blocking && <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}<span className="min-w-0 flex-1 break-words">{w.label}</span></li>)}
      </ul>}
      {candidates.length > 0 && <div className="mt-2 rounded-md bg-[#f3f5ee] px-2 py-2 text-xs" data-testid={`panel-item-duplicate-${item.id}`}>
        <p className="break-words">Same dish as {candidates.map((c) => c.kind === "STAGED" ? `${c.name} (also in this import)` : c.name).join(", ")}?{item.matchDecision && <strong className="ml-1 text-[#36564e]">{item.matchDecision === "ADD_NEW" ? "Will add as new." : "Will update the existing dish."}</strong>}</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {existing && <button type="button" className={secondary} onClick={() => act({ matchDecision: "UPDATE_EXISTING", matchedItemId: existing.id })} data-testid={`button-match-update-${item.id}`}>Update existing</button>}
          <button type="button" className={secondary} onClick={() => act({ matchDecision: "ADD_NEW", matchedItemId: null })} data-testid={`button-match-new-${item.id}`}>Add as new</button>
        </div>
      </div>}
      <div className="mt-2 flex flex-wrap gap-2">
        {!excluded && <button type="button" className={`${secondary} ${confirmed ? "!bg-[#e4efe6]" : ""}`} disabled={item.blocked && !confirmed && !onlyPriceReviewBlocks} title={item.blocked && !confirmed && !onlyPriceReviewBlocks ? "Fix the flagged problem first" : undefined} onClick={() => act({ reviewStatus: confirmed ? "PENDING" : "CONFIRMED" })} aria-pressed={confirmed} data-testid={`button-confirm-item-${item.id}`}><Check className="h-4 w-4" />{confirmed ? "Confirmed" : onlyPriceReviewBlocks ? "Check price & confirm" : "Confirm"}</button>}
        <button type="button" className={secondary} onClick={() => act({ reviewStatus: excluded ? "PENDING" : "EXCLUDED" })} data-testid={`button-exclude-item-${item.id}`}>{excluded ? <RotateCcw className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}{excluded ? "Include" : "Exclude"}</button>
        <button type="button" className={secondary} onClick={onToggleOpen} data-testid={`button-edit-item-${item.id}`}><Pencil className="h-4 w-4" />{open ? "Close" : "Edit and check source"}</button>
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-[#8a3b2b]">{error}</p>}
      {open && <ItemEditor profileId={profileId} jobId={jobId} item={item} categories={categories} pages={pages} save={save} onClose={onToggleOpen} />}
    </li>
  );
}

function CategoryHeader({ category, shown, first, last, change }: {
  category: CafeMenuImportReviewCategory; shown: number; first: boolean; last: boolean;
  change: (categoryId: string, data: CafeMenuImportCategoryEdit) => Promise<void>;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(category.name);
  const [error, setError] = useState("");
  const run = async (data: CafeMenuImportCategoryEdit) => { setError(""); try { await change(category.id, data); setRenaming(false); } catch (e) { setError(message(e, "Could not save.")); } };
  const small = `${secondary} !min-h-8 !px-2`;
  return (
    <li className="border-b border-[#e6e9e1] bg-[#f3f5ee] px-3 py-2" data-testid={`import-category-${category.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        {renaming
          ? <form className="flex min-w-0 flex-1 flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void run({ name: name.trim() }); }}>
              <input className={`${inputClass} !h-9 min-w-0 flex-1`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Section name" data-testid={`input-category-name-${category.id}`} autoFocus />
              <button type="submit" className={small} data-testid={`button-save-category-${category.id}`}>Save</button>
              <button type="button" className={small} onClick={() => { setRenaming(false); setName(category.name); }}>Cancel</button>
            </form>
          : <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
              <h4 className={`cafe-display break-words text-lg ${category.excluded ? "line-through opacity-60" : ""}`}>{category.name}</h4>
              <p className="text-xs text-[#78877f]">{shown === category.items.length ? `${shown} dish${shown === 1 ? "" : "es"}` : `${shown} of ${category.items.length} dishes shown`}{category.matchedCategoryName ? ` · joins your “${category.matchedCategoryName}”` : " · new section"}</p>
            </div>}
        {!renaming && <div className="flex flex-wrap items-center gap-1">
          <button type="button" className={small} onClick={() => setRenaming(true)} aria-label={`Rename section ${category.name}`} data-testid={`button-rename-category-${category.id}`}><Pencil className="h-3.5 w-3.5" /></button>
          <button type="button" className={small} disabled={first} onClick={() => run({ move: "UP" })} aria-label={`Move section ${category.name} up`} data-testid={`button-move-category-up-${category.id}`}><ArrowUp className="h-3.5 w-3.5" /></button>
          <button type="button" className={small} disabled={last} onClick={() => run({ move: "DOWN" })} aria-label={`Move section ${category.name} down`} data-testid={`button-move-category-down-${category.id}`}><ArrowDown className="h-3.5 w-3.5" /></button>
          <button type="button" className={small} onClick={() => run({ excluded: !category.excluded })} data-testid={`button-toggle-category-${category.id}`}>{category.excluded ? "Include section" : "Exclude section"}</button>
        </div>}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-[#8a3b2b]">{error}</p>}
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
  const bulk = useBulkUpdateCafeMenuImportItems();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<ReviewFilter>("ALL");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const review = query.data;
  const entries = useMemo(() => flattenReview(review?.categories ?? []), [review]);
  const counts = useMemo(() => countByFilter(entries), [entries]);
  const filtered = useMemo(() => applyFilters(entries, { filter, search, categoryId }), [entries, filter, search, categoryId]);
  useEffect(() => { setVisible(PAGE_SIZE); }, [filter, search, categoryId]);

  const refresh = () => cache.invalidateQueries({ queryKey: key });
  if (query.isLoading) return <div role="status" className="h-40 animate-pulse rounded-xl bg-[#e5ebe2]" data-testid="status-import-review-loading" />;
  if (query.isError || !review) return <div role="alert" className="text-sm text-[#8a3b2b]" data-testid="status-import-review-error">The review could not be loaded. <button className={secondary} onClick={() => query.refetch()}>Try again</button></div>;

  const pages = review.pages ?? [];
  const save = async (itemId: string, data: CafeMenuImportItemEdit) => { await updateItem.mutateAsync({ profileId, jobId, itemId, data }); await refresh(); };
  const changeCategory = async (id: string, data: CafeMenuImportCategoryEdit) => { await updateCategory.mutateAsync({ profileId, jobId, categoryId: id, data }); await refresh(); };
  const shown = filtered.slice(0, visible);
  const shownPerCategory = new Map<string, number>();
  for (const entry of filtered) shownPerCategory.set(entry.category.id, (shownPerCategory.get(entry.category.id) ?? 0) + 1);
  const filteredIds = filtered.map((e) => e.item.id);
  const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));
  const selectedIds = [...selected].filter((id) => entries.some((e) => e.item.id === id));
  const active = entries.filter((e) => !isExcluded(e)).length;
  const ready = active - counts.NEEDS_REVIEW;
  const filtering = filter !== "ALL" || !!search.trim() || !!categoryId;

  function toggleAll() {
    const next = new Set(selected);
    for (const id of filteredIds) { if (allSelected) next.delete(id); else next.add(id); }
    setSelected(next);
  }
  function toggleOne(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
  }
  async function runBulk(reviewStatus: "CONFIRMED" | "EXCLUDED" | "PENDING") {
    setError(""); setNotice("");
    try {
      const result = await bulk.mutateAsync({ profileId, jobId, data: { itemIds: selectedIds, reviewStatus } });
      await refresh();
      const verb = reviewStatus === "CONFIRMED" ? "confirmed" : reviewStatus === "EXCLUDED" ? "excluded" : "set back to not confirmed";
      setNotice(`${result.updated} dish${result.updated === 1 ? "" : "es"} ${verb}.${result.skipped ? ` ${result.skipped} flagged dish${result.skipped === 1 ? " was" : "es were"} left unchanged: fix or exclude ${result.skipped === 1 ? "it" : "them"} first.` : ""}`);
      setSelected(new Set());
    } catch (e) { setError(message(e, "That did not work. Try again.")); }
  }

  let lastCategory = "";
  return (
    <div className="space-y-4" data-testid="step-import-review">
      <div>
        <h3 className="cafe-display text-xl">Check what we found</h3>
        <p className="mt-1 text-sm text-[#71827b]">Nothing is added to your menu yet. Open a dish to compare it with the page it was read from. Every dish must be confirmed or excluded before it can be imported, and dishes with a red flag must be fixed first. Imported dishes have no photo, and nothing is published until you publish the menu.</p>
      </div>
      {review.job.failedPages > 0 && <p className="rounded-lg bg-[#fbf3df] px-3 py-2 text-sm text-[#7a5a14]" data-testid="text-import-partial-warning">{review.job.failedPages} of {review.job.totalPages} pages were not read. Only the pages that were read are shown.</p>}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="text-import-review-summary">
        {[
          { label: "Extracted", value: entries.length, tone: "" },
          { label: "Ready", value: ready, tone: "" },
          { label: "Needs review", value: counts.NEEDS_REVIEW, tone: counts.NEEDS_REVIEW ? "text-[#8a3b2b]" : "" },
          { label: "Confirmed", value: counts.CONFIRMED, tone: "" },
        ].map((tile) => <div key={tile.label} className="rounded-xl border border-[#e0e6dc] bg-[#fffefa] px-3 py-2">
          <dd className={`cafe-display text-2xl tabular-nums ${tile.tone}`} data-testid={`text-review-count-${tile.label.toLowerCase().replace(" ", "-")}`}>{tile.value}</dd>
          <dt className="text-xs text-[#71827b]"> {tile.label}</dt>
        </div>)}
      </dl>

      <div className="space-y-2 rounded-xl border border-[#e0e6dc] bg-[#fffefa] p-3">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter dishes" data-testid="group-import-filters">
          {FILTERS.map((f) => <button key={f.value} type="button" aria-pressed={filter === f.value} onClick={() => setFilter(f.value)} className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === f.value ? "border-[#36564e] bg-[#36564e] text-[#fbfaf5]" : "border-[#d5ded5] bg-[#fffefa] text-[#36564e] hover:bg-[#f1f4ec]"}`} data-testid={`chip-import-filter-${f.value}`}>{f.label} ({counts[f.value]})</button>)}
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <label className="relative block"><span className="sr-only">Search dishes</span><Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[#8a978f]" /><input type="search" className={`${inputClass} pl-9 pr-9`} placeholder="Search dishes, prices or sections" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="input-import-review-search" />{search && <button type="button" className="absolute right-2 top-2 rounded p-1 text-[#78877f] hover:bg-[#eef2ea]" onClick={() => setSearch("")} aria-label="Clear search"><X className="h-4 w-4" /></button>}</label>
          <label className="block"><span className="sr-only">Section</span><select className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} data-testid="select-import-review-category"><option value="">All sections ({review.categories.length})</option>{review.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.items.length})</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[#36564e]" checked={allSelected} disabled={!filteredIds.length} onChange={toggleAll} data-testid="checkbox-select-all-import-items" />Select all {filtered.length} shown by this filter</label>
          <span className="text-xs text-[#78877f]" data-testid="text-import-review-showing">{filtering ? `${filtered.length} of ${entries.length} dishes match` : `${entries.length} dishes`}</span>
          <button type="button" className={`${secondary} sm:ml-auto`} disabled={confirmClear.isPending} onClick={async () => { setError(""); setNotice(""); try { const r = await confirmClear.mutateAsync({ profileId, jobId }); await refresh(); if (r && typeof r.updated === "number") setNotice(`${r.updated} dish${r.updated === 1 ? "" : "es"} without flags confirmed.`); } catch (e) { setError(message(e, "Could not confirm.")); } }} data-testid="button-confirm-all-clear"><Check className="h-4 w-4" />Confirm all dishes without flags</button>
        </div>
        {selectedIds.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#eef3ea] px-3 py-2 text-sm" data-testid="bar-import-bulk-actions">
          <strong data-testid="text-import-selected-count">{selectedIds.length} selected</strong>
          <button type="button" className={secondary} disabled={bulk.isPending} onClick={() => runBulk("CONFIRMED")} data-testid="button-bulk-confirm"><Check className="h-4 w-4" />Confirm</button>
          <button type="button" className={secondary} disabled={bulk.isPending} onClick={() => runBulk("EXCLUDED")} data-testid="button-bulk-exclude"><EyeOff className="h-4 w-4" />Exclude</button>
          <button type="button" className={secondary} disabled={bulk.isPending} onClick={() => runBulk("PENDING")} data-testid="button-bulk-restore"><RotateCcw className="h-4 w-4" />Include again</button>
          <button type="button" className="text-xs font-semibold text-[#36564e] underline" onClick={() => setSelected(new Set())}>Clear selection</button>
        </div>}
      </div>
      {error && <p role="alert" className="rounded-lg bg-[#fbeeea] px-3 py-2 text-sm text-[#8a3b2b]" data-testid="text-import-review-error">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-[#e4efe6] px-3 py-2 text-sm text-[#2f5145]" data-testid="text-import-review-notice">{notice}</p>}

      {filtered.length === 0
        ? <p className="rounded-xl border border-dashed border-[#d5ded5] bg-[#fffefa] px-4 py-8 text-center text-sm text-[#71827b]" data-testid="text-import-review-empty">{entries.length === 0 ? "No dishes were found in this menu." : "No dishes match this filter."}{filtering && <button type="button" className="ml-2 font-semibold text-[#36564e] underline" onClick={() => { setFilter("ALL"); setSearch(""); setCategoryId(""); }} data-testid="button-clear-import-filters">Show all dishes</button>}</p>
        : <ul className="overflow-hidden rounded-xl border border-[#e0e6dc] bg-[#fffefa] [&>li+li]:border-t [&>li+li]:border-[#e6e9e1]" data-testid="list-import-review-items">
            {shown.flatMap(({ item, category }) => {
              const rows = [];
              if (category.id !== lastCategory) {
                lastCategory = category.id;
                const position = review.categories.findIndex((c) => c.id === category.id);
                rows.push(<CategoryHeader key={`cat-${category.id}-${category.name}`} category={category} shown={shownPerCategory.get(category.id) ?? 0} first={position === 0} last={position === review.categories.length - 1} change={changeCategory} />);
              }
              rows.push(<ItemRow key={item.id} profileId={profileId} jobId={jobId} item={item} categoryExcluded={category.excluded} categories={review.categories} pages={pages} open={openId === item.id} selected={selected.has(item.id)} onToggleOpen={() => setOpenId(openId === item.id ? null : item.id)} onToggleSelected={() => toggleOne(item.id)} save={save} />);
              return rows;
            })}
          </ul>}
      {filtered.length > shown.length && <div className="flex flex-wrap items-center justify-center gap-2 text-sm" data-testid="panel-import-review-more">
        <span className="text-[#71827b]">Showing {shown.length} of {filtered.length}</span>
        <button type="button" className={secondary} onClick={() => setVisible(visible + PAGE_SIZE)} data-testid="button-import-review-show-more">Show {Math.min(PAGE_SIZE, filtered.length - shown.length)} more</button>
        <button type="button" className={secondary} onClick={() => setVisible(filtered.length)} data-testid="button-import-review-show-all">Show all</button>
      </div>}

      <div className="flex flex-col gap-2 border-t border-[#e6e9e1] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-[#5f7168]" data-testid="text-import-review-progress">{counts.CONFIRMED} of {active} dishes confirmed{counts.NEEDS_REVIEW ? ` · ${counts.NEEDS_REVIEW} still need a fix` : ""}{counts.EXCLUDED ? ` · ${counts.EXCLUDED} excluded` : ""}. Corrections are saved as you make them.</p>
          {counts.NEEDS_REVIEW > 0 && <p className="mt-1 text-xs font-medium text-[#8a3b2b]" data-testid="text-import-review-blocking-note">Flagged dishes cannot be imported until their price or review warning is fixed or excluded.</p>}
        </div>
        <button className={primary} onClick={onNext} data-testid="button-review-continue">Continue to import</button>
      </div>
    </div>
  );
}
