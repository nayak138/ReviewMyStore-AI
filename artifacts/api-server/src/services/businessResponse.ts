import {
  safePublicHttpUrl,
  safePublicSocialUrl,
} from "./businessUrlValidation";

type BusinessContactFields = {
  website?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
};

function safeBusinessContactFields<T extends BusinessContactFields>(
  business: T,
): T {
  return {
    ...business,
    ...(business.website !== undefined
      ? { website: safePublicHttpUrl(business.website ?? null) }
      : {}),
    ...(business.instagramUrl !== undefined
      ? {
          instagramUrl: safePublicSocialUrl(
            business.instagramUrl ?? null,
            "instagram",
          ),
        }
      : {}),
    ...(business.facebookUrl !== undefined
      ? {
          facebookUrl: safePublicSocialUrl(
            business.facebookUrl ?? null,
            "facebook",
          ),
        }
      : {}),
  } as T;
}

export function businessForViewer<
  T extends BusinessContactFields & { agencyNotes?: string | null },
>(
  business: T,
  role: string,
) {
  const safeBusiness = safeBusinessContactFields(business);
  return role === "OWNER"
    ? safeBusiness
    : { ...safeBusiness, agencyNotes: undefined };
}