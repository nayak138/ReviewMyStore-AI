import type { CafeProfile } from "@workspace/api-client-react";
import { defaultGuestTheme } from "./guestTheme";

export function cafeEditableForm(profile: Pick<CafeProfile, "displayName" | "slug" | "description" | "welcomeMessage" | "brandColor" | "guestTheme" | "xUrl" | "youtubeUrl" | "address" | "phone" | "website" | "instagramUrl" | "facebookUrl" | "whatsappNumber" | "googlePlaceId" | "features" | "operatingHours">) {
  return {
    displayName: profile.displayName,
    slug: profile.slug,
    description: profile.description ?? "",
    welcomeMessage: profile.welcomeMessage ?? "",
    brandColor: profile.brandColor || "#06452f",
    guestTheme: { ...defaultGuestTheme, ...profile.guestTheme },
    xUrl: profile.xUrl ?? "",
    youtubeUrl: profile.youtubeUrl ?? "",
    address: profile.address ?? "",
    phone: profile.phone ?? "",
    website: profile.website ?? "",
    instagramUrl: profile.instagramUrl ?? "",
    facebookUrl: profile.facebookUrl ?? "",
    whatsappNumber: profile.whatsappNumber ?? "",
    googlePlaceId: profile.googlePlaceId ?? "",
    features: profile.features,
    operatingHours: profile.operatingHours,
  };
}

export function cafeFormSignature(id: string, form: ReturnType<typeof cafeEditableForm>) {
  // Canonical key order avoids treating JSON property ordering as an edit.
  const sort = (value: unknown): unknown => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, val]) => [key, sort(val)]));
  };
  return JSON.stringify([id, sort(form)]);
}
