import { useEffect, useMemo, useState } from "react";
import { Link, Redirect } from "wouter";
import { useAuth } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAdminProductAnalyticsQueryKey,
  getGetAdminPortalQueryKey,
  getGetCurrentUserQueryKey,
  getListAdminDeactivationRequestsQueryKey,
  getListAdminSharedReviewImportsQueryKey,
  useCheckAdminSharedReviewImport,
  useCreateAdminAgency,
  useCreateAdminAgencyInvitation,
  useGetAdminProductAnalytics,
  useGetAdminPortal,
  useGetCurrentUser,
  useListAdminDeactivationRequests,
  useListAdminSharedReviewImports,
  useResetAdminPlatformData,
  useRevokeAdminAgencyInvitation,
  useUpdateAdminBusinessUsagePricing,
  useReviewAdminDeactivationRequest,
  useUpdateAdminAgency,
  type AdminAgency,
  type AdminProductAnalytics,
  type AdminPortal as AdminPortalData,
  type AdminDeactivationRequest,
  type AdminSharedReviewImport,
  type OrganizationPlan,
  type OrganizationStatus,
  type SubscriptionStatus,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout/app-layout";
import { AdminProductOfferSettings } from "./admin/AdminProductOfferSettings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import {
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Users,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";

const plans: OrganizationPlan[] = ["STARTER", "GROWTH", "PRO", "ENTERPRISE"];
const subscriptionStatuses: SubscriptionStatus[] = ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED"];
const RESET_CONFIRMATION = "DELETE ALL AGENCIES";
const MAX_AI_QUOTA = 1_000_000;
const MAX_BUSINESSES_LIMIT = 10_000;
const MAX_CAFE_RESTAURANTS_LIMIT = 10_000;

function formatDate(value: string | null | undefined) {
  return value
    ? new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" })
    : "Never";
}

function formatElapsed(ms: number) {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ${hours % 24} hr`;
}

function signupUrl(path: string) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return `${window.location.origin}${base}${path}`;
}

function statusClass(status: OrganizationStatus) {
  return status === "ACTIVE"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-900/10 dark:text-emerald-400"
    : "border-destructive/30 bg-destructive/10 text-destructive";
}

function deactivationStatusClass(status: AdminDeactivationRequest["status"]) {
  if (status === "PENDING_REVIEW") {
    return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-900/10 dark:text-amber-300";
  }
  if (status === "APPROVED") {
    return "border-destructive/30 bg-destructive/10 text-destructive";
  }
  return "border-border bg-muted text-muted-foreground";
}

function formatCents(cents: number | null, currency: string) {
  if (cents === null) return "Not quoted";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
  } catch {
    return `${currency} ${(cents / 100).toFixed(2)}`;
  }
}

function BusinessUsageCard({ business }: { business: AdminPortalData["businesses"][number] }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(
    business.usageBilling.quotedMonthlyBaseAmountCents === null
      ? ""
      : String(business.usageBilling.quotedMonthlyBaseAmountCents / 100),
  );
  const [currency, setCurrency] = useState(business.usageBilling.currency);
  useEffect(() => {
    setAmount(
      business.usageBilling.quotedMonthlyBaseAmountCents === null
        ? ""
        : String(business.usageBilling.quotedMonthlyBaseAmountCents / 100),
    );
    setCurrency(business.usageBilling.currency);
  }, [business.usageBilling.currency, business.usageBilling.quotedMonthlyBaseAmountCents]);
  const update = useUpdateAdminBusinessUsagePricing({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: getGetAdminPortalQueryKey() });
        toast({ title: "Usage quote saved", description: `${business.name} is set for manual invoicing.` });
      },
      onError: () => toast({ title: "Couldn't save usage quote", description: "Check the amount and three-letter currency, then try again.", variant: "destructive" }),
    },
  });
  const amountNumber = amount.trim() === "" ? null : Number(amount);
  const invalid = amountNumber !== null && (!Number.isFinite(amountNumber) || amountNumber < 0);
  const normalizedCurrency = currency.trim().toUpperCase();
  const currencyInvalid = !/^[A-Z]{3}$/.test(normalizedCurrency);
  const save = () => {
    if (invalid || currencyInvalid) return;
    update.mutate({
      businessId: business.id,
      data: {
        quotedMonthlyBaseAmountCents: amountNumber === null ? null : Math.round(amountNumber * 100),
        currency: normalizedCurrency,
      },
    });
  };
  return (
    <Card className="border-border shadow-sm" data-testid={`card-business-usage-${business.id}`}>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="truncate text-base">{business.name}</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">{business.organizationName} · {business.ownerName ?? "Owner not assigned"}{business.ownerEmail ? ` · ${business.ownerEmail}` : ""}</p>
          </div>
          <Badge variant="outline">{business.status}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {business.usageBilling.categories.map((category) => (
            <div key={category.metric} className="rounded-xl border border-border bg-background p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">{category.label}</p>
                <Badge variant="secondary">{category.multiplier}×</Badge>
              </div>
              <p className="mt-2 text-sm tabular-nums text-muted-foreground">{category.used.toLocaleString()} used of {category.baseLimit.toLocaleString()} base units</p>
            </div>
          ))}
        </div>
        <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <label className="space-y-1.5 text-sm">
            <span className="font-medium">Quoted monthly base amount</span>
            <Input type="number" min={0} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Leave blank to remove quote" aria-label={`${business.name} quoted monthly base amount`} data-testid={`input-usage-quote-${business.id}`} />
            <span className="block text-xs text-muted-foreground">Manual invoice estimate: {formatCents(business.usageBilling.manualInvoiceTotalCents, business.usageBilling.currency)}</span>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-medium">Currency</span>
            <Input value={currency} maxLength={3} onChange={(event) => setCurrency(event.target.value.toUpperCase())} aria-label={`${business.name} invoice currency`} data-testid={`input-usage-currency-${business.id}`} />
            <span className="block text-xs text-muted-foreground">Three letters, such as USD</span>
          </label>
          <Button variant="outline" onClick={save} disabled={update.isPending || invalid || currencyInvalid} data-testid={`button-save-usage-${business.id}`}>
            {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save quote
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">Quotes and estimates are for manual invoicing. No automatic charge is collected by this workspace.</p>
      </CardContent>
    </Card>
  );
}

function UsageTierAlerts({ alerts }: { alerts: AdminPortalData["usageTierAlerts"] }) {
  if (!alerts.length) {
    return <Card className="border-dashed"><CardContent className="py-8 text-center text-sm text-muted-foreground">No businesses have crossed a usage tier.</CardContent></Card>;
  }
  return (
    <Card className="border-amber-300/70 bg-amber-50/40 shadow-sm dark:border-amber-900/50 dark:bg-amber-950/15" data-testid="usage-tier-alerts">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><TriangleAlert className="h-4 w-4 text-amber-600" /> Tier-crossing alerts</CardTitle>
        <p className="text-xs text-muted-foreground">Review these rows before preparing manual invoices.</p>
      </CardHeader>
      <CardContent className="space-y-2 pt-0">
        {alerts.map((alert, index) => (
          <div key={`${alert.businessId}-${alert.category}-${index}`} className="grid gap-2 rounded-xl border border-amber-200/80 bg-background/70 p-3 text-sm md:grid-cols-[1.15fr_1fr_1fr_auto_auto] md:items-center dark:border-amber-900/40" data-testid={`row-usage-alert-${alert.businessId}-${index}`}>
            <div><p className="font-semibold">{alert.businessName}</p><p className="text-xs text-muted-foreground">{alert.organizationName}</p></div>
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agency owner</p><p>{alert.ownerName ?? "Unassigned"}</p><p className="text-xs text-muted-foreground">{alert.ownerEmail ?? "No email"}</p></div>
            <div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Category</p><p>{alert.category}</p></div>
            <div className="tabular-nums"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Count</p><p>{alert.used.toLocaleString()} / {alert.baseLimit.toLocaleString()}</p></div>
            <div className="md:text-right"><Badge variant="outline">{alert.multiplier}×</Badge><p className="mt-1 text-xs font-semibold tabular-nums">{formatCents(alert.manualInvoiceTotalCents, alert.currency)}</p></div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DeactivationQueue({
  requests,
  isLoading,
  onReviewed,
}: {
  requests: AdminDeactivationRequest[];
  isLoading: boolean;
  onReviewed: () => void;
}) {
  const { toast } = useToast();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const review = useReviewAdminDeactivationRequest({
    mutation: {
      onSuccess: (result) => {
        onReviewed();
        toast({
          title: result.status === "APPROVED" ? "Account deactivated" : "Request rejected",
          description: `${result.userName}'s request has been recorded.`,
        });
      },
      onError: (error) =>
        toast({
          title: "Couldn't review request",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        }),
    },
  });

  if (isLoading) {
    return <div className="space-y-4"><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>;
  }

  if (requests.length === 0) {
    return (
      <Card className="border-border shadow-sm">
        <CardContent className="flex flex-col items-center justify-center gap-3 py-16 text-center">
          <ClipboardCheck className="h-8 w-8 text-muted-foreground" />
          <div>
            <p className="font-medium text-foreground">No deactivation requests</p>
            <p className="mt-1 text-sm text-muted-foreground">New requests will appear here for review.</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {requests.map((request) => {
        const isPending = request.status === "PENDING_REVIEW";
        return (
          <Card key={request.id} className="border-border shadow-sm">
            <CardContent className="space-y-4 p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-foreground">{request.userName}</p>
                    <Badge variant="outline" className={deactivationStatusClass(request.status)}>
                      {request.status.replace("_", " ")}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{request.userEmail}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {request.organizationName ? `${request.organizationName} · ` : "Platform account · "}
                    Requested {formatDate(request.requestedAt)}
                  </p>
                </div>
                {isPending ? (
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={review.isPending}
                      onClick={() =>
                        review.mutate({
                          id: request.id,
                          data: { status: "REJECTED", reviewerNote: notes[request.id] || undefined },
                        })
                      }
                    >
                      <XCircle className="mr-2 h-4 w-4" /> Reject
                    </Button>
                    <Button
                      size="sm"
                      disabled={review.isPending}
                      onClick={() =>
                        review.mutate({
                          id: request.id,
                          data: { status: "APPROVED", reviewerNote: notes[request.id] || undefined },
                        })
                      }
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" /> Approve
                    </Button>
                  </div>
                ) : (
                  <div className="text-right text-xs text-muted-foreground">
                    Reviewed {formatDate(request.reviewedAt)}
                  </div>
                )}
              </div>
              {isPending ? (
                <Input
                  value={notes[request.id] ?? ""}
                  onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                  placeholder="Optional reviewer note"
                  aria-label={`Reviewer note for ${request.userName}`}
                  maxLength={2000}
                />
              ) : request.reviewerNote ? (
                <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm text-muted-foreground">{request.reviewerNote}</p>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function AgencyCard({
  agency,
  onLinkCreated,
}: {
  agency: AdminAgency;
  onLinkCreated: (
    path: string,
    delivery: { sent: boolean; error?: string | null },
  ) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [quota, setQuota] = useState(String(agency.aiQuota));
  const [businessesLimit, setBusinessesLimit] = useState(String(agency.businessesLimit));
  const [cafeRestaurantsLimit, setCafeRestaurantsLimit] = useState(String(agency.cafeRestaurantsLimit));
  const [inviteEmail, setInviteEmail] = useState(agency.owner?.email ?? "");

  useEffect(() => {
    setQuota(String(agency.aiQuota));
    setBusinessesLimit(String(agency.businessesLimit));
    setCafeRestaurantsLimit(String(agency.cafeRestaurantsLimit));
    setInviteEmail(agency.owner?.email ?? "");
  }, [agency.aiQuota, agency.businessesLimit, agency.cafeRestaurantsLimit, agency.owner?.email]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetAdminPortalQueryKey() });

  const update = useUpdateAdminAgency({
    mutation: {
      onSuccess: () => {
        void invalidate();
        toast({ title: "Agency updated", description: `${agency.name} settings were saved.` });
      },
      onError: () =>
        toast({
          title: "Couldn't update agency",
          description: "The change didn't save. Please try again.",
          variant: "destructive",
        }),
    },
  });
  const createInvite = useCreateAdminAgencyInvitation({
    mutation: {
      onSuccess: (data) => {
        void invalidate();
        onLinkCreated(data.signupPath, data.delivery);
        toast(
          data.delivery.sent
            ? {
                title: "Invitation request accepted by Clerk",
                description: "Email delivery is handled by Clerk and is not confirmed here. The signup link remains available in the invitation record.",
              }
            : {
                title: "Signup link created, but email failed",
                description:
                  data.delivery.error ??
                  "Copy the signup link and send it to the agency owner manually.",
                variant: "destructive",
              },
        );
      },
      onError: (error) =>
        toast({
          title: "Couldn't create signup link",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        }),
    },
  });
  const revokeInvite = useRevokeAdminAgencyInvitation({
    mutation: {
      onSuccess: () => {
        void invalidate();
        toast({ title: "Signup link revoked" });
      },
    },
  });

  const saveLimits = () =>
    update.mutate({
      id: agency.id,
      data: {
        aiQuota: Math.max(0, Number(quota) || 0),
        businessesLimit: Math.max(1, Number(businessesLimit) || 1),
        cafeRestaurantsLimit: Math.max(0, Number(cafeRestaurantsLimit) || 0),
      },
    });
  const quotaValue = Number(quota);
  const businessesLimitValue = Number(businessesLimit);
  const cafeRestaurantsLimitValue = Number(cafeRestaurantsLimit);
  const limitsInvalid =
    quota.trim() === "" ||
    !Number.isInteger(quotaValue) ||
    quotaValue < 0 ||
    quotaValue > MAX_AI_QUOTA ||
    businessesLimit.trim() === "" ||
    !Number.isInteger(businessesLimitValue) ||
    businessesLimitValue < 1 ||
    businessesLimitValue > MAX_BUSINESSES_LIMIT ||
    cafeRestaurantsLimit.trim() === "" ||
    !Number.isInteger(cafeRestaurantsLimitValue) ||
    cafeRestaurantsLimitValue < 0 ||
    cafeRestaurantsLimitValue > MAX_CAFE_RESTAURANTS_LIMIT;

  return (
    <Card className="border-border shadow-sm">
      <CardHeader className="pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="truncate text-lg">{agency.name}</CardTitle>
              <Badge variant="outline" className={statusClass(agency.status)}>
                {agency.status === "ACTIVE" ? "Active" : "Suspended"}
              </Badge>
              <Badge variant="secondary">{agency.plan}</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">/{agency.slug} · Joined {formatDate(agency.createdAt)}</p>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Building2 className="h-4 w-4" />
            {agency.businessCount} business{agency.businessCount === 1 ? "" : "es"}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 md:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Agency owner</p>
            {agency.owner ? (
              <>
                <p className="mt-1 font-medium text-foreground">{agency.owner.name}</p>
                <p className="text-sm text-muted-foreground">{agency.owner.email}</p>
                <p className="mt-1 text-xs text-muted-foreground">Last login: {formatDate(agency.owner.lastLoginAt)}</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-amber-700 dark:text-amber-400">Invitation pending</p>
            )}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Subscription</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Select
                value={agency.plan}
                disabled={update.isPending}
                onValueChange={(value) =>
                  update.mutate({ id: agency.id, data: { plan: value as OrganizationPlan } })
                }
              >
                <SelectTrigger aria-label={`${agency.name} plan`}><SelectValue /></SelectTrigger>
                <SelectContent>{plans.map((plan) => <SelectItem key={plan} value={plan}>{plan}</SelectItem>)}</SelectContent>
              </Select>
              <Select
                value={agency.subscriptionStatus}
                disabled={update.isPending}
                onValueChange={(value) =>
                  update.mutate({ id: agency.id, data: { subscriptionStatus: value as SubscriptionStatus } })
                }
              >
                <SelectTrigger aria-label={`${agency.name} subscription`}><SelectValue /></SelectTrigger>
                <SelectContent>{subscriptionStatuses.map((status) => <SelectItem key={status} value={status}>{status.replace("_", " ")}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <label className="space-y-1.5 text-sm">
            <span className="font-medium text-foreground">AI generations remaining</span>
            <Input type="number" min={0} max={MAX_AI_QUOTA} value={quota} onChange={(event) => setQuota(event.target.value)} />
            <span className="block text-xs text-muted-foreground">Maximum {MAX_AI_QUOTA.toLocaleString()}</span>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-medium text-foreground">Business limit</span>
            <Input type="number" min={1} max={MAX_BUSINESSES_LIMIT} value={businessesLimit} onChange={(event) => setBusinessesLimit(event.target.value)} />
            <span className="block text-xs text-muted-foreground">Maximum {MAX_BUSINESSES_LIMIT.toLocaleString()}</span>
          </label>
          <label className="space-y-1.5 text-sm">
            <span className="font-medium text-foreground">Cafe/restaurant allowance</span>
            <Input type="number" min={0} max={MAX_CAFE_RESTAURANTS_LIMIT} value={cafeRestaurantsLimit} onChange={(event) => setCafeRestaurantsLimit(event.target.value)} />
            <span className="block text-xs text-muted-foreground">Separate from the Business limit. Current Cafe count: {agency.cafeRestaurantCount}</span>
          </label>
          <Button className="self-end" variant="outline" onClick={saveLimits} disabled={update.isPending || limitsInvalid}>
            {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save limits
          </Button>
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground">Owner access</p>
            {agency.pendingInvitation ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Link for {agency.pendingInvitation.email} expires {formatDate(agency.pendingInvitation.expiresAt)}.
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">Create a new link when the owner needs access.</p>
            )}
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                value={inviteEmail}
                onChange={(event) => setInviteEmail(event.target.value)}
                placeholder="owner@agency.com"
                aria-label={`${agency.name} owner email`}
              />
              <Button
                variant="outline"
                disabled={!inviteEmail || createInvite.isPending}
                onClick={() => createInvite.mutate({ id: agency.id, data: { email: inviteEmail, expiresInDays: 14 } })}
              >
                <Link2 className="mr-2 h-4 w-4" />
                {agency.pendingInvitation ? "Regenerate link" : "Generate link"}
              </Button>
            </div>
          </div>
          {agency.pendingInvitation && (
            <Button
              variant="ghost"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={revokeInvite.isPending}
              onClick={() => revokeInvite.mutate({ id: agency.pendingInvitation!.id })}
            >
              <X className="mr-2 h-4 w-4" /> Revoke
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {agency.pendingInvitation ? "An active link exists for this agency." : "No active signup link"}
          </span>
          <Button
            size="sm"
            variant={agency.status === "ACTIVE" ? "outline" : "default"}
            disabled={update.isPending}
            onClick={() => update.mutate({ id: agency.id, data: { status: agency.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" } })}
          >
            {agency.status === "ACTIVE" ? "Suspend agency" : "Reactivate agency"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SharedReviewImportQueue({
  attempts,
  isLoading,
  checkingId,
  onCheck,
}: {
  attempts: AdminSharedReviewImport[];
  isLoading: boolean;
  checkingId?: string;
  onCheck: (id: string) => void;
}) {
  if (isLoading) {
    return <div className="space-y-3"><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div>;
  }
  if (attempts.length === 0) {
    return (
      <Card>
        <CardContent className="py-16 text-center text-sm text-muted-foreground">
          No old review-import reservations are holding shared capacity.
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {attempts.map((attempt) => (
        <Card key={attempt.id} className="border-border shadow-sm">
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{attempt.businessName}</p>
              <p className="text-sm text-muted-foreground">{attempt.organizationName}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                Attempted {formatDate(attempt.attemptedAt)} · held for {formatElapsed(attempt.ageMs)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Badge variant="outline">
                {attempt.providerAttemptStatus === "IN_FLIGHT"
                  ? "Outcome unclear"
                  : `Provider ${attempt.providerAttemptStatus.toLowerCase()} confirmed`}
              </Badge>
              <Badge variant="outline">{attempt.amount.toLocaleString()} reviews held</Badge>
              <Button
                size="sm"
                variant="outline"
                disabled={Boolean(checkingId)}
                onClick={() => onCheck(attempt.id)}
              >
                {checkingId === attempt.id
                  ? <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  : <RefreshCw className="mr-2 h-4 w-4" />}
                {attempt.providerAttemptStatus === "IN_FLIGHT"
                  ? "Check bundle.social"
                  : "Settle confirmed result"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ProductAnalyticsSection({
  data,
  isLoading,
  isError,
  isFetching,
  selectedBusinessId,
  onBusinessChange,
  onRetry,
}: {
  data: AdminProductAnalytics | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  selectedBusinessId: string;
  onBusinessChange: (businessId: string) => void;
  onRetry: () => void;
}) {
  const metrics = data?.summary
    ? [
        ["Estimated QR scans", data.summary.estimatedQrScans],
        ["Google click-throughs", data.summary.googleClickThroughs],
        ["Reviews generated", data.summary.reviewsGenerated],
        ["Calls", data.summary.calls],
        ["Contacts saved", data.summary.contactsSaved],
        ["Private feedback", data.summary.privateFeedback],
      ] as const
    : [];

  return (
    <section className="space-y-4" aria-labelledby="admin-product-analytics-title" data-testid="admin-product-analytics">
      <Card className="border-border shadow-sm">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle id="admin-product-analytics-title">Product business analytics</CardTitle>
            <CardDescription className="mt-1">Counts for the last 30 days, shown separately for each product business.</CardDescription>
          </div>
          {data?.businesses.length ? (
            <Select value={selectedBusinessId} onValueChange={onBusinessChange}>
              <SelectTrigger className="w-full sm:max-w-xs" aria-label="Select product business" data-testid="select-analytics-business">
                <SelectValue placeholder="Select a business" />
              </SelectTrigger>
              <SelectContent>
                {data.businesses.map((business) => (
                  <SelectItem key={business.id} value={business.id}>{business.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </CardHeader>
      </Card>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="admin-product-analytics-loading">
          {Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-24 w-full" />)}
        </div>
      ) : isError ? (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-destructive" role="alert">Product analytics could not be loaded.</p>
            <Button type="button" size="sm" variant="outline" onClick={onRetry} disabled={isFetching} data-testid="button-retry-product-analytics">
              {isFetching && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : data?.summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="admin-product-analytics-metrics">
            {metrics.map(([label, value]) => (
              <Card key={label} className="border-border shadow-sm">
                <CardContent className="p-5">
                  <p className="text-sm font-medium text-muted-foreground">{label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-foreground">{value.toLocaleString()}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card className="border-border shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Recent private feedback</CardTitle>
              <CardDescription>Latest submissions for this business, newest first.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.recentFeedback.length ? data.recentFeedback.map((feedback) => (
                <article key={feedback.id} className="rounded-xl border border-border bg-card p-4" data-testid="admin-private-feedback-item">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{feedback.rating}-star feedback</Badge>
                      <Badge variant={feedback.status === "NEW" ? "default" : "secondary"}>
                        {feedback.status === "NEW" ? "New" : feedback.status === "VIEWED" ? "Viewed" : "Resolved"}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{feedback.campaignName}</span>
                    </div>
                    <time className="text-xs text-muted-foreground" dateTime={feedback.createdAt}>
                      {new Date(feedback.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                    </time>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-foreground">{feedback.message}</p>
                </article>
              )) : (
                <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  No private feedback has been submitted for this business yet.
                </p>
              )}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card className="border-border shadow-sm">
          <CardContent className="py-10 text-center">
            <p className="font-medium text-foreground">No product businesses yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Businesses created through product orders will appear here with their analytics and private feedback.</p>
          </CardContent>
        </Card>
      )}
    </section>
  );
}

export default function AdminPortal() {
  const { isLoaded, isSignedIn } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"agencies" | "businesses" | "analytics" | "deactivation" | "sharedImports" | "flashSale">("agencies");
  const [analyticsBusinessId, setAnalyticsBusinessId] = useState<string | undefined>();
  const [createOpen, setCreateOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmation, setResetConfirmation] = useState("");
  const [latestInvite, setLatestInvite] = useState<{
    path: string;
    delivery: { sent: boolean; error?: string | null };
  } | null>(null);
  const [newAgency, setNewAgency] = useState({
    name: "",
    email: "",
    plan: "STARTER" as OrganizationPlan,
    subscriptionStatus: "TRIALING" as SubscriptionStatus,
    aiQuota: "50",
    businessesLimit: "1",
    cafeRestaurantsLimit: "0",
  });

  const { data: session, isLoading: sessionLoading } = useGetCurrentUser({
    query: { enabled: !!isSignedIn, queryKey: getGetCurrentUserQueryKey() },
  });
  const isSuperAdmin = session?.user.role === "SUPER_ADMIN";
  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useGetAdminPortal({
    query: { enabled: !!isSignedIn && isSuperAdmin, queryKey: getGetAdminPortalQueryKey() },
  });
  const analyticsParams = analyticsBusinessId
    ? { businessId: analyticsBusinessId }
    : undefined;
  const {
    data: productAnalytics,
    isLoading: productAnalyticsLoading,
    isError: productAnalyticsError,
    isFetching: productAnalyticsFetching,
    refetch: refetchProductAnalytics,
  } = useGetAdminProductAnalytics(analyticsParams, {
    query: {
      enabled: !!isSignedIn && isSuperAdmin && view === "analytics",
      queryKey: getGetAdminProductAnalyticsQueryKey(analyticsParams),
    },
  });
  const { data: deactivationData, isLoading: deactivationLoading, refetch: refetchDeactivation } =
    useListAdminDeactivationRequests({
      query: {
        enabled: !!isSignedIn && isSuperAdmin,
        queryKey: getListAdminDeactivationRequestsQueryKey(),
      },
    });
  const {
    data: sharedImportsData,
    isLoading: sharedImportsLoading,
  } = useListAdminSharedReviewImports({
    query: {
      enabled: !!isSignedIn && isSuperAdmin,
      queryKey: getListAdminSharedReviewImportsQueryKey(),
    },
  });
  const checkSharedImport = useCheckAdminSharedReviewImport({
    mutation: {
      onSuccess: (result) => {
        void queryClient.invalidateQueries({
          queryKey: getListAdminSharedReviewImportsQueryKey(),
        });
        toast({
          title:
            result.outcome === "RECONCILED"
              ? result.providerStatus === "REJECTED"
                ? "Provider rejection confirmed"
                : "Provider acceptance confirmed"
              : result.outcome === "AMBIGUOUS"
                ? "Capacity remains reserved"
                : "Attempt status changed",
          description: result.message,
        });
      },
      onError: () =>
        toast({
          title: "Provider check unavailable",
          description:
            "Capacity remains reserved. Try the provider check again later.",
          variant: "destructive",
        }),
    },
  });
  const createAgency = useCreateAdminAgency({
    mutation: {
      onSuccess: (result) => {
        void queryClient.invalidateQueries({ queryKey: getGetAdminPortalQueryKey() });
        setLatestInvite({
          path: result.invitation.signupPath,
          delivery: result.invitation.delivery,
        });
        setCreateOpen(false);
        setNewAgency({ name: "", email: "", plan: "STARTER", subscriptionStatus: "TRIALING", aiQuota: "50", businessesLimit: "1", cafeRestaurantsLimit: "0" });
        toast(
          result.invitation.delivery.sent
            ? {
                title: "Agency created and invitation accepted by Clerk",
                description: "Email delivery is handled by Clerk and is not confirmed here. The signup link is available below.",
              }
            : {
                title: "Agency created, but email failed",
                description:
                  result.invitation.delivery.error ??
                  "Copy the signup link below and send it to the agency owner manually.",
                variant: "destructive",
              },
        );
      },
      onError: (error) =>
        toast({
          title: "Couldn't create agency",
          description: error instanceof Error ? error.message : "Please check the details and try again.",
          variant: "destructive",
        }),
    },
  });
  const resetPlatformData = useResetAdminPlatformData({
    mutation: {
      onSuccess: (result) => {
        void queryClient.invalidateQueries({
          queryKey: getGetAdminPortalQueryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: getListAdminDeactivationRequestsQueryKey(),
        });
        setResetOpen(false);
        setResetConfirmation("");
        toast({
          title: "Agency data reset",
          description: `Deleted ${result.deletedOrganizations} agencies, ${result.deletedOwners} owners, and ${result.deletedBusinesses} businesses. Super Admin accounts were preserved.`,
        });
      },
      onError: (error) =>
        toast({
          title: "Reset failed",
          description:
            error instanceof Error
              ? error.message
              : "No data was deleted. Please try again.",
          variant: "destructive",
        }),
    },
  });

  const filteredAgencies = useMemo(
    () =>
      (data?.agencies ?? []).filter((agency) =>
        `${agency.name} ${agency.slug} ${agency.owner?.email ?? ""}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [data?.agencies, search],
  );
  const filteredBusinesses = useMemo(
    () =>
      (data?.businesses ?? []).filter((business) =>
        `${business.name} ${business.organizationName} ${business.category}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [data?.businesses, search],
  );
  const filteredSharedImports = useMemo(
    () =>
      (sharedImportsData?.attempts ?? []).filter((attempt) =>
        `${attempt.businessName} ${attempt.organizationName}`
          .toLowerCase()
          .includes(search.toLowerCase()),
      ),
    [sharedImportsData?.attempts, search],
  );
  const newAiQuotaValue = Number(newAgency.aiQuota);
  const newBusinessesLimitValue = Number(newAgency.businessesLimit);
  const newCafeRestaurantsLimitValue = Number(newAgency.cafeRestaurantsLimit);
  const newAgencyLimitsInvalid =
    newAgency.aiQuota.trim() === "" ||
    !Number.isInteger(newAiQuotaValue) ||
    newAiQuotaValue < 0 ||
    newAiQuotaValue > MAX_AI_QUOTA ||
    newAgency.businessesLimit.trim() === "" ||
    !Number.isInteger(newBusinessesLimitValue) ||
    newBusinessesLimitValue < 1 ||
    newBusinessesLimitValue > MAX_BUSINESSES_LIMIT ||
    newAgency.cafeRestaurantsLimit.trim() === "" ||
    !Number.isInteger(newCafeRestaurantsLimitValue) ||
    newCafeRestaurantsLimitValue < 0 ||
    newCafeRestaurantsLimitValue > MAX_CAFE_RESTAURANTS_LIMIT;
  const metrics: Array<[string, number, LucideIcon]> = [
    ["Agencies", data?.overview.totalOrganizations ?? 0, Building2],
    ["Owners", data?.overview.totalOwners ?? 0, Users],
    ["Businesses", data?.overview.totalBusinesses ?? 0, Building2],
    ["Pending links", data?.overview.pendingInvitations ?? 0, Link2],
    ["Suspended", data?.overview.totalSuspendedOrganizations ?? 0, ShieldCheck],
    ["Deactivation requests", deactivationData?.pendingCount ?? 0, ClipboardCheck],
  ];

  if (!isLoaded || sessionLoading) {
    return <div className="flex min-h-screen items-center justify-center bg-background"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  if (!isSuperAdmin) return <Redirect to="/businesses" />;

  if (isError) {
    return (
      <AppLayout title="Master Admin">
        <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center p-4 md:p-8">
          <div
            className="w-full rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center"
            role="alert"
            data-testid="status-admin-overview-error"
          >
            <TriangleAlert className="mx-auto h-8 w-8 text-destructive" aria-hidden="true" />
            <h2 className="mt-4 text-lg font-semibold text-foreground">Admin dashboard could not be loaded</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              We couldn&apos;t load the platform overview. Please try again.
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-5 gap-2"
              onClick={() => void refetch()}
              disabled={isFetching}
              data-testid="button-retry-admin-overview"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
              {isFetching ? "Retrying…" : "Try again"}
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout title="Master Admin">
      <div className="mx-auto max-w-7xl space-y-8 p-4 md:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
              <ShieldCheck className="h-4 w-4" /> Platform control
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-foreground">Master admin</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground md:text-base">
              Manage agencies, access links, and every business on your platform.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" data-testid="link-managed-businesses">
              <Link href="/admin/businesses"><Building2 className="mr-2 h-4 w-4" /> Managed businesses</Link>
            </Button>
            <Button onClick={() => setCreateOpen(true)}><Plus className="mr-2 h-4 w-4" /> Onboard agency</Button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {metrics.map(([label, value, Icon]) => (
            <Card key={String(label)} className="border-border shadow-sm">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{label}</span><Icon className="h-4 w-4" /></div>
                <p className="mt-2 text-3xl font-bold text-foreground">{isLoading ? "—" : value}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex flex-wrap rounded-lg border border-border bg-card p-1">
            <Button size="sm" variant={view === "agencies" ? "secondary" : "ghost"} onClick={() => setView("agencies")}>Agencies</Button>
             <Button size="sm" variant={view === "businesses" ? "secondary" : "ghost"} onClick={() => setView("businesses")}>
               All businesses
               {(data?.usageTierAlerts.length ?? 0) > 0 && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-700 dark:text-amber-300">{data?.usageTierAlerts.length}</span>}
             </Button>
             <Button size="sm" variant={view === "analytics" ? "secondary" : "ghost"} onClick={() => setView("analytics")}>
               Analytics
             </Button>
             <Button size="sm" variant={view === "deactivation" ? "secondary" : "ghost"} onClick={() => setView("deactivation")}>
               Review requests
               {(deactivationData?.pendingCount ?? 0) > 0 && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-700 dark:text-amber-300">{deactivationData?.pendingCount}</span>}
             </Button>
             <Button size="sm" variant={view === "sharedImports" ? "secondary" : "ghost"} onClick={() => setView("sharedImports")}>
               Shared capacity
               {(sharedImportsData?.attempts.length ?? 0) > 0 && <span className="ml-1.5 rounded-full bg-amber-500/15 px-1.5 text-xs text-amber-700 dark:text-amber-300">{sharedImportsData?.attempts.length}</span>}
             </Button>
             <Button size="sm" variant={view === "flashSale" ? "secondary" : "ghost"} onClick={() => setView("flashSale")}>
               Flash sale
             </Button>
          </div>
          {view !== "deactivation" && view !== "analytics" && view !== "flashSale" && <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={view === "agencies" ? "Search agencies or owners…" : "Search businesses or agencies…"} />
          </div>}
        </div>

        {isLoading ? (
          <div className="space-y-4"><Skeleton className="h-64 w-full" /><Skeleton className="h-64 w-full" /></div>
        ) : view === "agencies" ? (
          filteredAgencies.length === 0 ? (
            <Card><CardContent className="py-16 text-center text-sm text-muted-foreground">No agencies match your search.</CardContent></Card>
          ) : (
            <div className="space-y-4">
              {filteredAgencies.map((agency) => (
                <AgencyCard
                  key={agency.id}
                  agency={agency}
                  onLinkCreated={(path, delivery) =>
                    setLatestInvite({ path, delivery })
                  }
                />
              ))}
            </div>
          )
        ) : view === "businesses" ? (
          <div className="space-y-5">
            <UsageTierAlerts alerts={data?.usageTierAlerts ?? []} />
            {filteredBusinesses.length === 0 ? (
              <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">No businesses match your search.</CardContent></Card>
            ) : (
              filteredBusinesses.map((business) => <BusinessUsageCard key={business.id} business={business} />)
            )}
          </div>
        ) : view === "analytics" ? (
          <ProductAnalyticsSection
            data={productAnalytics}
            isLoading={productAnalyticsLoading}
            isError={productAnalyticsError}
            isFetching={productAnalyticsFetching}
            selectedBusinessId={analyticsBusinessId ?? productAnalytics?.selectedBusinessId ?? ""}
            onBusinessChange={(businessId) => setAnalyticsBusinessId(businessId)}
            onRetry={() => void refetchProductAnalytics()}
          />
        ) : view === "sharedImports" ? (
          <div className="space-y-4">
            <Card className="border-amber-300/70 bg-amber-50/70 shadow-sm dark:border-amber-900/50 dark:bg-amber-950/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <TriangleAlert className="h-4 w-4 text-amber-600" />
                  Why shared capacity is held
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-0 text-sm text-muted-foreground">
                Review-import allowance is shared across all businesses, so an unclear request stays reserved until one provider job matches the team, amount, and start time. If a provider result was already recorded, the action applies it: accepted requests are counted as used and explicit rejections release capacity. Missing or duplicate job records are not proof of rejection, so that capacity stays held.
              </CardContent>
            </Card>
            <SharedReviewImportQueue
              attempts={filteredSharedImports}
              isLoading={sharedImportsLoading}
              checkingId={checkSharedImport.isPending ? checkSharedImport.variables?.id : undefined}
              onCheck={(id) => checkSharedImport.mutate({ id })}
            />
          </div>
        ) : view === "flashSale" ? (
          <AdminProductOfferSettings />
        ) : (
          <DeactivationQueue
            requests={deactivationData?.requests ?? []}
            isLoading={deactivationLoading}
            onReviewed={() => void refetchDeactivation()}
          />
        )}

        <Card className="border-destructive/40 bg-destructive/5 shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <TriangleAlert className="h-5 w-5" />
              Danger zone
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium text-foreground">
                Reset all agency data
              </p>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Permanently delete every agency, owner, business, invitation,
                review, campaign, and related tenant record. Super Admin
                accounts are preserved.
              </p>
            </div>
            <Button
              variant="destructive"
              disabled={
                resetPlatformData.isPending ||
                (data?.overview.totalOrganizations ?? 0) === 0
              }
              onClick={() => setResetOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Reset agency data
            </Button>
          </CardContent>
        </Card>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Onboard an agency</DialogTitle>
            <DialogDescription>Create the agency workspace and generate its first secure signup link.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <label className="block space-y-1.5 text-sm"><span className="font-medium">Agency name</span><Input value={newAgency.name} onChange={(event) => setNewAgency({ ...newAgency, name: event.target.value })} placeholder="Northstar Digital" /></label>
            <label className="block space-y-1.5 text-sm"><span className="font-medium">Owner email</span><Input type="email" value={newAgency.email} onChange={(event) => setNewAgency({ ...newAgency, email: event.target.value })} placeholder="owner@agency.com" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm"><span className="font-medium">Plan</span><Select value={newAgency.plan} onValueChange={(value) => setNewAgency({ ...newAgency, plan: value as OrganizationPlan })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{plans.map((plan) => <SelectItem key={plan} value={plan}>{plan}</SelectItem>)}</SelectContent></Select></label>
              <label className="space-y-1.5 text-sm"><span className="font-medium">Subscription</span><Select value={newAgency.subscriptionStatus} onValueChange={(value) => setNewAgency({ ...newAgency, subscriptionStatus: value as SubscriptionStatus })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{subscriptionStatuses.map((status) => <SelectItem key={status} value={status}>{status.replace("_", " ")}</SelectItem>)}</SelectContent></Select></label>
               <label className="space-y-1.5 text-sm"><span className="font-medium">AI generations</span><Input type="number" min={0} max={MAX_AI_QUOTA} value={newAgency.aiQuota} onChange={(event) => setNewAgency({ ...newAgency, aiQuota: event.target.value })} /><span className="block text-xs text-muted-foreground">Maximum {MAX_AI_QUOTA.toLocaleString()}</span></label>
               <label className="space-y-1.5 text-sm"><span className="font-medium">Business limit</span><Input type="number" min={1} max={MAX_BUSINESSES_LIMIT} value={newAgency.businessesLimit} onChange={(event) => setNewAgency({ ...newAgency, businessesLimit: event.target.value })} /><span className="block text-xs text-muted-foreground">Maximum {MAX_BUSINESSES_LIMIT.toLocaleString()}</span>{newAgency.businessesLimit.trim() !== "" && newBusinessesLimitValue > MAX_BUSINESSES_LIMIT && <span className="block text-xs text-destructive">Business limit cannot exceed {MAX_BUSINESSES_LIMIT.toLocaleString()}.</span>}</label>
                <label className="space-y-1.5 text-sm"><span className="font-medium">Cafe/restaurant allowance</span><Input type="number" min={0} max={MAX_CAFE_RESTAURANTS_LIMIT} value={newAgency.cafeRestaurantsLimit} onChange={(event) => setNewAgency({ ...newAgency, cafeRestaurantsLimit: event.target.value })} /><span className="block text-xs text-muted-foreground">Starts at 0; assign Cafe slots separately.</span>{newAgency.cafeRestaurantsLimit.trim() !== "" && newCafeRestaurantsLimitValue > MAX_CAFE_RESTAURANTS_LIMIT && <span className="block text-xs text-destructive">Cafe allowance cannot exceed {MAX_CAFE_RESTAURANTS_LIMIT.toLocaleString()}.</span>}</label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button disabled={!newAgency.name.trim() || !newAgency.email.trim() || newAgencyLimitsInvalid || createAgency.isPending} onClick={() => createAgency.mutate({ data: { name: newAgency.name.trim(), email: newAgency.email.trim(), plan: newAgency.plan, subscriptionStatus: newAgency.subscriptionStatus, aiQuota: newAiQuotaValue, businessesLimit: newBusinessesLimitValue, cafeRestaurantsLimit: newCafeRestaurantsLimitValue, expiresInDays: 14 } })}>
              {createAgency.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Create agency
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!latestInvite}
        onOpenChange={(open) => !open && setLatestInvite(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {latestInvite?.delivery.sent
                ? "Invitation request accepted by Clerk"
                : "Signup link ready"}
            </DialogTitle>
            <DialogDescription>
              This link expires in 14 days and can be used once by the invited
              owner.
            </DialogDescription>
          </DialogHeader>
          {!latestInvite?.delivery.sent && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              The invitation was created, but the email was not sent. Copy this
              link and send it manually.
              {latestInvite?.delivery.error && (
                <div className="mt-1 text-xs">{latestInvite.delivery.error}</div>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <Input
              readOnly
              value={latestInvite ? signupUrl(latestInvite.path) : ""}
            />
            <Button
              onClick={() => {
                if (latestInvite) {
                  void navigator.clipboard.writeText(signupUrl(latestInvite.path));
                  toast({ title: "Link copied" });
                }
              }}
            >
              <Copy className="mr-2 h-4 w-4" /> Copy
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setLatestInvite(null)}>
              <Check className="mr-2 h-4 w-4" /> Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={resetOpen}
        onOpenChange={(open) => {
          if (!resetPlatformData.isPending) {
            setResetOpen(open);
            if (!open) setResetConfirmation("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <TriangleAlert className="h-5 w-5" />
              Permanently reset agency data?
            </DialogTitle>
            <DialogDescription>
              This cannot be undone. It deletes all agencies and everything
              their owners created. Your Super Admin account will remain.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-foreground">
              Type <strong>{RESET_CONFIRMATION}</strong> to continue.
            </p>
            <Input
              autoComplete="off"
              value={resetConfirmation}
              onChange={(event) => setResetConfirmation(event.target.value)}
              placeholder={RESET_CONFIRMATION}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={resetPlatformData.isPending}
              onClick={() => setResetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={
                resetConfirmation !== RESET_CONFIRMATION ||
                resetPlatformData.isPending
              }
              onClick={() =>
                resetPlatformData.mutate({
                  data: { confirmation: RESET_CONFIRMATION },
                })
              }
            >
              {resetPlatformData.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              Delete all agency data
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}