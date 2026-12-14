import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@clerk/react";
import {
  downloadManagedBusinessQr,
  getGetManagedBusinessAccessQueryKey,
  getGetManagedBusinessQueryKey,
  getListManagedBusinessesQueryKey,
  useGetManagedBusiness,
  useGetManagedBusinessAccess,
  useListManagedBusinesses,
  type ManagedBusinessDetail,
} from "@workspace/api-client-react";
import {
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileDown,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
} from "lucide-react";
import { AppLayout } from "@/components/layout/app-layout";
import { ManagedBusinessEditor } from "@/components/managed-business/managed-business-editor";
import { PlatformStaffPanel } from "@/components/managed-business/platform-staff-panel";
import {
  emptyFormValues,
  reviewUrl,
  valuesFromDetail,
} from "@/components/managed-business/form-model";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

type View = { kind: "list" } | { kind: "create" } | { kind: "edit"; id: string };

function statusTone(status: string) {
  if (status === "ACTIVE") return "border-success/30 bg-success/10 text-success";
  if (status === "DRAFT") return "border-warning/40 bg-warning/10 text-foreground";
  return "border-border bg-muted text-muted-foreground";
}

function ReviewLinkActions({ detail, compact }: { detail: ManagedBusinessDetail; compact?: boolean }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const url = reviewUrl(detail.reviewPath);
  const id = detail.business.id;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast({ title: "Couldn't copy", description: url, variant: "destructive" });
    }
  };
  const download = async () => {
    setDownloading(true);
    try {
      const blob = await downloadManagedBusinessQr(id);
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `${detail.business.slug}-qr-draft.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      toast({ title: "QR PDF draft failed", description: "Try again in a moment.", variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2", compact && "gap-1")}>
      {!compact && (
        <code className="max-w-full truncate rounded-md bg-muted px-2 py-1 text-xs text-foreground" data-testid={`text-review-link-${id}`}>{url}</code>
      )}
      <Button type="button" size="sm" variant="outline" onClick={() => void copy()} data-testid={`button-copy-link-${id}`}>
        {copied ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
        {copied ? "Copied" : "Copy link"}
      </Button>
      <Button asChild size="sm" variant="outline">
        <a href={url} target="_blank" rel="noreferrer" data-testid={`link-open-review-${id}`}>
          <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open
        </a>
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => void download()} disabled={downloading} title="Internal PDF draft for team configuration. Not delivered to the business." data-testid={`button-qr-draft-${id}`}>
        {downloading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <FileDown className="mr-1.5 h-3.5 w-3.5" />}
        Internal QR PDF draft
      </Button>
    </div>
  );
}

function SavedBanner({ detail, onEdit, onDismiss }: { detail: ManagedBusinessDetail; onEdit: () => void; onDismiss: () => void }) {
  return (
    <div className="rounded-2xl border border-success/30 bg-success/[0.07] p-5" role="status" data-testid="panel-saved-business">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-success">
            <Check className="h-4 w-4" /> Saved
          </p>
          <h3 className="mt-1 font-display text-xl font-semibold text-foreground" data-testid="text-saved-name">{detail.business.name}</h3>
          <p className="text-sm text-muted-foreground">
            {detail.business.category} · {detail.campaign.name} · {detail.keywords.length} keyword{detail.keywords.length === 1 ? "" : "s"}
          </p>
          {detail.needsKeywords && (
            <p className="mt-2 text-sm font-medium text-warning-foreground" data-testid="saved-needs-keywords">
              Needs keywords. Edit this business to add both product/service and experience topics.
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onEdit} data-testid="button-edit-saved"><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>
          <Button size="sm" variant="ghost" onClick={onDismiss}>Dismiss</Button>
        </div>
      </div>
      <div className="mt-4"><ReviewLinkActions detail={detail} /></div>
    </div>
  );
}

function EditLoader({ id, enabled, onSaved, onCancel }: { id: string; enabled: boolean; onSaved: (d: ManagedBusinessDetail) => void; onCancel: () => void }) {
  const detail = useGetManagedBusiness(id, {
    query: { enabled, queryKey: getGetManagedBusinessQueryKey(id), refetchOnMount: "always", staleTime: 0 },
  });
  // Wait for the fresh fetch so reopening edit never shows stale values.
  if (detail.isFetching && !detail.isFetchedAfterMount) {
    return (
      <div className="space-y-4 rounded-2xl border border-border bg-card p-6" data-testid="status-edit-loading">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center" role="alert">
        <p className="font-medium text-foreground">This business could not be loaded.</p>
        <div className="mt-3 flex justify-center gap-2">
          <Button variant="outline" onClick={() => void detail.refetch()} data-testid="button-retry-detail"><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</Button>
          <Button variant="ghost" onClick={onCancel}>Back to list</Button>
        </div>
      </div>
    );
  }
  return (
    <ManagedBusinessEditor
      key={`${id}-${detail.dataUpdatedAt}`}
      mode="edit"
      businessId={id}
      initialValues={valuesFromDetail(detail.data)}
      onSaved={onSaved}
      onCancel={onCancel}
    />
  );
}

function BusinessList({ enabled, onEdit, onCreate }: { enabled: boolean; onEdit: (id: string) => void; onCreate: () => void }) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  const params = { ...(search ? { search } : {}), page };
  const list = useListManagedBusinesses(params, {
    query: { enabled, queryKey: getListManagedBusinessesQueryKey(params), placeholderData: (prev) => prev },
  });
  const total = list.data?.total ?? 0;
  const pageSize = list.data?.pageSize || 20;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Search by name, category or phone" className="pl-9" aria-label="Search managed businesses" data-testid="input-search-businesses" />
        </div>
        <p className="text-xs tabular-nums text-muted-foreground" data-testid="text-business-total">
          {list.data ? `${total.toLocaleString()} business${total === 1 ? "" : "es"}` : ""}
        </p>
      </div>

      {list.isLoading ? (
        <div className="space-y-2" data-testid="status-list-loading">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
        </div>
      ) : list.isError ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center" role="alert" data-testid="status-list-error">
          <p className="font-medium text-foreground">Managed businesses could not load.</p>
          <Button variant="outline" className="mt-3" onClick={() => void list.refetch()} data-testid="button-retry-list"><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</Button>
        </div>
      ) : !list.data?.businesses.length ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center" data-testid="status-list-empty">
          <Building2 className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 font-display text-lg font-semibold text-foreground">{search ? `Nothing matches "${search}"` : "No managed businesses yet"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{search ? "Try a shorter name or phone fragment." : "Set up the first shop and its Google review link."}</p>
          {!search && <Button className="mt-4" onClick={onCreate}><Plus className="mr-1.5 h-4 w-4" /> Add business</Button>}
        </div>
      ) : (
        <ul className={cn("divide-y divide-border overflow-hidden rounded-2xl border border-card-border bg-card", list.isFetching && "opacity-70")}>
          {list.data.businesses.map((item) => (
            <li key={item.business.id} className="grid gap-3 px-4 py-4 md:grid-cols-[1fr_auto] md:items-center md:px-5" data-testid={`row-business-${item.business.id}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-semibold text-foreground">{item.business.name}</p>
                  <Badge variant="outline" className={cn("text-[10px]", statusTone(item.campaign.status))}>{item.campaign.status}</Badge>
                  {item.needsKeywords && (
                    <Badge variant="outline" className="border-warning/60 text-warning-foreground" data-testid={`badge-needs-keywords-${item.business.id}`}>
                      Needs keywords
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {item.business.category}
                  {item.business.phone ? ` · ${item.business.phone}` : ""}
                  {item.business.address ? ` · ${item.business.address}` : ""}
                </p>
                <p className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                  {item.business.googleRating !== null && (
                    <span className="flex items-center gap-1 tabular-nums"><Star className="h-3 w-3 fill-google-yellow text-google-yellow" />{item.business.googleRating.toFixed(1)}{item.business.googleReviewCount !== null ? ` (${item.business.googleReviewCount.toLocaleString()})` : ""}</span>
                  )}
                  <span>{item.keywords.length} keywords</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <ReviewLinkActions detail={item} compact />
                <Button size="sm" onClick={() => onEdit(item.business.id)} data-testid={`button-edit-business-${item.business.id}`}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => p - 1)} data-testid="button-prev-page"><ChevronLeft className="mr-1 h-4 w-4" /> Previous</Button>
          <span className="text-xs tabular-nums text-muted-foreground" data-testid="text-page">Page {page} of {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages || list.isFetching} onClick={() => setPage((p) => p + 1)} data-testid="button-next-page">Next <ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>
      )}
    </div>
  );
}

export default function AdminManagedBusinesses() {
  const { isLoaded, isSignedIn } = useAuth();
  const ready = isLoaded && !!isSignedIn;
  const access = useGetManagedBusinessAccess({
    query: { enabled: ready, queryKey: getGetManagedBusinessAccessQueryKey() },
  });
  const allowed = ready && !!access.data?.canManageBusinesses;
  const [view, setView] = useState<View>({ kind: "list" });
  const [saved, setSaved] = useState<ManagedBusinessDetail | null>(null);
  const [createSession, setCreateSession] = useState(0);

  if (!isLoaded || (ready && access.isLoading)) {
    return (
      <AppLayout title="Managed businesses">
        <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-8" data-testid="status-access-loading">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64 w-full" />
        </div>
      </AppLayout>
    );
  }

  if (ready && access.isError) {
    return (
      <AppLayout title="Managed businesses">
        <div className="mx-auto max-w-md p-8 text-center" role="alert">
          <p className="font-medium text-foreground">We couldn't confirm your access.</p>
          <Button variant="outline" className="mt-3" onClick={() => void access.refetch()} data-testid="button-retry-access"><RefreshCw className="mr-1.5 h-4 w-4" /> Retry</Button>
        </div>
      </AppLayout>
    );
  }

  if (!allowed) {
    return (
      <AppLayout title="Managed businesses">
        <div className="mx-auto flex min-h-[60vh] max-w-md items-center p-4" data-testid="status-access-denied">
          <div className="w-full rounded-2xl border border-border bg-card p-8 text-center">
            <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
            <h2 className="mt-4 text-xl font-semibold text-foreground">Platform team only</h2>
            <p className="mt-2 text-sm text-muted-foreground">This workspace is limited to Super Admins and explicitly granted platform staff.</p>
            <Button asChild variant="outline" className="mt-5"><Link href="/businesses">Go to your businesses</Link></Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  const canManageStaff = !!access.data?.canManageStaff;
  const onSaved = (detail: ManagedBusinessDetail) => {
    setSaved(detail);
    if (view.kind === "create") setView({ kind: "edit", id: detail.business.id });
  };

  return (
    <AppLayout title="Managed businesses">
      <div className="mx-auto max-w-7xl p-4 md:p-8">
        <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Platform managed</p>
            <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-foreground md:text-4xl">Local businesses, configured by us.</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Set up shops and their Google review campaigns. Buyers get links, never a dashboard.</p>
          </div>
          {view.kind === "list" && (
            <Button onClick={() => { setSaved(null); setCreateSession((n) => n + 1); setView({ kind: "create" }); }} data-testid="button-new-business">
              <Plus className="mr-1.5 h-4 w-4" /> Add business
            </Button>
          )}
        </header>

        <div className={cn("grid gap-6", canManageStaff && view.kind === "list" && "lg:grid-cols-[1fr_20rem]")}>
          <div className="min-w-0 space-y-5">
            {saved && (
              <SavedBanner
                detail={saved}
                onEdit={() => setView({ kind: "edit", id: saved.business.id })}
                onDismiss={() => setSaved(null)}
              />
            )}
            {view.kind === "list" && (
              <BusinessList enabled={allowed} onEdit={(id) => { setSaved(null); setView({ kind: "edit", id }); }} onCreate={() => { setCreateSession((n) => n + 1); setView({ kind: "create" }); }} />
            )}
            {view.kind === "create" && (
              <ManagedBusinessEditor key={`create-${createSession}`} mode="create" initialValues={emptyFormValues()} onSaved={onSaved} onCancel={() => setView({ kind: "list" })} />
            )}
            {view.kind === "edit" && (
              <EditLoader id={view.id} enabled={allowed} onSaved={onSaved} onCancel={() => setView({ kind: "list" })} />
            )}
          </div>
          {canManageStaff && view.kind === "list" && <PlatformStaffPanel enabled={allowed && canManageStaff} />}
        </div>
      </div>
    </AppLayout>
  );
}
