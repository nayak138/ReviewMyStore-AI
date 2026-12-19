import { useEffect, useState, type DragEvent } from "react";
import { Eye, EyeOff, Gift, Gamepad2, GripVertical, Plus, Star, Wifi, X } from "lucide-react";
import {
  CafeEngagementManagementInputWifiPasswordAction,
  CafeEngagementKeywordCategory,
  CafeEngagementOfferScheduleType,
  CafeEngagementOfferStatus,
  getGetCafeEngagementManagementQueryKey,
  useGetCafeEngagementManagement,
  useUpdateCafeEngagementManagement,
  type CafeEngagementManagementInput,
  type CafeEngagementManagement,
  type CafeEngagementManagementInputReviewKeywordsItem,
  type CafeEngagementManagementInputOffersItem,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type Category = CafeEngagementManagementInputReviewKeywordsItem["category"];
type OfferStatus = CafeEngagementManagementInputOffersItem["status"];
type ScheduleType = CafeEngagementManagementInputOffersItem["scheduleType"];

const fieldClass = "mt-1 h-10 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm text-[#36564e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] disabled:opacity-60";
const buttonClass = "rounded-lg px-3 py-2 text-xs font-semibold text-[#527a70] hover:bg-[#e5ece2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] disabled:opacity-50";

function initialDraft(data: CafeEngagementManagement): CafeEngagementManagementInput {
  return {
    wifi: { enabled: data.wifi.enabled, ssid: data.wifi.ssid, networkType: data.wifi.networkType, passwordAction: CafeEngagementManagementInputWifiPasswordAction.KEEP },
    games: { ...data.games },
    reviews: { enabled: data.reviews.enabled, campaignId: data.reviews.campaignId },
    reviewKeywords: data.reviewKeywords.map((keyword, sortOrder) => ({ id: keyword.id, category: keyword.category, label: keyword.label, sortOrder })),
    offersEnabled: data.offersEnabled,
    offers: data.offers.map((offer, sortOrder) => ({ id: offer.id, title: offer.title, summary: offer.summary, terms: offer.terms, status: offer.status, scheduleType: offer.scheduleType, startsAt: offer.startsAt, endsAt: offer.endsAt, sortOrder })),
  };
}

function dateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
}

function toLocalDate(value: string | null, timeZone: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = dateParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function fromLocalDate(value: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wallTime = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  let instant = wallTime;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = dateParts(new Date(instant), timeZone);
    const representedWallTime = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
    const adjusted = wallTime - (representedWallTime - instant);
    if (adjusted === instant) break;
    instant = adjusted;
  }
  return new Date(instant).toISOString();
}

function SectionTitle({ icon: Icon, title, id }: { icon: typeof Wifi; title: string; id: string }) {
  return <div className="mb-3 flex items-center gap-2 text-[#527a70]"><Icon className="h-4 w-4" /><h3 id={id} className="text-sm font-semibold text-[#36564e]">{title}</h3></div>;
}

export function CafeEngagementManager({ profileId, canManage }: { profileId: string; canManage: boolean }) {
  const { toast } = useToast();
  const query = useGetCafeEngagementManagement(profileId, { query: { enabled: !!profileId, queryKey: getGetCafeEngagementManagementQueryKey(profileId) } });
  const update = useUpdateCafeEngagementManagement();
  const [draft, setDraft] = useState<CafeEngagementManagementInput | null>(null);
  const [hasSavedPassword, setHasSavedPassword] = useState(false);
  const [newKeyword, setNewKeyword] = useState<Record<Category, string>>({ PRODUCT_SERVICE: "", EXPERIENCE: "" });
  const [newOffer, setNewOffer] = useState({ title: "", summary: "", terms: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [draggedKeyword, setDraggedKeyword] = useState<string | null>(null);

  useEffect(() => {
    if (query.data) {
      setDraft(initialDraft(query.data));
      setHasSavedPassword(query.data.wifi.hasPassword);
    }
  }, [query.data]);

  if (query.isLoading || !draft) {
    if (query.isError) return <section className="mt-7 rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-5" role="alert"><p className="text-sm">Guest feature settings could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => query.refetch()} data-testid="button-retry-cafe-engagement">Try again</Button></section>;
    return <section className="mt-7 space-y-3" role="status" aria-label="Loading guest feature settings"><div className="h-32 animate-pulse rounded-2xl bg-[#e5ece2]" /><div className="h-32 animate-pulse rounded-2xl bg-[#e5ece2]" /></section>;
  }

  const editable = canManage && query.data?.canManage === true;
  const patch = (change: Partial<CafeEngagementManagementInput>) => setDraft((current) => current ? { ...current, ...change } : current);
  const patchWifi = (change: Partial<CafeEngagementManagementInput["wifi"]>) => setDraft((current) => current ? { ...current, wifi: { ...current.wifi, ...change } } : current);
  const patchGames = (change: Partial<CafeEngagementManagementInput["games"]>) => setDraft((current) => current ? { ...current, games: { ...current.games, ...change } } : current);
  const patchReviews = (change: Partial<CafeEngagementManagementInput["reviews"]>) => setDraft((current) => current ? { ...current, reviews: { ...current.reviews, ...change } } : current);
  const patchOffer = (index: number, change: Partial<CafeEngagementManagementInputOffersItem>) => setDraft((current) => current ? { ...current, offers: current.offers.map((offer, i) => i === index ? { ...offer, ...change } : offer) } : current);
  const save = () => {
    const payload: CafeEngagementManagementInput = {
      ...draft,
      wifi: {
        enabled: draft.wifi.enabled,
        ssid: draft.wifi.ssid.trim(),
        networkType: draft.wifi.networkType,
        passwordAction: draft.wifi.passwordAction,
        ...(draft.wifi.passwordAction === CafeEngagementManagementInputWifiPasswordAction.SET && draft.wifi.password ? { password: draft.wifi.password } : {}),
      },
      reviewKeywords: draft.reviewKeywords.map((keyword, index) => ({ ...keyword, label: keyword.label.trim(), sortOrder: index })),
      offers: draft.offers.map((offer, index) => ({ ...offer, title: offer.title.trim(), summary: offer.summary.trim(), terms: offer.terms.trim(), sortOrder: index })),
    };
    update.mutate({ profileId, data: payload }, {
      onSuccess: (saved) => {
        setDraft(initialDraft(saved));
        setHasSavedPassword(saved.wifi.hasPassword);
        void query.refetch?.();
        toast({ title: "Guest settings saved" });
      },
      onError: (error) => toast({ title: "Could not save guest settings", description: error.message, variant: "destructive" }),
    });
  };
  const toggleField = (label: string, checked: boolean, testId: string, onChange: (value: boolean) => void) => (
    <label className="flex items-center justify-between gap-3 rounded-xl border border-[#dce2d9] bg-[#f7f7f0] px-4 py-3">
      <span className="text-sm font-medium text-[#36564e]">{label}</span>
      <input type="checkbox" checked={checked} disabled={!editable} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#527a70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={testId} />
    </label>
  );
  const moveKeyword = (id: string, category: Category, direction: -1 | 1) => {
    const group = draft.reviewKeywords.filter((keyword) => keyword.category === category);
    const index = group.findIndex((keyword) => keyword.id === id || `new-${draft.reviewKeywords.indexOf(keyword)}` === id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= group.length) return;
    [group[index], group[nextIndex]] = [group[nextIndex], group[index]];
    const reordered = [...draft.reviewKeywords.filter((keyword) => keyword.category !== category), ...group];
    setDraft({ ...draft, reviewKeywords: reordered.map((keyword, sortOrder) => ({ ...keyword, sortOrder })) });
  };
  const onKeywordDrop = (event: DragEvent<HTMLDivElement>, targetId: string, category: Category) => {
    event.preventDefault();
    const sourceId = draggedKeyword;
    if (!sourceId || sourceId === targetId) return;
    const group = draft.reviewKeywords.filter((keyword) => keyword.category === category);
    const idOf = (keyword: CafeEngagementManagementInputReviewKeywordsItem) => keyword.id ?? `new-${draft.reviewKeywords.indexOf(keyword)}`;
    const source = group.findIndex((keyword) => idOf(keyword) === sourceId);
    const target = group.findIndex((keyword) => idOf(keyword) === targetId);
    if (source < 0 || target < 0) return;
    const [moved] = group.splice(source, 1);
    group.splice(target, 0, moved);
    const reordered = [...draft.reviewKeywords.filter((keyword) => keyword.category !== category), ...group];
    setDraft({ ...draft, reviewKeywords: reordered.map((keyword, sortOrder) => ({ ...keyword, sortOrder })) });
    setDraggedKeyword(null);
  };

  const renderKeywordGroup = (category: Category, heading: string, tid: string) => {
    const group = draft.reviewKeywords.filter((keyword) => keyword.category === category);
    return <section className="mt-4" aria-labelledby={`${tid}-heading`}><h4 id={`${tid}-heading`} className="mb-2 text-xs font-semibold text-[#657771]">{heading}</h4><div className="space-y-2">{group.map((keyword) => {
      const id = keyword.id ?? `new-${draft.reviewKeywords.indexOf(keyword)}`;
      return <div key={id} draggable={editable} onDragStart={() => setDraggedKeyword(id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => onKeywordDrop(event, id, category)} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-xl border border-[#e2e7df] bg-[#fffefa] p-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]" data-testid={`row-cafe-keyword-${category.toLowerCase()}-${id}`}>
        <button type="button" draggable={false} aria-label={`Drag to reorder ${keyword.label}`} className="cursor-grab rounded p-1 text-[#8a9a90] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`handle-cafe-keyword-${id}`}><GripVertical className="h-4 w-4" /></button>
        <Input value={keyword.label} disabled={!editable} maxLength={80} onChange={(event) => setDraft({ ...draft, reviewKeywords: draft.reviewKeywords.map((item) => item === keyword ? { ...item, label: event.target.value } : item) })} className="h-9 min-w-0" aria-label={`Edit ${heading} keyword`} data-testid={`input-cafe-keyword-${id}`} />
        <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">
          <button type="button" disabled={!editable || group.indexOf(keyword) === 0} onClick={() => moveKeyword(id, category, -1)} aria-label={`Move ${keyword.label} up`} className={buttonClass} data-testid={`button-keyword-up-${id}`}>Up</button>
          <button type="button" disabled={!editable || group.indexOf(keyword) === group.length - 1} onClick={() => moveKeyword(id, category, 1)} aria-label={`Move ${keyword.label} down`} className={buttonClass} data-testid={`button-keyword-down-${id}`}>Down</button>
          <button type="button" disabled={!editable} onClick={() => setDraft({ ...draft, reviewKeywords: draft.reviewKeywords.filter((item) => item !== keyword) })} aria-label={`Delete ${keyword.label}`} className="rounded-md p-2 text-[#8b6d60] hover:bg-[#f5e9e4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-delete-cafe-keyword-${id}`}><X className="h-4 w-4" /></button>
        </div>
      </div>;
    })}</div><div className="mt-2 flex gap-2"><Input value={newKeyword[category]} disabled={!editable} maxLength={80} onChange={(event) => setNewKeyword({ ...newKeyword, [category]: event.target.value })} placeholder={`Add a ${heading.toLowerCase()} keyword`} data-testid={`input-add-cafe-keyword-${category.toLowerCase()}`} /><Button type="button" variant="outline" disabled={!editable || !newKeyword[category].trim()} onClick={() => { const additions = draft.reviewKeywords.filter((keyword) => keyword.category === category).length; setDraft({ ...draft, reviewKeywords: [...draft.reviewKeywords, { category, label: newKeyword[category].trim(), sortOrder: additions }] }); setNewKeyword({ ...newKeyword, [category]: "" }); }} data-testid={`button-add-cafe-keyword-${category.toLowerCase()}`}><Plus className="mr-1 h-4 w-4" /> Add</Button></div></section>;
  };

  const makeOffer = (): CafeEngagementManagementInputOffersItem => ({ title: newOffer.title.trim(), summary: newOffer.summary.trim(), terms: newOffer.terms.trim(), status: CafeEngagementOfferStatus.DRAFT, scheduleType: CafeEngagementOfferScheduleType.ONGOING, startsAt: null, endsAt: null, sortOrder: draft.offers.length });
  const reviewCampaigns = query.data?.reviews.campaigns.filter((campaign) => ["ACTIVE", "RUNNING", "ONGOING"].includes(campaign.status.toUpperCase())) ?? [];
  const timeZone = query.data?.timeZone ?? "Asia/Kolkata";

  return <section className="mt-7 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7" aria-labelledby="cafe-engagement-heading" data-testid="panel-cafe-engagement">
    <header className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end"><div><p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">The guest experience</p><h2 id="cafe-engagement-heading" className="cafe-display text-2xl font-medium">Wi-Fi, games, reviews & offers</h2><p className="mt-2 text-sm text-[#73837b]">{editable ? "Set up the small details that make a visit easier." : "VIEW access is read-only. Owners and MANAGE teammates can edit these settings."}</p></div><span className={`w-fit rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${editable ? "bg-[#e5ece2] text-[#426c5a]" : "bg-[#f3ebda] text-[#94693e]"}`} data-testid="status-cafe-engagement-permission">{editable ? "Manage access" : "View only"}</span></header>
    <div className="space-y-7">
      <section aria-labelledby="cafe-wifi-settings-heading">
        <SectionTitle icon={Wifi} title="Guest Wi-Fi" id="cafe-wifi-settings-heading" />
        <p className="mb-3 rounded-lg bg-[#f3ebda] px-3 py-2 text-xs leading-5 text-[#785e3b]" data-testid="notice-cafe-wifi-public-password">Anyone who opens the guest Wi-Fi utility can see this password. Use only a password intended for public guest access.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {toggleField("Enable Wi-Fi details", draft.wifi.enabled, "toggle-cafe-wifi-enabled", (enabled) => patchWifi({ enabled }))}
          <label className="text-xs font-semibold text-[#657771]">Network name<Input value={draft.wifi.ssid} disabled={!editable} maxLength={64} onChange={(event) => patchWifi({ ssid: event.target.value })} className="mt-2" data-testid="input-cafe-wifi-ssid" /></label>
          <label className="text-xs font-semibold text-[#657771]">Network security<select value={draft.wifi.networkType} disabled={!editable} onChange={(event) => patchWifi({ networkType: event.target.value as "OPEN" | "SECURED" })} className={fieldClass} data-testid="select-cafe-wifi-network-type"><option value="OPEN">Open network</option><option value="SECURED">Password protected</option></select></label>
        </div>
        <fieldset className="mt-3"><legend className="mb-2 text-xs font-semibold text-[#657771]">Password</legend><div className="flex flex-wrap gap-2">{Object.values(CafeEngagementManagementInputWifiPasswordAction).map((action) => <button key={action} type="button" disabled={!editable} onClick={() => patchWifi({ passwordAction: action, ...(action === CafeEngagementManagementInputWifiPasswordAction.SET ? {} : { password: undefined }) })} aria-pressed={draft.wifi.passwordAction === action} className={`rounded-full border px-3 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70] ${draft.wifi.passwordAction === action ? "border-[#527a70] bg-[#e5ece2] text-[#36564e]" : "border-[#dce2d9] text-[#73837b]"}`} data-testid={`button-wifi-password-${action.toLowerCase()}`}>{action === "KEEP" ? "Keep saved password" : action === "SET" ? "Set new password" : "Clear password"}</button>)}</div></fieldset>
        <p className="mt-2 text-xs text-[#87968d]" data-testid="status-cafe-wifi-password">{hasSavedPassword ? "A saved password is set. Choosing KEEP preserves it; the saved value is never exposed here." : "No saved password is currently set."}</p>
        {editable && draft.wifi.passwordAction === CafeEngagementManagementInputWifiPasswordAction.SET && <div className="mt-3 flex gap-2"><Input type={showPassword ? "text" : "password"} value={draft.wifi.password ?? ""} maxLength={128} onChange={(event) => patchWifi({ password: event.target.value })} placeholder="Enter new guest password" data-testid="input-cafe-wifi-password" /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="rounded-lg border border-[#dce2d9] px-3 text-[#527a70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-toggle-management-wifi-password">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button></div>}
      </section>
      <section aria-labelledby="cafe-games-settings-heading"><SectionTitle icon={Gamepad2} title="Games" id="cafe-games-settings-heading" /><div className="grid gap-2 sm:grid-cols-2">{toggleField("Tic-tac-toe", draft.games.ticTacToeEnabled, "toggle-cafe-game-tic-tac-toe", (ticTacToeEnabled) => patchGames({ ticTacToeEnabled }))}{toggleField("4 × 4 Memory Match", draft.games.memoryMatchEnabled, "toggle-cafe-game-memory-match", (memoryMatchEnabled) => patchGames({ memoryMatchEnabled }))}</div></section>
      <section aria-labelledby="cafe-reviews-settings-heading">
        <SectionTitle icon={Star} title="Google Reviews" id="cafe-reviews-settings-heading" />
        {toggleField("Enable Cafe review journey", draft.reviews.enabled, "toggle-cafe-reviews-enabled", (enabled) => patchReviews({ enabled }))}
        <p className="mt-2 text-xs text-[#73837b]">
          {query.data?.reviews.googleReviewUrl
            ? "Uses this Cafe’s saved Google Place ID for the Google Reviews destination."
            : "Add a Google Place ID in Cafe page details before enabling Google Reviews."}
        </p>
        {(reviewCampaigns.length > 0 || draft.reviews.campaignId) && (
          <label className="mt-3 block text-xs font-semibold text-[#657771]">Active same-Cafe campaign (optional legacy link)<select value={draft.reviews.campaignId ?? ""} disabled={!editable} onChange={(event) => patchReviews({ campaignId: event.target.value || null })} className={fieldClass} data-testid="select-cafe-review-campaign"><option value="">No linked campaign</option>{reviewCampaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select></label>
        )}
        {renderKeywordGroup(CafeEngagementKeywordCategory.PRODUCT_SERVICE, "Product / Service", "product-service")}
        {renderKeywordGroup(CafeEngagementKeywordCategory.EXPERIENCE, "Experience", "experience")}
      </section>
      <section aria-labelledby="cafe-offers-settings-heading">
        <SectionTitle icon={Gift} title="Text offers" id="cafe-offers-settings-heading" />
        {toggleField("Show active offers to guests", draft.offersEnabled, "toggle-cafe-offers-enabled", (offersEnabled) => patch({ offersEnabled }))}
        <div className="mt-3 space-y-3">{draft.offers.map((offer, index) => <article key={offer.id ?? `new-offer-${index}`} draggable={editable} onDragStart={(event) => event.dataTransfer.setData("text/cafe-offer-index", String(index))} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const from = Number(event.dataTransfer.getData("text/cafe-offer-index")); if (!Number.isInteger(from) || from === index || from < 0 || from >= draft.offers.length) return; const offers = [...draft.offers]; const [moved] = offers.splice(from, 1); offers.splice(index, 0, moved); patch({ offers: offers.map((item, sortOrder) => ({ ...item, sortOrder })) }); }} className="rounded-xl border border-[#e2e7df] bg-[#fffefa] p-3" data-testid={`card-cafe-offer-editor-${offer.id ?? index}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-1 text-xs font-semibold text-[#657771]"><GripVertical className="h-3.5 w-3.5 shrink-0" /> Offer {index + 1} · drag to reorder</span><div className="flex flex-wrap gap-1"><button type="button" disabled={!editable || index === 0} onClick={() => { const offers = [...draft.offers]; [offers[index - 1], offers[index]] = [offers[index], offers[index - 1]]; patch({ offers }); }} className={buttonClass} data-testid={`button-move-cafe-offer-up-${offer.id ?? index}`}>Move up</button><button type="button" disabled={!editable || index === draft.offers.length - 1} onClick={() => { const offers = [...draft.offers]; [offers[index + 1], offers[index]] = [offers[index], offers[index + 1]]; patch({ offers }); }} className={buttonClass} data-testid={`button-move-cafe-offer-down-${offer.id ?? index}`}>Move down</button></div></div>
          <div className="grid gap-2 sm:grid-cols-2"><label className="text-xs font-medium text-[#657771]">Title<Input value={offer.title} disabled={!editable} maxLength={100} onChange={(event) => patchOffer(index, { title: event.target.value })} data-testid={`input-cafe-offer-title-${offer.id ?? index}`} /></label><label className="text-xs font-medium text-[#657771]">Status<select value={offer.status} disabled={!editable} onChange={(event) => patchOffer(index, { status: event.target.value as OfferStatus })} className={fieldClass} data-testid={`select-cafe-offer-status-${offer.id ?? index}`}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option><option value="PAUSED">Paused</option></select></label>
          <label className="text-xs font-medium text-[#657771] sm:col-span-2">Summary<Input value={offer.summary} disabled={!editable} maxLength={500} onChange={(event) => patchOffer(index, { summary: event.target.value })} data-testid={`input-cafe-offer-summary-${offer.id ?? index}`} /></label>
          <label className="text-xs font-medium text-[#657771] sm:col-span-2">Terms<Input value={offer.terms} disabled={!editable} maxLength={1000} onChange={(event) => patchOffer(index, { terms: event.target.value })} data-testid={`input-cafe-offer-terms-${offer.id ?? index}`} /></label>
          <label className="text-xs font-medium text-[#657771]">Schedule<select value={offer.scheduleType} disabled={!editable} onChange={(event) => { const scheduleType = event.target.value as ScheduleType; patchOffer(index, { scheduleType, ...(scheduleType === "SCHEDULED" ? {} : { startsAt: null }), ...(scheduleType === "ONGOING" ? { endsAt: null } : {}) }); }} className={fieldClass} data-testid={`select-cafe-offer-schedule-${offer.id ?? index}`}><option value="IMMEDIATE">Immediate</option><option value="SCHEDULED">Scheduled</option><option value="ONGOING">Ongoing</option></select></label>
          {offer.scheduleType === CafeEngagementOfferScheduleType.SCHEDULED && <label className="text-xs font-medium text-[#657771]">Starts at<Input type="datetime-local" required value={toLocalDate(offer.startsAt, timeZone)} disabled={!editable} onChange={(event) => patchOffer(index, { startsAt: fromLocalDate(event.target.value, timeZone) })} data-testid={`input-cafe-offer-start-${offer.id ?? index}`} /></label>}
          {offer.scheduleType !== CafeEngagementOfferScheduleType.ONGOING && <label className="text-xs font-medium text-[#657771]">{offer.scheduleType === CafeEngagementOfferScheduleType.IMMEDIATE ? "Expires at (optional)" : "Ends / expires at"}<Input type="datetime-local" required={offer.scheduleType === CafeEngagementOfferScheduleType.SCHEDULED} value={toLocalDate(offer.endsAt, timeZone)} disabled={!editable} onChange={(event) => patchOffer(index, { endsAt: fromLocalDate(event.target.value, timeZone) })} data-testid={`input-cafe-offer-end-${offer.id ?? index}`} /></label>}
          </div>
          <button type="button" disabled={!editable} onClick={() => patch({ offers: draft.offers.filter((_, i) => i !== index) })} className="mt-2 text-xs font-semibold text-[#8b6d60] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid={`button-delete-cafe-offer-${offer.id ?? index}`}>Delete offer</button>
        </article>)}</div>
        <div className="mt-4 grid gap-2 rounded-xl border border-dashed border-[#cbd8cd] p-3"><p className="text-xs font-semibold text-[#657771]">Create offer · scheduled times use {timeZone}</p><Input value={newOffer.title} disabled={!editable} maxLength={100} placeholder="Offer title" onChange={(event) => setNewOffer({ ...newOffer, title: event.target.value })} data-testid="input-new-cafe-offer-title" /><Input value={newOffer.summary} disabled={!editable} maxLength={500} placeholder="Offer summary" onChange={(event) => setNewOffer({ ...newOffer, summary: event.target.value })} data-testid="input-new-cafe-offer-summary" /><Input value={newOffer.terms} disabled={!editable} maxLength={1000} placeholder="Terms (optional)" onChange={(event) => setNewOffer({ ...newOffer, terms: event.target.value })} data-testid="input-new-cafe-offer-terms" /><Button type="button" variant="outline" disabled={!editable || !newOffer.title.trim() || !newOffer.summary.trim()} onClick={() => { patch({ offers: [...draft.offers, makeOffer()] }); setNewOffer({ title: "", summary: "", terms: "" }); }} data-testid="button-add-cafe-offer"><Plus className="mr-1 h-4 w-4" /> Add offer</Button></div>
      </section>
      <div className="flex flex-col gap-2 border-t border-[#e2e7df] pt-5 sm:flex-row">{editable && <Button type="button" onClick={save} disabled={update.isPending || (draft.wifi.passwordAction === "SET" && !draft.wifi.password?.trim())} className="bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-save-cafe-engagement">{update.isPending ? "Saving…" : "Save guest settings"}</Button>}<Button type="button" variant="outline" onClick={() => setPreviewOpen(true)} className="border-[#b8cbb8] text-[#36564e]" data-testid="button-preview-cafe-engagement"><Eye className="mr-2 h-4 w-4" />Preview</Button></div>
    </div>
    {previewOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#213a32]/45 p-4" role="presentation" onClick={() => setPreviewOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="cafe-engagement-preview-title" onClick={(event) => event.stopPropagation()} className="max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#d6ded4] bg-[#fbfaf5] p-6 shadow-xl"><div className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">Preview</p><h3 id="cafe-engagement-preview-title" className="cafe-display mt-1 text-2xl text-[#36564e]">Guest features</h3></div><button type="button" onClick={() => setPreviewOpen(false)} aria-label="Close preview" className="rounded-lg p-2 text-[#527a70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-close-cafe-engagement-preview"><X className="h-4 w-4" /></button></div><div className="mt-5 space-y-4 text-sm text-[#526a60]">{draft.wifi.enabled && <p><strong>Wi-Fi:</strong> {draft.wifi.ssid || "Network name pending"} {draft.wifi.networkType === "SECURED" ? "(password protected)" : "(open network)"}</p>}<p><strong>Games:</strong> {[draft.games.ticTacToeEnabled && "Tic-tac-toe", draft.games.memoryMatchEnabled && "4 × 4 Memory Match"].filter(Boolean).join(", ") || "Not enabled"}</p><p><strong>Google Reviews:</strong> {draft.reviews.enabled ? "Enabled" : "Disabled"} {draft.reviews.campaignId ? `· ${query.data?.reviews.campaigns.find((campaign) => campaign.id === draft.reviews.campaignId)?.name ?? ""}` : ""}</p><div><strong>Review keywords:</strong>{draft.reviewKeywords.length ? <ul className="mt-1 list-inside list-disc">{draft.reviewKeywords.map((keyword, index) => <li key={keyword.id ?? index}>{keyword.label} <span className="text-xs text-[#87968d]">({keyword.category === "PRODUCT_SERVICE" ? "Product / Service" : "Experience"})</span></li>)}</ul> : <p className="mt-1 text-xs text-[#87968d]">No keywords selected.</p>}</div><div><strong>Offers:</strong>{draft.offersEnabled && draft.offers.filter((offer) => offer.status === "PUBLISHED").length ? <div className="mt-2 space-y-2">{draft.offers.filter((offer) => offer.status === "PUBLISHED").map((offer) => <div key={offer.id ?? offer.title} className="rounded-lg bg-[#f2f4ed] p-3"><b>{offer.title}</b><p className="mt-1">{offer.summary}</p>{offer.terms && <p className="mt-1 text-xs text-[#87968d]">{offer.terms}</p>}</div>)}</div> : <p className="mt-1 text-xs text-[#87968d]">No published offers to show.</p>}</div></div></section></div>}
  </section>;
}
