import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "wouter";
import { BRAND_LOGO_LIGHT } from "@/components/brand-logo";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, Clock3, Copy, ImagePlus, LoaderCircle,
  Plus, Search, Trash2, Utensils, X,
} from "lucide-react";
import {
  getGetCafeRestaurantMenuQueryKey, getGetPublicCafeMenuQueryKey,
  getGetCafeMenuItemImageQueryKey, getGetPublicCafeMenuItemImageQueryKey,
  useGetCafeRestaurantMenu, useUpdateCafeRestaurantMenuSettings, useCreateCafeMenuCategory,
  useUpdateCafeMenuCategory, useDeleteCafeMenuCategory, useReorderCafeMenu,
  useCreateCafeMenuItem, useUpdateCafeMenuItem, useDeleteCafeMenuItem,
  useDuplicateCafeMenuItem, useRequestCafeMenuImageUpload, useFinalizeCafeMenuImageUpload,
  useRemoveCafeMenuItemImage, useGetCafeMenuItemImage, useCreateCafeChefSpecial,
  useUpdateCafeChefSpecial, useDeleteCafeChefSpecial, usePublishCafeRestaurantMenu,
  useGetPublicCafeMenu, useGetPublicCafeMenuItemImage,
  type CafeMenuCategory, type CafeMenuItem, type CafeMenuItemInput, type PublicCafeMenu,
} from "@workspace/api-client-react";
import {
  CAFE_MENU_IMAGE_MAX_BYTES, compressCafeMenuImage, type CafeMenuCompressedImage,
} from "@/pages/cafe-restaurant/cafeMenuImageCompression";
import { isoToLocalDateTime, localDateTimeToIso } from "@/pages/cafe-restaurant/cafeMenuTimeZone";
import { MenuImportOptions } from "@/pages/cafe-restaurant/menu-import/MenuImportOptions";
import { CafeSurpriseMeManager } from "@/pages/cafe-restaurant/CafeSurpriseMe";
import "@/pages/cafe-restaurant/cafe-restaurant.css";

const panel = "rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] shadow-[0_12px_34px_-28px_rgba(38,59,58,.4)]";
const inputClass = "h-10 w-full rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm text-[#263b3a] outline-none focus:ring-2 focus:ring-[#527a70]/30";
const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#36564e] px-4 text-sm font-semibold text-[#fbfaf5] transition hover:bg-[#29463f] disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-[#d5ded5] bg-[#fffefa] px-3 text-sm font-semibold text-[#36564e] hover:bg-[#f1f4ec] disabled:opacity-50";
const timezoneSuggestions = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Australia/Sydney", "UTC"];
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);

function useBlobUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) { setUrl(""); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

function MenuPhoto({ profileId, item, publicSlug, context }: { profileId?: string; item: CafeMenuItem; publicSlug?: string; context: string }) {
  const privateImage = useGetCafeMenuItemImage(profileId ?? "", item.id, {
    query: { enabled: !!profileId && !!item.imageUrl, queryKey: getGetCafeMenuItemImageQueryKey(profileId ?? "", item.id) },
  });
  const publicImage = useGetPublicCafeMenuItemImage(publicSlug ?? "", item.id, {
    query: { enabled: !!publicSlug && !!item.imageUrl, queryKey: getGetPublicCafeMenuItemImageQueryKey(publicSlug ?? "", item.id) },
  });
  const url = useBlobUrl((profileId ? privateImage.data : publicImage.data) as Blob | undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.imageUrl, url]);
  if (!item.imageUrl || !url || failed) return null;
  const imageClass =
    context === "public-detail"
      ? "mt-5 h-56 w-full max-w-sm rounded-2xl object-cover"
      : "h-16 w-16 shrink-0 rounded-xl object-cover";
  return <img src={url} alt={item.name} onError={() => setFailed(true)} className={imageClass} data-testid={`img-menu-item-photo-${context}-${item.id}`} />;
}

function itemOrderData(categories: CafeMenuCategory[]) {
  return {
    categoryIds: categories.map((category) => category.id),
    categories: categories.map((category) => ({
      categoryId: category.id,
      itemIds: category.items.map((item) => item.id),
    })),
  };
}

export function CafeMenuManager({ profileId, slug, canManage }: { profileId: string; slug: string; canManage: boolean }) {
  const cache = useQueryClient();
  const query = useGetCafeRestaurantMenu(profileId, { query: { queryKey: getGetCafeRestaurantMenuQueryKey(profileId) } });
  const draft = query.data;
  const [zone, setZone] = useState("Asia/Kolkata");
  const [categoryName, setCategoryName] = useState("");
  const [editingCategory, setEditingCategory] = useState("");
  const [itemCategory, setItemCategory] = useState("");
  const [itemEdit, setItemEdit] = useState<CafeMenuItem | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [diet, setDiet] = useState<CafeMenuItemInput["diet"]>("VEG");
  const [allergens, setAllergens] = useState("");
  const [portion, setPortion] = useState("");
  const [badge, setBadge] = useState("");
  const [available, setAvailable] = useState(true);
  const [variants, setVariants] = useState<{ label: string; price: string }[]>([{ label: "Regular", price: "" }]);
  const [filter, setFilter] = useState("");
  const [draftPreview, setDraftPreview] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dragCategoryId, setDragCategoryId] = useState("");
  const [dragItemId, setDragItemId] = useState("");
  const [prepared, setPrepared] = useState<{ itemId: string; sourceName: string; image: CafeMenuCompressedImage } | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [finalizedPhoto, setFinalizedPhoto] = useState<{ itemId: string; storedBytes: number; width: number; height: number } | null>(null);
  const previewUrl = useBlobUrl(prepared?.image.file);
  const [specialDescription, setSpecialDescription] = useState("");
  const [specialStart, setSpecialStart] = useState("");
  const [specialEnd, setSpecialEnd] = useState("");
  const [specialTimeZone, setSpecialTimeZone] = useState("Asia/Kolkata");
  const [specialSelection, setSpecialSelection] = useState<Record<string, string>>({});
  const [editingSpecialId, setEditingSpecialId] = useState("");
  const [specialEnabled, setSpecialEnabled] = useState(true);
  const [specialError, setSpecialError] = useState("");

  const refresh = () => cache.invalidateQueries({ queryKey: getGetCafeRestaurantMenuQueryKey(profileId) });
  const settings = useUpdateCafeRestaurantMenuSettings({ mutation: { onSuccess: refresh } });
  const addCategory = useCreateCafeMenuCategory({ mutation: { onSuccess: () => { setCategoryName(""); refresh(); } } });
  const updateCategory = useUpdateCafeMenuCategory({ mutation: { onSuccess: () => { setEditingCategory(""); refresh(); } } });
  const deleteCategory = useDeleteCafeMenuCategory({ mutation: { onSuccess: refresh } });
  const reorder = useReorderCafeMenu({ mutation: { onSuccess: refresh } });
  const addItem = useCreateCafeMenuItem({ mutation: { onSuccess: () => { closeItemForm(); refresh(); } } });
  const updateItem = useUpdateCafeMenuItem({ mutation: { onSuccess: () => { closeItemForm(); refresh(); } } });
  const deleteItem = useDeleteCafeMenuItem({ mutation: { onSuccess: refresh } });
  const duplicateItem = useDuplicateCafeMenuItem({ mutation: { onSuccess: refresh } });
  const requestImage = useRequestCafeMenuImageUpload();
  const finalizeImage = useFinalizeCafeMenuImageUpload({ mutation: { onSuccess: (_result, variables) => {
    refresh();
    void cache.invalidateQueries({ queryKey: getGetCafeMenuItemImageQueryKey(profileId, variables.itemId) });
  } } });
  const removeImage = useRemoveCafeMenuItemImage({ mutation: { onSuccess: (_result, variables) => {
    refresh();
    void cache.invalidateQueries({ queryKey: getGetCafeMenuItemImageQueryKey(profileId, variables.itemId) });
  } } });
  const createSpecial = useCreateCafeChefSpecial({ mutation: { onSuccess: () => { clearSpecialForm(); refresh(); } } });
  const updateSpecial = useUpdateCafeChefSpecial({ mutation: { onSuccess: () => { clearSpecialForm(); refresh(); } } });
  const deleteSpecial = useDeleteCafeChefSpecial({ mutation: { onSuccess: refresh } });
  const publish = usePublishCafeRestaurantMenu({
    mutation: { onSuccess: async () => {
      await refresh();
      await cache.invalidateQueries({ queryKey: getGetPublicCafeMenuQueryKey(slug) });
      await Promise.all(allItems.map((item) => cache.invalidateQueries({ queryKey: getGetPublicCafeMenuItemImageQueryKey(slug, item.id) })));
    } },
  });
  useEffect(() => { if (draft) setZone(draft.timeZone || "Asia/Kolkata"); }, [draft?.timeZone]);
  useEffect(() => { if (!editingSpecialId) setSpecialTimeZone(zone); }, [zone, editingSpecialId]);
  const allItems = useMemo(() => draft?.categories.flatMap((category) => category.items) ?? [], [draft?.categories]);
  const filteredCategories = useMemo(
    () => draft?.categories.map((category) => ({
      ...category,
      items: category.items.filter((item) => `${item.name} ${item.description ?? ""}`.toLowerCase().includes(filter.toLowerCase())),
    })).filter((category) => category.items.length || !filter) ?? [],
    [draft?.categories, filter],
  );

  function closeItemForm() {
    setItemEdit(null);
    setItemCategory("");
    setName("");
    setDescription("");
    setDiet("VEG");
    setAllergens("");
    setPortion("");
    setBadge("");
    setAvailable(true);
    setVariants([{ label: "Regular", price: "" }]);
  }

  function clearSpecialForm() {
    setEditingSpecialId("");
    setSpecialDescription("");
    setSpecialStart("");
    setSpecialEnd("");
    setSpecialTimeZone(zone);
    setSpecialSelection({});
    setSpecialError("");
    setSpecialEnabled(true);
  }

  function startEditItem(item: CafeMenuItem, categoryId: string) {
    setItemEdit(item);
    setItemCategory(categoryId);
    setName(item.name);
    setDescription(item.description ?? "");
    setDiet(item.diet ?? "VEG");
    setAllergens(item.allergens.join(", "));
    setPortion(item.portionLabel ?? "");
    setBadge(item.badge ?? "");
    setAvailable(item.available);
    setVariants(item.variants.length
      ? item.variants.map((variant) => ({ label: variant.label, price: String(variant.pricePaise / 100) }))
      : [{ label: "Regular", price: "" }]);
  }

  function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validVariants = variants.filter((variant) => variant.label.trim() && Number(variant.price) > 0);
    if (!itemCategory || !name.trim() || !validVariants.length) return;
    const data: CafeMenuItemInput = {
      categoryId: itemCategory,
      name: name.trim(),
      description: description.trim() || null,
      diet,
      allergens: allergens.split(",").map((value) => value.trim()).filter(Boolean),
      portionLabel: portion.trim() || null,
      badge: badge.trim() || null,
      available,
      variants: validVariants.map((variant) => ({ label: variant.label.trim(), pricePaise: Math.round(Number(variant.price) * 100) })),
    };
    if (itemEdit) updateItem.mutate({ profileId, itemId: itemEdit.id, data });
    else addItem.mutate({ profileId, data });
  }

  async function preparePhoto(file: File, itemId: string) {
    setPhotoError("");
    setFinalizedPhoto(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoError("Choose a JPG, PNG, or WebP image.");
      return;
    }
    try {
      const image = await compressCafeMenuImage(file);
      if (image.file.type !== "image/webp" || image.bytes > CAFE_MENU_IMAGE_MAX_BYTES) {
        throw new Error("The optimized WebP must be no larger than 20,000 bytes.");
      }
      setPrepared({ itemId, sourceName: file.name, image });
    } catch (error) {
      setPrepared(null);
      setPhotoError(error instanceof Error ? error.message : "The selected image could not be optimized.");
    }
  }

  async function confirmPhotoUpload() {
    if (!prepared) return;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      const upload = await requestImage.mutateAsync({
        profileId,
        itemId: prepared.itemId,
        data: { name: prepared.image.file.name, size: prepared.image.file.size, contentType: "image/webp" },
      });
      const response = await fetch(upload.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": "image/webp" },
        body: prepared.image.file,
      });
      if (!response.ok) throw new Error("The photo upload did not complete.");
      const stored = await finalizeImage.mutateAsync({ profileId, itemId: prepared.itemId, data: { objectPath: upload.objectPath } });
      setFinalizedPhoto({ itemId: prepared.itemId, storedBytes: stored.storedBytes, width: stored.width, height: stored.height });
      setPrepared(null);
      refresh();
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Photo upload failed. Try again.");
    } finally {
      setPhotoBusy(false);
    }
  }

  function saveOrder(categories: CafeMenuCategory[]) {
    if (!draft) return;
    reorder.mutate({ profileId, data: itemOrderData(categories) });
  }

  function moveCategory(categoryId: string, direction: -1 | 1) {
    if (!draft) return;
    const list = [...draft.categories].sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => ({ ...category, items: [...category.items].sort((a, b) => a.sortOrder - b.sortOrder) }));
    const index = list.findIndex((category) => category.id === categoryId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    saveOrder(list);
  }

  function moveItem(itemId: string, direction: -1 | 1) {
    if (!draft) return;
    const categories = [...draft.categories].sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => ({ ...category, items: [...category.items].sort((a, b) => a.sortOrder - b.sortOrder) }));
    const category = categories.find((entry) => entry.items.some((item) => item.id === itemId));
    if (!category) return;
    const index = category.items.findIndex((item) => item.id === itemId);
    const target = index + direction;
    if (target < 0 || target >= category.items.length) return;
    [category.items[index], category.items[target]] = [category.items[target], category.items[index]];
    saveOrder(categories);
  }

  function moveItemToCategory(itemId: string, targetCategoryId: string) {
    if (!draft || !targetCategoryId) return;
    const categories = [...draft.categories].sort((a, b) => a.sortOrder - b.sortOrder)
      .map((category) => ({ ...category, items: [...category.items].sort((a, b) => a.sortOrder - b.sortOrder) }));
    const source = categories.find((category) => category.items.some((item) => item.id === itemId));
    const target = categories.find((category) => category.id === targetCategoryId);
    if (!source || !target || source.id === target.id) return;
    const item = source.items.find((entry) => entry.id === itemId);
    if (!item) return;
    source.items = source.items.filter((entry) => entry.id !== itemId);
    target.items = [...target.items, { ...item, categoryId: target.id }];
    saveOrder(categories);
  }

  function dropItemOnCategory(targetCategoryId: string) {
    if (dragItemId) moveItemToCategory(dragItemId, targetCategoryId);
    setDragItemId("");
  }

  function editSpecial(special: NonNullable<typeof draft>["chefSpecials"][number]) {
    setEditingSpecialId(special.id);
    setSpecialDescription(special.description ?? "");
    setSpecialTimeZone(special.timeZone || zone);
    setSpecialStart(isoToLocalDateTime(special.startsAt, special.timeZone || zone));
    setSpecialEnd(isoToLocalDateTime(special.endsAt, special.timeZone || zone));
    setSpecialSelection(Object.fromEntries(special.items.map((item) => [item.itemId, item.specialPricePaise == null ? "" : String(item.specialPricePaise / 100)])));
    setSpecialEnabled(special.enabled);
    setSpecialError("");
  }

  function saveSpecial() {
    try {
      const startsAt = localDateTimeToIso(specialStart, specialTimeZone);
      const endsAt = localDateTimeToIso(specialEnd, specialTimeZone);
      if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
        setSpecialError("End time must be after start time.");
        return;
      }
      const items = Object.entries(specialSelection)
        .filter(([itemId]) => allItems.some((item) => item.id === itemId))
        .map(([itemId, value]) => ({ itemId, specialPricePaise: value.trim() ? Math.round(Number(value) * 100) : null }));
      if (!items.length) {
        setSpecialError("Choose at least one dish for this special.");
        return;
      }
      const data = { description: specialDescription.trim() || null, startsAt, endsAt, enabled: specialEnabled, items };
      if (editingSpecialId) updateSpecial.mutate({ profileId, specialId: editingSpecialId, data });
      else createSpecial.mutate({ profileId, data });
    } catch (error) {
      setSpecialError(error instanceof Error ? error.message : "Check the schedule times and timezone.");
    }
  }

  if (query.isLoading) return <section className={`${panel} p-6`} aria-label="Loading menu draft" role="status" data-testid="status-menu-draft-loading"><div className="h-7 w-52 animate-pulse rounded bg-[#e5ebe2]" /><div className="mt-5 h-36 animate-pulse rounded-xl bg-[#e5ebe2]" /></section>;
  if (query.isError || !draft) return <section className={`${panel} p-6`} role="alert" data-testid="status-menu-draft-error"><h2 className="cafe-display text-2xl">Menu unavailable</h2><p className="mt-2 text-sm text-[#71827b]">Your menu could not be loaded.</p><button className={`${secondary} mt-4`} onClick={() => query.refetch()} data-testid="button-retry-menu-draft">Try again</button></section>;

  if (importOpen && canManage) return <MenuImportOptions profileId={profileId} onClose={() => { setImportOpen(false); refresh(); }} onImported={refresh} />;
  const orderedCategories = [...draft.categories].sort((a, b) => a.sortOrder - b.sortOrder)
    .map((category) => ({ ...category, items: [...category.items].sort((a, b) => a.sortOrder - b.sortOrder) }));
  const specialMutationPending = createSpecial.isPending || updateSpecial.isPending;
  return (
    <section className={`${panel} p-5 sm:p-7`} aria-labelledby="menu-manager-title">
      <header className="flex flex-col justify-between gap-4 border-b border-[#e6e9e1] pb-5 sm:flex-row sm:items-center">
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Guest-facing menu</p><h2 id="menu-manager-title" className="cafe-display mt-1 text-3xl">Menu & specials</h2><p className="mt-1 text-sm text-[#71827b]">Edit the private draft, then publish when it is ready.</p></div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => setDraftPreview((value) => !value)} aria-expanded={draftPreview} data-testid="button-toggle-private-menu-draft-preview">{draftPreview ? "Hide draft preview" : "Preview draft"}</button>
          {draft.publication && <Link href={`/cafe/${slug}/menu`} target="_blank" rel="noreferrer" className={secondary} data-testid="link-public-published-menu">Public published menu <ArrowUpRight className="h-4 w-4" /></Link>}
          {canManage && <button className={secondary} onClick={() => setImportOpen(true)} data-testid="button-import-menu-with-ai">Import with AI or spreadsheet</button>}
          {canManage && <button className={primary} disabled={publish.isPending} onClick={() => publish.mutate({ profileId })} data-testid="button-publish-cafe-menu">{publish.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Publish menu</button>}
        </div>
      </header>
      {!canManage && <div className="mt-4 rounded-xl border border-[#e6e8da] bg-[#f5f5eb] p-3 text-sm text-[#66786f]">View access · You can preview and read this menu. Ask an owner or manager to make changes.</div>}

      <div className="mt-5">
        <CafeSurpriseMeManager profileId={profileId} slug={slug} canManage={canManage} />
      </div>

      {draftPreview && <section className="mt-5 rounded-xl border border-[#d4ded2] bg-[#f4f6ef] p-4 sm:p-6" aria-label="Private draft preview" data-testid="panel-private-menu-draft-preview">
        <p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#819187]">Private draft preview</p>
        <h3 className="cafe-display mt-1 text-2xl">{draft.categories.length ? "Your menu as it stands" : "The draft is ready for its first section"}</h3>
        {draft.categories.map((category) => <div key={category.id} className="mt-4 border-t border-[#dfe6dc] pt-3" data-testid={`draft-preview-category-${category.id}`}><h4 className="cafe-display text-xl">{category.name}</h4>{category.items.map((item) => <div key={item.id} className="flex items-center gap-3 border-b border-[#e5eae2] py-3" data-testid={`draft-preview-item-${item.id}`}><MenuPhoto profileId={profileId} item={item} context="draft-preview" /><div className="min-w-0 flex-1"><p className="font-semibold" data-testid={`draft-preview-item-name-${item.id}`}>{item.name}</p><p className="text-xs text-[#78877f]">{item.description}</p></div><span className="text-sm font-semibold">{item.variants[0] ? money(item.variants[0].pricePaise) : ""}</span></div>)}</div>)}
        {!draft.categories.length && <p className="mt-2 text-sm text-[#71827b]">Create sections and dishes below. This preview uses your authorized draft data and is not public.</p>}
      </section>}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="space-y-5">
          {canManage && <div className="flex flex-col gap-3 rounded-xl bg-[#f3f5ee] p-4 sm:flex-row sm:items-end">
            <label className="flex-1 text-xs font-semibold text-[#64766d]">Restaurant time zone<input className={`${inputClass} mt-1`} list={`cafe-time-zones-${profileId}`} value={zone} onChange={(event) => setZone(event.target.value)} placeholder="Asia/Kolkata" data-testid="input-cafe-menu-time-zone" /><datalist id={`cafe-time-zones-${profileId}`}>{timezoneSuggestions.map((tz) => <option key={tz} value={tz} />)}</datalist></label>
            <button className={secondary} onClick={() => settings.mutate({ profileId, data: { timeZone: zone.trim() } })} disabled={settings.isPending || !zone.trim()} data-testid="button-save-cafe-menu-time-zone">Save time zone</button>
          </div>}
          {canManage && <div className="grid gap-3 rounded-xl border border-dashed border-[#cdd8cd] p-4 sm:grid-cols-[1fr_auto]"><input className={inputClass} placeholder="New section, e.g. Breakfast" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} aria-label="New menu category" data-testid="input-new-menu-category" /><button className={secondary} disabled={!categoryName.trim() || addCategory.isPending} onClick={() => addCategory.mutate({ profileId, data: { name: categoryName.trim() } })} data-testid="button-create-menu-category"><Plus className="h-4 w-4" />Add category</button></div>}
          {draft.categories.length === 0 && <div className="rounded-xl border border-dashed border-[#cdd8cd] px-5 py-10 text-center"><Utensils className="mx-auto h-7 w-7 text-[#82968b]" /><h3 className="cafe-display mt-3 text-xl">Your menu begins with a section</h3><p className="mt-1 text-sm text-[#71827b]">Create a category, then add the dishes guests come back for.</p></div>}
          {filteredCategories.map((category, visibleIndex) => {
            const categoryIndex = orderedCategories.findIndex((entry) => entry.id === category.id);
            return <section key={category.id} data-testid={`section-menu-category-${category.id}`} className={`rounded-xl border p-4 sm:p-5 ${dragCategoryId === category.id ? "border-[#739084] bg-[#f4f7f1]" : "border-[#e2e7df]"}`} onDragOver={(event) => event.preventDefault()} onDrop={() => {
              if (dragCategoryId && dragCategoryId !== category.id) {
                const reordered = [...orderedCategories];
                const from = reordered.findIndex((entry) => entry.id === dragCategoryId);
                const to = reordered.findIndex((entry) => entry.id === category.id);
                if (from >= 0 && to >= 0) { const [moved] = reordered.splice(from, 1); reordered.splice(to, 0, moved); saveOrder(reordered); }
              }
              dropItemOnCategory(category.id);
              setDragCategoryId("");
            }}>
              <div className="flex flex-wrap items-center gap-2">
                {canManage && <button className="cursor-grab rounded-md px-2 py-1 text-xs text-[#71827b] hover:bg-[#eef2eb]" draggable onDragStart={() => setDragCategoryId(category.id)} onDragEnd={() => setDragCategoryId("")} aria-label={`Drag ${category.name} category`} title="Drag to reorder" data-testid={`button-drag-menu-category-${category.id}`}>Move</button>}
                {canManage && editingCategory === category.id ? <input className={`${inputClass} max-w-xs`} defaultValue={category.name} autoFocus aria-label={`Edit ${category.name} category name`} data-testid={`input-edit-menu-category-${category.id}`} onBlur={(event) => { const value = event.target.value.trim(); if (value && value !== category.name) updateCategory.mutate({ profileId, categoryId: category.id, data: { name: value } }); setEditingCategory(""); }} /> : <h3 className="cafe-display mr-auto text-2xl" data-testid={`text-menu-category-name-${category.id}`}>{category.name}</h3>}
                {canManage && <button className={secondary} aria-label={`Rename ${category.name}`} onClick={() => setEditingCategory(category.id)} data-testid={`button-rename-menu-category-${category.id}`}>Rename</button>}
                {canManage && <button className={secondary} aria-label={`Add dish to ${category.name}`} onClick={() => { closeItemForm(); setItemCategory(category.id); }} data-testid={`button-add-menu-item-${category.id}`}>Add dish</button>}
                {canManage && <button className={secondary} disabled={categoryIndex <= 0 || reorder.isPending} aria-label={`Move ${category.name} up`} onClick={() => moveCategory(category.id, -1)} data-testid={`button-move-menu-category-up-${category.id}`}><ArrowUp className="h-4 w-4" /></button>}
                {canManage && <button className={secondary} disabled={categoryIndex < 0 || categoryIndex >= orderedCategories.length - 1 || reorder.isPending} aria-label={`Move ${category.name} down`} onClick={() => moveCategory(category.id, 1)} data-testid={`button-move-menu-category-down-${category.id}`}><ArrowDown className="h-4 w-4" /></button>}
                {canManage && <button className={secondary} disabled={deleteCategory.isPending} onClick={() => {
                  if (category.items.length) window.alert("Move or delete every dish in this section before deleting the category.");
                  else if (window.confirm(`Delete the empty “${category.name}” category?`)) deleteCategory.mutate({ profileId, categoryId: category.id });
                }} data-testid={`button-delete-menu-category-${category.id}`}>Delete</button>}
              </div>
              {category.items.length === 0 ? <p className="mt-4 text-sm text-[#86948c]" data-testid={`status-empty-menu-category-${category.id}`}>No dishes in this section yet.</p> : <div className="mt-3 divide-y divide-[#edf0e9]">
                {[...category.items].sort((a, b) => a.sortOrder - b.sortOrder).map((item, itemIndex) => <div key={item.id} draggable={canManage} onDragStart={() => setDragItemId(item.id)} onDragEnd={() => setDragItemId("")} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
                  event.stopPropagation();
                  if (dragItemId === item.id || !dragItemId || !draft) return;
                  const categories = draft.categories.map((entry) => ({ ...entry, items: [...entry.items].sort((a, b) => a.sortOrder - b.sortOrder) }));
                  const source = categories.find((entry) => entry.items.some((dish) => dish.id === dragItemId));
                  const target = categories.find((entry) => entry.id === category.id);
                  const moved = source?.items.find((dish) => dish.id === dragItemId);
                  if (!source || !target || !moved) return;
                  source.items = source.items.filter((dish) => dish.id !== dragItemId);
                  const targetIndex = target.items.findIndex((dish) => dish.id === item.id);
                  target.items.splice(targetIndex < 0 ? target.items.length : targetIndex, 0, { ...moved, categoryId: target.id });
                  saveOrder(categories);
                  setDragItemId("");
                }} className="flex flex-wrap items-center gap-3 py-3" data-testid={`menu-item-${item.id}`}>
                  <MenuPhoto profileId={profileId} item={item} context="manager-list" />
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[#304842]" data-testid={`text-menu-item-name-${item.id}`}>{item.name}</span>{item.diet && <span className="rounded-full bg-[#e8f0e6] px-2 py-0.5 text-[10px] font-bold uppercase text-[#557168]" data-testid={`text-menu-item-diet-${item.id}`}>{item.diet.replace("_", " ")}</span>}{!item.available && <span className="text-xs text-[#9b6a52]" data-testid={`status-menu-item-unavailable-${item.id}`}>Unavailable</span>}</div><p className="mt-1 line-clamp-2 text-xs leading-5 text-[#7b8981]" data-testid={`text-menu-item-description-${item.id}`}>{item.description || item.portionLabel || ""}</p></div>
                  <strong className="text-sm text-[#36564e]" data-testid={`text-menu-item-price-${item.id}`}>{item.variants[0] ? money(item.variants[0].pricePaise) : ""}</strong>
                  {canManage && <div className="flex flex-wrap items-center gap-1">
                    <button className={secondary} disabled={itemIndex === 0 || reorder.isPending} aria-label={`Move ${item.name} up`} onClick={() => moveItem(item.id, -1)} data-testid={`button-move-menu-item-up-${item.id}`}><ArrowUp className="h-4 w-4" /></button>
                    <button className={secondary} disabled={itemIndex === category.items.length - 1 || reorder.isPending} aria-label={`Move ${item.name} down`} onClick={() => moveItem(item.id, 1)} data-testid={`button-move-menu-item-down-${item.id}`}><ArrowDown className="h-4 w-4" /></button>
                    <label className={secondary} data-testid={`label-menu-item-photo-${item.id}`}><ImagePlus className="h-4 w-4" />{item.imageUrl ? "Replace photo" : "Add photo"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label={`${item.imageUrl ? "Replace" : "Add"} photo for ${item.name}`} data-testid={`input-menu-item-photo-${item.id}`} onChange={(event) => { const file = event.target.files?.[0]; if (file) void preparePhoto(file, item.id); event.currentTarget.value = ""; }} /></label>
                    {item.imageUrl && <button className={secondary} disabled={removeImage.isPending} onClick={() => { if (window.confirm(`Remove the photo for ${item.name}?`)) removeImage.mutate({ profileId, itemId: item.id }); }} data-testid={`button-remove-menu-item-photo-${item.id}`}>Remove photo</button>}
                    <button className={secondary} aria-label={`Edit ${item.name}`} onClick={() => startEditItem(item, category.id)} data-testid={`button-edit-menu-item-${item.id}`}>Edit</button>
                    <button className={secondary} aria-label={`Duplicate ${item.name}`} disabled={duplicateItem.isPending} onClick={() => duplicateItem.mutate({ profileId, itemId: item.id })} data-testid={`button-duplicate-menu-item-${item.id}`}><Copy className="h-4 w-4" />Duplicate</button>
                    <select aria-label={`Move ${item.name} to category`} className="h-9 max-w-36 rounded-lg border border-[#d5ded5] bg-[#fffefa] px-2 text-xs" value="" onChange={(event) => { if (event.target.value) moveItemToCategory(item.id, event.target.value); }} data-testid={`select-move-menu-item-category-${item.id}`}><option value="">Move to…</option>{orderedCategories.filter((entry) => entry.id !== category.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
                    <button aria-label={`Delete ${item.name}`} className="rounded-lg p-2 text-[#9a6658] hover:bg-[#f8ebe5]" onClick={() => { if (window.confirm(`Delete ${item.name}?`)) deleteItem.mutate({ profileId, itemId: item.id }); }} data-testid={`button-delete-menu-item-${item.id}`}><Trash2 className="h-4 w-4" /></button>
                  </div>}
                  {canManage && photoError && prepared?.itemId === item.id && <p className="w-full text-xs text-[#a34f42]" role="alert">{photoError}</p>}
                </div>)}
              </div>}
              {filter && visibleIndex === filteredCategories.length - 1 && <p className="mt-3 text-[11px] text-[#87958c]">Ordering controls use the complete menu, not these filtered results.</p>}
            </section>;
          })}
          {filter && filteredCategories.length === 0 && <div className={`${panel} p-6 text-center text-sm text-[#71827b}`} role="status" data-testid="status-menu-search-empty">No dishes match “{filter}”.</div>}
          {photoError && !prepared && <p className="text-sm text-[#a34f42]" role="alert" data-testid="status-menu-photo-error">{photoError}</p>}
          {prepared && <section className="rounded-xl border border-[#d2ddd0] bg-[#f4f7f1] p-4" aria-label="Optimized photo preview" data-testid={`panel-optimized-menu-photo-${prepared.itemId}`}>
            <div className="flex flex-wrap items-start gap-4">{previewUrl && <img src={previewUrl} alt="Optimized menu photo preview" className="h-24 w-24 rounded-xl object-cover" data-testid={`image-optimized-menu-photo-${prepared.itemId}`} />}<div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#71877b]">Ready to upload · WebP</p><h3 className="mt-1 font-semibold" data-testid={`text-optimized-menu-photo-name-${prepared.itemId}`}>{prepared.sourceName}</h3><p className="mt-1 text-xs text-[#71827b]" data-testid={`text-optimized-menu-photo-metadata-${prepared.itemId}`}>{prepared.image.bytes.toLocaleString()} bytes · {prepared.image.width} × {prepared.image.height}px</p><p className="mt-1 text-xs font-medium text-[#557168]" data-testid={`status-optimized-menu-photo-range-${prepared.itemId}`}>{prepared.image.targetReached ? "Preferred 8–12 KB range reached." : "Preferred 8–12 KB range not reached; optimized file is still under the 20,000-byte maximum."}</p><p className="mt-1 text-xs text-[#71827b]">Nothing is uploaded until you confirm.</p></div></div>
            {photoError && <p className="mt-3 text-sm text-[#a34f42]" role="alert" data-testid={`status-menu-photo-upload-error-${prepared.itemId}`}>{photoError}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2"><button className={secondary} disabled={photoBusy} onClick={() => setPrepared(null)} data-testid={`button-cancel-menu-photo-${prepared.itemId}`}>Cancel</button><button className={primary} disabled={photoBusy} onClick={() => void confirmPhotoUpload()} data-testid={`button-confirm-menu-photo-${prepared.itemId}`}>{photoBusy && <LoaderCircle className="h-4 w-4 animate-spin" />}Confirm and upload</button></div>
          </section>}
          {finalizedPhoto && <p className="rounded-lg bg-[#edf4ea] p-3 text-sm text-[#496b58]" role="status" data-testid={`status-finalized-menu-photo-${finalizedPhoto.itemId}`}><Check className="mr-2 inline h-4 w-4" />Stored photo: {finalizedPhoto.storedBytes.toLocaleString()} bytes · {finalizedPhoto.width} × {finalizedPhoto.height}px</p>}
        </div>

        <aside className="space-y-5">
          <section className="rounded-xl border border-[#e2e7df] bg-[#f8f8f2] p-4"><div className="flex items-center gap-2"><Search className="h-4 w-4 text-[#829389]" /><input className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Find a dish" aria-label="Search draft dishes" data-testid="input-search-draft-menu" /></div><p className="mt-2 text-[11px] text-[#849189]">Search your private draft menu</p></section>
          {canManage && <section className="rounded-xl border border-[#eadfc9] bg-[#fbf7ec] p-4">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#9b8057]">One-time schedule</p><h3 className="cafe-display mt-1 text-2xl">Chef’s Special</h3><p className="mt-1 text-xs leading-5 text-[#7f7968]">Choose a start and end in {editingSpecialId ? specialTimeZone : zone}. This schedule runs once; it will not repeat.</p>
            <input className={`${inputClass} mt-3`} placeholder="A short note" value={specialDescription} onChange={(event) => setSpecialDescription(event.target.value)} aria-label="Chef’s Special description" data-testid="input-chef-special-description" />
            <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-[#66766d]"><input type="checkbox" checked={specialEnabled} onChange={(event) => setSpecialEnabled(event.target.checked)} className="accent-[#36564e]" data-testid="checkbox-chef-special-enabled" />Special is enabled</label>
            <p className="mt-3 text-xs font-semibold text-[#66766d]">Choose one or more dishes, with an optional special price.</p>
            <div className="mt-2 max-h-52 space-y-2 overflow-y-auto rounded-lg border border-[#e8e4d6] bg-[#fffdf7] p-2">{allItems.map((item) => {
              const selected = Object.prototype.hasOwnProperty.call(specialSelection, item.id);
              return <div key={item.id} className="flex items-center gap-2" data-testid={`row-chef-special-menu-item-${item.id}`}><label className="flex min-w-0 flex-1 items-center gap-2 text-xs"><input type="checkbox" checked={selected} onChange={(event) => setSpecialSelection((old) => {
                if (!event.target.checked) { const next = { ...old }; delete next[item.id]; return next; }
                return { ...old, [item.id]: "" };
              })} className="accent-[#36564e]" aria-label={`Include ${item.name} in Chef’s Special`} data-testid={`checkbox-chef-special-item-${item.id}`} /><span className="truncate">{item.name}</span></label>{selected && <input className="h-8 w-28 rounded border border-[#dedbcc] bg-white px-2 text-xs" type="number" min="1" step="0.01" value={specialSelection[item.id]} onChange={(event) => setSpecialSelection((old) => ({ ...old, [item.id]: event.target.value }))} placeholder="Price optional" aria-label={`Special price for ${item.name}`} data-testid={`input-chef-special-price-${item.id}`} />}</div>;
            })}{allItems.length === 0 && <p className="p-2 text-xs text-[#879189]">Add menu items before scheduling a special.</p>}</div>
            <label className="mt-3 block text-xs font-semibold text-[#69766b]">Starts<input className={`${inputClass} mt-1`} type="datetime-local" value={specialStart} onChange={(event) => setSpecialStart(event.target.value)} aria-label="Chef’s Special start date and time" data-testid="input-chef-special-start" /></label>
            <label className="mt-2 block text-xs font-semibold text-[#69766b]">Ends<input className={`${inputClass} mt-1`} type="datetime-local" value={specialEnd} onChange={(event) => setSpecialEnd(event.target.value)} aria-label="Chef’s Special end date and time" data-testid="input-chef-special-end" /></label>
            {specialError && <p className="mt-2 text-xs text-[#a34f42]" role="alert" data-testid="status-chef-special-error">{specialError}</p>}
            <div className="mt-3 flex gap-2"><button className={`${primary} flex-1`} disabled={specialMutationPending || !specialStart || !specialEnd || !Object.keys(specialSelection).length} onClick={saveSpecial} data-testid={editingSpecialId ? `button-save-chef-special-${editingSpecialId}` : "button-create-chef-special"}>{specialMutationPending && <LoaderCircle className="h-4 w-4 animate-spin" />}{editingSpecialId ? "Save schedule" : "Schedule special"}</button>{editingSpecialId && <button className={secondary} onClick={clearSpecialForm} data-testid={`button-cancel-edit-chef-special-${editingSpecialId}`}>Cancel</button>}</div>
            <div className="mt-4 space-y-2">{draft.chefSpecials.map((special) => {
              const date = (value: string) => isoToLocalDateTime(value, special.timeZone || zone).replace("T", " ");
              return <div key={special.id} className="rounded-lg bg-white/70 p-3 text-xs" data-testid={`card-chef-special-${special.id}`}><div className="flex items-start justify-between gap-2"><span className="min-w-0 font-semibold" data-testid={`text-chef-special-description-${special.id}`}>{special.description || "Chef’s Special"}</span><span className={`rounded-full px-2 py-0.5 ${special.enabled ? "bg-[#e7f1e7] text-[#4c715a]" : "bg-[#eeeae0] text-[#817963]"}`} data-testid={`status-chef-special-enabled-${special.id}`}>{special.enabled ? "Enabled" : "Paused"}</span></div><p className="mt-1 leading-5 text-[#7d7a6c]" data-testid={`text-chef-special-schedule-${special.id}`}>{date(special.startsAt)} – {date(special.endsAt)}</p><div className="mt-2 flex flex-wrap gap-2"><button className="text-[#557168] underline" onClick={() => editSpecial(special)} data-testid={`button-edit-chef-special-${special.id}`}>Edit schedule</button><button className="text-[#557168] underline" onClick={() => updateSpecial.mutate({ profileId, specialId: special.id, data: { description: special.description, startsAt: special.startsAt, endsAt: special.endsAt, enabled: !special.enabled, items: special.items.map((item) => ({ itemId: item.itemId, specialPricePaise: item.specialPricePaise })) } })} data-testid={`button-toggle-chef-special-${special.id}`}>{special.enabled ? "Pause" : "Enable"}</button><button className="text-[#9a6658] underline" onClick={() => { if (window.confirm("Remove this scheduled special?")) deleteSpecial.mutate({ profileId, specialId: special.id }); }} data-testid={`button-delete-chef-special-${special.id}`}>Remove</button></div></div>;
            })}</div>
          </section>}
        </aside>
      </div>

      {canManage && itemCategory && <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#233630]/45 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="dish-editor-title" data-testid={`dialog-menu-item-editor-${itemEdit?.id ?? `new-${itemCategory}`}`} onMouseDown={(event) => { if (event.target === event.currentTarget) closeItemForm(); }}>
        <form className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-[#fbfaf5] p-5 shadow-xl sm:rounded-2xl sm:p-7" onSubmit={saveItem}>
          <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]" data-testid="text-menu-item-editor-mode">{itemEdit ? "Edit dish" : "Add to menu"}</p><h3 id="dish-editor-title" className="cafe-display mt-1 text-3xl">Dish details</h3></div><button type="button" className={secondary} onClick={closeItemForm} aria-label="Close dish editor" data-testid="button-close-menu-item-editor"><X className="h-4 w-4" /></button></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">Dish name<input className={`${inputClass} mt-1`} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} data-testid="input-menu-item-name" /></label>
            <label className="text-xs font-semibold">Description<textarea className={`${inputClass} mt-1 h-20 py-2`} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} data-testid="input-menu-item-description" /></label>
            <label className="text-xs font-semibold">Diet<select className={`${inputClass} mt-1`} value={diet ?? ""} onChange={(event) => setDiet(event.target.value as CafeMenuItemInput["diet"])} data-testid="select-menu-item-diet"><option value="VEG">Vegetarian</option><option value="NON_VEG">Non-vegetarian</option><option value="VEGAN">Vegan</option><option value="EGGETARIAN">Eggetarian</option></select></label>
            <label className="text-xs font-semibold">Portion<input className={`${inputClass} mt-1`} placeholder="e.g. serves 2" value={portion} onChange={(event) => setPortion(event.target.value)} data-testid="input-menu-item-portion" /></label>
            <label className="text-xs font-semibold">Badge<input className={`${inputClass} mt-1`} placeholder="Chef’s pick" value={badge} onChange={(event) => setBadge(event.target.value)} data-testid="input-menu-item-badge" /></label>
            <label className="text-xs font-semibold">Allergens, comma separated<input className={`${inputClass} mt-1`} value={allergens} onChange={(event) => setAllergens(event.target.value)} data-testid="input-menu-item-allergens" /></label>
          </div>
          <div className="mt-5"><div className="mb-2 flex items-center justify-between"><h4 className="text-sm font-semibold">Variants and prices</h4><button type="button" className={secondary} disabled={variants.length >= 12} onClick={() => setVariants((current) => [...current, { label: "", price: "" }])} data-testid="button-add-menu-item-variant"><Plus className="h-4 w-4" />Add variant</button></div>
            <div className="space-y-2">{variants.map((variant, index) => <div key={index} className="grid grid-cols-[1fr_125px_auto] gap-2" data-testid={`row-menu-item-variant-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`}><label className="sr-only" htmlFor={`variant-label-${index}`}>Variant name</label><input id={`variant-label-${index}`} className={inputClass} required placeholder={index === 0 ? "Regular" : "e.g. Large"} value={variant.label} onChange={(event) => setVariants((current) => current.map((entry, position) => position === index ? { ...entry, label: event.target.value } : entry))} data-testid={`input-menu-item-variant-name-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`} /><label className="sr-only" htmlFor={`variant-price-${index}`}>Price in rupees</label><input id={`variant-price-${index}`} className={inputClass} required type="number" min="1" step="0.01" placeholder="Price ₹" value={variant.price} onChange={(event) => setVariants((current) => current.map((entry, position) => position === index ? { ...entry, price: event.target.value } : entry))} data-testid={`input-menu-item-variant-price-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`} />{variants.length > 1 && <button type="button" className="rounded-lg p-2 text-[#9a6658] hover:bg-[#f8ebe5]" aria-label={`Remove variant ${variant.label || index + 1}`} onClick={() => setVariants((current) => current.filter((_, position) => position !== index))} data-testid={`button-remove-menu-item-variant-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`}><Trash2 className="h-4 w-4" /></button>}</div>)}</div>
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} className="accent-[#36564e]" data-testid="checkbox-menu-item-available" />Available to order</label>
          <div className="mt-6 flex justify-end gap-2"><button type="button" className={secondary} onClick={closeItemForm} data-testid="button-cancel-menu-item-editor">Cancel</button><button className={primary} disabled={addItem.isPending || updateItem.isPending} data-testid="button-save-menu-item">{(addItem.isPending || updateItem.isPending) && <LoaderCircle className="h-4 w-4 animate-spin" />}Save dish</button></div>
        </form>
      </div>}
    </section>
  );
}

const guestMoney = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: paise % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(paise / 100);

const guestDietLabels = { VEG: "Vegetarian", VEGAN: "Vegan", NON_VEG: "Non-vegetarian", EGGETARIAN: "Eggetarian" } as const;

function PublicMenuItem({ slug, item, menu }: { slug: string; item: CafeMenuItem; menu: PublicCafeMenu }) {
  return <Link href={`/cafe/${slug}/menu/${item.id}`} aria-label={`View ${item.name} on ${menu.displayName} menu`} className="guest-dish group" data-testid={`link-public-menu-item-${item.id}`}>
    <MenuPhoto publicSlug={slug} item={item} context="public-list" />
    <span className="min-w-0 flex-1">{item.diet && <span className="guest-diet-label">{guestDietLabels[item.diet]}</span>}<span className="flex flex-wrap items-center gap-2 font-semibold text-[#304842] group-hover:text-[#4b514b]" data-testid={`text-public-menu-item-name-${item.id}`}>{item.name}{item.badge && <span className="rounded-full bg-[#f3ead5] px-2 py-0.5 text-[10px] font-semibold text-[#67502e]" data-testid={`text-public-menu-item-badge-${item.id}`}>{item.badge}</span>}{!item.available && <span className="text-xs font-medium text-[#754a34]" data-testid={`status-public-menu-item-unavailable-${item.id}`}>Currently unavailable</span>}</span><span className="mt-1 block text-sm leading-5 text-[#75847b]" data-testid={`text-public-menu-item-description-${item.id}`}>{item.description}</span>{item.portionLabel && <span className="mt-1 block text-xs text-[#535650]" data-testid={`text-public-menu-item-portion-${item.id}`}>{item.portionLabel}</span>}</span><span className="guest-price" data-testid={`text-public-menu-item-price-${item.id}`}>{item.variants.length > 1 ? <small>From </small> : null}{item.variants.length ? guestMoney(Math.min(...item.variants.map((variant) => variant.pricePaise))) : ""}</span>
  </Link>;
}

export function PublicCafeMenu({ detail = false }: { detail?: boolean }) {
  const { slug = "", itemId = "" } = useParams<{ slug: string; itemId?: string }>();
  const query = useGetPublicCafeMenu(slug, { query: { enabled: !!slug, queryKey: getGetPublicCafeMenuQueryKey(slug) } });
  const [search, setSearch] = useState("");
  const [diet, setDiet] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);
  const menu = query.data;
  const items = menu?.categories.flatMap((entry) => entry.items) ?? [];
  const selected = items.find((item) => item.id === itemId);
  const trackedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!slug || !menu) return;
    if (detail) {
      if (selected) {
        const key = `item:${slug}:${selected.id}`;
        if (trackedKeyRef.current !== key) {
          trackedKeyRef.current = key;
          trackCafeAnalyticsEvent(slug, "menu_item_view");
        }
      }
      return;
    }
    const key = `menu:${slug}`;
    if (trackedKeyRef.current !== key) {
      trackedKeyRef.current = key;
      trackCafeAnalyticsEvent(slug, "feature_open", "menu");
    }
  }, [slug, menu, detail, selected]);
  const special = menu?.chefSpecials.find((entry) => entry.enabled && now >= new Date(entry.startsAt).getTime() && now <= new Date(entry.endsAt).getTime());
  if (query.isLoading) return <main className="cafe-page guest-v2 guest-state min-h-[100dvh] bg-[#faf9f6] p-5" role="status" aria-label="Loading published menu" data-testid="status-public-menu-loading"><div className="mx-auto max-w-3xl animate-pulse"><div className="h-36 rounded-2xl bg-[#e6e5df]" /><div className="mt-6 h-8 w-1/2 rounded bg-[#e6e5df]" /><div className="mt-4 h-52 rounded-2xl bg-[#e6e5df]" /></div></main>;
  if (query.isError || !menu) {
    const err = query.error as { status?: number; data?: { code?: string; message?: string } } | null;
    const isUnavailable = err?.status === 404 || err?.data?.code === "NOT_FOUND";
    return (
      <main className="cafe-page guest-v2 guest-state flex min-h-[100dvh] items-center justify-center bg-[#faf9f6] p-5">
        <section className={`${panel} max-w-md p-8 text-center`} role={isUnavailable ? "status" : "alert"} data-testid="status-public-menu-error">
          <h1 className="cafe-display text-3xl">Menu not available</h1>
          <p className="mt-2 text-sm text-[#535650]">
            {isUnavailable
              ? err?.data?.message || "This menu is currently unavailable at this Cafe."
              : "This menu could not be loaded right now."}
          </p>
          {isUnavailable ? (
            <Link href={`/cafe/${slug}`} className={`${secondary} mt-5 inline-flex`} data-testid="button-back-to-cafe">
              <ArrowLeft className="h-4 w-4" />
              Back to Cafe
            </Link>
          ) : (
            <button className={`${secondary} mt-5`} onClick={() => query.refetch()} data-testid="button-retry-public-menu">
              Try again
            </button>
          )}
        </section>
      </main>
    );
  }
  if (detail && !selected) return <main className="cafe-page guest-v2 guest-state min-h-[100dvh] bg-[#faf9f6] p-5"><div className="mx-auto max-w-2xl"><Link href={`/cafe/${slug}/menu`} className={secondary} data-testid="link-back-to-public-menu"><ArrowLeft className="h-4 w-4" />Back to menu</Link><section className={`${panel} mt-5 p-7`} role="status" data-testid={`status-public-menu-item-not-found-${itemId}`}>This dish is not available.</section></div></main>;
  if (detail && selected) return <main className="cafe-page guest-v2 guest-detail min-h-[100dvh]">
    <div className="guest-shell">
      <header className="guest-topline"><Link href={`/cafe/${slug}/menu`} className="guest-back" data-testid={`link-back-to-public-menu-item-${selected.id}`}><ArrowLeft size={20} aria-hidden="true" /> Back to menu</Link><a href="/" aria-label="5-STAR.AI home"><img src={BRAND_LOGO_LIGHT} alt="5-STAR.AI" width={800} height={200} className="guest-brand" /></a></header>
      <article className="guest-detail-content" data-testid={`article-public-menu-item-${selected.id}`}>
        <p className="guest-eyebrow">{menu.displayName}</p>
        <h1 className="guest-detail-title" data-testid={`text-public-menu-item-detail-name-${selected.id}`}>{selected.name}</h1>
        <MenuPhoto publicSlug={slug} item={selected} context="public-detail" />
        {selected.description && <p className="guest-detail-description" data-testid={`text-public-menu-item-detail-description-${selected.id}`}>{selected.description}</p>}
        <div className="guest-detail-meta" data-testid={`text-public-menu-item-detail-information-${selected.id}`}>
          {selected.portionLabel && <span>{selected.portionLabel}</span>}{selected.diet && <span>{guestDietLabels[selected.diet]}</span>}{selected.badge && <span>{selected.badge}</span>}{!selected.available && <span>Currently unavailable</span>}
        </div>
        <section className="guest-detail-prices"><h2>Sizes &amp; prices</h2><div data-testid={`list-public-menu-item-variants-${selected.id}`}>{selected.variants.map((variant) => <div key={variant.id} className="guest-variant-row" data-testid={`row-public-menu-item-variant-${variant.id}`}><span>{variant.label}</span><strong>{guestMoney(variant.pricePaise)}</strong></div>)}</div></section>
        {selected.allergens.length > 0 && <p className="guest-allergen-note" data-testid={`text-public-menu-item-allergens-${selected.id}`}>Contains: {selected.allergens.join(", ")}</p>}
      </article>
      <Link href={`/cafe/${slug}/menu`} className="guest-detail-return"><ArrowLeft size={18} aria-hidden="true" /> Continue browsing menu</Link>
    </div>
  </main>;
  const filtered = menu.categories
    .filter((entry) => category === "ALL" || entry.id === category)
    .map((entry) => ({ ...entry, items: entry.items.filter((item) =>
      `${item.name} ${item.description ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()) &&
      (diet === "ALL" || item.diet === diet)) }));
  const matchCount = filtered.reduce((sum, entry) => sum + entry.items.length, 0);
  const resetFilters = () => { setSearch(""); setDiet("ALL"); setCategory("ALL"); };

  return <main className="cafe-page guest-v2 guest-menu min-h-[100dvh]">
    <header className="guest-menu-header">
      <div className="guest-menu-inner">
        <Link href={`/cafe/${slug}`} className="guest-back" data-testid="link-public-menu-to-cafe"><ArrowLeft size={20} aria-hidden="true" /> Cafe page</Link>
        <div className="guest-menu-heading">
          <h1 data-testid="text-public-menu-title">Menu <span>{menu.displayName}</span></h1>
          <span data-testid="text-public-menu-currency-note">INR · ₹</span>
        </div>
      </div>
    </header>
    <div className="guest-menu-inner">
      <div className="guest-menu-toolbar">
        <div className="guest-search-line">
          <div className="guest-search"><Search size={19} aria-hidden="true" /><input placeholder="Search dishes" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search published menu" data-testid="input-search-public-menu" />{search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={18} /></button>}</div>
          <select className="guest-diet-select" aria-label="Filter by diet" value={diet} onChange={(event) => setDiet(event.target.value)} data-testid="select-filter-public-menu-diet"><option value="ALL">All diets</option><option value="VEG">Vegetarian</option><option value="VEGAN">Vegan</option><option value="NON_VEG">Non-vegetarian</option><option value="EGGETARIAN">Eggetarian</option></select>
        </div>
        <div className="guest-category-scroll" aria-label="Menu sections">
          <button type="button" aria-pressed={category === "ALL"} onClick={() => setCategory("ALL")} data-testid="button-filter-public-menu-all-categories">All</button>
          {menu.categories.map((entry) => <button type="button" key={entry.id} aria-pressed={category === entry.id} onClick={() => setCategory(entry.id)} data-testid={`button-filter-public-menu-category-${entry.id}`}>{entry.name}</button>)}
        </div>
      </div>
      <p className="guest-results" role="status">{matchCount} {matchCount === 1 ? "dish" : "dishes"}</p>
      {matchCount === 0 && <section className="guest-empty" data-testid="status-public-menu-no-results"><Utensils size={32} aria-hidden="true" /><h2>No dishes found</h2><p>Try a different search or clear your filters.</p><button type="button" onClick={resetFilters} data-testid="button-reset-public-menu-filters">Clear filters</button></section>}
      {special && search.trim() === "" && diet === "ALL" && category === "ALL" && <section className="mt-6 rounded-2xl border border-[#e8d9b9] bg-[#fbf5e7] p-5 sm:p-6" data-testid={`section-public-active-chef-special-${special.id}`}><div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-[#67502e]"><Clock3 className="h-4 w-4" />Chef’s Special · On now</div>{special.description && <p className="cafe-display mt-2 text-xl text-[#4b5144]" data-testid={`text-public-chef-special-description-${special.id}`}>{special.description}</p>}<div className="mt-2 grid sm:grid-cols-2 sm:gap-x-6">{special.items.map((specialItem) => { const dish = items.find((item) => item.id === specialItem.itemId); return dish ? <div key={specialItem.itemId} className="flex items-center justify-between gap-3 border-t border-[#eadfc9] py-3" data-testid={`row-public-chef-special-item-${specialItem.itemId}`}><Link className="font-semibold text-[#242724] underline-offset-2 hover:underline" href={`/cafe/${slug}/menu/${dish.id}`} data-testid={`link-public-chef-special-item-${specialItem.itemId}`}>{dish.name}</Link><span className="font-bold text-[#242724]" data-testid={`text-public-chef-special-price-${specialItem.itemId}`}>{specialItem.specialPricePaise ? guestMoney(specialItem.specialPricePaise) : guestMoney(dish.variants[0]?.pricePaise ?? 0)}</span></div> : null; })}</div></section>}
      <div className="pb-8">{filtered.map((entry) => {
        const visible = entry.items;
        return visible.length ? <section key={entry.id} className="guest-menu-section" data-testid={`section-public-menu-category-${entry.id}`}><div className="guest-section-heading"><h2 data-testid={`text-public-menu-category-name-${entry.id}`}>{entry.name}</h2><span className="text-xs text-[#535650]" data-testid={`status-public-menu-category-count-${entry.id}`}>{visible.length} dishes</span></div><div>{visible.map((item) => <PublicMenuItem key={item.id} slug={slug} item={item} menu={menu} />)}</div></section> : null;
      })}</div>
    </div>
  </main>;
}
