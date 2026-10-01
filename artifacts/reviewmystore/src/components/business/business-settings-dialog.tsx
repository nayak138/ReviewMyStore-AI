import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  getListBusinessesQueryKey,
  useUpdateBusiness,
  type Business,
  type BusinessRenewalReminderDays,
  type BusinessSubscriptionPeriod,
  type BusinessSubscriptionPlan,
  type BusinessSubscriptionStatus,
} from "@workspace/api-client-react";
import { CalendarDays, Loader2, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BusinessTeamsCard } from "@/components/teams/business-teams-card";
import { useToast } from "@/hooks/use-toast";

const subscriptionPeriods: BusinessSubscriptionPeriod[] = ["MONTHLY", "YEARLY"];
const subscriptionPlans: BusinessSubscriptionPlan[] = ["BASIC", "PRO", "ADVANCED"];
const renewalReminderDaysOptions: BusinessRenewalReminderDays[] = [
  7, 14, 30, 60,
];
const defaultRenewalReminderDays: BusinessRenewalReminderDays = 30;

export const subscriptionStatusLabels: Record<BusinessSubscriptionStatus, string> = {
  ACTIVE: "Active",
  EXPIRING_SOON: "Expiring Soon",
  EXPIRED: "Expired",
};

export function subscriptionStatusClass(status: BusinessSubscriptionStatus) {
  if (status === "ACTIVE") {
    return "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
  if (status === "EXPIRING_SOON") {
    return "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  }
  return "border-destructive/30 bg-destructive/10 text-destructive";
}

function createdDateLabel(value: string) {
  const createdAt = new Date(value);
  return Number.isNaN(createdAt.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(createdAt);
}

function moneyInputValue(priceCents: number | null) {
  return priceCents === null ? "" : (priceCents / 100).toFixed(2);
}

export function BusinessSettingsDialog({
  business,
  open,
  onOpenChange,
}: {
  business: Business | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [period, setPeriod] = useState<BusinessSubscriptionPeriod>("MONTHLY");
  const [plan, setPlan] = useState<BusinessSubscriptionPlan>("BASIC");
  const [renewalDate, setRenewalDate] = useState("");
  const [renewalReminderDays, setRenewalReminderDays] =
    useState<BusinessRenewalReminderDays>(defaultRenewalReminderDays);
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [agencyNotes, setAgencyNotes] = useState("");

  useEffect(() => {
    if (!business || !open) return;
    setPeriod(business.subscriptionPeriod);
    setPlan(business.subscriptionPlan);
    setRenewalDate(business.renewalDate ?? "");
    setRenewalReminderDays(
      business.renewalReminderDays ?? defaultRenewalReminderDays,
    );
    setPrice(moneyInputValue(business.subscriptionPriceCents));
    setCurrency(business.subscriptionCurrency);
    setAgencyNotes(business.agencyNotes ?? "");
  }, [
    business,
    open,
  ]);

  const updateBusiness = useUpdateBusiness({
    mutation: {
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: getListBusinessesQueryKey({ includeArchived: true }),
        });
        toast({
          title: "Business settings saved",
          description: `${business?.name ?? "Business"} subscription settings were updated.`,
        });
        onOpenChange(false);
      },
      onError: (error) => {
        toast({
          title: "Couldn't save business settings",
          description: error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        });
      },
    },
  });

  const priceAmount = price.trim() === "" ? null : Number(price);
  const priceInvalid =
    priceAmount !== null &&
    (!Number.isFinite(priceAmount) ||
      priceAmount < 0 ||
      priceAmount * 100 > 2_147_483_647);
  const normalizedCurrency = currency.trim().toUpperCase();
  const currencyInvalid = !/^[A-Z]{3}$/.test(normalizedCurrency);

  const saveSettings = () => {
    if (!business || priceInvalid || currencyInvalid) return;
    updateBusiness.mutate({
      id: business.id,
      data: {
        subscriptionPeriod: period,
        subscriptionPlan: plan,
        subscriptionPriceCents:
          priceAmount === null ? null : Math.round(priceAmount * 100),
        subscriptionCurrency: normalizedCurrency,
        renewalDate: renewalDate || null,
        renewalReminderDays,
        agencyNotes: agencyNotes.trim() || null,
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] w-[calc(100vw-2rem)] max-w-6xl flex-col gap-4 overflow-hidden p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-primary" aria-hidden="true" />
            Settings{business ? ` for ${business.name}` : ""}
          </DialogTitle>
          <DialogDescription>
            Manage subscription settings, agency notes, and team access.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-hidden pr-1">
          {business && (
          <div className="space-y-5">
            <Card className="border-border shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-base">Business subscription</CardTitle>
                <CardDescription>
                  Manage plan, renewal date, and reference price.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3.5 py-3">
                  <div>
                    <p className="text-xs font-medium text-muted-foreground">Date created</p>
                    <time
                      className="mt-1 flex items-center gap-2 text-sm font-medium text-foreground"
                      dateTime={business.createdAt}
                      data-testid="business-created-date"
                    >
                      <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      {createdDateLabel(business.createdAt)}
                    </time>
                  </div>
                  <Badge
                    variant="outline"
                    className={subscriptionStatusClass(business.subscriptionStatus)}
                  >
                    {subscriptionStatusLabels[business.subscriptionStatus]}
                  </Badge>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Subscription period</span>
                    <Select
                      value={period}
                      onValueChange={(value) => setPeriod(value as BusinessSubscriptionPeriod)}
                    >
                      <SelectTrigger aria-label="Subscription period">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {subscriptionPeriods.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option === "MONTHLY" ? "Monthly" : "Yearly"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>

                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Plan</span>
                    <Select
                      value={plan}
                      onValueChange={(value) => setPlan(value as BusinessSubscriptionPlan)}
                    >
                      <SelectTrigger aria-label="Subscription plan">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {subscriptionPlans.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option.charAt(0) + option.slice(1).toLowerCase()}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>

                  <label className="space-y-1.5 text-sm sm:col-span-2">
                    <span className="font-medium">Renewal date</span>
                    <Input
                      type="date"
                      value={renewalDate}
                      onChange={(event) => setRenewalDate(event.target.value)}
                      aria-label="Subscription renewal date"
                      data-testid="input-business-renewal-date"
                    />
                    <span className="block text-xs text-muted-foreground">
                      Used to calculate subscription status.
                    </span>
                  </label>

                  <label className="space-y-1.5 text-sm sm:col-span-2">
                    <span className="font-medium">Renewal reminder</span>
                    <Select
                      value={String(renewalReminderDays)}
                      onValueChange={(value) => {
                        const selectedDays = renewalReminderDaysOptions.find(
                          (days) => String(days) === value,
                        );
                        if (selectedDays !== undefined) {
                          setRenewalReminderDays(selectedDays);
                        }
                      }}
                    >
                      <SelectTrigger aria-label="Renewal reminder">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {renewalReminderDaysOptions.map((days) => (
                          <SelectItem key={days} value={String(days)}>
                            {days} days before{days === defaultRenewalReminderDays ? " (default)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <span className="block text-xs text-muted-foreground">
                      One reminder email is sent in this window.
                    </span>
                  </label>
                </div>

                <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-[minmax(0,1fr)_110px]">
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Custom price</span>
                    <Input
                      type="number"
                      min={0}
                      max={21_474_836.47}
                      step="0.01"
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                      placeholder="Leave blank if not set"
                      aria-label="Custom subscription price"
                      aria-invalid={priceInvalid}
                      data-testid="input-business-subscription-price"
                    />
                    <span className="block text-xs text-muted-foreground">
                      {priceInvalid
                        ? "Enter a non-negative price within the supported range."
                        : "Optional reference only; no payment is collected."}
                    </span>
                  </label>
                  <label className="space-y-1.5 text-sm">
                    <span className="font-medium">Currency</span>
                    <Input
                      value={currency}
                      maxLength={3}
                      onChange={(event) => setCurrency(event.target.value.toUpperCase())}
                      aria-label="Subscription price currency"
                      placeholder="USD"
                      aria-invalid={currencyInvalid}
                    />
                    {currencyInvalid && (
                      <span className="block text-xs text-destructive">
                        Use a three-letter code.
                      </span>
                    )}
                  </label>
                </div>
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">Agency notes</span>
                  <Textarea
                    value={agencyNotes}
                    onChange={(event) => setAgencyNotes(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    placeholder="Add a special note for this business..."
                    aria-label="Agency notes for this business"
                    data-testid="textarea-business-agency-notes"
                  />
                  <span className="block text-xs text-muted-foreground">
                    Only agency owners can see these notes.
                  </span>
                </label>
              </CardContent>
            </Card>

            <BusinessTeamsCard
              key={business.id}
              businessId={business.id}
              businessName={business.name}
            />
          </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={updateBusiness.isPending}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={saveSettings}
            disabled={!business || updateBusiness.isPending || priceInvalid || currencyInvalid}
            data-testid="button-save-business-settings"
          >
            {updateBusiness.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save settings
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}