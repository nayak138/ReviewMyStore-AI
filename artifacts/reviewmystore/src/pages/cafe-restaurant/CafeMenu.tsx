import { servingFact, verifiedDraftItem } from "./menuServing";
import { Component, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "wouter";
import { guestThemeStyle } from "./guestTheme";
import { forgetGuestMenu, getGuestMenuReturn, rememberGuestMenu } from "./guestMenuState";
import "./guest-menu-v3.css";
import { trackCafeAnalyticsEvent } from "./cafeAnalyticsTracker";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Check, Clock3, Copy, ImagePlus, LoaderCircle,
  Plus, Search, Trash2, Utensils, X, ChevronRight, ChevronDown, Leaf, Coffee, Soup, Salad, CakeSlice, Pizza, ConciergeBell, Fish, Sandwich, CupSoda, UsersRound,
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
  CAFE_MENU_IMAGE_MAX_BYTES, compressCafeMenuImage, isAcceptedSourceImageMime, type CafeMenuCompressedImage,
} from "@/pages/cafe-restaurant/cafeMenuImageCompression";
import {
  classifyMegapixelBucket,
  classifyMimeCategory,
  classifySizeBucket,
  clearPhotoDiagnostics,
  readInterruptedPhotoDiagnostic,
  recordPhotoDiagnosticStep,
  startPhotoDiagnosticAttempt,
  type CafePhotoDiagState,
} from "@/pages/cafe-restaurant/cafeMenuPhotoDiagnostics";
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
    // Image requests and embedded browsers may return unusable data or reject
    // object URLs. A missing thumbnail must never unmount the entire menu.
    setUrl("");
    if (!(blob instanceof Blob) || blob.size === 0) return;
    let next: string;
    try {
      next = URL.createObjectURL(blob);
    } catch {
      return;
    }
    setUrl(next);
    return () => {
      try { URL.revokeObjectURL(next); } catch { /* Preview cleanup is best-effort. */ }
    };
  }, [blob]);
  return url;
}

function PrivateMenuPhoto({ profileId, item, context }: { profileId: string; item: CafeMenuItem; context: string }) {
  const privateImage = useGetCafeMenuItemImage(profileId, item.id, {
    query: { enabled: !!profileId && !!item.imageUrl, queryKey: getGetCafeMenuItemImageQueryKey(profileId, item.id) },
  });
  const url = useBlobUrl(privateImage.data as Blob | undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [item.imageUrl, url]);
  if (!item.imageUrl || !url || failed) return null;
  return <img src={url} alt={item.name} width={64} height={64} decoding="async" onError={() => setFailed(true)} className="h-16 w-16 shrink-0 rounded-xl object-cover" data-testid={`img-menu-item-photo-${context}-${item.id}`} />;
}

function PublicMenuPhoto({
  item,
  context,
  eager = false,
  highPriority = false,
  onError,
}: {
  item: CafeMenuItem;
  context: "public-list" | "public-detail";
  eager?: boolean;
  highPriority?: boolean;
  onError?: () => void;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = item.imageUrl && item.imageUrl !== failedSrc ? item.imageUrl : null;
  if (!src) return null;
  const isDetail = context === "public-detail";
  const imageClass = isDetail
    ? "mt-5 h-56 w-full max-w-sm rounded-2xl object-cover"
    : "gm-photo";
  return (
    <img
      src={src}
      alt={item.name}
      width={isDetail ? 320 : 104}
      height={isDetail ? 320 : 104}
      loading={isDetail || eager ? "eager" : "lazy"}
      fetchPriority={isDetail || highPriority ? "high" : eager ? "auto" : "low"}
      decoding="async"
      onError={() => {
        setFailedSrc(src);
        onError?.();
      }}
      className={imageClass}
      data-testid={`img-menu-item-photo-${context}-${item.id}`}
    />
  );
}

function MenuPhoto({
  profileId,
  item,
  publicSlug,
  context,
  eager = false,
  highPriority = false,
  onError,
}: {
  profileId?: string;
  item: CafeMenuItem;
  publicSlug?: string;
  context: string;
  eager?: boolean;
  highPriority?: boolean;
  onError?: () => void;
}) {
  if (profileId) {
    return <PrivateMenuPhoto profileId={profileId} item={item} context={context} />;
  }
  if (publicSlug && (context === "public-list" || context === "public-detail")) {
    return (
      <PublicMenuPhoto
        item={item}
        context={context}
        eager={eager}
        highPriority={highPriority}
        onError={onError}
      />
    );
  }
  return null;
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

function servingRangeLabel(min: number | null | undefined, max: number | null | undefined) {
  if (min == null || max == null) return null;
  return `Serves ${min === max ? min : `${min}–${max}`} ${min === 1 && max === 1 ? "person" : "people"}`;
}

type ServingLine = { label: string | null; range: string | null; note: string | null };

function menuServingLines(item: CafeMenuItem): ServingLine[] {
  const variants = item.variants.length ? item.variants : [null];
  const lines = variants.map((variant) => {
    const fact = servingFact(item, variant);
    return {
      label: variant?.label ?? null,
      range: servingRangeLabel(fact.servesPeopleMin, fact.servesPeopleMax),
      note: fact.servingNote?.trim() || null,
    };
  }).filter((line) => line.range || line.note);
  if (lines.length < 2 || new Set(lines.map((line) => `${line.range ?? ""}\u0000${line.note ?? ""}`)).size === 1) {
    return lines.length ? [{ ...lines[0], label: null }] : [];
  }
  return lines;
}

function ServingLines({ item, testId, className = "" }: { item: CafeMenuItem; testId?: string; className?: string }) {
  const lines = menuServingLines(item);
  if (!lines.length) return null;
  return <div className={className} data-testid={testId}>
    {lines.map((line, index) => <p className="gm-serving-line" key={`${line.label ?? "dish"}-${index}`}>
      {line.label && <span className="gm-serving-variant">{line.label}: </span>}
      {line.range && <span className="gm-serving-range">{line.range}</span>}
      {line.range && line.note && <span className="gm-serving-separator" aria-hidden="true"> · </span>}
      {line.note && <span className="gm-serving-note">{line.note}</span>}
    </p>)}
  </div>;
}

function ServingFactText({ item, variant, testId }: { item: CafeMenuItem; variant: CafeMenuItem["variants"][number]; testId?: string }) {
  const fact = servingFact(item, variant);
  const range = servingRangeLabel(fact.servesPeopleMin, fact.servesPeopleMax);
  const note = fact.servingNote?.trim() || null;
  if (!range && !note) return null;
  return <small className="gm-serving-line" data-testid={testId}>
    {range && <span className="gm-serving-range">{range}</span>}
    {range && note && <span className="gm-serving-separator" aria-hidden="true"> · </span>}
    {note && <span className="gm-serving-note">{note}</span>}
  </small>;
}

class CafeMenuErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    recordPhotoDiagnosticStep("error_boundary", { errorCode: "render_error" });
  }

  render() {
    if (this.state.hasError) {
      return (
        <section
          className={`${panel} p-6`}
          role="alert"
          data-testid="status-cafe-menu-error-boundary"
        >
          <h2 className="cafe-display text-2xl">The menu editor hit an unexpected error</h2>
          <p className="mt-2 text-sm text-[#71827b]">
            Your saved menu is still safe. Reload the menu editor below to continue.
          </p>
          <button
            type="button"
            className={`${secondary} mt-4`}
            onClick={() => this.setState({ hasError: false })}
            data-testid="button-recover-cafe-menu"
          >
            Reload menu editor
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}

export function CafeMenuManager(props: { profileId: string; slug: string; canManage: boolean }) {
  return (
    <CafeMenuErrorBoundary>
      <CafeMenuManagerContent {...props} />
    </CafeMenuErrorBoundary>
  );
}

function CafeMenuManagerContent({ profileId, slug, canManage }: { profileId: string; slug: string; canManage: boolean }) {
  const cache = useQueryClient();
  const query = useGetCafeRestaurantMenu(profileId, { query: { queryKey: getGetCafeRestaurantMenuQueryKey(profileId) } });
  const draft = query.data;
  const [activeView, setActiveView] = useState<"menu" | "settings" | "surprise">("menu");
  const [zone, setZone] = useState("Asia/Kolkata");
  const [categoryName, setCategoryName] = useState("");
  const [editingCategory, setEditingCategory] = useState("");
  const [itemCategory, setItemCategory] = useState("");
  const [itemEdit, setItemEdit] = useState<CafeMenuItem | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [diet, setDiet] = useState<CafeMenuItemInput["diet"]>(null);
  const [dietConfirmed, setDietConfirmed] = useState(false);
  const [courseRoleConfirmed, setCourseRoleConfirmed] = useState(false);
  const [courseRole, setCourseRole] = useState<CafeMenuItemInput["courseRole"]>(null);
  const [allergens, setAllergens] = useState("");
  const [customBadge, setCustomBadge] = useState("");
  const [portion, setPortion] = useState("");
  const [servesMin, setServesMin] = useState("");
  const [servesMax, setServesMax] = useState("");
  const [servingNote, setServingNote] = useState("");
  const [servingConfirmed, setServingConfirmed] = useState(false);
  const [badge, setBadge] = useState("");
  const [available, setAvailable] = useState(true);
  const [variants, setVariants] = useState<{
    label: string;
    price: string;
    servesMin: string;
    servesMax: string;
    servingNote: string;
    servingConfirmed: boolean;
  }[]>([{ label: "Regular", price: "", servesMin: "", servesMax: "", servingNote: "", servingConfirmed: false }]);
  const [filter, setFilter] = useState("");
  const [draftPreview, setDraftPreview] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dragCategoryId, setDragCategoryId] = useState("");
  const [dragItemId, setDragItemId] = useState("");
  const [prepared, setPrepared] = useState<{ itemId: string; sourceName: string; image: CafeMenuCompressedImage } | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [servingError, setServingError] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoPreparing, setPhotoPreparing] = useState(false);
  const [photoTargetId, setPhotoTargetId] = useState<string | null>(null);
  const [finalizedPhoto, setFinalizedPhoto] = useState<{ itemId: string; storedBytes: number; width: number; height: number } | null>(null);
  const [interruptedPhotoDiag, setInterruptedPhotoDiag] = useState<CafePhotoDiagState | null>(() => readInterruptedPhotoDiagnostic());
  const previewUrl = useBlobUrl(prepared?.image.file);
  const dishRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const photoFlowActiveRef = useRef(false);
  const photoTargetIdRef = useRef<string | null>(null);
  const photoRequestSeqRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const keepDishInView = useCallback((itemId: string | null) => {
    if (!itemId || typeof window === "undefined") return;
    const row = dishRowRefs.current.get(itemId);
    if (!row || typeof row.getBoundingClientRect !== "function") return;
    const rect = row.getBoundingClientRect();
    const outOfView = rect.top < 0 || rect.bottom > window.innerHeight;
    if (outOfView) {
      row.scrollIntoView?.({ block: "nearest" });
    }
  }, []);
  useEffect(() => {
    if (prepared?.itemId) {
      recordPhotoDiagnosticStep("preview_rendered");
      keepDishInView(prepared.itemId);
    }
  }, [prepared?.itemId, keepDishInView]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onBlur = () => {
      if (photoFlowActiveRef.current) recordPhotoDiagnosticStep("window_blur");
    };
    const onFocus = () => {
      if (!photoFlowActiveRef.current) return;
      recordPhotoDiagnosticStep("window_focus");
      window.requestAnimationFrame(() => keepDishInView(photoTargetIdRef.current));
    };
    const onVisibility = () => {
      if (!photoFlowActiveRef.current) return;
      recordPhotoDiagnosticStep(document.visibilityState === "hidden" ? "visibility_hidden" : "visibility_visible");
      if (document.visibilityState === "visible") {
        window.requestAnimationFrame(() => keepDishInView(photoTargetIdRef.current));
      }
    };
    const onPageHide = () => {
      if (photoFlowActiveRef.current) recordPhotoDiagnosticStep("pagehide");
    };
    const onWindowError = () => {
      if (photoFlowActiveRef.current) recordPhotoDiagnosticStep("window_error", { errorCode: "runtime_error" });
    };
    const onUnhandledRejection = () => {
      if (photoFlowActiveRef.current) recordPhotoDiagnosticStep("unhandledrejection", { errorCode: "unhandled_promise" });
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, [keepDishInView]);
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
  const removeImage = useRemoveCafeMenuItemImage({ mutation: { onSuccess: async (_result, variables) => {
    await refresh();
    cache.removeQueries({ queryKey: getGetCafeMenuItemImageQueryKey(profileId, variables.itemId), exact: true });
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
    setDiet(null);
    setDietConfirmed(false);
    setCourseRole(null);
    setCourseRoleConfirmed(false);
    setAllergens("");
    setPortion("");
    setCustomBadge("");
    setServesMin("");
    setServesMax("");
    setServingNote("");
    setServingConfirmed(false);
    setBadge("");
    setAvailable(true);
    setVariants([{ label: "Regular", price: "", servesMin: "", servesMax: "", servingNote: "", servingConfirmed: false }]);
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
    setDiet(item.diet ?? null);
    setDietConfirmed(item.dietConfirmed);
    setCourseRole(item.courseRole);
    setCourseRoleConfirmed(item.courseRoleConfirmed === true);
    setAllergens(item.allergens.join(", "));
    setPortion(item.portionLabel ?? "");
    setCustomBadge(item.customBadge ?? "");
    setServesMin(item.servesPeopleMin == null ? "" : String(item.servesPeopleMin));
    setServesMax(item.servesPeopleMax == null ? "" : String(item.servesPeopleMax));
    setServingNote(item.servingNote ?? "");
    setServingConfirmed(item.servingConfirmed === true);
    setBadge(item.badge ?? "");
    setAvailable(item.available);
    setVariants(item.variants.length
      ? item.variants.map((variant) => ({
          label: variant.label,
          price: String(variant.pricePaise / 100),
          servesMin: variant.servesPeopleMin == null ? "" : String(variant.servesPeopleMin),
          servesMax: variant.servesPeopleMax == null ? "" : String(variant.servesPeopleMax),
          servingNote: variant.servingNote ?? "",
          servingConfirmed: variant.servingConfirmed === true,
        }))
      : [{ label: "Regular", price: "", servesMin: "", servesMax: "", servingNote: "", servingConfirmed: false }]);
  }

  function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validVariants = variants.filter((variant) => variant.label.trim() && Number(variant.price) > 0);
    if (!itemCategory || !name.trim() || !validVariants.length) return;
    const validRange = (min: string, max: string) =>
      (!min && !max) ||
      (Number.isInteger(Number(min)) &&
        Number.isInteger(Number(max)) &&
        Number(min) >= 1 &&
        Number(max) >= Number(min) &&
        Number(max) <= 50);
    if (
      !validRange(servesMin, servesMax) ||
      validVariants.some(
        (variant) =>
          !validRange(variant.servesMin, variant.servesMax),
      )
    ) {
      setServingError("Enter both serving numbers, from 1 to 50, with the minimum no greater than the maximum.");
      return;
    }
    setServingError("");
    const data: CafeMenuItemInput = {
      categoryId: itemCategory,
      name: name.trim(),
      description: description.trim() || null,
      diet,
      dietConfirmed,
      courseRole: courseRole ?? null,
      courseRoleConfirmed: Boolean(courseRole && courseRoleConfirmed),
      allergens: allergens.split(",").map((value) => value.trim()).filter(Boolean),
      portionLabel: portion.trim() || null,
      customBadge: customBadge.trim() || null,
      servesPeopleMin: servesMin ? Number(servesMin) : null,
      servesPeopleMax: servesMax ? Number(servesMax) : null,
      servingNote: servingNote.trim() || null,
      servingConfirmed: Boolean(servingConfirmed && (servesMin || servesMax || servingNote.trim())),
      badge: badge.trim() || null,
      available,
      variants: validVariants.map((variant) => ({
        label: variant.label.trim(),
        pricePaise: Math.round(Number(variant.price) * 100),
        servesPeopleMin: variant.servesMin ? Number(variant.servesMin) : null,
        servesPeopleMax: variant.servesMax ? Number(variant.servesMax) : null,
        servingNote: variant.servingNote.trim() || null,
        servingConfirmed: Boolean(variant.servingConfirmed && (variant.servesMin || variant.servesMax || variant.servingNote.trim())),
      })),
    };
    if (itemEdit) updateItem.mutate({ profileId, itemId: itemEdit.id, data });
    else addItem.mutate({ profileId, data });
  }

  async function preparePhoto(file: File, itemId: string) {
    if (photoPreparing || photoBusy) return;
    const seq = ++photoRequestSeqRef.current;
    photoFlowActiveRef.current = true;
    photoTargetIdRef.current = itemId;
    setInterruptedPhotoDiag(null);
    startPhotoDiagnosticAttempt("file_selected", {
      mimeCategory: classifyMimeCategory(file.type),
      sizeBucket: classifySizeBucket(file.size),
    });
    setPhotoTargetId(itemId);
    setPrepared(null);
    setPhotoError("");
    setFinalizedPhoto(null);
    keepDishInView(itemId);
    if (!isAcceptedSourceImageMime(file.type)) {
      recordPhotoDiagnosticStep("error", { errorCode: "unsupported_type" });
      photoFlowActiveRef.current = false;
      setPhotoError("Choose a JPG, PNG, or WebP image.");
      return;
    }
    setPhotoPreparing(true);
    try {
      const image = await compressCafeMenuImage(file, {
        onStep: (step, meta) => {
          recordPhotoDiagnosticStep(
            step,
            meta?.width && meta?.height
              ? { megapixelBucket: classifyMegapixelBucket(meta.width, meta.height) }
              : undefined,
          );
        },
      });
      if (!mountedRef.current || photoRequestSeqRef.current !== seq) return;
      if (image.file.type !== "image/webp" || image.file.size < 1 || image.file.size > CAFE_MENU_IMAGE_MAX_BYTES) {
        throw new Error("The optimized WebP must be no larger than 20,000 bytes.");
      }
      recordPhotoDiagnosticStep("preview_ready", {
        sizeBucket: classifySizeBucket(image.file.size),
      });
      setPrepared({ itemId, sourceName: file.name, image });
      keepDishInView(itemId);
    } catch (error) {
      if (!mountedRef.current || photoRequestSeqRef.current !== seq) return;
      recordPhotoDiagnosticStep("error", { errorCode: "prepare_failed" });
      photoFlowActiveRef.current = false;
      setPrepared(null);
      setPhotoError(error instanceof Error ? error.message : "The selected image could not be optimized.");
      keepDishInView(itemId);
    } finally {
      if (mountedRef.current && photoRequestSeqRef.current === seq) {
        setPhotoPreparing(false);
      }
    }
  }

  async function confirmPhotoUpload() {
    if (!prepared || photoBusy || photoPreparing) return;
    photoFlowActiveRef.current = true;
    photoTargetIdRef.current = prepared.itemId;
    setPhotoBusy(true);
    setPhotoError("");
    try {
      recordPhotoDiagnosticStep("upload_url_requested", {
        sizeBucket: classifySizeBucket(prepared.image.file.size),
      });
      const upload = await requestImage.mutateAsync({
        profileId,
        itemId: prepared.itemId,
        data: { name: prepared.image.file.name, size: prepared.image.file.size, contentType: "image/webp" },
      });
      if (!upload?.uploadURL || !upload.objectPath) {
        throw new Error("The photo upload link could not be created. Please try again.");
      }
      recordPhotoDiagnosticStep("upload_put_started");
      const response = await fetch(upload.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": "image/webp" },
        body: prepared.image.file,
      });
      if (!response.ok) throw new Error(`The photo upload did not complete (HTTP ${response.status}). Please try again.`);
      recordPhotoDiagnosticStep("upload_put_finished");
      const stored = await finalizeImage.mutateAsync({ profileId, itemId: prepared.itemId, data: { objectPath: upload.objectPath } });
      if (!stored || !Number.isFinite(stored.storedBytes) || !Number.isFinite(stored.width) || !Number.isFinite(stored.height)) {
        // A successful server response without usable metadata should not crash
        // the manager. Refresh the menu to check whether the image was saved.
        setPrepared(null);
        refresh();
        throw new Error("Could not verify the saved photo. Refresh the menu before trying again.");
      }
      recordPhotoDiagnosticStep("finalize_finished", {
        sizeBucket: classifySizeBucket(stored.storedBytes),
      });
      photoFlowActiveRef.current = false;
      setFinalizedPhoto({ itemId: prepared.itemId, storedBytes: stored.storedBytes, width: stored.width, height: stored.height });
      setPrepared(null);
      refresh();
      keepDishInView(prepared.itemId);
    } catch (error) {
      recordPhotoDiagnosticStep("error", { errorCode: "upload_failed" });
      setPhotoError(error instanceof Error ? error.message : "Photo upload failed. Try again.");
      keepDishInView(prepared.itemId);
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
        <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#829389]">Guest-facing menu</p><h2 id="menu-manager-title" className="cafe-display mt-1 text-3xl">Café menu</h2><p className="mt-1 text-sm text-[#71827b]">Edit dishes, adjust menu settings, and configure Waiter AI separately.</p></div>
        <div className="flex flex-wrap gap-2">
          {activeView === "menu" && <button className={secondary} onClick={() => setDraftPreview((value) => !value)} aria-expanded={draftPreview} data-testid="button-toggle-private-menu-draft-preview">{draftPreview ? "Hide draft preview" : "Preview draft"}</button>}
          {draft.publication && <Link href={`/cafe/${slug}/menu`} target="_blank" rel="noreferrer" className={secondary} data-testid="link-public-published-menu">Public published menu <ArrowUpRight className="h-4 w-4" /></Link>}
          {canManage && activeView === "menu" && <button className={secondary} onClick={() => setImportOpen(true)} data-testid="button-import-menu-with-ai">Import with AI or spreadsheet</button>}
          {canManage && <button className={primary} disabled={publish.isPending} onClick={() => publish.mutate({ profileId })} data-testid="button-publish-cafe-menu">{publish.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Publish menu</button>}
        </div>
      </header>
      {!canManage && <div className="mt-4 rounded-xl border border-[#e6e8da] bg-[#f5f5eb] p-3 text-sm text-[#66786f]">View access · You can preview and read this menu. Ask an owner or manager to make changes.</div>}
      {import.meta.env.DEV && interruptedPhotoDiag && (
        <div
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e3d2be] bg-[#fbf5ec] px-4 py-3 text-xs text-[#6e5234]"
          role="status"
          data-testid="banner-dev-photo-diagnostics"
        >
          <div>
            <p className="font-semibold">
              Development photo diagnostics: previous photo step was interrupted before finishing.
            </p>
            <p className="mt-1">
              Last completed step: <strong>{interruptedPhotoDiag.lastStep}</strong> · Trail:{" "}
              {interruptedPhotoDiag.steps.map((entry) => entry.step).join(" → ")}
            </p>
          </div>
          <button
            type="button"
            className={secondary}
            onClick={() => {
              clearPhotoDiagnostics();
              setInterruptedPhotoDiag(null);
            }}
            data-testid="button-dismiss-dev-photo-diagnostics"
          >
            Dismiss
          </button>
        </div>
      )}

      <nav className="mt-5 grid grid-cols-3 gap-2" aria-label="Cafe menu sections" data-testid="nav-cafe-menu-sections">
        {([
          { id: "menu", label: "Edit menu", hint: "Dishes and sections" },
          { id: "settings", label: "Menu settings", hint: "Time zone and specials" },
          { id: "surprise", label: "Waiter AI", hint: "Recommendation settings" },
        ] as const).map((view) => <button
          key={view.id}
          type="button"
          aria-pressed={activeView === view.id}
          onClick={() => setActiveView(view.id)}
          className={`min-h-14 rounded-xl border px-2 py-2 text-center transition sm:px-4 ${activeView === view.id ? "border-[#36564e] bg-[#edf3eb] text-[#29463f] shadow-sm" : "border-[#dce2d9] bg-[#fffefa] text-[#6f7d74] hover:bg-[#f3f5ee]"}`}
          data-testid={`button-cafe-menu-view-${view.id}`}
        >
          <span className="block text-xs font-semibold sm:text-sm">{view.label}</span>
          <span className="mt-0.5 hidden text-[11px] text-[#849189] sm:block">{view.hint}</span>
        </button>)}
      </nav>

      {activeView === "menu" && draftPreview && <section className="mt-5 rounded-xl border border-[#d4ded2] bg-[#f4f6ef] p-4 sm:p-6" aria-label="Private draft preview" data-testid="panel-private-menu-draft-preview">
        <p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#819187]">Private draft preview</p>
        <h3 className="cafe-display mt-1 text-2xl">{draft.categories.length ? "Your menu as it stands" : "The draft is ready for its first section"}</h3>
        {draft.categories.map((category) => <div key={category.id} className="mt-4 border-t border-[#dfe6dc] pt-3" data-testid={`draft-preview-category-${category.id}`}><h4 className="cafe-display text-xl">{category.name}</h4>{category.items.map((item) => <div key={item.id} className="flex items-center gap-3 border-b border-[#e5eae2] py-3" data-testid={`draft-preview-item-${item.id}`}><MenuPhoto profileId={profileId} item={item} context="draft-preview" /><div className="min-w-0 flex-1"><p className="font-semibold" data-testid={`draft-preview-item-name-${item.id}`}>{item.name}</p><div className="gm-badges" data-testid={`draft-preview-item-badges-${item.id}`}>{item.diet && item.dietConfirmed && <DietMark diet={item.diet} />}{item.badge && <span className="gm-badge">{item.badge}</span>}{item.allergens.length > 0 && <span className="gm-allergen-badge">{item.allergens.join(", ")}</span>}{item.customBadge && <span className="gm-custom-badge" data-testid={`draft-preview-item-custom-badge-${item.id}`}>{item.customBadge}</span>}</div><p className="mt-1 text-xs text-[#78877f]">{item.description}</p><ServingLines item={verifiedDraftItem(item)} className="mt-1" /></div><span className="text-sm font-semibold">{item.variants[0] ? money(item.variants[0].pricePaise) : ""}</span></div>)}</div>)}
        {!draft.categories.length && <p className="mt-2 text-sm text-[#71827b]">Create sections and dishes below. This preview uses your authorized draft data and is not public.</p>}
      </section>}

      {activeView === "menu" && <div className="mt-5 space-y-5">
        <section className="rounded-xl border border-[#e2e7df] bg-[#f8f8f2] p-4">
          <div className="flex items-center gap-2"><Search className="h-4 w-4 text-[#829389]" /><input className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Find a dish" aria-label="Search draft dishes" data-testid="input-search-draft-menu" /></div>
          <p className="mt-2 text-[11px] text-[#849189]">Search your private draft menu</p>
        </section>
        <div className="space-y-5">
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
                {[...category.items].sort((a, b) => a.sortOrder - b.sortOrder).map((item, itemIndex) => <div key={item.id} ref={(node) => { if (node) dishRowRefs.current.set(item.id, node); else dishRowRefs.current.delete(item.id); }} draggable={canManage} onDragStart={() => setDragItemId(item.id)} onDragEnd={() => setDragItemId("")} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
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
                  <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-[#304842]" data-testid={`text-menu-item-name-${item.id}`}>{item.name}</span>{item.diet && item.dietConfirmed && <span className="rounded-full bg-[#e8f0e6] px-2 py-0.5 text-[10px] font-bold uppercase text-[#557168]" data-testid={`text-menu-item-diet-${item.id}`}>{item.diet.replace("_", " ")}</span>}{item.courseRole && item.courseRoleConfirmed && <span className="rounded-full bg-[#f1eee2] px-2 py-0.5 text-[10px] font-bold uppercase text-[#776542]" data-testid={`text-menu-item-course-${item.id}`}>{item.courseRole.replace("_", " ")}</span>}{!item.available && <span className="text-xs text-[#9b6a52]" data-testid={`status-menu-item-unavailable-${item.id}`}>Unavailable</span>}</div>{item.description && <p className="mt-1 line-clamp-2 text-xs leading-5 text-[#7b8981]" data-testid={`text-menu-item-description-${item.id}`}>{item.description}</p>}{item.portionLabel && <p className="mt-1 text-[11px] italic text-[#7b8981]" data-testid={`text-menu-item-legacy-portion-${item.id}`}>{item.portionLabel}</p>}<ServingLines item={verifiedDraftItem(item)} className="mt-1" testId={`text-menu-item-serving-${item.id}`} /></div>
                  <strong className="text-sm text-[#36564e]" data-testid={`text-menu-item-price-${item.id}`}>{item.variants[0] ? money(item.variants[0].pricePaise) : ""}</strong>
                  {canManage && <div className="flex flex-wrap items-center gap-1">
                    <button className={secondary} disabled={itemIndex === 0 || reorder.isPending} aria-label={`Move ${item.name} up`} onClick={() => moveItem(item.id, -1)} data-testid={`button-move-menu-item-up-${item.id}`}><ArrowUp className="h-4 w-4" /></button>
                    <button className={secondary} disabled={itemIndex === category.items.length - 1 || reorder.isPending} aria-label={`Move ${item.name} down`} onClick={() => moveItem(item.id, 1)} data-testid={`button-move-menu-item-down-${item.id}`}><ArrowDown className="h-4 w-4" /></button>
                    <label className={`${secondary} relative cursor-pointer`} draggable={false} onDragStart={(event) => event.stopPropagation()} onClick={() => { photoFlowActiveRef.current = true; photoTargetIdRef.current = item.id; startPhotoDiagnosticAttempt("picker_clicked"); }} data-testid={`label-menu-item-photo-${item.id}`}><ImagePlus className="h-4 w-4" />{item.imageUrl ? "Replace photo" : "Add photo"}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label={`${item.imageUrl ? "Replace" : "Add"} photo for ${item.name}`} data-testid={`input-menu-item-photo-${item.id}`} disabled={photoPreparing || photoBusy} onChange={(event) => { const file = event.target.files?.[0]; if (file) void preparePhoto(file, item.id); else { photoFlowActiveRef.current = false; recordPhotoDiagnosticStep("cancelled"); } event.currentTarget.value = ""; }} /></label>
                    {item.imageUrl && <button className={secondary} disabled={removeImage.isPending} onClick={() => { if (window.confirm(`Remove the photo for ${item.name}?`)) removeImage.mutate({ profileId, itemId: item.id }); }} data-testid={`button-remove-menu-item-photo-${item.id}`}>Remove photo</button>}
                    <button className={secondary} aria-label={`Edit ${item.name}`} onClick={() => startEditItem(item, category.id)} data-testid={`button-edit-menu-item-${item.id}`}>Edit</button>
                    <button className={secondary} aria-label={`Duplicate ${item.name}`} disabled={duplicateItem.isPending} onClick={() => duplicateItem.mutate({ profileId, itemId: item.id })} data-testid={`button-duplicate-menu-item-${item.id}`}><Copy className="h-4 w-4" />Duplicate</button>
                    <select aria-label={`Move ${item.name} to category`} className="h-9 max-w-36 rounded-lg border border-[#d5ded5] bg-[#fffefa] px-2 text-xs" value="" onChange={(event) => { if (event.target.value) moveItemToCategory(item.id, event.target.value); }} data-testid={`select-move-menu-item-category-${item.id}`}><option value="">Move to…</option>{orderedCategories.filter((entry) => entry.id !== category.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select>
                    <button aria-label={`Delete ${item.name}`} className="rounded-lg p-2 text-[#9a6658] hover:bg-[#f8ebe5]" onClick={() => { if (window.confirm(`Delete ${item.name}?`)) deleteItem.mutate({ profileId, itemId: item.id }); }} data-testid={`button-delete-menu-item-${item.id}`}><Trash2 className="h-4 w-4" /></button>
                  </div>}
                  {canManage && photoTargetId === item.id && photoPreparing && <p className="w-full text-sm text-[#557168]" role="status" data-testid={`status-preparing-menu-photo-${item.id}`}><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Optimizing photo…</p>}
                  {canManage && photoTargetId === item.id && photoError && !prepared && <p className="w-full text-sm text-[#a34f42]" role="alert" data-testid="status-menu-photo-error">{photoError}</p>}
                  {canManage && prepared?.itemId === item.id && <section className="w-full rounded-xl border border-[#d2ddd0] bg-[#f4f7f1] p-4" aria-label="Optimized photo preview" data-testid={`panel-optimized-menu-photo-${prepared.itemId}`}>
                    <div className="flex flex-wrap items-start gap-4">{previewUrl && <img src={previewUrl} alt="Optimized menu photo preview" className="h-24 w-24 rounded-xl object-cover" data-testid={`image-optimized-menu-photo-${prepared.itemId}`} />}<div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-[.15em] text-[#71877b]">Ready to upload · WebP</p><h3 className="mt-1 font-semibold" data-testid={`text-optimized-menu-photo-name-${prepared.itemId}`}>{prepared.sourceName}</h3><p className="mt-1 text-xs text-[#71827b]" data-testid={`text-optimized-menu-photo-metadata-${prepared.itemId}`}>{prepared.image.bytes.toLocaleString()} bytes · {prepared.image.width} × {prepared.image.height}px</p><p className="mt-1 text-xs font-medium text-[#557168]" data-testid={`status-optimized-menu-photo-range-${prepared.itemId}`}>{prepared.image.targetReached ? "Preferred 8–12 KB range reached." : "Preferred 8–12 KB range not reached; optimized file is still under the 20,000-byte maximum."}</p>{!previewUrl && <p className="mt-1 text-xs text-[#71827b]">Preview unavailable; you can still upload the optimized photo.</p>}<p className="mt-1 text-xs text-[#71827b]">Nothing is uploaded until you confirm.</p></div></div>
                    {photoError && <p className="mt-3 text-sm text-[#a34f42]" role="alert" data-testid={`status-menu-photo-upload-error-${prepared.itemId}`}>{photoError}</p>}
                    <div className="mt-4 flex flex-wrap justify-end gap-2"><button className={secondary} disabled={photoBusy} onClick={() => { photoRequestSeqRef.current += 1; photoFlowActiveRef.current = false; recordPhotoDiagnosticStep("cancelled"); setPrepared(null); setPhotoTargetId(null); setPhotoError(""); }} data-testid={`button-cancel-menu-photo-${prepared.itemId}`}>Cancel</button><button className={primary} disabled={photoBusy} onClick={() => void confirmPhotoUpload()} data-testid={`button-confirm-menu-photo-${prepared.itemId}`}>{photoBusy && <LoaderCircle className="h-4 w-4 animate-spin" />}Confirm and upload</button></div>
                  </section>}
                  {canManage && finalizedPhoto?.itemId === item.id && <p className="w-full rounded-lg bg-[#edf4ea] p-3 text-sm text-[#496b58]" role="status" data-testid={`status-finalized-menu-photo-${finalizedPhoto.itemId}`}><Check className="mr-2 inline h-4 w-4" />Stored photo: {finalizedPhoto.storedBytes.toLocaleString()} bytes · {finalizedPhoto.width} × {finalizedPhoto.height}px</p>}
                </div>)}
              </div>}
              {filter && visibleIndex === filteredCategories.length - 1 && <p className="mt-3 text-[11px] text-[#87958c]">Ordering controls use the complete menu, not these filtered results.</p>}
            </section>;
          })}
          {filter && filteredCategories.length === 0 && <div className={`${panel} p-6 text-center text-sm text-[#71827b}`} role="status" data-testid="status-menu-search-empty">No dishes match “{filter}”.</div>}

        </div>
      </div>}

      {activeView === "settings" && <div className="mt-5 space-y-5" data-testid="panel-cafe-menu-settings">
        {canManage ? <>
          <section className="rounded-xl border border-[#dce2d9] bg-[#f3f5ee] p-4 sm:p-5">
            <div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#829389]">Menu timing</p><h3 className="cafe-display mt-1 text-2xl">Restaurant time zone</h3><p className="mt-1 text-xs leading-5 text-[#71827b]">Chef’s Special start and end times use this time zone.</p></div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="flex-1 text-xs font-semibold text-[#64766d]">Time zone<input className={`${inputClass} mt-1`} list={`cafe-time-zones-${profileId}`} value={zone} onChange={(event) => setZone(event.target.value)} placeholder="Asia/Kolkata" data-testid="input-cafe-menu-time-zone" /><datalist id={`cafe-time-zones-${profileId}`}>{timezoneSuggestions.map((tz) => <option key={tz} value={tz} />)}</datalist></label>
              <button className={secondary} onClick={() => settings.mutate({ profileId, data: { timeZone: zone.trim() } })} disabled={settings.isPending || !zone.trim()} data-testid="button-save-cafe-menu-time-zone">{settings.isPending && <LoaderCircle className="h-4 w-4 animate-spin" />}Save time zone</button>
            </div>
          </section>
          <section className="rounded-xl border border-[#eadfc9] bg-[#fbf7ec] p-4 sm:p-5" data-testid="section-chef-special-settings">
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
          </section>
        </> : <section className={`${panel} p-5`} data-testid="panel-cafe-menu-settings-readonly"><h3 className="cafe-display text-2xl">Menu settings</h3><p className="mt-2 text-sm text-[#71827b]">An owner or manager can update the restaurant time zone and Chef’s Special schedule.</p></section>}
      </div>}

      <div className="mt-5" hidden={activeView !== "surprise"} aria-hidden={activeView !== "surprise"} data-testid="panel-surprise-me-settings-view">
        <CafeSurpriseMeManager profileId={profileId} slug={slug} canManage={canManage} />
      </div>

      {canManage && itemCategory && <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#233630]/45 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-labelledby="dish-editor-title" data-testid={`dialog-menu-item-editor-${itemEdit?.id ?? `new-${itemCategory}`}`} onMouseDown={(event) => { if (event.target === event.currentTarget) closeItemForm(); }}>
        <form className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-[#fbfaf5] p-5 shadow-xl sm:rounded-2xl sm:p-7" onSubmit={saveItem}>
          <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]" data-testid="text-menu-item-editor-mode">{itemEdit ? "Edit dish" : "Add to menu"}</p><h3 id="dish-editor-title" className="cafe-display mt-1 text-3xl">Dish details</h3></div><button type="button" className={secondary} onClick={closeItemForm} aria-label="Close dish editor" data-testid="button-close-menu-item-editor"><X className="h-4 w-4" /></button></div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">Dish name<input className={`${inputClass} mt-1`} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} data-testid="input-menu-item-name" /></label>
            <label className="text-xs font-semibold">Description<textarea className={`${inputClass} mt-1 h-20 py-2`} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} data-testid="input-menu-item-description" /></label>
            <label className="text-xs font-semibold">Diet<select className={`${inputClass} mt-1`} value={diet ?? ""} onChange={(event) => { const value = event.target.value as CafeMenuItemInput["diet"]; setDiet(value || null); setDietConfirmed(Boolean(value)); }} data-testid="select-menu-item-diet"><option value="">Not specified</option><option value="VEG">Vegetarian</option><option value="NON_VEG">Non-vegetarian</option><option value="VEGAN">Vegan</option><option value="EGGETARIAN">Eggetarian</option></select></label>
            <label className="text-xs font-semibold">Course role<select className={`${inputClass} mt-1`} value={courseRole ?? ""} onChange={(event) => { const value = event.target.value as CafeMenuItemInput["courseRole"]; setCourseRole(value || null); setCourseRoleConfirmed(Boolean(value)); }} data-testid="select-menu-item-course-role"><option value="">Not specified</option>{["STARTER", "MAIN", "SIDE", "BEVERAGE", "DESSERT"].map((role) => <option key={role} value={role}>{role[0] + role.slice(1).toLowerCase()}</option>)}</select></label>
             <label className="text-xs font-semibold">Badge<input className={`${inputClass} mt-1`} maxLength={40} placeholder="Chef’s pick" value={badge} onChange={(event) => setBadge(event.target.value)} data-testid="input-menu-item-badge" /></label>
             <label className="text-xs font-semibold">Custom badge<input className={`${inputClass} mt-1`} maxLength={40} placeholder="A short extra label" value={customBadge} onChange={(event) => setCustomBadge(event.target.value)} data-testid="input-menu-item-custom-badge" /><span className="mt-1 inline-flex rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800" data-testid="preview-menu-item-custom-badge">{customBadge.trim() || "Blue custom badge preview"}</span></label>
             <label className="text-xs font-semibold">Allergens, comma separated<input className={`${inputClass} mt-1`} maxLength={839} value={allergens} onChange={(event) => setAllergens(event.target.value)} data-testid="input-menu-item-allergens" /></label>
          </div>
           <div className="mt-5 rounded-xl border border-[#e2e7df] bg-[#f7f8f2] p-4"><h4 className="text-sm font-semibold">Dish-level serving range</h4><p className="mt-1 text-xs text-[#71827b]">Used when this dish has no variant-specific range. Leave both numbers blank if unknown.</p><div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Minimum people<input className={`${inputClass} mt-1`} type="number" min={1} max={50} value={servesMin} onChange={(event) => { const value = event.target.value; setServesMin(value); setServingConfirmed(Boolean(value || servesMax || servingNote.trim())); }} data-testid="input-menu-item-serves-min" /></label><label className="text-xs font-semibold">Maximum people<input className={`${inputClass} mt-1`} type="number" min={1} max={50} value={servesMax} onChange={(event) => { const value = event.target.value; setServesMax(value); setServingConfirmed(Boolean(servesMin || value || servingNote.trim())); }} data-testid="input-menu-item-serves-max" /></label></div><label className="mt-3 block text-xs font-semibold">Serving note<input className={`${inputClass} mt-1`} maxLength={240} value={servingNote} onChange={(event) => { const value = event.target.value; setServingNote(value); setServingConfirmed(Boolean(servesMin || servesMax || value.trim())); }} placeholder="e.g. includes six pieces" data-testid="input-menu-item-serving-note" /></label>{servingError && <p className="mt-2 text-xs text-[#a34f42]" role="alert" data-testid="status-menu-serving-error">{servingError}</p>}</div>
          <div className="mt-5"><div className="mb-2 flex items-center justify-between"><h4 className="text-sm font-semibold">Variants and prices</h4><button type="button" className={secondary} disabled={variants.length >= 12} onClick={() => { setVariants((current) => [...current, { label: "", price: "", servesMin: "", servesMax: "", servingNote: "", servingConfirmed: false }]); setServingConfirmed(false); }} data-testid="button-add-menu-item-variant"><Plus className="h-4 w-4" />Add variant</button></div>
             <div className="space-y-3">{variants.map((variant, index) => <div key={index} className="rounded-lg border border-[#e2e7df] p-3" data-testid={`row-menu-item-variant-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`}><div className="grid grid-cols-[1fr_125px_auto] gap-2"><label className="sr-only" htmlFor={`variant-label-${index}`}>Variant name</label><input id={`variant-label-${index}`} className={inputClass} required placeholder={index === 0 ? "Regular" : "e.g. Large"} value={variant.label} onChange={(event) => { setVariants((current) => current.map((entry, position) => position === index ? { ...entry, label: event.target.value, servingConfirmed: false } : entry)); setServingConfirmed(false); }} data-testid={`input-menu-item-variant-name-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`} /><label className="sr-only" htmlFor={`variant-price-${index}`}>Price in rupees</label><input id={`variant-price-${index}`} className={inputClass} required type="number" min="1" step="0.01" placeholder="Price ₹" value={variant.price} onChange={(event) => { setVariants((current) => current.map((entry, position) => position === index ? { ...entry, price: event.target.value, servingConfirmed: false } : entry)); setServingConfirmed(false); }} data-testid={`input-menu-item-variant-price-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`} />{variants.length > 1 && <button type="button" className="rounded-lg p-2 text-[#9a6658] hover:bg-[#f8ebe5]" aria-label={`Remove variant ${variant.label || index + 1}`} onClick={() => { setVariants((current) => current.filter((_, position) => position !== index)); setServingConfirmed(false); }} data-testid={`button-remove-menu-item-variant-${itemEdit?.id ?? `new-${itemCategory}`}-${index}`}><Trash2 className="h-4 w-4" /></button>}</div><div className="mt-3 grid grid-cols-2 gap-2"><label className="text-xs font-semibold">Serves minimum<input className={`${inputClass} mt-1`} type="number" min={1} max={50} value={variant.servesMin} onChange={(event) => setVariants((current) => current.map((entry, position) => position === index ? { ...entry, servesMin: event.target.value, servingConfirmed: Boolean(event.target.value || entry.servesMax || entry.servingNote.trim()) } : entry))} data-testid={`input-menu-item-variant-serves-min-${index}`} /></label><label className="text-xs font-semibold">Serves maximum<input className={`${inputClass} mt-1`} type="number" min={1} max={50} value={variant.servesMax} onChange={(event) => setVariants((current) => current.map((entry, position) => position === index ? { ...entry, servesMax: event.target.value, servingConfirmed: Boolean(entry.servesMin || event.target.value || entry.servingNote.trim()) } : entry))} data-testid={`input-menu-item-variant-serves-max-${index}`} /></label></div><label className="mt-2 block text-xs font-semibold">Serving note<input className={`${inputClass} mt-1`} maxLength={240} value={variant.servingNote} onChange={(event) => setVariants((current) => current.map((entry, position) => position === index ? { ...entry, servingNote: event.target.value, servingConfirmed: Boolean(entry.servesMin || entry.servesMax || event.target.value.trim()) } : entry))} placeholder="Optional" data-testid={`input-menu-item-variant-serving-note-${index}`} /></label></div>)}</div>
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
const shortDiet = { VEG:"Veg", VEGAN:"Vegan", NON_VEG:"Non-Veg", EGGETARIAN:"Egg" } as const;
function CategoryArt({name, all=false}:{name:string;all?:boolean}) {
  const n=name.toLowerCase();
  const Icon=all ? ConciergeBell : /coffee|tea|chai|espresso/.test(n) ? Coffee : /drink|beverage|juice|mocktail|shake|soda/.test(n) ? CupSoda : /dessert|sweet|cake|ice.?cream/.test(n) ? CakeSlice : /pizza/.test(n) ? Pizza : /salad|starter|appeti[sz]er/.test(n) ? Salad : /fish|seafood/.test(n) ? Fish : /sandwich|burger|wrap/.test(n) ? Sandwich : /soup|noodle|chinese|main|rice|biryani|curry/.test(n) ? Soup : Utensils;
  return <Icon size={28} strokeWidth={1.7} aria-hidden="true" className="gm-category-icon"/>;
}
function DietMark({diet,full=false}:{diet:NonNullable<CafeMenuItem["diet"]>;full?:boolean}) {
  const mark = diet === "VEG" || diet === "VEGAN" ? "veg" : diet === "NON_VEG" ? "non-veg" : "egg";
  return <span className={`gm-diet gm-diet-${diet.toLowerCase()}`} aria-label={guestDietLabels[diet]}><span className={`gm-diet-symbol gm-diet-symbol-${mark}`} aria-hidden="true"/>{full?guestDietLabels[diet]:shortDiet[diet]}</span>;
}
function GuestServingRow({item}:{item:CafeMenuItem}) {
  const lines=menuServingLines(item);
  if(!lines.length)return null;
  return <div className="gm-dish-footer" data-testid={`text-public-menu-item-serving-${item.id}`}>
    <UsersRound className="gm-serving-icon" size={15} strokeWidth={1.8} aria-hidden="true"/>
    <div className="gm-serving-lines">
      {lines.map((line,index)=><p className="gm-serving-line" key={`${line.label??"dish"}-${index}`}>
        {line.label&&<span className="gm-serving-variant">{line.label}: </span>}
        {line.range&&<span className="gm-serving-range">{line.range}</span>}
        {line.range&&line.note&&<span className="gm-serving-separator" aria-hidden="true"> · </span>}
        {line.note&&<span className="gm-serving-note">{line.note}</span>}
      </p>)}
    </div>
    <ChevronRight className="gm-dish-open" size={19} aria-hidden="true"/>
  </div>;
}
function PublicMenuItem({slug,item,menu,onOpen,eagerPhoto=false,highPriorityPhoto=false}:{slug:string;item:CafeMenuItem;menu:PublicCafeMenu;onOpen:()=>void;eagerPhoto?:boolean;highPriorityPhoto?:boolean}) {
  const [failedPhotoSrc, setFailedPhotoSrc] = useState<string | null>(null);
  const hasPhoto = Boolean(item.imageUrl && item.imageUrl !== failedPhotoSrc);
  const hasServing=menuServingLines(item).length>0;
  return <Link href={`/cafe/${slug}/menu/${item.id}`} onClick={onOpen} aria-label={`View ${item.name} on ${menu.displayName} menu`} className={`gm-dish${hasServing?"":" gm-dish--no-serving"}`} data-testid={`link-public-menu-item-${item.id}`}>
    <div className={`gm-dish-main${hasPhoto?"":" gm-dish-main--no-photo"}`}>
      {hasPhoto&&<MenuPhoto publicSlug={slug} item={item} context="public-list" eager={eagerPhoto} highPriority={highPriorityPhoto} onError={() => setFailedPhotoSrc(item.imageUrl ?? null)}/>}
      <div className="gm-dish-copy">
        <div className="gm-dish-title">
          <span data-testid={`text-public-menu-item-name-${item.id}`}>{item.name}</span>
          <span className="gm-price" data-testid={`text-public-menu-item-price-${item.id}`}>{item.variants.length>1&&<small>From</small>}{item.variants.length?guestMoney(Math.min(...item.variants.map(v=>v.pricePaise))):""}</span>
        </div>
        <div className="gm-badges" data-testid={`text-public-menu-item-badges-${item.id}`}>
          {item.diet&&item.dietConfirmed&&<DietMark diet={item.diet}/>}
          {item.badge&&<span className="gm-badge" data-testid={`text-public-menu-item-badge-${item.id}`}>{item.badge}</span>}
          {item.allergens.length>0&&<span className="gm-allergen-badge" data-testid={`text-public-menu-item-allergen-badge-${item.id}`}>{item.allergens.join(", ")}</span>}
          {item.customBadge&&<span className="gm-custom-badge" data-testid={`text-public-menu-item-custom-badge-${item.id}`}>{item.customBadge}</span>}
          {item.courseRole&&<span className="gm-course-role gm-course-role--inline" data-testid={`text-public-menu-item-course-${item.id}`}>{item.courseRole.replace("_"," ")}</span>}
          {!item.available&&<span className="gm-unavailable" data-testid={`status-public-menu-item-unavailable-${item.id}`}>Currently unavailable</span>}
        </div>
        {item.description&&<p className="gm-description gm-description--clamped" data-testid={`text-public-menu-item-description-${item.id}`}>{item.description}</p>}
        {item.portionLabel&&<p className="gm-legacy-portion" data-testid={`text-public-menu-item-portion-${item.id}`}>{item.portionLabel}</p>}
      </div>
    </div>
    {hasServing?<GuestServingRow item={item}/>:<ChevronRight className="gm-dish-open gm-dish-open--solo" size={19} aria-hidden="true"/>}
  </Link>;
}

export function PublicCafeMenu({detail=false}:{detail?:boolean}) {
  const {slug="",itemId=""}=useParams<{slug:string;itemId?:string}>();
  // Key by restaurant so state cannot leak across direct SPA navigation.
  return <PublicMenuExperience key={slug} slug={slug} itemId={itemId} detail={detail}/>;
}
function PublicMenuExperience({slug,itemId,detail}:{slug:string;itemId:string;detail:boolean}) {
  const query=useGetPublicCafeMenu(slug,{query:{enabled:!!slug,staleTime:30_000,queryKey:getGetPublicCafeMenuQueryKey(slug)}});
  const [initial]=useState(()=>getGuestMenuReturn(slug));
  const [search,setSearch]=useState(initial.search);
  const [diet,setDiet]=useState<"ALL"|"VEG"|"NON_VEG">(
    initial.diet === "VEG" || initial.diet === "NON_VEG" ? initial.diet : "ALL",
  );
  const [category,setCategory]=useState(initial.category);
  const [directory,setDirectory]=useState(false);
  const [categorySearch,setCategorySearch]=useState("");
  const [now,setNow]=useState(Date.now());
  const directoryButton=useRef<HTMLButtonElement>(null);
  const categoryInput=useRef<HTMLInputElement>(null);
  const restored=useRef(false);
  const menu=query.data;
  const style=guestThemeStyle(menu?.brandColor,menu?.guestTheme);
  const items=menu?.categories.flatMap(entry=>entry.items)??[];
  const selected=items.find(item=>item.id===itemId);
  const activeCategory=menu?.categories.some(entry=>entry.id===category)?category:"ALL";
  const trackedKeyRef=useRef<string|null>(null);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),30_000);return()=>window.clearInterval(timer)},[]);
  useEffect(()=>{
    if (!menu||!slug) return;
    const key=detail?(selected?`item:${slug}:${selected.id}`:null):`menu:${slug}`;
    if(!key||trackedKeyRef.current===key)return;
    trackedKeyRef.current=key;
    if(detail)trackCafeAnalyticsEvent(slug,"menu_item_view");
    else trackCafeAnalyticsEvent(slug,"feature_open","menu");
  },[slug,menu,detail,selected]);
  useEffect(()=>{
    if(detail){restored.current=false;window.scrollTo(0,0);return;}
    if(!menu||restored.current)return;
    restored.current=true;
    const position=getGuestMenuReturn(slug).scroll;
    if(position<=0)return;
    let second=0;
    const first=window.requestAnimationFrame(()=>{second=window.requestAnimationFrame(()=>window.scrollTo(0,position))});
    return()=>{window.cancelAnimationFrame(first);if(second)window.cancelAnimationFrame(second);};
  },[slug,detail,!!menu]);
  useEffect(()=>{if(directory)categoryInput.current?.focus()},[directory]);
  const remember=()=>rememberGuestMenu(slug,{search,diet,category:activeCategory,scroll:window.scrollY});
  const reset=()=>{setSearch("");setDiet("ALL");setCategory("ALL");forgetGuestMenu(slug)};
  const chooseCategory=(id:string)=>{setCategory(id);setDirectory(false);setCategorySearch("");directoryButton.current?.focus()};
  const backToCafe=()=>forgetGuestMenu(slug);
  const special=menu?.chefSpecials.find(entry=>entry.enabled&&now>=new Date(entry.startsAt).getTime()&&now<new Date(entry.endsAt).getTime());
  if(query.isLoading)return <main className="cafe-page gm-page" style={style} role="status" aria-label="Loading published menu" data-testid="status-public-menu-loading"><div className="gm-shell gm-loading"><div/><div/><div/><span>Loading menu…</span></div></main>;
  if(query.isError||!menu){
    const err=query.error as {status?:number;data?:{code?:string;message?:string}}|null;
    const isUnavailable=err?.status===404||err?.data?.code==="NOT_FOUND";
    return <main className="cafe-page gm-page" style={style}><div className="gm-shell"><section className="gm-state" role={isUnavailable?"status":"alert"} data-testid="status-public-menu-error"><Utensils size={30} aria-hidden="true"/><h1>Menu not available</h1><p>{isUnavailable?err?.data?.message||"This menu is currently unavailable at this Cafe.":"This menu could not be loaded right now."}</p>{isUnavailable?<Link href={`/cafe/${slug}`} className="gm-primary" data-testid="button-back-to-cafe">Back to Cafe</Link>:<button className="gm-primary" onClick={()=>query.refetch()} data-testid="button-retry-public-menu">Try again</button>}</section></div></main>;
  }
  if(detail&&!selected)return <main className="cafe-page gm-page" style={style}><div className="gm-shell"><Link href={`/cafe/${slug}/menu`} className="gm-back" data-testid="link-back-to-public-menu"><ArrowLeft size={20}/>Back to menu</Link><section className="gm-state" role="status" data-testid={`status-public-menu-item-not-found-${itemId}`}>This dish is not available.</section></div></main>;
  if(detail&&selected)return <main className="cafe-page gm-page gm-detail" style={style}>
    <div className="gm-shell">
      <header className="gm-detail-header"><Link href={`/cafe/${slug}/menu`} className="gm-back" data-testid={`link-back-to-public-menu-item-${selected.id}`}><ArrowLeft size={20} aria-hidden="true"/> Back to menu</Link><p>{menu.displayName}</p></header>
      <article className="gm-detail-card" data-testid={`article-public-menu-item-${selected.id}`}>
        <MenuPhoto publicSlug={slug} item={selected} context="public-detail"/>
        <h1 data-testid={`text-public-menu-item-detail-name-${selected.id}`}>{selected.name}</h1>
        <div className="gm-badges" data-testid={`text-public-menu-item-detail-information-${selected.id}`}>
          {selected.diet&&selected.dietConfirmed&&<DietMark diet={selected.diet} full/>}
          {selected.badge&&<span className="gm-badge" data-testid={`text-public-menu-item-detail-badge-${selected.id}`}>{selected.badge}</span>}
          {selected.allergens.length>0&&<span className="gm-allergen-badge" data-testid={`text-public-menu-item-detail-allergen-badge-${selected.id}`}>{selected.allergens.join(", ")}</span>}
          {selected.customBadge&&<span className="gm-custom-badge" data-testid={`text-public-menu-item-detail-custom-badge-${selected.id}`}>{selected.customBadge}</span>}
          {!selected.available&&<span className="gm-unavailable">Currently unavailable</span>}
        </div>
        {selected.courseRole&&<p className="gm-course-role" data-testid={`text-public-menu-item-detail-course-${selected.id}`}>{selected.courseRole.replace("_"," ")}</p>}
        {selected.description&&<p className="gm-detail-description" data-testid={`text-public-menu-item-detail-description-${selected.id}`}>{selected.description}</p>}
        {selected.portionLabel&&<p className="gm-legacy-portion" data-testid={`text-public-menu-item-detail-portion-${selected.id}`}>{selected.portionLabel}</p>}
        {!selected.variants.length&&<ServingLines item={selected} className="gm-serving-summary" testId={`text-public-menu-item-detail-serving-${selected.id}`} />}
        {selected.variants.length>0&&<section className="gm-prices"><h2>Sizes &amp; prices</h2><div data-testid={`list-public-menu-item-variants-${selected.id}`}>{selected.variants.map(v=><div key={v.id} className="gm-variant" data-testid={`row-public-menu-item-variant-${v.id}`}><span>{v.label}<ServingFactText item={selected} variant={v} testId={`text-public-menu-item-variant-serving-${v.id}`} /></span><strong>{guestMoney(v.pricePaise)}</strong></div>)}</div></section>}
        {selected.allergens.length>0&&<section className="gm-allergen" data-testid={`text-public-menu-item-allergens-${selected.id}`}><h2>Allergen information</h2><p>Contains: {selected.allergens.join(", ")}</p><p>Confirm with restaurant staff if you have an allergy.</p></section>}
      </article>
      <Link href={`/cafe/${slug}/menu`} className="gm-primary gm-return"><ArrowLeft size={18} aria-hidden="true"/> Continue browsing menu</Link>
    </div>
  </main>;
  const filtered=menu.categories.filter(entry=>activeCategory==="ALL"||entry.id===activeCategory).map(entry=>({...entry,items:entry.items.filter(item=>{
    const matchesSearch = `${item.name} ${item.description??""}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesDiet = diet === "ALL" || (
      item.dietConfirmed && (
        diet === "VEG"
          ? item.diet === "VEG" || item.diet === "VEGAN"
          : item.diet === "NON_VEG" || item.diet === "EGGETARIAN"
      )
    );
    return matchesSearch && matchesDiet;
  })}));
  const matchCount=filtered.reduce((sum,entry)=>sum+entry.items.length,0);
  const filteredMode=search.trim()!==""||diet!=="ALL"||activeCategory!=="ALL";
  const categoryName=menu.categories.find(entry=>entry.id===activeCategory)?.name??"All categories";
  return <main className="cafe-page gm-page" style={style}>
    <div className="gm-shell">
      <header className="gm-heading">
        <div className="gm-heading-nav"><Link href={`/cafe/${slug}`} onClick={backToCafe} className="gm-back" data-testid="link-public-menu-to-cafe"><ArrowLeft size={20} aria-hidden="true"/> Home</Link><span className="gm-currency" data-testid="text-public-menu-currency-note">INR · ₹</span></div>
        <div className="gm-heading-copy"><div><h1 data-testid="text-public-menu-title">Our Menu</h1><p>{menu.displayName}</p></div></div>
        <svg viewBox="0 0 120 100" className="gm-leaf-art" aria-hidden="true"><path d="M120 0C42 3 8 42 0 100H120Z" fill="var(--gv-secondary)" opacity=".45"/><path d="M111 93Q75 42 71 10M85 48Q49 46 36 22Q73 20 85 48M94 63Q108 32 93 12Q76 39 94 63" fill="none" stroke="var(--gv-ink)" strokeOpacity=".25" strokeWidth="2" strokeLinecap="round"/></svg>
      </header>
      <div className="gm-toolbar">
        <div className="gm-search"><Search size={20} aria-hidden="true"/><input placeholder="Search dishes…" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search published menu" data-testid="input-search-public-menu"/>{search&&<button type="button" onClick={()=>setSearch("")} aria-label="Clear search"><X size={19}/></button>}</div>
         <div className="gm-filter-row"><div className="gm-diet-toggles" role="group" aria-label="Dietary filters">
           <button type="button" aria-label="Filter Veg dishes" aria-pressed={diet==="VEG"} onClick={()=>setDiet(current=>current==="VEG"?"ALL":"VEG")} data-testid="button-filter-public-menu-veg"><span className="gm-filter-symbol gm-filter-symbol-veg" aria-hidden="true"/><span>Veg</span></button>
           <button type="button" className="gm-diet-toggle-non-veg" aria-label="Filter Non-Veg dishes" aria-pressed={diet==="NON_VEG"} onClick={()=>setDiet(current=>current==="NON_VEG"?"ALL":"NON_VEG")} data-testid="button-filter-public-menu-non-veg"><span className="gm-filter-symbol gm-filter-symbol-non-veg" aria-hidden="true"/><span>Non-Veg</span></button>
         </div>
          <button type="button" ref={directoryButton} className="gm-directory-trigger" aria-expanded={directory} aria-controls="gm-category-directory" onClick={()=>{setDirectory(v=>!v);setCategorySearch("")}}><span>{categoryName}</span><ChevronDown size={17} aria-hidden="true"/></button></div>
      </div>
      {directory&&<section id="gm-category-directory" className="gm-directory" aria-label="Searchable category directory" onKeyDown={e=>{if(e.key==="Escape"){setDirectory(false);directoryButton.current?.focus()}}}>
        <label className="gm-search"><Search size={18} aria-hidden="true"/><input ref={categoryInput} value={categorySearch} onChange={e=>setCategorySearch(e.target.value)} placeholder="Find a category" aria-label="Find a category"/></label>
        <div className="gm-directory-list"><button type="button" aria-pressed={activeCategory==="ALL"} onClick={()=>chooseCategory("ALL")}>All categories</button>{menu.categories.filter(entry=>entry.name.toLowerCase().includes(categorySearch.trim().toLowerCase())).map(entry=><button key={entry.id} type="button" aria-pressed={activeCategory===entry.id} onClick={()=>chooseCategory(entry.id)}>{entry.name}<ChevronRight size={16} aria-hidden="true"/></button>)}</div>
        {categorySearch.trim()&&!menu.categories.some(entry=>entry.name.toLowerCase().includes(categorySearch.trim().toLowerCase()))&&<p>No matching categories.</p>}
      </section>}
      <div className="gm-categories" aria-label="Menu sections">
        <button type="button" aria-pressed={activeCategory==="ALL"} onClick={()=>setCategory("ALL")} data-testid="button-filter-public-menu-all-categories"><CategoryArt name="All" all/><span>All</span></button>
        {menu.categories.map(entry=><button key={entry.id} type="button" aria-pressed={activeCategory===entry.id} onClick={()=>setCategory(entry.id)} data-testid={`button-filter-public-menu-category-${entry.id}`}><CategoryArt name={entry.name}/><span>{entry.name}</span></button>)}
      </div>
      <div className="gm-results"><h2>{activeCategory==="ALL"?"All dishes":categoryName}</h2><span role="status">{matchCount} {matchCount===1?"dish":"dishes"}</span></div>
      {matchCount===0&&<section className="gm-state" data-testid="status-public-menu-no-results"><Utensils size={32} aria-hidden="true"/><h2>No dishes found</h2><p>{filteredMode?"Try a different search or clear your filters.":"The restaurant has not published dishes yet."}</p>{filteredMode&&<button type="button" onClick={reset} className="gm-primary" data-testid="button-reset-public-menu-filters">Clear filters</button>}</section>}
      {special&&!filteredMode&&<section className="gm-special" data-testid={`section-public-active-chef-special-${special.id}`}><div className="gm-special-title"><Clock3 size={18} aria-hidden="true"/> Chef’s Special · On now</div>{special.description&&<p data-testid={`text-public-chef-special-description-${special.id}`}>{special.description}</p>}{special.items.map(si=>{const dish=items.find(item=>item.id===si.itemId);return dish&&dish.available?<div className="gm-special-row" key={si.itemId} data-testid={`row-public-chef-special-item-${si.itemId}`}><Link onClick={remember} href={`/cafe/${slug}/menu/${dish.id}`} data-testid={`link-public-chef-special-item-${si.itemId}`}>{dish.name}</Link><strong data-testid={`text-public-chef-special-price-${si.itemId}`}>{si.specialPricePaise!=null?guestMoney(si.specialPricePaise):dish.variants.length?guestMoney(Math.min(...dish.variants.map(v=>v.pricePaise))):""}</strong></div>:null})}</section>}
      <div className="gm-sections">{(()=>{let photoIdx=0;return filtered.map(entry=>entry.items.length?<section className="gm-section" key={entry.id} data-testid={`section-public-menu-category-${entry.id}`}><div className="gm-section-heading"><h2 data-testid={`text-public-menu-category-name-${entry.id}`}>{entry.name}</h2><span data-testid={`status-public-menu-category-count-${entry.id}`}>{entry.items.length} {entry.items.length===1?"dish":"dishes"}</span></div><div className="gm-dish-list">{entry.items.map(item=>{const currentPhotoIdx=item.imageUrl?photoIdx++:-1;return <PublicMenuItem key={item.id} slug={slug} item={item} menu={menu} onOpen={remember} eagerPhoto={currentPhotoIdx>=0&&currentPhotoIdx<4} highPriorityPhoto={currentPhotoIdx>=0&&currentPhotoIdx<2}/>;})}</div></section>:null);})()}</div>
      {matchCount>0&&<div className="gm-bottom"><button className="gm-primary" type="button" onClick={()=>{if(filteredMode)reset();window.scrollTo(0,0)}}>{filteredMode?<Utensils size={20} aria-hidden="true"/>:<ArrowUp size={20} aria-hidden="true"/>}{filteredMode?"View full menu":"Back to top"}</button></div>}
    </div>
  </main>;
}
