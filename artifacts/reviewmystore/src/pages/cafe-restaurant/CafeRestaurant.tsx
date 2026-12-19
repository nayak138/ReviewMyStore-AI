import { useEffect, useRef, useState } from "react";
import { cafeEditableForm, cafeFormSignature } from "./guestProfileForm";
import { defaultGuestTheme, guestPresets, guestThemeStyle } from "./guestTheme";
import "./guest-v3.css";
import { Link, useParams, useLocation } from "wouter";
import { useClerk } from "@clerk/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleUserRound,
  Coffee,
  Copy,
  ImagePlus,
  LoaderCircle,
  MailPlus,
  MapPin,
  PencilLine,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Store,
  Users,
  Utensils,
  Wifi,
  Gamepad2,
  Sparkles,
  Star,
  Tag,
  Eye,
  EyeOff,
  Trash2,
  RotateCw,
  X,
} from "lucide-react";
import {
  getGetCafeRestaurantProfileQueryKey,
  getGetCafeRestaurantQrQueryKey,
  getListCafeRestaurantProfilesQueryKey,
  getListCafeRestaurantTeamQueryKey,
  useCreateCafeRestaurantInvitation,
  useCreateCafeRestaurantProfile,
  useDeleteCafeRestaurantProfile,
  useFinalizeCafeRestaurantAssetUpload,
  useGetCafeRestaurantProfile,
  useGetCafeRestaurantQr,
  useListCafeRestaurantProfiles,
  useListCafeRestaurantTeam,
  usePublishCafeRestaurantProfile,
  useRemoveCafeRestaurantMember,
  useRequestCafeRestaurantAssetUpload,
  useResendCafeRestaurantInvitation,
  useRevokeCafeRestaurantInvitation,
  useUnpublishCafeRestaurantProfile,
  useUpdateCafeRestaurantAvailability,
  useUpdateCafeRestaurantInvitation,
  useUpdateCafeRestaurantMember,
  useUpdateCafeRestaurantProfile,
  getGetCurrentUserQueryKey,
  useGetCurrentUser,
  type CafeFeatureFlags,
  type CafePermission,
  type CafeOperatingHour,
  type CafeProfile,
} from "@workspace/api-client-react";
import { AppLayout } from "@/components/layout/app-layout";
import { BrandLogo } from "@/components/brand-logo";
import { signInRedirectFor } from "@/auth/redirect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import "@/pages/cafe-restaurant/cafe-restaurant.css";
import { CafeMenuManager } from "@/pages/cafe-restaurant/CafeMenu";
import { CafeEngagementManager } from "@/pages/cafe-restaurant/CafeEngagementManager";
import { CafeAnalyticsDashboard } from "@/pages/cafe-restaurant/CafeAnalyticsDashboard";

const FEATURE_TILES: {
  key: keyof CafeFeatureFlags;
  label: string;
  icon: typeof Utensils;
}[] = [
  { key: "menu", label: "Menu", icon: Utensils },
  { key: "surpriseMe", label: "Surprise Me", icon: Sparkles },
  { key: "wifi", label: "Wi-Fi", icon: Wifi },
  { key: "games", label: "Games", icon: Gamepad2 },
  { key: "googleReviews", label: "Google Reviews", icon: Star },
  { key: "offers", label: "Offers & Discounts", icon: Tag },
];

const CAFE_WEEK_DAYS = [
  ["MONDAY", "Monday"],
  ["TUESDAY", "Tuesday"],
  ["WEDNESDAY", "Wednesday"],
  ["THURSDAY", "Thursday"],
  ["FRIDAY", "Friday"],
  ["SATURDAY", "Saturday"],
  ["SUNDAY", "Sunday"],
] as const;

function emptyCafeWeek(): CafeOperatingHour[] {
  return CAFE_WEEK_DAYS.map(([day]) => ({
    day,
    closed: true,
    opensAt: null,
    closesAt: null,
  }));
}

const initialFeatures: CafeFeatureFlags = {
  menu: true,
  surpriseMe: true,
  wifi: true,
  games: true,
  googleReviews: true,
  offers: true,
};

function ProfileSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-5 md:p-8" role="status" aria-label="Loading Cafe workspace">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-44 w-full rounded-2xl" />
      <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-52 rounded-2xl" /><Skeleton className="h-52 rounded-2xl" /></div>
    </div>
  );
}

function CafeOnlyLayout({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { signOut } = useClerk();
  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#f4f3ec] text-[#263b3a]">
      <header className="z-10 flex h-16 shrink-0 items-center justify-between border-b border-[#dce2d9] bg-[#fbfaf5] px-4 sm:px-7">
        <Link href="/cafe-restaurant" aria-label="Cafe workspace" className="flex items-center gap-3">
          <BrandLogo className="h-8 w-auto max-w-[9rem]" />
          <span className="hidden border-l border-[#dce2d9] pl-3 text-xs font-semibold text-[#667b71] sm:inline">
            Cafe workspace
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm font-medium text-[#52675f] sm:block">{title}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => signOut({ redirectUrl: signInRedirectFor("/cafe-restaurant") })}
            data-testid="button-cafe-sign-out"
          >
            Sign out
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">{children}</div>
    </div>
  );
}

function CafeWorkspaceFrame({
  title,
  businessName,
  role,
  children,
}: {
  title: string;
  businessName?: string | null;
  role?: string;
  children: React.ReactNode;
}) {
  if (role === "OWNER") {
    return (
      <AppLayout title={title} businessName={businessName}>
        {children}
      </AppLayout>
    );
  }
  return <CafeOnlyLayout title={title}>{children}</CafeOnlyLayout>;
}

export default function CafeRestaurant() {
  const params = useParams<{ profileId?: string }>();
  const profileId = params.profileId;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const sessionQuery = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey() },
  });
  const role = sessionQuery.data?.user.role;
  const isCafeTeamMember = role === "CAFE_TEAM_MEMBER";
  const [newCafe, setNewCafe] = useState({
    displayName: "",
    googlePlaceId: "",
    address: "",
    phone: "",
  });
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [invitePermission, setInvitePermission] = useState<CafePermission>("VIEW");
  const [copyingInvite, setCopyingInvite] = useState("");
  const [latestInviteLink, setLatestInviteLink] = useState<{
    id: string;
    joinPath: string;
  } | null>(null);
  const [form, setForm] = useState({
    displayName: "",
    slug: "",
    description: "",
    welcomeMessage: "",
    brandColor: "#06452f",
    guestTheme: { ...defaultGuestTheme },
    xUrl: "",
    youtubeUrl: "",
    address: "",
    phone: "",
    website: "",
    instagramUrl: "",
    facebookUrl: "",
    whatsappNumber: "",
    googlePlaceId: "",
    features: initialFeatures,
    operatingHours: null as CafeProfile["operatingHours"],
  });

  const profileList = useListCafeRestaurantProfiles({
    query: {
      enabled: !!role,
      queryKey: getListCafeRestaurantProfilesQueryKey(),
    },
  });
  const profileQuery = useGetCafeRestaurantProfile(profileId ?? "", {
    query: {
      enabled: !!profileId && !!role,
      queryKey: getGetCafeRestaurantProfileQueryKey(profileId ?? ""),
    },
  });
  const profile = profileQuery.data;
  const qrQuery = useGetCafeRestaurantQr(profileId ?? "", {
    query: {
      enabled: !!profileId && !!role,
      queryKey: getGetCafeRestaurantQrQueryKey(profileId ?? ""),
    },
  });
  const teamQuery = useListCafeRestaurantTeam(profileId ?? "", {
    query: {
      enabled: !!profileId && !!profile?.canManageTeam,
      queryKey: getListCafeRestaurantTeamQueryKey(profileId ?? ""),
    },
  });
  const invalidateProfiles = () => {
    queryClient.invalidateQueries({ queryKey: getListCafeRestaurantProfilesQueryKey() });
    if (profileId) {
      queryClient.invalidateQueries({ queryKey: getGetCafeRestaurantProfileQueryKey(profileId) });
      queryClient.invalidateQueries({ queryKey: getListCafeRestaurantTeamQueryKey(profileId) });
    }
  };

  const createProfile = useCreateCafeRestaurantProfile({
    mutation: {
      onSuccess: (created) => {
        queryClient.invalidateQueries({ queryKey: getListCafeRestaurantProfilesQueryKey() });
        toast({ title: "Cafe profile created", description: `${created.displayName} is ready to shape.` });
        setLocation(`/cafe-restaurant/${created.id}`);
      },
      onError: (error) => toast({ title: "Could not create profile", description: error.message, variant: "destructive" }),
    },
  });
  const updateProfile = useUpdateCafeRestaurantProfile({
    mutation: {
      onSuccess: () => {
        invalidateProfiles();
        toast({ title: "Changes saved", description: "Your Cafe page details are up to date." });
      },
      onError: (error) => toast({ title: "Could not save changes", description: error.message, variant: "destructive" }),
    },
  });
  const publishProfile = usePublishCafeRestaurantProfile({
    mutation: { onSuccess: invalidateProfiles, onError: (error) => toast({ title: "Could not publish", description: error.message, variant: "destructive" }) },
  });
  const unpublishProfile = useUnpublishCafeRestaurantProfile({
    mutation: { onSuccess: invalidateProfiles, onError: (error) => toast({ title: "Could not unpublish", description: error.message, variant: "destructive" }) },
  });
  const updateAvailability = useUpdateCafeRestaurantAvailability({
    mutation: {
      onSuccess: () => {
        invalidateProfiles();
        toast({ title: "Cafe availability updated" });
      },
      onError: (error) => toast({ title: "Availability could not be changed", description: error.message, variant: "destructive" }),
    },
  });
  const deleteProfile = useDeleteCafeRestaurantProfile({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getListCafeRestaurantProfilesQueryKey() });
        toast({ title: "Cafe profile deleted", description: "Its QR code has been retired and cannot be reused." });
        setLocation("/cafe-restaurant");
      },
      onError: (error) => toast({ title: "Cafe profile could not be deleted", description: error.message, variant: "destructive" }),
    },
  });
  const createInvitation = useCreateCafeRestaurantInvitation({
    mutation: {
      onSuccess: (result) => {
        if (result.invitation.joinPath) {
          setLatestInviteLink({
            id: result.invitation.id,
            joinPath: result.invitation.joinPath,
          });
        }
        queryClient.invalidateQueries({ queryKey: getListCafeRestaurantTeamQueryKey(profileId ?? "") });
        setInviteEmail("");
        setInviteName("");
        toast({
          title: result.delivery.sent ? "Invitation sent" : "Invitation created",
          description: result.delivery.sent ? "Your teammate will receive a link by email." : result.delivery.error || "Email delivery needs attention. You can copy the join link below.",
          variant: result.delivery.sent ? "default" : "destructive",
        });
      },
      onError: (error) => toast({ title: "Could not invite teammate", description: error.message, variant: "destructive" }),
    },
  });
  const updateInvitation = useUpdateCafeRestaurantInvitation({
    mutation: {
      onSuccess: invalidateProfiles,
      onError: (error) => toast({ title: "Invitation permission could not be changed", description: error.message, variant: "destructive" }),
    },
  });
  const revokeInvitation = useRevokeCafeRestaurantInvitation({
    mutation: {
      onSuccess: invalidateProfiles,
      onError: (error) => toast({ title: "Invitation could not be revoked", description: error.message, variant: "destructive" }),
    },
  });
  const resendInvitation = useResendCafeRestaurantInvitation({
    mutation: {
      onSuccess: (result) => {
        invalidateProfiles();
        if (result.invitation.joinPath) {
          setLatestInviteLink({
            id: result.invitation.id,
            joinPath: result.invitation.joinPath,
          });
        }
        toast({ title: result.delivery.sent ? "Invitation resent" : "Invitation not delivered", description: result.delivery.error || undefined, variant: result.delivery.sent ? "default" : "destructive" });
      },
    },
  });
  const updateMember = useUpdateCafeRestaurantMember({
    mutation: {
      onSuccess: invalidateProfiles,
      onError: (error) => toast({ title: "Permission could not be changed", description: error.message, variant: "destructive" }),
    },
  });
  const removeMember = useRemoveCafeRestaurantMember({
    mutation: {
      onSuccess: invalidateProfiles,
      onError: (error) => toast({ title: "Teammate could not be removed", description: error.message, variant: "destructive" }),
    },
  });
  const requestAsset = useRequestCafeRestaurantAssetUpload();
  const finalizeAsset = useFinalizeCafeRestaurantAssetUpload({
    mutation: { onSuccess: invalidateProfiles, onError: (error) => toast({ title: "Image could not be attached", description: error.message, variant: "destructive" }) },
  });

  const lastLoadedForm = useRef<string | null>(null);
  useEffect(() => {
    if (!profile) return;
    const next = cafeEditableForm(profile);
    const signature = cafeFormSignature(profile.id, next);
    // Asset changes and publishing refetch the profile without changing editable fields.
    // Keep unsaved colours, text, crop and feature edits in that case.
    if (lastLoadedForm.current === signature) return;
    lastLoadedForm.current = signature;
    setForm(next);
  }, [profile]);

  const saveProfile = () => {
    if (!profileId || !profile?.canManage) return;
    updateProfile.mutate({
      profileId,
      data: {
        displayName: form.displayName.trim(),
        slug: form.slug.trim().toLowerCase(),
        description: form.description.trim() || null,
        welcomeMessage: form.welcomeMessage.trim() || null,
        brandColor: form.brandColor,
        guestTheme: form.guestTheme,
        xUrl: form.xUrl.trim() || null,
        youtubeUrl: form.youtubeUrl.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        website: form.website.trim() || null,
        instagramUrl: form.instagramUrl.trim() || null,
        facebookUrl: form.facebookUrl.trim() || null,
        whatsappNumber: form.whatsappNumber.trim() || null,
        googlePlaceId: form.googlePlaceId.trim() || null,
        features: form.features,
        operatingHours: form.operatingHours,
      },
    });
  };

  const uploadAsset = async (file: File, assetType: "logo" | "cover") => {
    if (!profileId || !profile?.canManage) return;
    const accepted = ["image/jpeg", "image/png", "image/webp"];
    if (!accepted.includes(file.type)) {
      toast({ title: "Choose a JPG, PNG, or WebP image", variant: "destructive" });
      return;
    }
    try {
      const upload = await requestAsset.mutateAsync({
        profileId,
        data: { name: file.name, size: file.size, contentType: file.type as "image/jpeg" | "image/png" | "image/webp", assetType },
      });
      const response = await fetch(upload.uploadURL, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("The image upload did not complete.");
      await finalizeAsset.mutateAsync({ profileId, data: { objectPath: upload.objectPath, assetType } });
      toast({ title: assetType === "logo" ? "Logo updated" : "Cover image updated" });
    } catch (error) {
      toast({ title: "Image upload failed", description: error instanceof Error ? error.message : "Try again in a moment.", variant: "destructive" });
    }
  };

  const handleInvite = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profileId || !inviteEmail.trim()) return;
    createInvitation.mutate({
      profileId,
      data: { email: inviteEmail.trim(), invitedName: inviteName.trim() || null, permission: invitePermission, expiresInDays: 14 },
    });
  };

  if (!profileId) {
    const profiles = profileList.data?.profiles ?? [];
    return (
      <CafeWorkspaceFrame title="Cafe & Restaurant" role={role}>
        <main className="cafe-page min-h-[100dvh] bg-[#f4f3ec]">
          <div className="cafe-soft-grid mx-auto min-h-[100dvh] max-w-7xl px-4 py-8 sm:px-7 lg:px-10">
            <header className="cafe-enter mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
              <div>
                <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.19em] text-[#6f817c]">
                  <span className="h-px w-7 bg-[#97aaa0]" /> Cafe & Restaurant
                </p>
                <h1 className="cafe-display max-w-2xl text-4xl font-medium leading-tight text-[#263b3a] md:text-5xl">A warm welcome, <em className="font-normal text-[#789185]">online too.</em></h1>
                <p className="mt-3 max-w-xl text-sm leading-6 text-[#6f817c]">Shape a thoughtful home for each cafe. Profiles stay separate, so every place has its own voice.</p>
              </div>
              <div className="flex items-center gap-2 self-start rounded-full border border-[#dce2d9] bg-[#fbfaf5] px-3 py-2 text-xs font-medium text-[#657771] sm:self-auto">
                <ShieldCheck className="h-4 w-4 text-[#527a70]" /> Private to your business
              </div>
            </header>

            {profileList.isLoading ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-52 rounded-2xl" />)}
              </div>
            ) : profileList.isError ? (
              <div className="rounded-2xl border border-[#e1c6bf] bg-[#fff9f5] p-8 text-center" role="alert">
                <h2 className="text-lg font-semibold">Cafe profiles are unavailable</h2>
                <p className="mt-2 text-sm text-[#6f817c]">Please try loading your workspace again.</p>
                <Button className="mt-5" onClick={() => profileList.refetch()} data-testid="button-retry-cafe-profiles">Try again</Button>
              </div>
            ) : (
              <>
                <section aria-labelledby="cafe-profile-heading">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 id="cafe-profile-heading" className="text-sm font-semibold uppercase tracking-[.15em] text-[#6f817c]">Your profiles <span className="ml-2 text-[#9aaa9e]">{profiles.length}</span></h2>
                    <span className="text-xs text-[#7d8d86]" data-testid="text-cafe-profile-count">{profiles.length} {profiles.length === 1 ? "place" : "places"}</span>
                  </div>
                  {profiles.length ? (
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {profiles.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setLocation(`/cafe-restaurant/${item.id}`)}
                          className="group overflow-hidden rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] text-left shadow-[0_12px_30px_-24px_rgba(38,59,58,.42)] transition-transform hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]"
                          data-testid={`card-cafe-profile-${item.id}`}
                        >
                          <div className="relative h-28 overflow-hidden bg-[#dfe7de]">
                            {item.coverUrl ? <img src={item.coverUrl} alt="" className="h-full w-full object-cover" /> : <div className="cafe-soft-grid h-full w-full" />}
                            <span className={`absolute right-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[.12em] ${item.status === "PUBLISHED" ? "bg-[#e8f1e8] text-[#426c5a]" : "bg-[#f7ead9] text-[#94693e]"}`} data-testid={`status-cafe-profile-${item.id}`}>
                              {item.disabledAt ? "Disabled" : item.status === "PUBLISHED" ? "Published" : "Draft"}
                            </span>
                            <span className="absolute bottom-3 left-4 flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl border-2 border-[#fbfaf5] bg-[#fbfaf5] text-[#527a70] shadow-sm">
                              {item.logoUrl ? <img src={item.logoUrl} alt="" className="h-full w-full object-cover" /> : <Coffee className="h-5 w-5" />}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 p-4 pt-5">
                            <div className="min-w-0">
                              <h3 className="truncate text-base font-semibold text-[#263b3a]" data-testid={`text-cafe-profile-name-${item.id}`}>{item.displayName}</h3>
                              <p className="mt-1 truncate text-xs text-[#778780]">{item.businessName ?? "Independent Cafe"} <span className="mx-1 text-[#b1bbb3]">·</span> /cafe/{item.slug}</p>
                            </div>
                            <ChevronRight className="h-4 w-4 shrink-0 text-[#8c9c92] transition-transform group-hover:translate-x-1" />
                          </div>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="cafe-soft-grid rounded-2xl border border-dashed border-[#cbd6cb] bg-[#f8f8f1] px-6 py-11 text-center">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#e3ebe1] text-[#527a70]"><Store className="h-6 w-6" /></div>
                      <h3 className="mt-4 text-lg font-semibold">{isCafeTeamMember ? "No Cafe workspace is assigned yet" : "Your first Cafe profile starts here"}</h3>
                      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#71827b]">{isCafeTeamMember ? "Ask the agency owner to invite you to a Cafe workspace." : "Create a Cafe directly. It does not need a general Business record."}</p>
                    </div>
                  )}
                </section>
                {!isCafeTeamMember && (
                  <section className="mt-9" aria-labelledby="add-cafe-heading">
                    <div className="mb-4 flex items-center gap-2">
                      <Plus className="h-4 w-4 text-[#527a70]" />
                      <h2 id="add-cafe-heading" className="text-sm font-semibold uppercase tracking-[.15em] text-[#6f817c]">Add a Cafe profile</h2>
                    </div>
                    <div className="grid gap-3 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-4 sm:grid-cols-2">
                      <Field label="Cafe name" id="new-cafe-name">
                        <Input id="new-cafe-name" value={newCafe.displayName} onChange={(event) => setNewCafe((current) => ({ ...current, displayName: event.target.value }))} maxLength={160} data-testid="input-new-cafe-name" />
                      </Field>
                      <Field label="Phone (optional)" id="new-cafe-phone">
                        <Input id="new-cafe-phone" value={newCafe.phone} onChange={(event) => setNewCafe((current) => ({ ...current, phone: event.target.value }))} maxLength={80} data-testid="input-new-cafe-phone" />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="Address (optional)" id="new-cafe-address">
                          <Input id="new-cafe-address" value={newCafe.address} onChange={(event) => setNewCafe((current) => ({ ...current, address: event.target.value }))} maxLength={500} data-testid="input-new-cafe-address" />
                        </Field>
                      </div>
                      <div className="sm:col-span-2">
                        <Field label="Google Place ID (optional)" id="new-cafe-place-id" hint="Manual entry only. It enables the review destination but does not verify ratings.">
                          <Input id="new-cafe-place-id" value={newCafe.googlePlaceId} onChange={(event) => setNewCafe((current) => ({ ...current, googlePlaceId: event.target.value }))} maxLength={512} data-testid="input-new-cafe-place-id" />
                        </Field>
                      </div>
                      <Button
                        disabled={!newCafe.displayName.trim() || createProfile.isPending}
                        onClick={() => createProfile.mutate({ data: { displayName: newCafe.displayName.trim(), address: newCafe.address.trim() || null, phone: newCafe.phone.trim() || null, googlePlaceId: newCafe.googlePlaceId.trim() || null } })}
                        className="h-10 shrink-0 self-end bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]"
                        data-testid="button-create-cafe-profile"
                      >
                        {createProfile.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />} Create profile
                      </Button>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </main>
      </CafeWorkspaceFrame>
    );
  }

  if (profileQuery.isLoading || !profile) {
    if (profileQuery.isError) {
      return <CafeWorkspaceFrame title="Cafe workspace" role={role}><div className="cafe-page p-8 text-center" role="alert"><h2 className="text-xl font-semibold">This Cafe workspace could not be opened</h2><p className="mt-2 text-sm text-muted-foreground">The profile may no longer be available to this account.</p><Button className="mt-5" onClick={() => setLocation("/cafe-restaurant")} data-testid="button-back-cafe-profiles"><ArrowLeft className="mr-2 h-4 w-4" />Back to profiles</Button></div></CafeWorkspaceFrame>;
    }
    return <CafeWorkspaceFrame title="Cafe workspace" role={role}><ProfileSkeleton /></CafeWorkspaceFrame>;
  }

  const canManage = profile.canManage;
  const team = teamQuery.data;
  const activeInvites = team?.invitations.filter((item) => item.status === "PENDING") ?? [];

  return (
    <CafeWorkspaceFrame title="Cafe & Restaurant" businessName={profile.businessName} role={role}>
      <main className="cafe-page min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#f4f3ec]">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-7 lg:px-10">
          <button type="button" onClick={() => setLocation("/cafe-restaurant")} className="mb-5 inline-flex items-center gap-2 rounded-md text-sm font-medium text-[#70817a] hover:text-[#263b3a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="button-back-cafe-list">
            <ArrowLeft className="h-4 w-4" /> All Cafe profiles
          </button>
          <header className="cafe-enter relative overflow-hidden rounded-[1.65rem] border border-[#d5dfd5] bg-[#e6ede4]">
            <div className="absolute inset-0">
              {profile.coverUrl ? <img src={profile.coverUrl} alt="" className="h-full w-full object-cover" /> : <div className="cafe-soft-grid h-full w-full" />}
              <div className="absolute inset-0 bg-gradient-to-r from-[#e6ede4]/95 via-[#e6ede4]/85 to-[#e6ede4]/20" />
            </div>
            <div className="relative flex min-h-[240px] flex-col justify-between gap-8 p-6 sm:p-9 md:flex-row md:items-end">
              <div className="max-w-2xl">
                <div className="mb-5 flex items-center gap-3">
                  <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border border-white/70 bg-[#fbfaf5] text-[#527a70] shadow-sm">
                    {profile.logoUrl ? <img src={profile.logoUrl} alt={`${profile.displayName} logo`} className="h-full w-full object-cover" /> : <Coffee className="h-6 w-6" />}
                  </div>
                  <span className={`rounded-full px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.14em] ${profile.status === "PUBLISHED" ? "bg-[#e8f1e8] text-[#426c5a]" : "bg-[#f7ead9] text-[#94693e]"}`} data-testid="status-cafe-publish">{profile.status === "PUBLISHED" ? (profile.disabledAt ? "Disabled" : "Published") : "Draft"}</span>
                </div>
                 <p className="mb-2 text-xs font-semibold uppercase tracking-[.2em] text-[#687d73]">{profile.businessName ?? "Independent Cafe"}</p>
                <h1 className="cafe-display text-4xl font-medium leading-tight text-[#263b3a] md:text-5xl" data-testid="text-cafe-workspace-name">{profile.displayName}</h1>
                <p className="mt-3 max-w-lg text-sm leading-6 text-[#60756d]">{canManage ? "A dedicated page for your guests to discover your cafe." : "Your assigned Cafe workspace. You can view the page, but profile changes are managed by the owner."}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!profile.disabledAt && profile.status === "PUBLISHED" && (
                  <a href={`/cafe/${profile.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#cbd8cd] bg-[#fbfaf5]/80 px-4 text-sm font-semibold text-[#35584e] hover:bg-[#fbfaf5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527a70]" data-testid="link-view-public-cafe">
                    View public page <ArrowUpRight className="h-4 w-4" />
                  </a>
                )}
                {canManage && profile.status === "PUBLISHED" && <Button variant="outline" disabled={publishProfile.isPending || updateProfile.isPending} onClick={()=>publishProfile.mutate({profileId})} data-testid="button-republish-cafe">Publish saved changes</Button>}
                {canManage && (
                  <Button
                    onClick={() => profile.status === "PUBLISHED" ? unpublishProfile.mutate({ profileId }) : publishProfile.mutate({ profileId })}
                    disabled={publishProfile.isPending || unpublishProfile.isPending}
                    className="h-10 bg-[#36564e] px-4 text-[#fbfaf5] hover:bg-[#29463f]"
                    data-testid="button-toggle-cafe-publish"
                  >
                    {profile.status === "PUBLISHED" ? <EyeOff className="mr-2 h-4 w-4" /> : <Send className="mr-2 h-4 w-4" />}
                    {profile.status === "PUBLISHED" ? "Unpublish" : "Publish page"}
                  </Button>
                )}
                {canManage && (profile.disabledAt || profile.status === "PUBLISHED") && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={updateAvailability.isPending}
                    onClick={() => {
                      const enabled = Boolean(profile.disabledAt);
                      if (!enabled && !window.confirm("Disable this Cafe page for guests? The QR code will remain reserved and work again when you re-enable it.")) return;
                      updateAvailability.mutate({ profileId, data: { enabled } });
                    }}
                    data-testid="button-toggle-cafe-availability"
                  >
                    {profile.disabledAt ? "Re-enable guest page" : "Disable guest page"}
                  </Button>
                )}
                {profile.canManageTeam && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={deleteProfile.isPending}
                    onClick={() => {
                      if (!window.confirm(`Permanently delete ${profile.displayName}? This removes its menu, settings and staff access, and permanently retires its QR code. This cannot be undone.`)) return;
                      deleteProfile.mutate({ profileId });
                    }}
                    data-testid="button-delete-cafe-profile"
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Delete Cafe
                  </Button>
                )}
              </div>
            </div>
          </header>

          <section className="mt-6 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-6" aria-labelledby="cafe-qr-heading">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <div className="flex min-h-40 w-40 shrink-0 items-center justify-center rounded-xl border border-[#e1e6de] bg-white p-3">
                {qrQuery.isLoading ? (
                  <Skeleton className="h-32 w-32" />
                ) : qrQuery.data ? (
                  <img
                    src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/v1/cafe-restaurant/profiles/${encodeURIComponent(profileId)}/qr/preview`}
                    alt={`${profile.displayName} guest-entry QR code`}
                    className="h-32 w-32"
                    data-testid="img-cafe-guest-qr"
                  />
                ) : (
                  <p className="px-2 text-center text-xs text-muted-foreground" role="status">QR preview is unavailable.</p>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">Guest access</p>
                <h2 id="cafe-qr-heading" className="cafe-display text-2xl font-medium">Cafe QR code</h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[#73837b]">This stable QR opens the current published Cafe Lobby. It is separate from the Google Reviews destination and stays the same when you change the Cafe name or page address.</p>
                {qrQuery.data && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <a href={qrQuery.data.redirectPath} target="_blank" rel="noreferrer" className="max-w-full break-all rounded-md bg-[#f1f4ed] px-3 py-2 font-mono text-xs text-[#35584e]" data-testid="link-cafe-qr-short-url">{new URL(qrQuery.data.redirectPath, window.location.origin).toString()}</a>
                    <Button type="button" variant="outline" size="sm" onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(new URL(qrQuery.data!.redirectPath, window.location.origin).toString());
                        toast({ title: "Cafe QR link copied" });
                      } catch {
                        toast({ title: "Could not copy QR link", description: "Select and copy the short link shown above.", variant: "destructive" });
                      }
                    }} data-testid="button-copy-cafe-qr-link"><Copy className="mr-2 h-4 w-4" />Copy link</Button>
                  </div>
                )}
                {profile.canManage && qrQuery.data && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(["png", "svg", "pdf"] as const).map((format) => (
                      <a
                        key={format}
                        href={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/api/v1/cafe-restaurant/profiles/${encodeURIComponent(profileId)}/qr/download/${format}`}
                        className="inline-flex h-9 items-center rounded-lg border border-[#cbd8cd] bg-[#fbfaf5] px-3 text-xs font-semibold uppercase text-[#35584e] hover:bg-[#f0f4ec]"
                        data-testid={`link-download-cafe-qr-${format}`}
                      >
                        Download {format.toUpperCase()}
                      </a>
                    ))}
                  </div>
                )}
                {qrQuery.isError && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => qrQuery.refetch()} data-testid="button-retry-cafe-qr">Retry QR</Button>}
              </div>
            </div>
          </section>

          <CafeAnalyticsDashboard profileId={profileId} canManage={canManage} />

          <div className="mt-7">
            <CafeMenuManager profileId={profileId} slug={profile.slug} canManage={canManage} />
          </div>

          <CafeEngagementManager profileId={profileId} canManage={canManage} />

          {canManage ? (
            <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,.65fr)]">
              <div className="space-y-6">
                <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7" aria-labelledby="edit-cafe-profile-heading">
                  <div className="mb-6 flex items-start justify-between gap-4">
                    <div>
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">Your place, your story</p>
                      <h2 id="edit-cafe-profile-heading" className="cafe-display text-2xl font-medium">Cafe page details</h2>
                    </div>
                    <PencilLine className="mt-1 h-5 w-5 text-[#8b9d91]" />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Public name" id="cafe-display-name">
                      <Input id="cafe-display-name" value={form.displayName} onChange={(event) => setForm((prev) => ({ ...prev, displayName: event.target.value }))} maxLength={160} data-testid="input-cafe-display-name" />
                    </Field>
                    <Field label="Page address" id="cafe-profile-slug" hint={`/cafe/${form.slug || "your-cafe"}`}>
                      <Input id="cafe-profile-slug" value={form.slug} onChange={(event) => setForm((prev) => ({ ...prev, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-") }))} maxLength={80} data-testid="input-cafe-slug" />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field label="About this place" id="cafe-description" hint="A few details help guests know what to expect.">
                        <textarea id="cafe-description" value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} rows={3} maxLength={1000} className="min-h-24 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="input-cafe-description" />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Welcome message" id="cafe-welcome" hint="Shown near the top of your public page.">
                        <Input id="cafe-welcome" value={form.welcomeMessage} onChange={(event) => setForm((prev) => ({ ...prev, welcomeMessage: event.target.value }))} maxLength={300} placeholder="A little note for your guests…" data-testid="input-cafe-welcome-message" />
                      </Field>
                    </div>
                    <section className="sm:col-span-2 space-y-4 rounded-xl border border-input p-4" aria-labelledby="cafe-appearance-heading">
                      <h3 id="cafe-appearance-heading" className="text-base font-semibold">Appearance &amp; Theme</h3>
                      <p className="text-sm text-muted-foreground">Choose a preset or make it your own. Save changes, then publish the draft to update your guest page.</p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{guestPresets.map(({name,primary,secondary,accent,background})=><button type="button" key={name} onClick={()=>setForm(prev=>({...prev,brandColor:primary,guestTheme:{...prev.guestTheme,secondary,accent,background}}))} className="min-h-14 rounded-lg border border-input p-2 text-left text-xs font-medium"><span className="mb-1 flex h-5 overflow-hidden rounded">{[primary,secondary,accent,background].map((color,index)=><span key={index} className="flex-1" style={{background:color}}/>)}</span>{name}</button>)}</div>
                      <div className="grid grid-cols-2 gap-3">{([{key:"primary",label:"Primary",value:form.brandColor},{key:"secondary",label:"Secondary",value:form.guestTheme.secondary},{key:"accent",label:"Accent",value:form.guestTheme.accent},{key:"background",label:"Background",value:form.guestTheme.background}] as const).map(({key,label,value})=><label key={key} className="space-y-1 text-sm font-medium">{label}<span className="flex min-h-11 items-center gap-2 rounded border border-input px-2"><input type="color" value={value} data-testid={key==="primary"?"input-cafe-brand-color":`input-cafe-theme-${key}`} onChange={event=>{const color=event.target.value;setForm(prev=>key==="primary"?{...prev,brandColor:color}:{...prev,guestTheme:{...prev.guestTheme,[key]:color}})}}/><span className="font-mono text-xs">{value}</span></span></label>)}</div>
                      <label className="block text-sm font-medium">Header image vertical position: {form.guestTheme.coverPosition ?? 50}%<input className="block w-full" type="range" min={0} max={100} value={form.guestTheme.coverPosition ?? 50} onChange={e=>{const position=Number(e.target.value);setForm(prev=>({...prev,guestTheme:{...prev.guestTheme,coverPosition:position}}))}} data-testid="input-cafe-cover-position"/></label>
                      <button type="button" className="min-h-11 text-sm underline" onClick={()=>setForm(prev=>({...prev,brandColor:"#06452f",guestTheme:{...defaultGuestTheme}}))}>Reset appearance</button>
                    </section>
                    <Field label="X / Twitter URL" id="cafe-x-url">
                      <Input id="cafe-x-url" type="url" value={form.xUrl} onChange={(event) => setForm((prev) => ({ ...prev, xUrl: event.target.value }))} placeholder="https://x.com/yourcafe" data-testid="input-cafe-x-url" />
                    </Field>
                    <Field label="YouTube URL" id="cafe-youtube-url">
                      <Input id="cafe-youtube-url" type="url" value={form.youtubeUrl} onChange={(event) => setForm((prev) => ({ ...prev, youtubeUrl: event.target.value }))} placeholder="https://youtube.com/@yourcafe" data-testid="input-cafe-youtube-url" />
                    </Field>
                    <Field label="Address" id="cafe-address">
                      <Input id="cafe-address" value={form.address} onChange={(event) => setForm((prev) => ({ ...prev, address: event.target.value }))} maxLength={500} data-testid="input-cafe-address" />
                    </Field>
                    <Field label="Phone" id="cafe-phone">
                      <Input id="cafe-phone" value={form.phone} onChange={(event) => setForm((prev) => ({ ...prev, phone: event.target.value }))} maxLength={80} data-testid="input-cafe-phone" />
                    </Field>
                    <Field label="Website" id="cafe-website">
                      <Input id="cafe-website" type="url" value={form.website} onChange={(event) => setForm((prev) => ({ ...prev, website: event.target.value }))} maxLength={500} data-testid="input-cafe-website" />
                    </Field>
                    <Field label="Instagram URL" id="cafe-instagram-url">
                      <Input id="cafe-instagram-url" type="url" value={form.instagramUrl} onChange={(event) => setForm((prev) => ({ ...prev, instagramUrl: event.target.value }))} maxLength={500} data-testid="input-cafe-instagram-url" />
                    </Field>
                    <Field label="Facebook URL" id="cafe-facebook-url">
                      <Input id="cafe-facebook-url" type="url" value={form.facebookUrl} onChange={(event) => setForm((prev) => ({ ...prev, facebookUrl: event.target.value }))} maxLength={500} data-testid="input-cafe-facebook-url" />
                    </Field>
                    <Field label="WhatsApp number" id="cafe-whatsapp-number">
                      <Input id="cafe-whatsapp-number" value={form.whatsappNumber} onChange={(event) => setForm((prev) => ({ ...prev, whatsappNumber: event.target.value }))} maxLength={80} data-testid="input-cafe-whatsapp-number" />
                    </Field>
                    <div className="sm:col-span-2">
                      <Field label="Google Place ID" id="cafe-google-place-id" hint="Manual entry enables a Google destination only. It does not verify this location or its ratings.">
                        <Input id="cafe-google-place-id" value={form.googlePlaceId} onChange={(event) => setForm((prev) => ({ ...prev, googlePlaceId: event.target.value }))} maxLength={512} data-testid="input-cafe-google-place-id" />
                      </Field>
                    </div>
                    <section className="sm:col-span-2 rounded-xl border border-[#e3e7df] bg-[#fcfbf7] p-4" aria-labelledby="cafe-hours-heading">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 id="cafe-hours-heading" className="text-sm font-semibold text-[#263b3a]">Weekly opening hours</h3>
                          <p className="mt-1 text-xs leading-5 text-[#778780]">Optional. These hours appear on the published guest page. Closing earlier than opening means the Cafe closes the next day.</p>
                        </div>
                        {form.operatingHours ? (
                          <Button type="button" variant="outline" size="sm" onClick={() => setForm((current) => ({ ...current, operatingHours: null }))} data-testid="button-clear-cafe-hours">Clear hours</Button>
                        ) : (
                          <Button type="button" variant="outline" size="sm" onClick={() => setForm((current) => ({ ...current, operatingHours: emptyCafeWeek() }))} data-testid="button-configure-cafe-hours">Configure hours</Button>
                        )}
                      </div>
                      {form.operatingHours ? (
                        <div className="mt-4 divide-y divide-[#e7e9e1]">
                          {form.operatingHours.map((hours, index) => (
                            <div key={hours.day} className="grid gap-3 py-3 sm:grid-cols-[7rem_7rem_1fr] sm:items-center">
                              <span className="text-sm font-medium">{CAFE_WEEK_DAYS[index]?.[1] ?? hours.day}</span>
                              <label className="flex items-center gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={hours.closed}
                                  onChange={({ target: { checked } }) => setForm((current) => ({
                                    ...current,
                                    operatingHours: current.operatingHours?.map((day, dayIndex) => dayIndex === index
                                      ? { ...day, closed: checked, opensAt: checked ? null : day.opensAt, closesAt: checked ? null : day.closesAt }
                                      : day) ?? null,
                                  }))}
                                  data-testid={`checkbox-cafe-hours-closed-${hours.day.toLowerCase()}`}
                                />
                                Closed
                              </label>
                              {!hours.closed && (
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                  <label className="flex items-center gap-2">Opens <Input type="time" value={hours.opensAt ?? ""} onChange={(event) => setForm((current) => ({ ...current, operatingHours: current.operatingHours?.map((day, dayIndex) => dayIndex === index ? { ...day, opensAt: event.target.value || null } : day) ?? null }))} data-testid={`input-cafe-hours-open-${hours.day.toLowerCase()}`} /></label>
                                  <label className="flex items-center gap-2">Closes <Input type="time" value={hours.closesAt ?? ""} onChange={(event) => setForm((current) => ({ ...current, operatingHours: current.operatingHours?.map((day, dayIndex) => dayIndex === index ? { ...day, closesAt: event.target.value || null } : day) ?? null }))} data-testid={`input-cafe-hours-close-${hours.day.toLowerCase()}`} /></label>
                                  {(!hours.opensAt || !hours.closesAt) && <span className="text-xs text-amber-800">Set both times before saving.</span>}
                                  {hours.opensAt && hours.opensAt === hours.closesAt && <span role="alert">Choose different opening and closing times.</span>}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : <p className="mt-3 text-sm text-[#87968d]">No opening hours are configured.</p>}
                    </section>
                  </div>
                  <div className="mt-6 flex flex-col-reverse gap-3 border-t border-[#e7e9e1] pt-5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-[#87968d]" data-testid="text-profile-publish-tip">Publish when your page feels ready. You can unpublish at any time.</p>
                    <Button onClick={saveProfile} disabled={updateProfile.isPending || !form.displayName.trim() || !form.slug.trim() || !!form.operatingHours?.some(h => !h.closed && (!h.opensAt || !h.closesAt || h.opensAt === h.closesAt))} className="bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-save-cafe-profile">
                      {updateProfile.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} Save changes
                    </Button>
                  </div>
                </section>

                <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7" aria-labelledby="cafe-features-heading">
                  <div className="mb-5">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">Choose what guests see</p>
                    <h2 id="cafe-features-heading" className="cafe-display text-2xl font-medium">Page highlights</h2>
                    <p className="mt-2 text-sm text-[#73837b]">Choose which configured guest features appear on your Cafe page. Set up Wi-Fi, games, reviews and offers in Guest experience settings below.</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {FEATURE_TILES.map(({ key, label, icon: Icon }) => (
                      <label key={key} className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors ${form.features[key] ? "border-[#cbd9cd] bg-[#f0f4ec]" : "border-[#e3e7df] bg-[#fcfbf7]"}`}>
                        <span className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e1eae0] text-[#527a70]"><Icon className="h-4 w-4" /></span>
                          <span className="min-w-0"><span className="block truncate text-sm font-semibold" data-testid={`text-cafe-feature-label-${key}`}>{label}</span><span className="text-[11px] text-[#87968d]" data-testid={`status-cafe-feature-${key}`}>{key === "menu" ? "Guest menu is ready to publish" : key === "surpriseMe" ? "Configured in Surprise Me settings" : "Configure in Guest experience settings"}</span></span>
                        </span>
                        <input type="checkbox" checked={form.features[key]} onChange={(event) => setForm((prev) => ({ ...prev, features: { ...prev.features, [key]: event.target.checked } }))} aria-label={`Show ${label} tile`} className="h-4 w-4 accent-[#527a70]" data-testid={`toggle-cafe-feature-${key}`} />
                      </label>
                    ))}
                  </div>
                </section>

                <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7" aria-labelledby="cafe-images-heading">
                  <div className="mb-5">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">A recognizable first impression</p>
                    <h2 id="cafe-images-heading" className="cafe-display text-2xl font-medium">Cafe imagery</h2>
                    <p className="mt-2 text-sm text-[#73837b]">JPG, PNG or WebP. Upload your own header photograph. Without one, the guest page uses a themed background.</p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <AssetUpload label="Logo" imageUrl={profile.logoUrl ?? undefined} disabled={requestAsset.isPending || finalizeAsset.isPending} onSelect={(file) => void uploadAsset(file, "logo")} testId="cafe-logo" />
                    <AssetUpload label="Header image" imageUrl={profile.coverUrl ?? undefined} disabled={requestAsset.isPending || finalizeAsset.isPending} onSelect={(file) => void uploadAsset(file, "cover")} testId="cafe-cover" wide />
                    {profile.coverUrl && <Button variant="outline" disabled={updateProfile.isPending} onClick={()=>updateProfile.mutate({profileId,data:{clearCover:true}})}>Remove header image</Button>}
                    {profile.logoUrl && <Button variant="outline" disabled={updateProfile.isPending} onClick={()=>updateProfile.mutate({profileId,data:{clearLogo:true}})}>Remove logo</Button>}
                  </div>
                </section>
              </div>

              <aside className="space-y-6">
                <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-6" aria-labelledby="cafe-preview-heading">
                  <div className="mb-4 flex items-center justify-between">
                    <div><p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">Guest view</p><h2 id="cafe-preview-heading" className="cafe-display text-xl">Page preview</h2></div>
                    <Eye className="h-4 w-4 text-[#8b9d91]" />
                  </div>
                  <div className="gv-preview" style={guestThemeStyle(form.brandColor,form.guestTheme)} data-testid="cafe-theme-preview">
                    <div className="gv-hero">{profile.coverUrl && <div className="guest-cover gv-cover"><img src={profile.coverUrl} alt=""/></div>}<div className="gv-identity">{profile.logoUrl && <img src={profile.logoUrl} alt="" className="gv-logo"/>}<h3 className="text-2xl font-bold" data-testid="text-preview-cafe-name">{form.displayName || "Your Cafe name"}</h3><p>{form.welcomeMessage || form.description}</p></div></div>
                    <div className="gv-body">{form.features.menu && <div className="gv-menu-banner" data-testid="status-preview-cafe-feature-menu"><div><small>EXPLORE OUR MENU</small><strong>What would you like to have today?</strong></div></div>}<div className="gv-grid">{FEATURE_TILES.filter(({key})=>key!=="menu"&&key!=="googleReviews"&&form.features[key]).map(({key,label,icon:Icon})=><div key={key} className={`gv-tile gv-${key==="wifi"?"utility":key==="surpriseMe"?"discover":key==="games"?"play":"offer"}`} data-testid={`status-preview-cafe-feature-${key}`}><Icon size={20}/>{label}</div>)}</div>{form.features.googleReviews && <div className="gv-review" data-testid="status-preview-cafe-feature-googleReviews">Share your experience</div>}</div>
                  </div>
                </section>

                {profile.canManageTeam ? (
                <section className="rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-6" aria-labelledby="cafe-team-heading">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div><p className="mb-1 text-[10px] font-bold uppercase tracking-[.17em] text-[#8a9a90]">People with access</p><h2 id="cafe-team-heading" className="cafe-display text-xl">Cafe team</h2></div>
                    <span className="rounded-full bg-[#e8eee6] px-2.5 py-1 text-xs font-semibold text-[#557168]" data-testid="status-cafe-team-seats">{team ? `${team.seatsUsed} / ${team.seatLimit} seats` : "5 seats"}</span>
                  </div>
                  {teamQuery.isLoading ? <div className="space-y-3"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : teamQuery.isError ? (
                    <div className="rounded-xl bg-[#fbf1ec] p-4 text-sm text-[#93564a]" role="alert"><p>Team information could not be loaded.</p><Button variant="ghost" size="sm" onClick={() => teamQuery.refetch()} className="mt-2" data-testid="button-retry-cafe-team">Try again</Button></div>
                  ) : (
                    <>
                      <div className="space-y-2">
                        {team?.members.length ? team.members.map((member) => (
                          <div key={member.id} className="flex items-center gap-3 rounded-xl border border-[#e5e8e0] bg-[#f8f8f2] p-3" data-testid={`row-cafe-member-${member.id}`}>
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e4ebe2] text-xs font-bold text-[#527a70]">{member.name.split(/\s+/).map((chunk) => chunk[0]).slice(0, 2).join("").toUpperCase()}</span>
                            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{member.name}</p><p className="truncate text-xs text-[#87968d]">{member.email}</p></div>
                            <select aria-label={`Permission for ${member.name}`} value={member.permission} onChange={(event) => updateMember.mutate({ id: member.id, data: { permission: event.target.value as CafePermission } })} className="h-8 rounded-md border border-[#dce2d9] bg-[#fbfaf5] px-2 text-xs" data-testid={`select-cafe-member-permission-${member.id}`}>
                              <option value="VIEW">View</option><option value="MANAGE">Manage</option>
                            </select>
                            <button type="button" onClick={() => { if (window.confirm(`Remove ${member.name} from this Cafe workspace?`)) removeMember.mutate({ id: member.id }); }} aria-label={`Remove ${member.name}`} className="rounded-md p-1.5 text-[#a16b60] hover:bg-[#f8e9e3]" data-testid={`button-remove-cafe-member-${member.id}`}><Trash2 className="h-4 w-4" /></button>
                          </div>
                        )) : <div className="rounded-xl border border-dashed border-[#d9e0d7] px-4 py-5 text-center"><Users className="mx-auto h-5 w-5 text-[#87968d]" /><p className="mt-2 text-sm font-medium">Just you for now</p><p className="mt-1 text-xs text-[#87968d]">Invite a teammate to this Cafe only.</p></div>}
                      </div>
                      <form onSubmit={handleInvite} className="mt-5 space-y-3 border-t border-[#e7e9e1] pt-5">
                        <div className="flex items-center gap-2 text-sm font-semibold"><MailPlus className="h-4 w-4 text-[#527a70]" /> Invite to this Cafe</div>
                        <Input type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="teammate@example.com" aria-label="Teammate email" data-testid="input-cafe-invite-email" />
                        <Input value={inviteName} onChange={(event) => setInviteName(event.target.value)} placeholder="Name (optional)" aria-label="Teammate name (optional)" data-testid="input-cafe-invite-name" />
                        <label className="block text-xs font-medium text-[#697a72]" htmlFor="cafe-invite-permission">Access level</label>
                        <select id="cafe-invite-permission" value={invitePermission} onChange={(event) => setInvitePermission(event.target.value as CafePermission)} className="h-10 w-full rounded-lg border border-[#d4ddd4] bg-[#fffefa] px-3 text-sm" data-testid="select-cafe-invite-permission">
                          <option value="VIEW">View only</option><option value="MANAGE">Manage this Cafe</option>
                        </select>
                        <Button type="submit" disabled={!inviteEmail.trim() || createInvitation.isPending || (team?.seatsUsed ?? 0) >= (team?.seatLimit ?? 5)} className="w-full bg-[#36564e] text-[#fbfaf5] hover:bg-[#29463f]" data-testid="button-send-cafe-invitation">
                          {createInvitation.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />} Send invitation
                        </Button>
                        {(team?.seatsUsed ?? 0) >= (team?.seatLimit ?? 5) && <p className="text-xs text-[#94693e]" role="status">All Cafe seats are in use.</p>}
                      </form>
                      {activeInvites.length > 0 && (
                        <div className="mt-5 space-y-2 border-t border-[#e7e9e1] pt-5">
                          <p className="text-xs font-semibold uppercase tracking-[.12em] text-[#87968d]">Pending invitations</p>
                          {activeInvites.map((invitation) => (
                            <div key={invitation.id} className="rounded-xl border border-[#e5e8e0] bg-[#f8f8f2] p-3" data-testid={`row-cafe-invitation-${invitation.id}`}>
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0"><p className="truncate text-sm font-semibold">{invitation.invitedName || invitation.email}</p><p className="truncate text-xs text-[#87968d]">{invitation.email}</p></div>
                                <button type="button" onClick={() => revokeInvitation.mutate({ id: invitation.id })} className="rounded-md p-1.5 text-[#a16b60] hover:bg-[#f8e9e3]" aria-label={`Revoke invitation for ${invitation.email}`} data-testid={`button-revoke-cafe-invitation-${invitation.id}`}><X className="h-4 w-4" /></button>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                <select aria-label={`Invitation permission for ${invitation.email}`} value={invitation.permission} onChange={(event) => updateInvitation.mutate({ id: invitation.id, data: { permission: event.target.value as CafePermission } })} className="h-8 rounded-md border border-[#dce2d9] bg-[#fbfaf5] px-2 text-xs" data-testid={`select-cafe-invitation-permission-${invitation.id}`}><option value="VIEW">View</option><option value="MANAGE">Manage</option></select>
                                <span className="text-[11px] text-[#87968d]" data-testid={`status-cafe-invitation-delivery-${invitation.id}`}>{invitation.deliveryStatus === "SENT" ? "Email sent" : invitation.deliveryStatus.toLowerCase()}</span>
                                <Button type="button" variant="outline" size="sm" onClick={() => resendInvitation.mutate({ id: invitation.id })} disabled={resendInvitation.isPending} data-testid={`button-resend-cafe-invitation-${invitation.id}`}><RotateCw className="mr-1.5 h-3.5 w-3.5" /> Resend</Button>
                              </div>
                              {invitation.deliveryError && <p className="mt-2 text-xs text-[#a45649]">{invitation.deliveryError}</p>}
                              {(latestInviteLink?.id === invitation.id
                                ? latestInviteLink.joinPath
                                : invitation.joinPath) && (
                                <Button type="button" variant="ghost" size="sm" className="mt-1 h-8 px-2 text-xs" onClick={async () => {
                                  try {
                                    const joinPath = latestInviteLink?.id === invitation.id ? latestInviteLink.joinPath : invitation.joinPath!;
                                    const joinUrl = new URL(joinPath, window.location.origin).toString();
                                    await navigator.clipboard.writeText(joinUrl);
                                    setCopyingInvite(invitation.id);
                                    window.setTimeout(() => setCopyingInvite(""), 1800);
                                  }
                                  catch { toast({ title: "Could not copy link", description: "Copy the address from the browser after opening the invitation.", variant: "destructive" }); }
                                }} data-testid={`button-copy-cafe-invitation-${invitation.id}`}>
                                  {copyingInvite === invitation.id ? <Check className="mr-1.5 h-3.5 w-3.5" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                                  {copyingInvite === invitation.id ? "Copied" : "Copy join link"}
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </section>
                ) : (
                  <section className="rounded-2xl border border-[#dce2d9] bg-[#e9eee6] p-5 sm:p-6">
                    <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-[#527a70]" /><div><h2 className="text-sm font-semibold">Cafe manager access</h2><p className="mt-2 text-sm leading-6 text-[#687b72]">You can update this Cafe profile. Only the agency owner can invite teammates or change their access.</p></div></div>
                  </section>
                )}
                <section className="rounded-2xl border border-[#dce2d9] bg-[#e9eee6] p-5">
                  <div className="flex items-start gap-3"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#527a70]" /><div><h3 className="text-sm font-semibold">Cafe contact details</h3><p className="mt-1 text-xs leading-5 text-[#73837b]">Public contact actions use this Cafe profile’s saved information.</p>{profile.businessContact.address && <p className="mt-3 text-xs leading-5 text-[#52675f]" data-testid="text-cafe-contact-address">{profile.businessContact.address}</p>}</div></div>
                </section>
              </aside>
            </div>
          ) : (
            <div className="mt-7 grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(260px,.75fr)]">
              <section className="min-w-0 rounded-2xl border border-[#dce2d9] bg-[#fbfaf5] p-5 sm:p-7">
                <div className="mb-5 flex items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e4ebe2] text-[#527a70]"><CircleUserRound className="h-5 w-5" /></span><div className="min-w-0"><h2 className="cafe-display text-2xl">Cafe workspace</h2><p className="text-sm text-[#778780]">Your access is limited to this Cafe.</p></div></div>
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#dce2d9] bg-[#f8f8f2] p-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#e4ebe2] text-[#527a70]">{profile.logoUrl ? <img src={profile.logoUrl} alt="" className="h-full w-full object-cover" /> : <Coffee className="h-5 w-5" />}</div>
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{profile.displayName}</p><p className="mt-0.5 truncate text-xs text-[#87968d]">{profile.businessName}</p></div>
                  <span className="shrink-0 rounded-full bg-[#e6eee5] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#557168]" data-testid="status-cafe-teammate-permission">View access</span>
                </div>
                <p className="mt-5 text-sm leading-6 text-[#73837b]">{profile.description || "The Cafe owner has not added a description yet."}</p>
                {!profile.disabledAt && profile.status === "PUBLISHED" && <a href={`/cafe/${profile.slug}`} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#426a5d] hover:underline" data-testid="link-teammate-public-cafe">Open the public page <ArrowUpRight className="h-4 w-4" /></a>}
              </section>
              <section className="min-w-0 rounded-2xl border border-[#dce2d9] bg-[#e9eee6] p-5 sm:p-6">
                <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#527a70]" /><div className="min-w-0"><h2 className="text-sm font-semibold">View-only access</h2><p className="mt-2 text-sm leading-6 text-[#687b72]">You can review this Cafe’s workspace and public page. Profile editing and team actions are reserved for a Cafe manager.</p></div></div>
              </section>
            </div>
          )}
        </div>
      </main>
    </CafeWorkspaceFrame>
  );
}

function Field({ label, id, hint, children }: { label: string; id: string; hint?: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><label htmlFor={id} className="block text-xs font-semibold text-[#657771]">{label}</label>{children}{hint && <p className="text-[11px] leading-4 text-[#87968d]">{hint}</p>}</div>;
}

function AssetUpload({ label, imageUrl, disabled, onSelect, testId, wide = false }: { label: string; imageUrl?: string; disabled: boolean; onSelect: (file: File) => void; testId: string; wide?: boolean }) {
  return (
    <label className={`group relative flex cursor-pointer flex-col justify-end overflow-hidden rounded-xl border border-dashed border-[#cbd8cd] bg-[#f0f3ec] ${wide ? "min-h-36" : "min-h-36"}`} data-testid={`upload-${testId}`}>
      {imageUrl ? <img src={imageUrl} alt={`${label} preview`} className="absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-[1.02]" /> : <div className="cafe-soft-grid absolute inset-0" />}
      <div className="relative flex items-center justify-between gap-3 bg-gradient-to-t from-[#243b36]/75 to-transparent p-4 pt-12 text-white">
        <span><span className="block text-sm font-semibold">{label}</span><span className="text-[11px] text-white/80">{imageUrl ? "Choose a new image" : "Add an image"}</span></span>
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#fbfaf5] text-[#36564e]"><ImagePlus className="h-4 w-4" /></span>
      </div>
      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={disabled} onChange={(event) => { const file = event.target.files?.[0]; if (file) onSelect(file); event.currentTarget.value = ""; }} className="sr-only" aria-label={`Upload ${label.toLowerCase()}`} data-testid={`input-${testId}`} />
    </label>
  );
}
