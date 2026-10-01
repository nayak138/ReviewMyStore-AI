import { useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import { Redirect, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { 
  Store, 
  Plus, 
  MoreVertical, 
  Pencil, 
  Archive, 
  ArchiveRestore,
  Trash2, 
  MapPin,
  Search,
  Ban,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Star,
  Settings2,
  Filter,
} from "lucide-react";
import { 
  useListBusinesses,
  useCreateBusiness,
  useUpdateBusiness,
  useDeleteBusiness,
  useArchiveBusiness,
  useRestoreBusiness,
  useSetBusinessStatus,
  useGetPlaceDetails,
  getListBusinessesQueryKey,
  getGetPlaceDetailsQueryKey,
  Business,
  type PlaceAutocompleteSuggestion,
  type SupportedLanguage,
  type BusinessSubscriptionStatus,
  type BusinessSubscriptionPeriod,
  type BusinessSubscriptionPlan,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout/app-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BusinessSearch } from "@/components/business-search";
import {
  BusinessSettingsDialog,
  subscriptionStatusClass,
  subscriptionStatusLabels,
} from "@/components/business/business-settings-dialog";
import { placePhotoUrl } from "@/lib/selected-place";
import { LANGUAGES } from "@/lib/languages";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { cn } from "@/lib/utils";
import {
  facebookUrlSchema,
  instagramUrlSchema,
  normalizeBusinessContactFields,
  phoneNumberSchema,
  getMissingBusinessLinks,
  safeHttpsUrl,
  safeSocialUrl,
  websiteUrlSchema,
  whatsappNumberSchema,
} from "@/lib/urlValidation";
import { useTeamAccess } from "@/hooks/use-team-access";

const businessSchema = z.object({
  name: z.string().min(2, "Name is required"),
  category: z.string().min(2, "Category is required"),
  googlePlaceId: z.string().nullable().optional(),
  slug: z.string().min(2, "Slug is required").regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, numbers, and hyphens only"),
  address: z.string().nullable().optional(),
  phone: phoneNumberSchema,
  website: websiteUrlSchema,
  instagramUrl: instagramUrlSchema,
  facebookUrl: facebookUrlSchema,
  whatsappNumber: whatsappNumberSchema,
  latitude: z.number().nullable().optional(),
  longitude: z.number().nullable().optional(),
  googleRating: z.number().nullable().optional(),
  googleReviewCount: z.number().nullable().optional(),
  placeImageUrl: z.string().nullable().optional(),
  defaultLanguage: z.string().optional(),
});

type BusinessFormValues = z.infer<typeof businessSchema>;

const EMPTY_BUSINESS_VALUES: BusinessFormValues = {
  name: "",
  category: "",
  googlePlaceId: "",
  slug: "",
  address: null,
  phone: null,
  website: null,
  instagramUrl: null,
  facebookUrl: null,
  whatsappNumber: null,
  latitude: null,
  longitude: null,
  googleRating: null,
  googleReviewCount: null,
  placeImageUrl: null,
  defaultLanguage: "en",
};

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export default function Businesses() {
  const { isLoaded, isSignedIn } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { isOwner, isTeamMember } = useTeamAccess();
  
  const [searchQuery, setSearchQuery] = useState("");
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<Business | null>(null);
  const [settingsBusiness, setSettingsBusiness] = useState<Business | null>(null);
  const [subscriptionStatusFilter, setSubscriptionStatusFilter] = useState<
    "ALL" | BusinessSubscriptionStatus
  >("ALL");
  const [subscriptionPlanFilter, setSubscriptionPlanFilter] = useState<
    "ALL" | BusinessSubscriptionPlan
  >("ALL");
  const [subscriptionPeriodFilter, setSubscriptionPeriodFilter] = useState<
    "ALL" | BusinessSubscriptionPeriod
  >("ALL");
  const [renewalDateFrom, setRenewalDateFrom] = useState("");
  const [renewalDateTo, setRenewalDateTo] = useState("");
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Create-flow only: "search" = Google Places lookup, "form" = confirm/edit details
  const [createStep, setCreateStep] = useState<"search" | "form">("search");
  const [prefilledFrom, setPrefilledFrom] = useState<{ name: string; rating?: number | null; photoName?: string | null } | null>(null);
  const [pendingPlaceId, setPendingPlaceId] = useState<string | null>(null);
  
  // Confirmation Dialog States
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    actionLabel: string;
    variant: "default" | "destructive";
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    description: "",
    actionLabel: "",
    variant: "default",
    onConfirm: () => {},
  });

  const { data, isLoading, isError, refetch } = useListBusinesses({ includeArchived: true }, {
    query: {
      enabled: isLoaded && !!isSignedIn,
      queryKey: getListBusinessesQueryKey({ includeArchived: true }),
      refetchOnMount: "always",
      refetchInterval: 60 * 60 * 1000,
      retry: 2,
    }
  });

  const createBusiness = useCreateBusiness({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        setIsCreateModalOpen(false);
        toast({ title: "Business created", description: "Your new location has been added." });
      },
      onError: (err) => {
        toast({ title: "Error", description: err.message, variant: "destructive" });
      }
    }
  });

  const updateBusiness = useUpdateBusiness({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        setIsEditModalOpen(false);
        toast({ title: "Business updated", description: "The details have been saved." });
      },
      onError: (err) => {
        toast({ title: "Error", description: err.message, variant: "destructive" });
      }
    }
  });

  const archiveBusiness = useArchiveBusiness({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        toast({ title: "Business archived", description: "It will no longer accept new reviews." });
      }
    }
  });

  const restoreBusiness = useRestoreBusiness({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        toast({ title: "Business restored", description: "It is now active again." });
      }
    }
  });

  const deleteBusiness = useDeleteBusiness({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        toast({ title: "Business deleted", description: "The business has been removed." });
      }
    }
  });

  const setBusinessStatus = useSetBusinessStatus({
    mutation: {
      onSuccess: (data) => {
        queryClient.invalidateQueries({ queryKey: getListBusinessesQueryKey({ includeArchived: true }) });
        toast({ title: "Status updated", description: `Business is now ${data.status.toLowerCase()}.` });
      }
    }
  });

  const form = useForm<BusinessFormValues>({
    resolver: zodResolver(businessSchema),
    defaultValues: EMPTY_BUSINESS_VALUES,
  });

  // Auto-generate the slug from the name while the user hasn't manually edited it.
  const watchName = form.watch("name");
  useEffect(() => {
    if ((isCreateModalOpen || isEditModalOpen) && watchName && !form.formState.touchedFields.slug) {
      form.setValue("slug", slugify(watchName), { shouldValidate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchName]);

  const handleOpenEdit = (business: Business) => {
    setEditingBusiness(business);
    form.reset({
      name: business.name,
      category: business.category,
      googlePlaceId: business.googlePlaceId || "",
      slug: business.slug,
      address: business.address,
      phone: business.phone,
      website: safeHttpsUrl(business.website),
      instagramUrl: safeSocialUrl(business.instagramUrl, "instagram"),
      facebookUrl: safeSocialUrl(business.facebookUrl, "facebook"),
      whatsappNumber: business.whatsappNumber,
      latitude: business.latitude,
      longitude: business.longitude,
      googleRating: business.googleRating,
      googleReviewCount: business.googleReviewCount,
      placeImageUrl: business.placeImageUrl,
      defaultLanguage: business.defaultLanguage || "en",
    });
    setIsEditModalOpen(true);
  };

  const handleOpenCreate = () => {
    form.reset(EMPTY_BUSINESS_VALUES);
    setPrefilledFrom(null);
    setPendingPlaceId(null);
    setCreateStep("search");
    setIsCreateModalOpen(true);
  };

  const applyPlace = (place: {
    placeId: string;
    name: string;
    category?: string | null;
    formattedAddress?: string | null;
    phone?: string | null;
    website?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    rating?: number | null;
    userRatingCount?: number | null;
    photoName?: string | null;
  }) => {
    setPrefilledFrom({ name: place.name, rating: place.rating, photoName: place.photoName });
    form.reset({
      ...EMPTY_BUSINESS_VALUES,
      name: place.name,
      category: place.category || "",
      googlePlaceId: place.placeId,
      slug: slugify(place.name),
      address: place.formattedAddress ?? null,
      phone: place.phone ?? null,
      website: place.website ?? null,
      latitude: place.latitude ?? null,
      longitude: place.longitude ?? null,
      googleRating: place.rating ?? null,
      googleReviewCount: place.userRatingCount ?? null,
      placeImageUrl: place.photoName ? placePhotoUrl(place.photoName, 800) : null,
    });
    setCreateStep("form");
  };

  const handleSuggestionSelect = (suggestion: PlaceAutocompleteSuggestion) => {
    setPendingPlaceId(suggestion.placeId);
  };

  const { data: pendingDetails, isLoading: isLoadingPendingDetails } = useGetPlaceDetails(pendingPlaceId ?? "", {
    query: { enabled: !!pendingPlaceId, queryKey: getGetPlaceDetailsQueryKey(pendingPlaceId ?? "") },
  });

  useEffect(() => {
    if (pendingDetails && pendingPlaceId) {
      applyPlace(pendingDetails);
      setPendingPlaceId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDetails, pendingPlaceId]);

  const handleSearchAgain = () => {
    setPrefilledFrom(null);
    form.reset(EMPTY_BUSINESS_VALUES);
    setCreateStep("search");
  };

  const onSubmit = (values: BusinessFormValues) => {
    if (isCreateModalOpen && !values.googlePlaceId) {
      form.setError("googlePlaceId", {
        type: "validate",
        message: "Select this business from Google Places before saving.",
      });
      return;
    }
    const payload = {
      ...normalizeBusinessContactFields(values),
      defaultLanguage: values.defaultLanguage as SupportedLanguage | undefined,
    };
    if (isEditModalOpen && editingBusiness) {
      updateBusiness.mutate({ id: editingBusiness.id, data: payload });
    } else {
      createBusiness.mutate({ data: payload });
    }
  };

  const handleArchiveClick = (business: Business) => {
    setConfirmDialog({
      isOpen: true,
      title: "Archive Business",
      description: "Are you sure you want to archive this business? It will stop collecting new reviews.",
      actionLabel: "Archive",
      variant: "default",
      onConfirm: () => {
        archiveBusiness.mutate({ id: business.id });
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleDeleteClick = (business: Business) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete Business",
      description: "Are you sure you want to delete this business? This action cannot be undone.",
      actionLabel: "Delete",
      variant: "destructive",
      onConfirm: () => {
        deleteBusiness.mutate({ id: business.id });
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  if (!isLoaded) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background">
        <div className="flex items-center gap-3 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Loading your workspace…
        </div>
      </div>
    );
  }
  if (!isSignedIn) return <Redirect to="/sign-in" />;

  const businesses = data?.businesses || [];
  const activeFilterCount =
    Number(subscriptionPlanFilter !== "ALL") +
    Number(subscriptionStatusFilter !== "ALL") +
    Number(subscriptionPeriodFilter !== "ALL") +
    Number(Boolean(renewalDateFrom || renewalDateTo));
  const hasInvalidRenewalDateRange =
    Boolean(renewalDateFrom && renewalDateTo && renewalDateFrom > renewalDateTo);
  const clearFilters = () => {
    setSubscriptionPlanFilter("ALL");
    setSubscriptionStatusFilter("ALL");
    setSubscriptionPeriodFilter("ALL");
    setRenewalDateFrom("");
    setRenewalDateTo("");
  };
  const filteredBusinesses = businesses.filter((business) => {
    const matchesSearch =
      business.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      business.category.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSubscriptionStatus =
      subscriptionStatusFilter === "ALL" ||
      business.subscriptionStatus === subscriptionStatusFilter;
    const matchesSubscriptionPlan =
      subscriptionPlanFilter === "ALL" ||
      business.subscriptionPlan === subscriptionPlanFilter;
    const matchesSubscriptionPeriod =
      subscriptionPeriodFilter === "ALL" ||
      business.subscriptionPeriod === subscriptionPeriodFilter;
    const matchesRenewalDate =
      (!renewalDateFrom && !renewalDateTo) ||
      (!!business.renewalDate &&
        (!renewalDateFrom || business.renewalDate >= renewalDateFrom) &&
        (!renewalDateTo || business.renewalDate <= renewalDateTo));
    return (
      matchesSearch &&
      matchesSubscriptionStatus &&
      matchesSubscriptionPlan &&
      matchesSubscriptionPeriod &&
      matchesRenewalDate &&
      !hasInvalidRenewalDateRange
    );
  });

  const activeCount = businesses.filter(b => !b.archivedAt && b.status === "ACTIVE").length;
  const businessesNeedingContactLinks = isOwner
    ? businesses
        .map((business) => ({
          business,
          missingLinks: getMissingBusinessLinks(business),
        }))
        .filter(({ missingLinks }) => missingLinks.length > 0)
    : [];

  return (
    <AppLayout title="Businesses">
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8">

        {/* Header Actions */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? "Loading your businesses…"
                : businesses.length === 0
                  ? isTeamMember
                    ? "No businesses are currently assigned to your account. Contact the business owner if you think this is a mistake."
                    : "Add your first business to start collecting reviews."
                  : `${businesses.length} business${businesses.length === 1 ? "" : "es"} · ${activeCount} active`}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 w-full md:w-auto">
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search businesses..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 bg-card shadow-sm"
                  data-testid="input-search-businesses"
                />
              </div>
              <Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 gap-2"
                    aria-label={activeFilterCount ? `Business filters, ${activeFilterCount} active` : "Business filters"}
                    data-testid="button-business-filters"
                  >
                    <Filter className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs text-primary-foreground">
                        {activeFilterCount}
                      </span>
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-80 max-w-[calc(100vw-2rem)] space-y-4"
                  data-testid="popover-business-filters"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Filter businesses</h3>
                      <p className="text-xs text-muted-foreground">
                        Narrow results by subscription details.
                      </p>
                    </div>
                    {activeFilterCount > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearFilters}
                        data-testid="button-clear-business-filters"
                      >
                        Clear
                      </Button>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground" htmlFor="business-plan-filter">
                        Plan
                      </label>
                      <Select
                        value={subscriptionPlanFilter}
                        onValueChange={(value) => setSubscriptionPlanFilter(value as "ALL" | BusinessSubscriptionPlan)}
                      >
                        <SelectTrigger id="business-plan-filter" data-testid="select-business-plan">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All plans</SelectItem>
                          <SelectItem value="BASIC">Basic</SelectItem>
                          <SelectItem value="PRO">Pro</SelectItem>
                          <SelectItem value="ADVANCED">Advanced</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground" htmlFor="business-subscription-status-filter">
                        Subscription status
                      </label>
                      <Select
                        value={subscriptionStatusFilter}
                        onValueChange={(value) => setSubscriptionStatusFilter(value as "ALL" | BusinessSubscriptionStatus)}
                      >
                        <SelectTrigger id="business-subscription-status-filter" data-testid="select-business-subscription-status">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">All statuses</SelectItem>
                          <SelectItem value="ACTIVE">{subscriptionStatusLabels.ACTIVE}</SelectItem>
                          <SelectItem value="EXPIRING_SOON">{subscriptionStatusLabels.EXPIRING_SOON}</SelectItem>
                          <SelectItem value="EXPIRED">{subscriptionStatusLabels.EXPIRED}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-muted-foreground" htmlFor="business-billing-period-filter">
                        Billing cycle
                      </label>
                      <Select
                        value={subscriptionPeriodFilter}
                        onValueChange={(value) => setSubscriptionPeriodFilter(value as "ALL" | BusinessSubscriptionPeriod)}
                      >
                        <SelectTrigger id="business-billing-period-filter" data-testid="select-business-billing-period">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ALL">Monthly and yearly</SelectItem>
                          <SelectItem value="MONTHLY">Monthly</SelectItem>
                          <SelectItem value="YEARLY">Yearly</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <fieldset className="space-y-1.5">
                      <legend className="text-xs font-medium text-muted-foreground">
                        Renewal date range
                      </legend>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground" htmlFor="business-renewal-date-from">
                            From
                          </label>
                          <Input
                            id="business-renewal-date-from"
                            type="date"
                            value={renewalDateFrom}
                            onChange={(event) => setRenewalDateFrom(event.target.value)}
                            aria-label="Renewal date from"
                            data-testid="input-renewal-date-from"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground" htmlFor="business-renewal-date-to">
                            To
                          </label>
                          <Input
                            id="business-renewal-date-to"
                            type="date"
                            value={renewalDateTo}
                            min={renewalDateFrom || undefined}
                            onChange={(event) => setRenewalDateTo(event.target.value)}
                            aria-label="Renewal date to"
                            data-testid="input-renewal-date-to"
                          />
                        </div>
                      </div>
                      {hasInvalidRenewalDateRange && (
                        <p className="text-xs text-destructive" role="alert">
                          The end date must be on or after the start date.
                        </p>
                      )}
                    </fieldset>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
            {isOwner && (
              <Button onClick={handleOpenCreate} className="shrink-0 shadow-sm">
                <Plus className="w-4 h-4 mr-2" />
                Add Business
              </Button>
            )}
          </div>
        </div>

        {businessesNeedingContactLinks.length > 0 && (
          <section
            aria-labelledby="missing-business-links-title"
            className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 md:p-5"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <h2
                    id="missing-business-links-title"
                    className="text-sm font-semibold text-foreground"
                  >
                    Review missing business links
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Add current website or social links for these businesses.
                    Older links removed for safety can’t be recovered here.
                  </p>
                </div>
                <ul className="space-y-2">
                  {businessesNeedingContactLinks.map(
                    ({ business, missingLinks }) => (
                      <li
                        key={business.id}
                        className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">
                            {business.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Missing: {missingLinks.join(", ")}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="shrink-0"
                          onClick={() => handleOpenEdit(business)}
                        >
                          Review links for {business.name}
                        </Button>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </div>
          </section>
        )}

        {/* Business List */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-4">
                <div className="flex gap-4 items-start">
                  <Skeleton className="w-12 h-12 rounded-lg" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-5 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              </div>
            ))
          ) : isError ? (
            <div className="col-span-full py-16 flex flex-col items-center justify-center text-center border-2 border-dashed border-destructive/30 rounded-xl">
              <div className="w-16 h-16 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mb-4">
                <AlertCircle className="w-8 h-8" aria-hidden="true" />
              </div>
              <h3 className="text-xl font-semibold text-foreground">Unable to load your businesses</h3>
              <p className="text-muted-foreground mt-2 max-w-md">
                Your sign-in may still be connecting. Try again without refreshing the page.
              </p>
              <Button onClick={() => refetch()} className="mt-6">
                Try again
              </Button>
            </div>
          ) : filteredBusinesses.length === 0 ? (
            <div className="col-span-full py-16 flex flex-col items-center justify-center text-center border-2 border-dashed border-border rounded-xl">
              <div className="w-16 h-16 rounded-full bg-secondary text-muted-foreground flex items-center justify-center mb-4">
                <Store className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-semibold text-foreground">No businesses found</h3>
              <p className="text-muted-foreground mt-2 max-w-md">
                {searchQuery || activeFilterCount > 0
                  ? "Try adjusting your search or filters."
                  : isTeamMember
                    ? "Your business access may have been removed. Contact the business owner for help."
                    : "You haven't added any businesses yet. Add your first business to start collecting reviews."}
              </p>
              {!searchQuery && activeFilterCount === 0 && isOwner && (
                <Button onClick={handleOpenCreate} className="mt-6">
                  <Plus className="w-4 h-4 mr-2" />
                  Add Business
                </Button>
              )}
            </div>
          ) : (
            filteredBusinesses.map((business) => {
              return (
                <div
                  key={business.id}
                  className={cn(
                    "group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm transition-colors duration-200 hover:border-primary/30 hover:bg-card/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                    business.archivedAt ? "border-dashed opacity-70" : "border-border",
                  )}
                  role="link"
                  tabIndex={0}
                  aria-label={`Open ${business.name} workspace`}
                  onClick={() => setLocation(`/campaigns?businessId=${encodeURIComponent(business.id)}`)}
                  onKeyDown={(event) => {
                    // Only the card itself navigates; keys pressed inside the
                    // actions menu must reach the menu, not the card link.
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setLocation(`/campaigns?businessId=${encodeURIComponent(business.id)}`);
                    }
                  }}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground">
                    <Store className="h-5 w-5" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight" title={business.name}>
                        {business.name}
                      </h3>
                      <Badge variant="secondary" className="shrink-0">
                        {business.subscriptionPlan}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={cn("shrink-0", subscriptionStatusClass(business.subscriptionStatus))}
                        aria-label={`Subscription ${subscriptionStatusLabels[business.subscriptionStatus]}`}
                        data-testid={`subscription-status-${business.id}`}
                      >
                        {subscriptionStatusLabels[business.subscriptionStatus]}
                      </Badge>
                    </div>
                  </div>

                  {isOwner && <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Actions for ${business.name}`}
                        onClick={(event) => event.stopPropagation()}
                        className="h-8 w-8 shrink-0 text-muted-foreground"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="w-48"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <DropdownMenuLabel>Actions</DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => handleOpenEdit(business)}>
                        <Pencil className="mr-2 h-4 w-4" /> Edit Details
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSettingsBusiness(business)}>
                        <Settings2 className="mr-2 h-4 w-4" /> Settings
                      </DropdownMenuItem>

                      <DropdownMenuSeparator />

                      {!business.archivedAt && (
                        <DropdownMenuItem
                          onClick={() => setBusinessStatus.mutate({
                            id: business.id,
                            data: { status: business.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" },
                          })}
                        >
                          {business.status === "ACTIVE" ? (
                            <><Ban className="mr-2 h-4 w-4" /> Suspend Location</>
                          ) : (
                            <><CheckCircle2 className="mr-2 h-4 w-4" /> Activate Location</>
                          )}
                        </DropdownMenuItem>
                      )}

                      {business.archivedAt ? (
                        <DropdownMenuItem onClick={() => restoreBusiness.mutate({ id: business.id })}>
                          <ArchiveRestore className="mr-2 h-4 w-4" /> Restore
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onClick={() => handleArchiveClick(business)}>
                          <Archive className="mr-2 h-4 w-4" /> Archive
                        </DropdownMenuItem>
                      )}

                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => handleDeleteClick(business)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" /> Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create/Edit Modal */}
      <Dialog open={isCreateModalOpen || isEditModalOpen} onOpenChange={(open) => {
        if (!open) {
          setIsCreateModalOpen(false);
          setIsEditModalOpen(false);
        }
      }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          {isCreateModalOpen && createStep === "search" ? (
            <>
              <DialogHeader>
                <DialogTitle>Add Business</DialogTitle>
                <DialogDescription>
                  Search Google Places to add one verified business location.
                </DialogDescription>
              </DialogHeader>

              <div className="py-6">
                <BusinessSearch onSelect={handleSuggestionSelect} autoFocus inputClassName="h-12 text-sm" />

                {isLoadingPendingDetails && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground mt-4">
                    <Loader2 className="w-4 h-4 animate-spin" /> Fetching business details...
                  </div>
                )}

              </div>

              <DialogFooter className="pt-4 border-t border-border">
                <Button type="button" variant="outline" onClick={() => setIsCreateModalOpen(false)}>
                  Cancel
                </Button>
              </DialogFooter>
            </>
          ) : (
          <>
          <DialogHeader>
            <div className="flex items-center justify-between gap-4">
              <DialogTitle>{isEditModalOpen ? "Edit Business" : "Confirm Business Details"}</DialogTitle>
              {isCreateModalOpen && (
                <button
                  type="button"
                  onClick={handleSearchAgain}
                  className="text-sm font-medium text-primary hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  <Search className="w-3.5 h-3.5" /> Search again
                </button>
              )}
            </div>
            <DialogDescription>
              {isEditModalOpen ? "Update the details for this business." : "Review the details pulled from Google Places before saving."}
            </DialogDescription>
          </DialogHeader>

          {prefilledFrom && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex items-start gap-3">
              {prefilledFrom.photoName ? (
                <img src={placePhotoUrl(prefilledFrom.photoName, 96)} alt="" className="w-10 h-10 rounded object-cover shrink-0" />
              ) : (
                <MapPin className="w-4 h-4 text-primary mt-0.5 shrink-0" />
              )}
              <p className="text-sm text-foreground">
                Pre-filled from Google for <strong>{prefilledFrom.name}</strong>
                {typeof prefilledFrom.rating === "number" && (
                  <span className="inline-flex items-center gap-1 ml-2 text-muted-foreground">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    {prefilledFrom.rating.toFixed(1)}
                  </span>
                )}
                . Review and adjust anything below.
              </p>
            </div>
          )}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 py-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Business Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Daily Grind Coffee" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Category</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Cafe, Salon, Clinic" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="slug"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>URL Slug</FormLabel>
                      <FormControl>
                        <div className="flex">
                          <div className="bg-secondary border border-border border-r-0 px-3 py-2 rounded-l-md text-sm text-muted-foreground flex items-center shrink-0">
                            /store/
                          </div>
                          <Input className="rounded-l-none" placeholder="e.g. daily-grind" {...field} />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="googlePlaceId"
                  render={({ field }) => (
                    <FormItem>
                          <FormLabel>Google Place ID</FormLabel>
                      <FormControl>
                            <Input
                              placeholder="Selected from Google Places"
                              {...field}
                              value={field.value || ""}
                              readOnly={isCreateModalOpen || isEditModalOpen}
                              className="bg-muted/40"
                            />
                      </FormControl>
                          <FormDescription>This business is linked to one Google Places location.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-4 pt-4 border-t border-border">
                <h4 className="text-sm font-medium">Review preferences</h4>
                <FormField
                  control={form.control}
                  name="defaultLanguage"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Default Review Language</FormLabel>
                      <Select value={field.value || "en"} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="max-w-xs">
                            <SelectValue placeholder="English" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent className="max-h-72">
                          {LANGUAGES.map((lang) => (
                            <SelectItem key={lang.code} value={lang.code}>
                              {lang.nativeName}
                              {lang.nativeName !== lang.englishName ? ` (${lang.englishName})` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>Customers can switch languages, but this is what they'll see first.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="space-y-4 pt-4 border-t border-border">
                <h4 className="text-sm font-medium">Socials</h4>
                <p className="text-xs text-muted-foreground -mt-2">
                  Shown as icon buttons on the public review page and included in the downloadable contact card.
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="phone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Phone</FormLabel>
                        <FormControl>
                          <Input placeholder="+1 555 123 4567" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="website"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Website</FormLabel>
                        <FormControl>
                          <Input placeholder="https://yourbusiness.com" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="instagramUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Instagram</FormLabel>
                        <FormControl>
                          <Input placeholder="https://instagram.com/yourbusiness" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="facebookUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Facebook</FormLabel>
                        <FormControl>
                          <Input placeholder="https://facebook.com/yourbusiness" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="whatsappNumber"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>WhatsApp Number</FormLabel>
                        <FormControl>
                          <Input placeholder="+1 555 123 4567" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormDescription>Enter an international number with its country code, starting with + (for example, +1 555 123 4567).</FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              <DialogFooter className="pt-4 border-t border-border mt-6">
                <Button type="button" variant="outline" onClick={() => {
                  setIsCreateModalOpen(false);
                  setIsEditModalOpen(false);
                }}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createBusiness.isPending || updateBusiness.isPending}>
                  {createBusiness.isPending || updateBusiness.isPending ? "Saving..." : "Save Location"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
          </>
          )}
        </DialogContent>
      </Dialog>

      <BusinessSettingsDialog
        business={settingsBusiness}
        open={settingsBusiness !== null}
        onOpenChange={(open) => {
          if (!open) setSettingsBusiness(null);
        }}
      />

      {/* Confirmation Dialog */}
      <Dialog open={confirmDialog.isOpen} onOpenChange={(open) => setConfirmDialog(prev => ({ ...prev, isOpen: open }))}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className={cn("w-5 h-5", confirmDialog.variant === "destructive" ? "text-destructive" : "text-amber-500")} />
              {confirmDialog.title}
            </DialogTitle>
            <DialogDescription className="pt-2">
              {confirmDialog.description}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}>
              Cancel
            </Button>
            <Button 
              variant={confirmDialog.variant} 
              onClick={confirmDialog.onConfirm}
              disabled={deleteBusiness.isPending || archiveBusiness.isPending}
            >
              {deleteBusiness.isPending || archiveBusiness.isPending ? "Processing..." : confirmDialog.actionLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
